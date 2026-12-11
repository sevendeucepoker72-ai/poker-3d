import { create } from 'zustand';
import { denverDateKey } from '../utils/denverTime.js';

/**
 * Account prompts on .online (2026-12-11, discipline step 5, P5-SPEC.md item 11).
 * Memory only (never persisted), except the one-a-day marker of the Code
 * sheet (localStorage `apk_conduct_sheet_day`).
 *
 * Fed by App.jsx's /me self-heal (refreshUserRolesFromMe, mount + every tab
 * resume): utils/meRefresh.standingFrom(body) keeps ONLY
 * {unreadCount, latestTitle, conductAcceptRequired, conductVersion} from the
 * master's SELF /me `standing` (sent since discipline step 2). Two prompts,
 * both on the LOBBY only (App.jsx mounts them there):
 *
 *   1. <AccountNoticeCard/>  while unreadCount > 0, once per app open
 *      ("Not now" / "Read it" dismiss it for this page load). Wins over 2.
 *   2. <OnlineConductSheet/> the Code of Conduct sheet:
 *      a. once a day (Denver date, per account) while conductAcceptRequired;
 *      b. at once on a poker-server 'conduct_acceptance_required' refusal
 *         (qualifier / Online League entry while ONLINE_CONDUCT_ENFORCE=1),
 *         routed here by services/playRefusal.js:reportPlayRefusal.
 *
 * Every line is gated on a field an older master / server never sends: no
 * `standing` = no card and no daily sheet; no refusal code = no refusal sheet.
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
  // standing asks for the Code and today's (Denver) reminder was not shown to
  // this account on this device yet. Marks the day when it opens.
  const maybeOpenDailySheet = (opts = {}) => {
    const state = get();
    if (state.sheet || !state.owner || accountCardVisible(state) || !conductStillRequired(state)) return;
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
     * one starts clean (card not dismissed, its sheet closed).
     */
    setStanding: (standing, owner, opts = {}) => {
      const key = ownerKeyOf(owner);
      const prev = get();
      const switched = prev.owner !== null && prev.owner !== key;
      set({
        owner: key,
        standing: key ? (standing || null) : null,
        ...(switched ? { cardDismissed: false, sheet: null, acceptedVersion: null } : {}),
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
