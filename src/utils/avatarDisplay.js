// 2026-11-26 (players / profiles build, PIC-4 + PIC-7; contracts avatars 1.2-1.5,
// C8, D-4). PURE - no imports, so the tests load it in Node.
//
// .online looks a player's avatar up ONLY by his MASTER user id (the
// americanpub.poker account id the game server sends per seat as `avatarRef`,
// per leaderboard row as `entry.avatarRef`, and his own id from his sign-in).
// It never looks one up by a display name: two players can share a name, and a
// name could match someone else's login (the old lookup showed that person's
// emoji, and sent ~3,000 name lookups a day). Anything that is not a uuid gets
// NO request and is drawn as initials.
//
// The same helper names exist in the player web, admin and marketing apps
// (src/utils/avatarDisplay.js): avatarShowAs, initialsOf, absAvatarUrl,
// INITIALS_BG, INITIALS_FG.

/** Brand navy behind initials (DEC-5: "initials in blue/gold"). */
export const INITIALS_BG = '#1e3a8a';
/** .online's own gold token for the letters (contract 1.4 allows the app's gold). */
export const INITIALS_FG = '#f5c451';
/** The gradient the hero nameplate already uses (GameHUD) - blue only, no hue hash. */
export const INITIALS_GRADIENT = 'linear-gradient(135deg, #1e3a8a, #0d2c53)';

/** The auto-assigned chip preset emojis: never a picked avatar (initials instead). */
export const DEFAULT_CHIP_EMOJIS = ['🔴', '🔵', '🟢', '⚫', '⚪', '🟡', '🟠', '🟣'];

const UUID_HYPHENATED =/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const UUID_BARE = /^[0-9a-f]{32}$/i;

/**
 * The canonical avatar lookup key for `v`: a lower-case, hyphenated master
 * user id, or null. A 32-hex id without hyphens is given its hyphens (the
 * master API only looks up the hyphenated form). Names, local integer ids,
 * phone numbers, 'Player', '' -> null (no lookup).
 */
export function avatarLookupKey(v) {
  if (typeof v !== 'string') return null;
  const t = v.trim();
  if (UUID_HYPHENATED.test(t)) return t.toLowerCase();
  if (UUID_BARE.test(t)) {
    const h = t.toLowerCase();
    return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
  }
  return null;
}

/**
 * How an avatar shows (contract 1.2): 'photo' | 'emoji' | 'initials'. Uses the
 * API's `showAs` when it sends one, else the same rule from the older keys
 * (every chip-* preset is "no avatar": DEC-5 shows initials for it).
 */
export function avatarShowAs(a) {
  if (!a) return 'initials';
  if (a.showAs === 'photo') return a.url ? 'photo' : 'initials';
  if (a.showAs === 'emoji') return a.emoji ? 'emoji' : 'initials';
  if (a.showAs === 'initials') return 'initials';
  if (a.type === 'upload' && a.url) return 'photo';
  if (a.type === 'preset' && a.emoji && !String(a.presetId || '').startsWith('chip-')) return 'emoji';
  return 'initials';
}

/**
 * Initials of a shown name (contract 1.3): first letter of the first and last
 * word. "John S." -> "JS", "Ace" -> "A", "Big_Al" -> "BA", nothing -> "?".
 */
export function initialsOf(name) {
  const words = String(name || '').trim().split(/[\s._'-]+/u).filter((w) => /[\p{L}\p{N}]/u.test(w));
  if (!words.length) return '?';
  const lead = (w) => w.match(/[\p{L}\p{N}]/u)[0];
  return (lead(words[0]) + (words.length > 1 ? lead(words[words.length - 1]) : '')).toUpperCase();
}

// The master API base (config.API_BASE) for absAvatarUrl(u). This module has
// no imports (the tests load it in Node, where config.js's import.meta.env does
// not exist), so utils/avatarService.js sets it once when it loads - every
// avatar consumer in the app goes through avatarService.
let avatarApiBase = '';

/** Set the master API base absAvatarUrl(u) prefixes (avatarService does, once). */
export function setAvatarApiBase(base) {
  avatarApiBase = typeof base === 'string' ? base.trim().replace(/\/+$/, '') : '';
}

/**
 * An absolute image URL from the API's ROOT-RELATIVE avatar path (contract
 * 1.5), with an explicit `base` (the master API base). Absolute http(s) /
 * data: URLs pass through unchanged; nothing -> null.
 */
export function absAvatarUrlFrom(u, base) {
  if (!u || typeof u !== 'string') return null;
  if (/^(https?:|data:)/i.test(u)) return u;
  return `${typeof base === 'string' ? base : ''}${u.startsWith('/') ? '' : '/'}${u}`;
}

/**
 * Contract D-4 / avatars 1.5: `absAvatarUrl(u)` - the API's root-relative
 * avatar path prefixed with the master API base (set by avatarService from
 * config.API_BASE), so a one-argument call gives an absolute master-API URL.
 */
export function absAvatarUrl(u) {
  return absAvatarUrlFrom(u, avatarApiBase);
}

/**
 * The cached avatar info for one `/avatars/display/:id` answer body:
 * `{ type, url (absolute), emoji, presetId, frameId, showAs, initials, fetchedAt }`.
 * An answer without an avatar object is the no-avatar default (initials).
 * `base` = the master API base (omitted: the one setAvatarApiBase set).
 */
export function avatarInfoFromDisplay(body, base, now = Date.now()) {
  const a = (body && (body.avatar || (body.data && body.data.avatar))) || {};
  const info = {
    type: typeof a.type === 'string' ? a.type : null,
    url: typeof base === 'string' ? absAvatarUrlFrom(a.url, base) : absAvatarUrl(a.url),
    emoji: typeof a.emoji === 'string' && a.emoji ? a.emoji : null,
    presetId: typeof a.presetId === 'string' && a.presetId ? a.presetId : null,
    frameId: typeof a.frameId === 'string' && a.frameId ? a.frameId : null,
    showAs: null,
    initials: typeof a.initials === 'string' && a.initials ? a.initials : null,
    fetchedAt: now,
  };
  info.showAs = avatarShowAs({ ...a, url: info.url, emoji: info.emoji, presetId: info.presetId });
  return info;
}

/** The no-answer / error entry (drawn as initials). */
export function emptyAvatarInfo(now = Date.now()) {
  return { type: null, url: null, emoji: null, presetId: null, frameId: null, showAs: 'initials', initials: null, fetchedAt: now };
}

/**
 * The stored cache with every entry that is not keyed by a master uuid (the
 * old name-keyed entries) or is older than `ttlMs` dropped.
 */
export function prunedAvatarCache(parsed, now, ttlMs) {
  const out = {};
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return out;
  for (const [id, entry] of Object.entries(parsed)) {
    const key = avatarLookupKey(id);
    if (!key || key !== id) continue;
    if (!entry || typeof entry !== 'object') continue;
    const at = Number(entry.fetchedAt);
    if (!Number.isFinite(at) || now - at >= ttlMs) continue;
    out[key] = entry;
  }
  return out;
}

/**
 * The in-memory avatar cache (master user id -> info), with change listeners.
 * `fresh(key)` = an entry younger than `ttlMs` (what a lookup may skip a
 * request for); `last(key)` = the last known entry however old (what a seat
 * keeps drawing while its refresh is in flight, so a photo never drops back to
 * initials when the hour is up); `expiresInMs(key)` = when a mounted avatar
 * should ask again. `put` / `forget` tell every listener the key changed (a
 * mounted avatar then re-reads it, or asks again after a forget).
 */
export function createAvatarMemo(ttlMs, clock = () => Date.now()) {
  let entries = {};
  const listeners = new Set();
  const fetchedAt = (e) => (e && typeof e === 'object' ? Number(e.fetchedAt) : NaN);
  const emit = (key) => {
    for (const fn of [...listeners]) {
      try { fn(key); } catch { /* one bad listener never stops the others */ }
    }
  };
  return {
    load(obj) { entries = obj && typeof obj === 'object' && !Array.isArray(obj) ? { ...obj } : {}; },
    snapshot() { return entries; },
    fresh(key) {
      const e = key ? entries[key] : null;
      const at = fetchedAt(e);
      return Number.isFinite(at) && clock() - at < ttlMs ? e : null;
    },
    last(key) { return (key && entries[key]) || null; },
    expiresInMs(key) {
      const at = fetchedAt(key ? entries[key] : null);
      return Number.isFinite(at) ? Math.max(0, at + ttlMs - clock()) : null;
    },
    put(key, info) {
      if (!key) return;
      entries[key] = info;
      emit(key);
    },
    forget(key) {
      if (!key || !entries[key]) return false;
      delete entries[key];
      emit(key);
      return true;
    },
    subscribe(fn) {
      if (typeof fn !== 'function') return () => {};
      listeners.add(fn);
      return () => { listeners.delete(fn); };
    },
  };
}
