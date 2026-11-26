// 2026-11-26 (players / profiles build) - ON-9, the .online client: the name
// rule is mirrored with the phone-like and reserved refusals (a phone-like
// name was accepted and then shown as "Player"), the save stops waiting after
// 10 s, and the server's refusal is said (its `code` / `retryAfterSec` when the
// new server sends them; the live server's `error` text otherwise).
// node:test, no dependency; loads the REAL pure module + static guards on JSX.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const SRC_DIR = new URL('../../src/', import.meta.url);
const N = await import(new URL('utils/displayNameRules.js', SRC_DIR).href);
const readSrc = (rel) => fs.readFileSync(new URL(rel, SRC_DIR), 'utf8');

function fakeSocket() {
  const handlers = new Map();
  const emitted = [];
  return {
    emitted,
    on(ev, fn) { if (!handlers.has(ev)) handlers.set(ev, new Set()); handlers.get(ev).add(fn); },
    off(ev, fn) { handlers.get(ev)?.delete(fn); },
    emit(ev, payload) { emitted.push([ev, payload]); },
    fire(ev, data) { for (const fn of [...(handlers.get(ev) || [])]) fn(data); },
    count(ev) { return handlers.get(ev)?.size || 0; },
  };
}

test('displayNameProblem: the C8.2 codes, in the server order', () => {
  assert.equal(N.displayNameProblem('Ace'), null);
  assert.equal(N.displayNameProblem("O'Neil J."), null);
  assert.equal(N.displayNameProblem('Ace 123456'), null, '6 digits is fine');
  assert.equal(N.displayNameProblem('A')?.code, 'name_length');
  assert.equal(N.displayNameProblem('x'.repeat(21))?.code, 'name_length');
  assert.equal(N.displayNameProblem('Jöhn')?.code, 'name_chars');
  assert.equal(N.displayNameProblem('...')?.code, 'name_no_alnum');
  assert.equal(N.displayNameProblem('Ace1234567')?.code, 'name_phone_like');
  assert.equal(N.displayNameProblem('Ace 1234567')?.code, 'name_phone_like');
  assert.equal(N.displayNameProblem('player')?.code, 'name_reserved');
  assert.equal(N.displayNameProblem(' PLAYER ')?.code, 'name_reserved');
  assert.equal(N.displayNameProblem(null)?.code, 'name_length');
});

test('renameRefusalText: server error first, else the code sentence; rate limit says when', () => {
  assert.equal(N.renameRefusalText({ success: false, error: 'Name already taken' }), 'Name already taken');
  assert.equal(N.renameRefusalText({ success: false, code: 'name_phone_like' }), N.NAME_RULE_TEXT.name_phone_like);
  assert.equal(N.renameRefusalText({ success: false }), 'Failed to update name.');
  assert.equal(N.renameRefusalText(null, 'Failed to set name'), 'Failed to set name');
  assert.equal(
    N.renameRefusalText({ success: false, code: 'rename_rate_limited', error: 'Too many name changes', retryAfterSec: 3 * 3600 }),
    'Too many name changes. You can change it again in about 3 hours.',
  );
  assert.equal(N.formatRetryAfter(30), 'about a minute');
  assert.equal(N.formatRetryAfter(25 * 60), 'about 25 minutes');
  assert.equal(N.formatRetryAfter(3600), 'about an hour');
});

test('requestDisplayName: success, refusal, and a timeout that removes its listener', async () => {
  const s1 = fakeSocket();
  const p1 = N.requestDisplayName(s1, '  Ace  ', { timeoutMs: 1000 });
  assert.deepEqual(s1.emitted, [['setDisplayName', { name: 'Ace' }]]);
  s1.fire('setDisplayNameResult', { success: true, displayName: 'Ace' });
  assert.deepEqual(await p1, { success: true, displayName: 'Ace' });
  assert.equal(s1.count('setDisplayNameResult'), 0);

  const s2 = fakeSocket();
  const p2 = N.requestDisplayName(s2, 'Ace', { timeoutMs: 1000 });
  s2.fire('setDisplayNameResult', { success: false, error: 'Name already taken', code: 'name_taken' });
  assert.deepEqual(await p2, { success: false, code: 'name_taken', text: 'Name already taken' });

  const s3 = fakeSocket();
  const p3 = N.requestDisplayName(s3, 'Ace', { timeoutMs: 20 });
  const r3 = await p3;
  assert.equal(r3.success, false);
  assert.equal(r3.text, N.RENAME_TIMEOUT_TEXT);
  assert.equal(s3.count('setDisplayNameResult'), 0, 'listener removed on timeout');
  s3.fire('setDisplayNameResult', { success: true }); // late answer: ignored, no throw

  assert.equal((await N.requestDisplayName(null, 'Ace')).success, false);
});

test('static: both rename screens use the shared rule and the timed request', () => {
  const app = readSrc('App.jsx');
  const profile = readSrc('components/ui/PlayerProfile.jsx');
  for (const [name, src] of [['App.jsx', app], ['PlayerProfile.jsx', profile]]) {
    assert.ok(!src.includes("socket.once('setDisplayNameResult'"), `${name}: no untimed once() listener`);
    assert.ok(src.includes('requestDisplayName(socket'), `${name}: timed request`);
    assert.ok(src.includes('displayNameProblem('), `${name}: shared client rule`);
  }
});
