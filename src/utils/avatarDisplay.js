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

/**
 * An absolute image URL from the API's ROOT-RELATIVE avatar path (contract
 * 1.5): `base` is the master API base (config.API_BASE). Absolute http(s) /
 * data: URLs pass through unchanged; nothing -> null.
 */
export function absAvatarUrl(u, base = '') {
  if (!u || typeof u !== 'string') return null;
  if (/^(https?:|data:)/i.test(u)) return u;
  return `${base}${u.startsWith('/') ? '' : '/'}${u}`;
}

/**
 * The cached avatar info for one `/avatars/display/:id` answer body:
 * `{ type, url (absolute), emoji, presetId, frameId, showAs, initials, fetchedAt }`.
 * An answer without an avatar object is the no-avatar default (initials).
 */
export function avatarInfoFromDisplay(body, base, now = Date.now()) {
  const a = (body && (body.avatar || (body.data && body.data.avatar))) || {};
  const info = {
    type: typeof a.type === 'string' ? a.type : null,
    url: absAvatarUrl(a.url, base),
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
