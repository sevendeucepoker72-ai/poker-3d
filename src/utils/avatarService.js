/**
 * Avatar Service — fetches a player's unified avatar display info from the
 * master API and caches it in memory + sessionStorage.
 *
 * 2026-05-29 audit P1-4 fix: switched from /users/:id/profile (auth-
 * gated; returns only avatarUrl for upload-type avatars) to
 * /avatars/display/:userId (public; returns the full unified shape
 * including emoji presets, frame id, etc.).
 *
 * 2026-11-26 (players / profiles build, PIC-4; contracts avatars C1 / C8):
 *  - The ONLY lookup key is a MASTER user id (uuid): a seat's `avatarRef`, a
 *    leaderboard row's `avatarRef`, or this tab's own master id
 *    (`ownMasterAvatarRef`). A name, a local integer id or anything else that
 *    is not a uuid gets NO request (it used to look up by display name, which
 *    showed another account's emoji when a name matched its login).
 *  - The request carries NO Authorization header: /avatars/display is public,
 *    and the header made every lookup a CORS preflight (~1,000 OPTIONS a day).
 *  - The cache key stays `poker-avatar-cache-v2` (a canonical-features lock);
 *    on load every entry not keyed by a uuid (the old name-keyed ones) is
 *    dropped. Entries live 1 hour, so a newly approved photo shows within the hour.
 *  - A mounted avatar (hooks/useAvatar) keeps the LAST known info when an entry
 *    expires (getLastAvatarInfo) and asks again when it does (avatarExpiresInMs
 *    + onAvatarChange), so it never drops back to initials mid-game and a
 *    seat that stays mounted still picks up a newly approved photo.
 *
 * Cache shape: { type, url (absolute), emoji, presetId, frameId, showAs, initials, fetchedAt }
 * Consumers (hooks/useAvatar.jsx PlayerAvatar, scene/AppSeatAvatar) draw
 * `avatarShowAs(info)`: the photo, a picked (non-chip) emoji, else initials.
 *
 * Usage:
 *   import { getAvatarInfo, preloadAvatar } from '../utils/avatarService';
 *   const info = getAvatarInfo(masterUserId); // { type, url, emoji, ... } | null
 */

import { fetchWithTimeout } from './fetchWithTimeout';
import { API_BASE as MASTER_API } from '../config';
import { getHttpBearer, oidcSubject } from '../services/tokenStorage';
import { getTabSession } from '../services/tabSession';
import {
  avatarLookupKey, avatarInfoFromDisplay, emptyAvatarInfo, prunedAvatarCache, createAvatarMemo,
  setAvatarApiBase,
} from './avatarDisplay';

// avatarDisplay.absAvatarUrl(u) prefixes this (contract D-4 / avatars 1.5).
setAvatarApiBase(MASTER_API);

const CACHE_KEY = 'poker-avatar-cache-v2';  // canonical-features lock — keep the name
const CACHE_TTL = 60 * 60 * 1000; // 1 hour (was 24 h): an approved photo shows within the hour
// Avatar fetches are best-effort and should never hang the lobby / UI on
// a stalled mobile network. 8s is tighter than the notification budget
// because nothing visible is blocked on these — we just fall back to
// initials avatars when the fetch times out.
const AVATAR_FETCH_TIMEOUT_MS = 8000;

// In-memory cache: master user id -> { type, url, emoji, presetId, frameId, showAs, initials, fetchedAt }
// (utils/avatarDisplay.createAvatarMemo: fresh / last-known / expiry / change listeners).
const memo = createAvatarMemo(CACHE_TTL);

// Load from sessionStorage on init: only uuid-keyed, unexpired entries.
try {
  const stored = sessionStorage.getItem(CACHE_KEY);
  if (stored) memo.load(prunedAvatarCache(JSON.parse(stored), Date.now(), CACHE_TTL));
} catch { /* ignore */ }

function saveToStorage() {
  try {
    sessionStorage.setItem(CACHE_KEY, JSON.stringify(memo.snapshot()));
  } catch { /* ignore */ }
}

// Pending fetches to avoid duplicate requests
const pending = new Map();

// Store one answer and tell the mounted avatars (memo.put emits), then save.
function saveAndTell(key, info) {
  memo.put(key, info);
  saveToStorage();
}

/**
 * Get cached avatar info for a player (by master user id). Returns null if
 * not cached or if `avatarRef` is not a master uuid. Call preloadAvatar()
 * to fetch it.
 */
export function getAvatarInfo(avatarRef) {
  const key = avatarLookupKey(avatarRef);
  if (!key) return null;
  return memo.fresh(key);
}

/**
 * PIC-4 review fix (2026-11-26) — the LAST known avatar info for a player, even
 * when it is older than the 1-hour cache life (null when never fetched or
 * forgotten). A mounted seat / row keeps drawing it while its refresh is in
 * flight (or after a failed one), so a photo or emoji never drops back to
 * initials just because the hour is up.
 */
export function getLastAvatarInfo(avatarRef) {
  const key = avatarLookupKey(avatarRef);
  if (!key) return null;
  return memo.last(key);
}

/**
 * Milliseconds until a player's cached avatar info expires (0 = expired,
 * null = nothing cached). hooks/useAvatar asks again then, so a seat that
 * stays mounted shows a newly approved photo within the hour.
 */
export function avatarExpiresInMs(avatarRef) {
  const key = avatarLookupKey(avatarRef);
  if (!key) return null;
  return memo.expiresInMs(key);
}

/**
 * Listen for cache changes: `fn(masterUserId)` runs when a player's entry is
 * stored (a lookup answered) or forgotten (forgetAvatar). Returns the unsubscribe.
 */
export function onAvatarChange(fn) {
  return memo.subscribe(fn);
}

/**
 * Backward-compat alias. Returns only the URL (null when the player has no
 * approved upload).
 */
export function getAvatarUrl(avatarRef) {
  const info = getAvatarInfo(avatarRef);
  return info ? (info.url || null) : null;
}

/**
 * Fetch + cache the unified avatar display info for a player (master user
 * id). Returns the same shape as getAvatarInfo (or null on error / when
 * `avatarRef` is not a uuid — no request is made then).
 */
export async function preloadAvatar(avatarRef) {
  const key = avatarLookupKey(avatarRef);
  if (!key) return null;

  const cached = getAvatarInfo(key);
  if (cached) return cached;

  if (pending.has(key)) return pending.get(key);

  const promise = (async () => {
    try {
      // Public route, plain GET with no Authorization header (a CORS simple
      // request: no preflight).
      const res = await fetchWithTimeout(`${MASTER_API}/avatars/display/${encodeURIComponent(key)}`, {
        method: 'GET',
        credentials: 'omit',
      }, AVATAR_FETCH_TIMEOUT_MS);
      if (!res.ok) {
        // Cache a brief negative so we don't hammer the API.
        const empty = emptyAvatarInfo();
        saveAndTell(key, empty);
        return empty;
      }
      const data = await res.json();
      const info = avatarInfoFromDisplay(data, MASTER_API);
      saveAndTell(key, info);
      return info;
    } catch {
      return null;
    } finally {
      pending.delete(key);
    }
  })();

  pending.set(key, promise);
  return promise;
}

/**
 * Preload avatars for multiple players at once (master user ids; anything
 * else is skipped).
 */
export function preloadAvatars(avatarRefs) {
  for (const id of avatarRefs || []) {
    if (avatarLookupKey(id) && !getAvatarInfo(id)) {
      preloadAvatar(id);
    }
  }
}

/**
 * React hook-friendly: get avatar info with auto-fetch.
 * Returns the cached info object (or null when uncached).
 */
export function useAvatar(avatarRef) {
  // Simple sync getter — for React, use the hook in hooks/useAvatar.jsx.
  return getAvatarInfo(avatarRef);
}

/**
 * Drop one player's cached avatar (his own after an approved upload). The
 * mounted avatars for that player are told (onAvatarChange) and ask again.
 */
export function forgetAvatar(avatarRef) {
  const key = avatarLookupKey(avatarRef);
  if (!key || !memo.forget(key)) return;
  saveToStorage();
}

/**
 * THIS tab's own master user id, for his own avatar (lobby profile tab): a
 * "Play Online" ticket tab's master id, else the subject of this tab's own
 * OIDC bearer (getHttpBearer: a ticket tab only ever returns its OWN
 * account's token). Null when neither is provable — then no lookup.
 */
export function ownMasterAvatarRef() {
  try {
    const fromTab = avatarLookupKey(getTabSession()?.masterUserId || null);
    if (fromTab) return fromTab;
  } catch { /* fall through */ }
  try {
    return avatarLookupKey(oidcSubject(getHttpBearer()));
  } catch {
    return null;
  }
}
