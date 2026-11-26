// 2026-11-26 (players / profiles build) - PIC-3 + PIC-4, the .online client.
// PIC-4: avatars are looked up ONLY by a master user id (a seat's / row's
// `avatarRef`, his own id) - never by a display name - with no Authorization
// header (no CORS preflight); chip presets show as blue/gold initials (DEC-5).
// PIC-3: "Upload Photo" sends getHttpBearer() and `{ imageData }` only (it sent
// the opaque stored token -> 401, and the LOCAL id -> 403).
// node:test, no dependency; loads the REAL pure modules + static guards on JSX.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const SRC_DIR = new URL('../../src/', import.meta.url);
const A = await import(new URL('utils/avatarDisplay.js', SRC_DIR).href);
const U = await import(new URL('utils/avatarUpload.js', SRC_DIR).href);
const readSrc = (rel) => fs.readFileSync(new URL(rel, SRC_DIR), 'utf8');
const code = (rel) => readSrc(rel).replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|[^:'"`\\])\/\/[^\n]*/g, '$1');

const UID = '0b1c2d3e-4f50-4617-8899-aabbccddeeff';

// ── PIC-4: the lookup key ───────────────────────────────────────────────────
test('avatarLookupKey: only a master uuid is a key (canonical lower-case, hyphenated)', () => {
  assert.equal(A.avatarLookupKey(UID), UID);
  assert.equal(A.avatarLookupKey(UID.toUpperCase()), UID);
  assert.equal(A.avatarLookupKey(UID.replace(/-/g, '')), UID);
  assert.equal(A.avatarLookupKey(` ${UID} `), UID);
  for (const bad of ['john.smith', 'John S.', 'Player', '12345', 'p0123456789abcde', '', null, undefined, 42, {}, `${UID}x`]) {
    assert.equal(A.avatarLookupKey(bad), null, `no lookup for ${String(bad)}`);
  }
});

test('avatarShowAs: contract 1.2 (chip presets and unknowns are initials)', () => {
  assert.equal(A.avatarShowAs(null), 'initials');
  assert.equal(A.avatarShowAs({ type: 'upload', url: '/x' }), 'photo');
  assert.equal(A.avatarShowAs({ type: 'upload', url: null }), 'initials');
  assert.equal(A.avatarShowAs({ type: 'preset', presetId: 'chip-red', emoji: '🔴' }), 'initials');
  assert.equal(A.avatarShowAs({ type: 'preset', presetId: 'tophat', emoji: '🎩' }), 'emoji');
  assert.equal(A.avatarShowAs({ type: 'initials', initials: 'JS' }), 'initials');
  // the server's showAs wins over the older keys
  assert.equal(A.avatarShowAs({ showAs: 'initials', type: 'preset', presetId: 'tophat', emoji: '🎩' }), 'initials');
  assert.equal(A.avatarShowAs({ showAs: 'photo', url: null }), 'initials');
  assert.equal(A.avatarShowAs({ showAs: 'emoji', emoji: '🎩' }), 'emoji');
});

test('initialsOf: contract 1.3 vectors', () => {
  assert.equal(A.initialsOf('John S.'), 'JS');
  assert.equal(A.initialsOf('Ace'), 'A');
  assert.equal(A.initialsOf('Big_Al'), 'BA');
  assert.equal(A.initialsOf(''), '?');
  assert.equal(A.initialsOf(null), '?');
  assert.equal(A.initialsOf("o'neil mary-kate"), 'OK');
});

test('absAvatarUrl: root-relative paths get the API base; absolute / data pass through', () => {
  const base = 'https://api.example/poker-api';
  assert.equal(A.absAvatarUrl('/public/players/x/avatar?v=1', base), `${base}/public/players/x/avatar?v=1`);
  assert.equal(A.absAvatarUrl('public/players/x/avatar', base), `${base}/public/players/x/avatar`);
  assert.equal(A.absAvatarUrl('https://cdn.example/a.png', base), 'https://cdn.example/a.png');
  assert.equal(A.absAvatarUrl('data:image/png;base64,AA', base), 'data:image/png;base64,AA');
  assert.equal(A.absAvatarUrl(null, base), null);
});

test('avatarInfoFromDisplay: the cached info (absolute url, showAs, initials)', () => {
  const base = 'https://api.example/poker-api';
  const photo = A.avatarInfoFromDisplay({ success: true, avatar: { type: 'upload', url: `/public/players/${UID}/avatar?v=5`, frameId: null } }, base, 1000);
  assert.equal(photo.showAs, 'photo');
  assert.equal(photo.url, `${base}/public/players/${UID}/avatar?v=5`);
  assert.equal(photo.fetchedAt, 1000);
  const chip = A.avatarInfoFromDisplay({ success: true, avatar: { type: 'preset', presetId: 'chip-red', emoji: '🔴', frameId: null, showAs: 'initials', initials: 'JS' } }, base, 1);
  assert.equal(chip.showAs, 'initials');
  assert.equal(chip.initials, 'JS');
  assert.equal(A.avatarInfoFromDisplay({}, base, 1).showAs, 'initials');
  assert.equal(A.emptyAvatarInfo(5).showAs, 'initials');
});

test('prunedAvatarCache: drops the old name-keyed entries and expired ones', () => {
  const now = 10_000_000;
  const ttl = 60 * 60 * 1000;
  const out = A.prunedAvatarCache({
    [UID]: { fetchedAt: now - 1000, type: 'upload' },
    'Bill Keays': { fetchedAt: now - 1000, type: 'preset' },
    'harold.hale': { fetchedAt: now - 1000 },
    [UID.toUpperCase()]: { fetchedAt: now - 1000 },
    '11111111-2222-4333-8444-555555555555': { fetchedAt: now - ttl - 1 },
  }, now, ttl);
  assert.deepEqual(Object.keys(out), [UID]);
  assert.deepEqual(A.prunedAvatarCache(null, now, ttl), {});
  assert.deepEqual(A.prunedAvatarCache([1, 2], now, ttl), {});
});

test('initials colours are blue / gold, never a per-name hue', () => {
  assert.equal(A.INITIALS_BG, '#1e3a8a');
  assert.match(A.INITIALS_FG, /^#f5c451$/i);
  assert.match(A.INITIALS_GRADIENT, /#1e3a8a/);
  const hook = code('hooks/useAvatar.jsx');
  assert.ok(!/noRedHue|hsl\(/.test(hook), 'PlayerAvatar no longer hashes the name into a hue');
  assert.ok(hook.includes('INITIALS_GRADIENT') && hook.includes('INITIALS_FG'));
});

test('static: lookups are keyed by avatarRef, never by a name; no auth header', () => {
  const svc = code('utils/avatarService.js');
  assert.ok(svc.includes('/avatars/display/'), 'canonical token kept');
  assert.ok(svc.includes("'poker-avatar-cache-v2'"), 'canonical cache key kept');
  assert.ok(!/Authorization|authHeaders/.test(svc), 'no Authorization header on the public lookup');
  assert.ok(/avatarLookupKey\(avatarRef\)/.test(svc), 'preload refuses non-uuid keys');
  assert.ok(/CACHE_TTL = 60 \* 60 \* 1000/.test(svc), 'one-hour cache');

  const seat = code('components/scene/AppSeatAvatar.jsx');
  assert.ok(seat.includes('useAvatar(photo ? null : avatarRef)'));
  assert.ok(!seat.includes('useAvatar(photo ? null : name)'));

  const table = code('components/scene/PokerTable2D.jsx');
  assert.ok(table.includes('serverSeat?.avatarRef'));
  assert.ok(table.includes('avatarRef={seatAvatarRef}'));
  assert.ok(!/PlayerAvatar playerId=\{name\}/.test(table));

  const hud = code('components/game/GameHUD.jsx');
  assert.ok(hud.includes('avatarRef={myPlayer.avatarRef || null}'));

  const lobby = code('components/ui/Lobby.jsx');
  assert.ok(!/PlayerAvatar playerId=/.test(lobby), 'no lobby lookup by a name (leaderboard rows, profile tab)');
  assert.ok(lobby.includes('avatarRef={entry.avatarRef}'));
  assert.ok(lobby.includes('avatarRef={ownAvatarRef}'));
});

// ── PIC-3: the upload ───────────────────────────────────────────────────────
test('uploadBody: the image only, never a user id', () => {
  assert.deepEqual(U.uploadBody('data:image/jpeg;base64,AAAA'), { imageData: 'data:image/jpeg;base64,AAAA' });
  assert.deepEqual(Object.keys(U.uploadBody('x')), ['imageData']);
});

test('uploadResultText: 200 pending / approved; 401 own sentence; 400 / 413 / 429 the API message', () => {
  assert.deepEqual(U.uploadResultText(200, { success: true, approved: false }), { ok: true, status: 'pending', text: U.PHOTO_TEXT.pending });
  assert.equal(U.uploadResultText(200, { success: true, status: 'approved' }).status, 'approved');
  assert.equal(U.uploadResultText(401, { success: false, message: 'invalid token' }).text, U.PHOTO_TEXT.expired);
  assert.equal(U.uploadResultText(429, { success: false, cooldown: true, message: 'You can change your avatar again in about 3h 2m.' }).text,
    'You can change your avatar again in about 3h 2m.');
  assert.equal(U.uploadResultText(400, { success: false, message: 'That photo is too large. Please pick a smaller photo.', code: 'image_too_large' }).text,
    'That photo is too large. Please pick a smaller photo.');
  assert.equal(U.uploadResultText(413, null).text, U.PHOTO_TEXT.tooLarge);
  assert.equal(U.uploadResultText(500, null).text, U.PHOTO_TEXT.failed);
  assert.equal(U.uploadResultText(200, { success: false }).ok, false);
});

test('photo preparation: square crop <= 512 px, JPEG stepped down to <= 400 KB, no HEIC', () => {
  assert.deepEqual(U.squareCrop(4000, 3000), { sx: 500, sy: 0, side: 3000, out: 512 });
  assert.deepEqual(U.squareCrop(200, 300), { sx: 0, sy: 50, side: 200, out: 200 });
  assert.equal(U.squareCrop(0, 0).side, 0);
  // 4 base64 chars = 3 bytes
  assert.equal(U.dataUrlRawBytes('data:image/jpeg;base64,AAAA'), 3);
  assert.equal(U.dataUrlRawBytes('data:image/jpeg;base64,AA=='), 1);
  assert.equal(U.dataUrlRawBytes('nope'), 0);
  const tried = [];
  const big = 'data:image/jpeg;base64,' + 'A'.repeat(700 * 1024);
  const small = 'data:image/jpeg;base64,' + 'A'.repeat(300 * 1024);
  const r = U.encodeUnderTarget((q) => { tried.push(q); return q > 0.6 ? big : small; });
  assert.deepEqual(tried, [0.85, 0.75, 0.65, 0.55]);
  assert.equal(r.quality, 0.55);
  assert.ok(r.bytes <= U.PHOTO_TARGET_BYTES);
  const never = U.encodeUnderTarget(() => big);
  assert.equal(never.quality, 0.55, 'stops at the 0.5 floor (0.55 is the last step above it)');
  assert.equal(U.photoFileProblem({ type: 'image/heic', size: 10 }), U.PHOTO_TEXT.badType);
  assert.equal(U.photoFileProblem({ type: 'image/jpeg', size: 9 * 1024 * 1024 }), U.PHOTO_TEXT.tooLargeSource);
  assert.equal(U.photoFileProblem({ type: 'image/png', size: 1000 }), null);
  assert.ok(!/heic/i.test(U.PHOTO_ACCEPT));
});

test('static: AvatarCustomizer sends getHttpBearer() and { imageData } only, no alert()', () => {
  const src = code('components/ui/AvatarCustomizer.jsx');
  assert.ok(!src.includes('getAuthToken'), 'never the raw stored token');
  assert.ok(src.includes('const token = getHttpBearer();'));
  assert.ok(src.includes('JSON.stringify(uploadBody(dataUrl))'));
  assert.ok(!/userId, imageData/.test(src), 'no user id in the body');
  assert.ok(!/\balert\(/.test(src), 'errors are shown inside the picker');
  assert.ok(src.includes('accept={PHOTO_ACCEPT}'));
});
