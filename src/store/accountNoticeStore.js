import { create } from 'zustand';
import { denverDateKey } from '../utils/denverTime.js';

/**
 * Account prompts on .online (2026-12-11, discipline step 5, P5-SPEC.md item 11).
 * Memory only (never persisted), except the one-a-day marker of the Code
 * sheet (localStorage `apk_conduct_sheet_day`).
 *
 * Fed by App.jsx's /me self-heal (refreshUserRolesFromMe, mount + every tab
 * resume): utils/meRefresh.standingFrom(body) keeps ONLY
 * {unreadCount, latestTitle, conductAcceptRequired, conductVersion,
 * onlineConductSheet} from the master's SELF /me `standing` (sent since
 * discipline step 2; onlineConductSheet only by the step-5 master). Two
 * prompts, both on the LOBBY only (App.jsx mounts them there):
 *
 *   1. <AccountNoticeCard/>  while unreadCount > 0, once per app open
 *      ("Not now" / "Read it" dismiss it for this page load). Wins over 2.
 *   2. <OnlineConductSheet/> the Code of Conduct sheet:
 *      a. once a day (Denver date, per account) ONLY while the master says
 *         standing.onlineConductSheet === true (dailyConductSheetWanted);
 *      b. at once on a poker-server 'conduct_acceptance_required' refusal
 *         (qualifier / Online League entry while ONLINE_CONDUCT_ENFORCE=1),
 *         routed here by services/playRefusal.js:reportPlayRefusal.
 *
 * What gates each prompt (review fix 2026-12-11, B3-RP-1 - the old note "every
 * line is gated on a field an older master never sends" was wrong for 2a:
 * the LIVE step-2 master already sends conductAcceptRequired):
 *   1   unreadNotices.count: player notice rows are written only while the
 *       master's DISCIPLINE_NOTICES_ENABLED=1 (unset until the owner approves the
 *       notice wording); no `standing` = no card.
 *   2a  standing.onlineConductSheet, sent true ONLY by the step-5 master while
 *       its ONLINE_CONDUCT_SHEET=1 (ships unset; on after the owner approves the
 *       .online sheet wording) and only to an account that has accepted NO
 *       version of the Code (a first-time ask: re-asks after a new Code stay on
 *       the player app, whose copy handles them). Missing / false = no daily sheet.
 *   2b  the refusal code, sent only while poker-server's ONLINE_CONDUCT_ENFORCE=1.
 * Node-loadable (the tests import it): only explicit-extension imports.
 */

export const CONDUCT_SHEET_DAY_KEY = 'apk_conduct_sheet_day';
export const CONDUCT_ACCEPTANCE_REQUIRED = 'conduct_acceptance_required';

/** Shown when a refusal frame carries no sentence (poker-server always sends one). */
export const CONDUCT_REFUSAL_FALLBACK_TEXT = 'Please read and accept the American Pub Poker Code of Conduct first: americanpub.poker/conduct';

const MAX_TEXT = 300;

/** A master id as a comparable key (lower-case, no hyphens), or null. */
export function ownerKeyOf(id) {
  const s = typeof id === 'string' ? id.trim().toLowerCase().replace(/-/g, '') : '';
  return /^[0-9a-f]{32}$/.test(s) ? s : null;
}

/** The stored marker for "the daily sheet was shown on `day` to `owner`" (8-char prefix only). */
export function conductSheetDayValue(day, owner) {
  const who = ownerKeyOf(owner);
  return JSON.stringify({ day: String(day || ''), who: who ? who.slice(0, 8) : null });
}

/** True unless `stored` says the daily sheet was already shown on `day` to this account. */
export function dailyConductSheetDue(stored, day, owner) {
  if (typeof stored !== 'string' || !stored) return true;
  let v = null;
  try { v = JSON.parse(stored); } catch { return true; }
  if (!v || typeof v !== 'object') return true;
  const who = ownerKeyOf(owner);
  return !(v.day === day && v.who === (who ? who.slice(0, 8) : null));
}

/** True for poker-server's Code of Conduct refusal (qualifier / league entry). */
export function isConductRefusal(frame) {
  return !!frame && typeof frame === 'object' && frame.code === CONDUCT_ACCEPTANCE_REQUIRED;
}

/** The sheet fields for a Code refusal frame (`error` on result events, `message` on 'error'), or null. */
export function conductRefusalSheet(frame) {
  if (!isConductRefusal(frame)) return null;
  const text = [frame.error, frame.message].find((v) => typeof v === 'string' && v.trim());
  const v = frame.conductVersion;
  return {
    message: text ? text.trim().slice(0, MAX_TEXT) : CONDUCT_REFUSAL_FALLBACK_TEXT,
    conductVersion: typeof v === 'number' && Number.isInteger(v) && v > 0 ? v : null,
  };
}

/** Is the account card up? (a sheet that is open hides it until it closes) */
export function accountCardVisible(state) {
  const s = state && state.standing;
  return !!s && s.unreadCount > 0 && !state.cardDismissed && !state.sheet;
}

/** Does the standing (still) ask for the Code? An accept made on this page wins over an older answer. */
export function conductStillRequired(state) {
  const s = state && state.standing;
  if (!s || s.conductAcceptRequired !== true) return false;
  const accepted = state.acceptedVersion;
  if (accepted != null && (s.conductVersion == null || s.conductVersion <= accepted)) return false;
  return true;
}

/**
 * Is the DAILY Code sheet wanted? Only when the master says so
 * (standing.onlineConductSheet === true: its ONLINE_CONDUCT_SHEET switch is on
 * and the account has accepted no version yet), the Code is still required,
 * and no accept was made on this page load (a first-time ask only: any accept
 * means a later version is a re-ask, which the player app handles).
 */
export function dailyConductSheetWanted(state) {
  const s = state && state.standing;
  if (!s || s.onlineConductSheet !== true) return false;
  if (state.acceptedVersion != null) return false;
  return conductStillRequired(state);
}

function defaultStorage() {
  try {
    const ls = typeof window !== 'undefined' ? window.localStorage : null;
    return ls || null;
  } catch {
    return null;
  }
}

const INITIAL = {
  owner: null,          // ownerKeyOf(master id) the standing belongs to
  standing: null,       // standingFrom(...) or null
  cardDismissed: false, // "Not now" / "Read it" on the card, for this page load
  sheet: null,          // null | { source: 'daily' | 'refusal', message, conductVersion, at }
  acceptedVersion: null, // the version accepted on this page load
};

export const useAccountNoticeStore = create((set, get) => {
  // The daily Code sheet: only when the card is not up, no sheet is open, the
  // master asks for the daily sheet (dailyConductSheetWanted: its
  // onlineConductSheet go-ahead, never conductAcceptRequired alone) and
  // today's (Denver) reminder was not shown to this account on this device
  // yet. Marks the day when it opens.
  const maybeOpenDailySheet = (opts = {}) => {
    const state = get();
    if (state.sheet || !state.owner || accountCardVisible(state) || !dailyConductSheetWanted(state)) return;
    const storage = opts.storage !== undefined ? opts.storage : defaultStorage();
    const day = denverDateKey(typeof opts.now === 'number' ? opts.now : Date.now());
    let stored = null;
    try { stored = storage ? storage.getItem(CONDUCT_SHEET_DAY_KEY) : null; } catch { stored = null; }
    if (!dailyConductSheetDue(stored, day, state.owner)) return;
    try { if (storage) storage.setItem(CONDUCT_SHEET_DAY_KEY, conductSheetDayValue(day, state.owner)); } catch { /* best-effort */ }
    set({ sheet: { source: 'daily', message: '', conductVersion: state.standing.conductVersion, at: Date.now() } });
  };

  return {
    ...INITIAL,

    /**
     * A fresh /me answer: `standing` = standingFrom(body) (null = none),
     * `owner` = the master id it was asked for. Another account than the last
     * one starts clean (card not dismissed, its sheet closed). No own bearer
     * (`owner` null, App.jsx): the daily sheet closes, but a refusal-opened
     * sheet stays (it says where to accept; review fix P3D-B3-4).
     */
    setStanding: (standing, owner, opts = {}) => {
      const key = ownerKeyOf(owner);
      const prev = get();
      const switched = prev.owner !== null && prev.owner !== key;
      const keptSheet = key === null && prev.sheet && prev.sheet.source === 'refusal' ? prev.sheet : null;
      set({
        owner: key,
        standing: key ? (standing || null) : null,
        ...(switched ? { cardDismissed: false, sheet: keptSheet, acceptedVersion: null } : {}),
      });
      maybeOpenDailySheet(opts);
    },

    /** "Not now" / "Read it" on the card: not again on this page load. */
    dismissCard: (opts = {}) => {
      set({ cardDismissed: true });
      maybeOpenDailySheet(opts);
    },

    /** A 'conduct_acceptance_required' refusal: open the sheet at once (counts as today's reminder). */
    openConductSheetForRefusal: (fields, opts = {}) => {
      const f = fields || {};
      const state = get();
      if (state.owner) {
        const storage = opts.storage !== undefined ? opts.storage : defaultStorage();
        const day = denverDateKey(typeof opts.now === 'number' ? opts.now : Date.now());
        try { if (storage) storage.setItem(CONDUCT_SHEET_DAY_KEY, conductSheetDayValue(day, state.owner)); } catch { /* best-effort */ }
      }
      set({
        sheet: {
          source: 'refusal',
          message: typeof f.message === 'string' ? f.message : '',
          conductVersion: f.conductVersion != null ? f.conductVersion : (state.standing ? state.standing.conductVersion : null),
          at: Date.now(),
        },
      });
    },

    closeSheet: () => set({ sheet: null }),

    /** The accept went through: the standing stops asking (the next /me agrees). */
    markConductAccepted: (version) => {
      const state = get();
      const v = typeof version === 'number' && Number.isInteger(version) && version > 0 ? version : null;
      set({
        acceptedVersion: v != null ? Math.max(v, state.acceptedVersion || 0) : state.acceptedVersion,
        standing: state.standing ? { ...state.standing, conductAcceptRequired: false } : state.standing,
      });
    },

    /** Signed out: forget everything (the day marker stays on the device). */
    clear: () => set({ ...INITIAL }),
  };
});

/**
 * If `frame` is poker-server's Code refusal, open the Code sheet and return
 * true (the caller shows nothing else). False for any other frame.
 */
export function reportConductRefusal(frame) {
  const fields = conductRefusalSheet(frame);
  if (!fields) return false;
  try { console.warn('[conduct-refusal]', CONDUCT_ACCEPTANCE_REQUIRED); } catch { /* ignore */ }
  try { useAccountNoticeStore.getState().openConductSheetForRefusal(fields); } catch { /* best-effort */ }
  return true;
}
