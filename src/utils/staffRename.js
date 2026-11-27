// 2026-11-26 (players / profiles build: NAME-2 ".online", PRIV-4 / ON-7;
// contracts names C-16 / C-17, DEC-2 a, DEC-3 a, DEC-21 a). PURE - its only
// import is the pure displayNameRules.js, so the tests load it in Node.
//
// The .online client halves of two game-server name features:
//  - `profileNameUpdated { displayName, source: 'website' | 'staff' }` (server
//    -> every live socket of the account): the game server changed this
//    account's name - the website name the .online name follows until the
//    player picks his own (DEC-2), or a staff rename (DEC-3). The tab shows it
//    at once (an older client waits for the next sign-in).
//  - Staff rename in the admin dashboard (website site admins only, DEC-21; the
//    server checks and audits it, ADMIN_SET_DISPLAY_NAME): the user drawer
//    sends `adminSetDisplayName { userId, name }` - a name that passes the
//    display-name rule, or `name: null` = "follow the website name again". The
//    answer is `adminSetDisplayNameResult { success, userId, displayName }` /
//    `{ success: false, error }`. An older game server has no such handler:
//    no answer within 8 s says "Rename is not available yet".

import { displayNameProblem } from './displayNameRules.js';

export const STAFF_RENAME_TIMEOUT_MS = 8000;
export const STAFF_RENAME_UNAVAILABLE_TEXT = 'Rename is not available yet';
export const STAFF_RENAME_BAD_USER_TEXT = 'Pick a player first.';
// A pushed name is shown as sent (the server is the gate); this only bounds a
// malformed frame.
const PUSHED_NAME_MAX = 40;

/**
 * The name a `profileNameUpdated` frame carries (trimmed, spaces collapsed),
 * or null when it carries none / a malformed one.
 */
export function profileNameFromUpdate(data) {
  const v = data && typeof data.displayName === 'string' ? data.displayName.replace(/\s+/g, ' ').trim() : '';
  if (!v || v.length > PUSHED_NAME_MAX) return null;
  return v;
}

/**
 * The store patch for a pushed name: `{ playerName }`, plus
 * `needsUsername: false` when the name passes the display-name rule (he has a
 * valid name now, so the choose-a-name prompt must not come back at his next
 * lobby visit). Null when the frame carries no usable name.
 */
export function profileNamePatch(data) {
  const name = profileNameFromUpdate(data);
  if (!name) return null;
  return displayNameProblem(name) ? { playerName: name } : { playerName: name, needsUsername: false };
}

/**
 * The `adminSetDisplayName` payload for the dashboard's rename form:
 * `{ payload: { userId, name } }`, or `{ problem }` (the sentence to show).
 * `followWebsite` sends `name: null` (the server puts the website name back);
 * otherwise the typed name must pass the display-name rule.
 */
export function staffRenamePayload(userId, rawName, { followWebsite = false } = {}) {
  const id = Number(userId);
  if (!Number.isInteger(id) || id <= 0) return { problem: STAFF_RENAME_BAD_USER_TEXT };
  if (followWebsite) return { payload: { userId: id, name: null } };
  const name = String(rawName ?? '').trim();
  const problem = displayNameProblem(name);
  if (problem) return { problem: problem.text };
  return { payload: { userId: id, name } };
}

/** The dashboard user search: login username OR display name, case-insensitive. */
export function adminUserMatches(user, query) {
  const q = String(query ?? '').trim().toLowerCase();
  if (!q) return true;
  if (!user || typeof user !== 'object') return false;
  return [user.username, user.displayName].some((v) => typeof v === 'string' && v.toLowerCase().includes(q));
}
