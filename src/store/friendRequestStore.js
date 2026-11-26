// 2026-11-26 (ON-4, contract online C4) — how many friend requests wait for the
// signed-in player: the "Manage Friends" badge. Fed by App.jsx from the game
// server's `friendRequestsPending {count}` / `friendRequestReceived.pendingCount`
// and from every `friendsList` (its `pending_in` rows: the only source on an
// older server). The latest answer wins. The count belongs to the account that
// was signed in when it arrived; another account's count is never shown.
import { create } from 'zustand';
import { useGameStore } from './gameStore';
import { pendingCountFromEvent, pendingCountOfList } from '../utils/friendRequests';

export const useFriendRequestStore = create(() => ({ count: null, userId: null }));

function currentUserId() {
  try {
    const id = useGameStore.getState().userId;
    return id === null || id === undefined ? null : String(id);
  } catch { return null; }
}

function setCount(n) {
  const userId = currentUserId();
  if (n === null || userId === null) return;
  useFriendRequestStore.setState({ count: n, userId });
}

/** `friendRequestsPending {count}` / `friendRequestReceived {pendingCount}`; false when the frame has no count. */
export function noteFriendRequestCountFrame(data) {
  const n = pendingCountFromEvent(data);
  if (n === null) return false;
  setCount(n);
  return true;
}

/** A `friendsList` answer: its incoming-request rows. */
export function noteFriendsListForBadge(data) {
  if (!data || !Array.isArray(data.friends)) return;
  setCount(pendingCountOfList(data.friends));
}

/** The badge count for `userId` (0 when unknown or another account's). */
export function friendRequestCountFor(state, userId) {
  if (!state || state.count === null || userId === null || userId === undefined) return 0;
  return state.userId === String(userId) ? state.count : 0;
}
