// 2026-11-26 (players / profiles build, ON-4; contract online C4). PURE - no
// imports, so the tests load it in Node.
//
// .online friend requests were invisible to the person receiving them: the
// lobby's friends block kept ACCEPTED rows only, "Manage Friends" had no count,
// and the only sign was a toast shown to a socket that happened to be live
// when the request was sent. All 8 requests ever sent stayed pending (0
// friendships). Now the lobby shows a "Requests (N)" group with Accept /
// Decline and "Manage Friends" carries a count badge.
//
// The count is the game server's `friendRequestsPending {count}` (sent after
// every sign-in, a new request, an accept and a decline) or
// `friendRequestReceived.pendingCount`; an older server sends neither, so the
// count also comes from the `pending_in` rows of the last `friendsList`. The
// latest of the two wins (on a new server both are the same filtered count).

/** The friends-list rows that are requests TO this player. */
export function incomingFriendRequests(list) {
  return (Array.isArray(list) ? list : []).filter((f) => f && f.status === 'pending_in' && f.userId != null);
}

/** The friends-list rows that are friendships. */
export function acceptedFriends(list) {
  return (Array.isArray(list) ? list : []).filter((f) => f && f.status === 'accepted');
}

/** Requests waiting for this player in a friends list. */
export function pendingCountOfList(list) {
  return incomingFriendRequests(list).length;
}

/** A count from a server frame (`{count}` / `{pendingCount}`), or null when it carries none. */
export function pendingCountFromEvent(data) {
  if (!data || typeof data !== 'object') return null;
  const v = data.count !== undefined ? data.count : data.pendingCount;
  const n = Number(v);
  return v !== null && v !== undefined && v !== '' && Number.isInteger(n) && n >= 0 ? n : null;
}

/** The badge text: '' for none, '1'..'99', '99+'. */
export function friendRequestsBadgeText(count) {
  const n = Number(count);
  if (!Number.isFinite(n) || n <= 0) return '';
  return n > 99 ? '99+' : String(Math.floor(n));
}

/** "Requests (N)". */
export function friendRequestsHeading(count) {
  return `Requests (${Math.max(0, Number(count) || 0)})`;
}

/** The friend row's shown name (never a non-string, never empty). */
export function friendRowName(f) {
  const v = f?.displayName ?? f?.username;
  const t = v === null || v === undefined ? '' : String(v).trim();
  return t || 'Player';
}
