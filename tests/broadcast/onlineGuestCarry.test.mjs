// 2026-11-26 (players / profiles build) - ON-12 (DEC-22), the .online client:
// the guest carry-over offer says whose guest progress it is and has "This is
// not mine" (neither binds nor forgets the key; this account is not asked
// again); a Sign Out no longer forgets the key (owner: "keep the key until
// explicitly declined"); `carry_over_closed` (after March 31, 2027) forgets it.
// node:test, no dependency; loads the REAL pure module + static guards.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const SRC_DIR = new URL('../../src/', import.meta.url);
const G = await import(new URL('utils/guestCarryText.js', SRC_DIR).href);
const readSrc = (rel) => fs.readFileSync(new URL(rel, SRC_DIR), 'utf8');
const fnBody = (src, sig) => {
  const i = src.indexOf(sig);
  assert.ok(i >= 0, `missing ${sig}`);
  let depth = 0;
  for (let j = src.indexOf('{', i); j < src.length; j++) {
    if (src[j] === '{') depth++;
    else if (src[j] === '}' && --depth === 0) return src.slice(i, j + 1);
  }
  return '';
};

test('whose guest it is: the peek displayName, else "a guest account"', () => {
  assert.equal(G.guestShownName({ success: true, displayName: 'Stacy L.' }), 'Stacy L.');
  assert.equal(G.guestShownName({ success: true, displayName: '  Guest5665 ' }), 'Guest5665');
  assert.equal(G.guestShownName({ success: true }), null, 'an older server sends none');
  assert.equal(G.guestShownName({ displayName: 42 }), null);
  assert.equal(G.guestShownName({ displayName: 'x'.repeat(60) }).length, 40);
  assert.equal(G.guestOwnerLine({ displayName: 'Stacy L.' }), 'Guest progress from Stacy L.');
  assert.equal(G.guestOwnerLine({ displayName: null }), 'Guest progress from a guest account');
  assert.equal(G.guestOwnerLine(null), 'Guest progress from a guest account');
  assert.equal(G.GUEST_CARRY_CLOSED_TEXT, 'Guest progress could be brought over until March 31, 2027.');
});

test('static: a Sign Out never forgets the guest key', () => {
  const ts = readSrc('services/tokenStorage.js');
  const body = fnBody(ts, 'export function clearStashedGuestCredentialOnSignOut(');
  assert.ok(!body.includes('clearStashedGuestCredential()'), 'no forget on sign-out');
  assert.ok(/return false;\s*\}$/.test(body.trim()));
  // "This is not mine" stores the account + a token TAIL, never the token
  const rec = fnBody(ts, 'export function recordGuestNotMine(');
  assert.ok(rec.includes('guestTokenTail(token)'));
  assert.ok(!/JSON\.stringify\(\{[^}]*token\b(?!Tail)/.test(rec));
});

test('static: "This is not mine" neither binds nor forgets; carry_over_closed is definitive', () => {
  const svc = readSrc('services/guestCarryOver.js');
  const notMine = fnBody(svc, 'export function notMineGuestCarryOver(');
  assert.ok(notMine.includes('recordGuestNotMine('));
  assert.ok(!notMine.includes('clearStashedGuestCredential'), 'never forgets the key');
  assert.ok(!notMine.includes('deferGuestCredentialFor'), 'never binds the key');
  assert.ok(svc.includes('if (isGuestNotMineFor(st.userId, guestToken)) return;'));
  const forget = svc.slice(svc.indexOf('const FORGET_TOKEN'), svc.indexOf(']);', svc.indexOf('const FORGET_TOKEN')));
  assert.ok(forget.includes("'carry_over_closed'"));
  assert.ok(svc.includes('displayName: guestShownName(r)'));
  const prompt = readSrc('components/ui/GuestCarryOverPrompt.jsx');
  assert.ok(prompt.includes('className="guest-carry-not-mine"'));
  assert.ok(prompt.includes('onClick={notMineGuestCarryOver}'));
  assert.ok(prompt.includes('guestOwnerLine(offer)'));
  // the locked lines stay
  for (const t of ['guest-carry-later', 'guest-carry-decline-confirm', 'Yes, leave it behind']) assert.ok(prompt.includes(t), t);
});
