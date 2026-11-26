// 2026-11-26 (players / profiles build) - ON-4, the .online client: incoming
// friend requests are shown in the lobby ("Requests (N)" with Accept /
// Decline) and counted on "Manage Friends". The count is the server's
// `friendRequestsPending {count}` / `friendRequestReceived.pendingCount`, else
// (the live server sends neither) the `pending_in` rows of the last friends list.
// node:test, no dependency; loads the REAL pure module + static guards on JSX.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const SRC_DIR = new URL('../../src/', import.meta.url);
const F = await import(new URL('utils/friendRequests.js', SRC_DIR).href);
const readSrc = (rel) => fs.readFileSync(new URL(rel, SRC_DIR), 'utf8');

const LIST = [
  { userId: 11, publicId: 'p0000000000000aa', displayName: 'Stacy L.', status: 'accepted', presence: 'online' },
  { userId: 12, publicId: 'p0000000000000bb', displayName: 'Ace', status: 'pending_in', presence: 'offline' },
  { userId: 13, publicId: 'p0000000000000cc', displayName: null, username: 'Guest12', status: 'pending_in' },
  { userId: 14, displayName: 'Out Going', status: 'pending_out' },
  { status: 'pending_in' }, // no id: cannot be answered, never shown
];

test('incoming requests are the pending_in rows; friends are the accepted rows', () => {
  assert.deepEqual(F.incomingFriendRequests(LIST).map((f) => f.userId), [12, 13]);
  assert.deepEqual(F.acceptedFriends(LIST).map((f) => f.userId), [11]);
  assert.equal(F.pendingCountOfList(LIST), 2);
  assert.equal(F.pendingCountOfList(null), 0);
  assert.deepEqual(F.incomingFriendRequests(undefined), []);
});

test('the server count: {count} or {pendingCount}; absent / bad = no count (old server)', () => {
  assert.equal(F.pendingCountFromEvent({ count: 3 }), 3);
  assert.equal(F.pendingCountFromEvent({ count: 0 }), 0);
  assert.equal(F.pendingCountFromEvent({ pendingCount: 2 }), 2);
  assert.equal(F.pendingCountFromEvent({ pendingCount: undefined }), null);
  assert.equal(F.pendingCountFromEvent({ from: 'Ace' }), null);
  assert.equal(F.pendingCountFromEvent({ count: -1 }), null);
  assert.equal(F.pendingCountFromEvent({ count: 1.5 }), null);
  assert.equal(F.pendingCountFromEvent({ count: null }), null);
  assert.equal(F.pendingCountFromEvent(null), null);
});

test('badge text and heading', () => {
  assert.equal(F.friendRequestsBadgeText(0), '');
  assert.equal(F.friendRequestsBadgeText(null), '');
  assert.equal(F.friendRequestsBadgeText(4), '4');
  assert.equal(F.friendRequestsBadgeText(150), '99+');
  assert.equal(F.friendRequestsHeading(2), 'Requests (2)');
  assert.equal(F.friendRowName({ displayName: '  ' , username: null }), 'Player');
  assert.equal(F.friendRowName({ displayName: null, username: 'Guest12' }), 'Guest12');
});

test('static: the lobby shows requests with Accept / Decline and the Manage Friends badge', () => {
  const lobby = readSrc('components/ui/Lobby.jsx');
  assert.ok(lobby.includes('className="inline-friend-requests"'));
  assert.ok(lobby.includes("s.emit(accept ? 'acceptFriendRequest' : 'removeFriend', { userId: id })"));
  assert.ok(lobby.includes('className="friend-requests-badge"'));
  assert.ok(!/\.filter\(\(f\) => f\.status === 'accepted'\)\)/.test(lobby), 'the list no longer drops requests');
  const app = readSrc('App.jsx');
  assert.ok(app.includes("socket.on('friendRequestsPending', handleFriendRequestsPending)"));
  assert.ok(app.includes("socket.off('friendRequestsPending', handleFriendRequestsPending)"));
  assert.ok(app.includes("socket.off('friendsList', handleFriendsListForBadge)"), 'specific handler ref, never a bare off');
  const store = readSrc('store/friendRequestStore.js');
  assert.ok(store.includes('state.userId === String(userId)'), "another account's count is never shown");
  const css = readSrc('components/ui/Lobby.css');
  const block = css.slice(css.indexOf('.inline-friend-requests {'), css.indexOf('.friend-requests-badge {') + 400);
  assert.ok(!/#(?:e74c3c|c0392b|ef4444|dc2626|f97316|ea580c|d35400|e67e22)/i.test(block), 'no red / orange');
});
