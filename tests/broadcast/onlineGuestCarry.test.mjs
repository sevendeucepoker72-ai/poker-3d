// 2026-11-26 (players / profiles build) - ON-12 (DEC-22), the .online client:
// the guest carry-over offer says whose guest progress it is and has "This is
// not mine" (neither binds nor forgets the key; this account is not asked
// again); a Sign Out no longer forgets the key (owner: "keep the key until
// explicitly declined"); `carry_over_closed` (after March 31, 2027) forgets it.
// Review fixes: "This is not mine" also removes THIS account's own earlier
// "Not now" binding (else the key was stranded); a guest name that fails the
// display-name rule (e.g. phone-like) is never shown.
// node:test, no dependency; loads the REAL pure module + tokenStorage + static guards.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';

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
  // The LIVE server sends the guest row's raw stored name: anything that fails
  // the display-name rule is never shown to whoever signs in next.
  for (const bad of ['3035551234', 'Ace1234567', '303-555-1234', 'x'.repeat(60), 'Player', 'player', '美琪', '<b>x</b>', 'a', '__', 'John@x.com']) {
    assert.equal(G.guestShownName({ success: true, displayName: bad }), null, `not shown: ${bad}`);
  }
  assert.equal(G.guestOwnerLine({ displayName: G.guestShownName({ displayName: '3035551234' }) }), 'Guest progress from a guest account');
  assert.equal(G.guestShownName({ displayName: "Big_Al O'Neil" }), "Big_Al O'Neil");
  assert.equal(G.guestShownName({ displayName: 'Ace123456' }), 'Ace123456', '6 digits is fine');
  assert.equal(G.guestOwnerLine({ displayName: 'Stacy L.' }), 'Guest progress from Stacy L.');
  assert.equal(G.guestOwnerLine({ displayName: null }), 'Guest progress from a guest account');
  assert.equal(G.guestOwnerLine(null), 'Guest progress from a guest account');
  assert.equal(G.GUEST_CARRY_CLOSED_TEXT, 'Guest progress could be brought over until March 31, 2027.');
});

// tokenStorage.js is loaded for real: it imports './tabSession' without an
// extension (Vite style), so resolve such relative specifiers to `.js` here.
registerHooks({
  resolve(specifier, context, next) {
    try {
      return next(specifier, context);
    } catch (err) {
      if (/^\.\.?\//.test(specifier) && !/\.[cm]?jsx?$/.test(specifier)) return next(`${specifier}.js`, context);
      throw err;
    }
  },
});
const memStore = () => {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { m.set(k, String(v)); },
    removeItem: (k) => { m.delete(k); },
  };
};
globalThis.window = { localStorage: memStore(), sessionStorage: memStore() };
const TS = await import(new URL('services/tokenStorage.js', SRC_DIR).href);
const b64url = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
// The retired guest flow's legacy token shape (HS256, integer userId, GuestNNNN).
const guestToken = (n) => `${b64url({ alg: 'HS256', typ: 'JWT' })}.${b64url({ userId: n, username: `Guest${n}` })}.sig-${'x'.repeat(24)}-${n}`;

test('"This is not mine" after this account\'s own "Not now": the key is unbound again for its real owner', () => {
  const quiet = console.warn;
  console.warn = () => {};
  try {
    const T = guestToken(5665);
    assert.equal(TS.isGuestLegacyToken(T), true);
    assert.equal(TS.stashGuestCredential(T), true);
    assert.equal(TS.getStashedGuestDeferredBy(), null);
    // account A (local id 101) taps "Not now": bound to A, offered to nobody else
    assert.equal(TS.deferGuestCredentialFor(101, T), true);
    assert.equal(TS.getStashedGuestDeferredBy(), '101');
    // nobody else can unbind it, and never for another token
    assert.equal(TS.releaseGuestCredentialFrom(202, T), false);
    assert.equal(TS.releaseGuestCredentialFrom(101, guestToken(7777)), false);
    assert.equal(TS.releaseGuestCredentialFrom(101, null), false);
    assert.equal(TS.getStashedGuestDeferredBy(), '101');
    // A later says "This is not mine": unbound (not forgotten), A never asked again
    assert.equal(TS.releaseGuestCredentialFrom(101, T), true);
    assert.equal(TS.recordGuestNotMine(101, T), true);
    assert.equal(TS.getStashedGuestDeferredBy(), null, 'no longer bound to A');
    assert.equal(TS.getStashedGuestCredential(), T, 'the key is kept');
    assert.equal(TS.isGuestNotMineFor(101, T), true, 'A is not asked again');
    // B (the guest's real owner) now passes both offer gates of maybeOfferGuestCarryOver
    const deferredBy = TS.getStashedGuestDeferredBy();
    assert.ok(!(deferredBy && deferredBy !== '202'), 'not bound to another account');
    assert.equal(TS.isGuestNotMineFor(202, T), false, 'B is offered the key');
    // releasing again is a no-op; a Sign Out never forgets the key
    assert.equal(TS.releaseGuestCredentialFrom(101, T), false);
    assert.equal(TS.clearStashedGuestCredentialOnSignOut(101), false);
    assert.equal(TS.clearStashedGuestCredentialOnSignOut(202), false);
    assert.equal(TS.getStashedGuestCredential(), T);
    // the record stays in the store it lived in (keep signed in: localStorage)
    const rec = JSON.parse(globalThis.window.localStorage.getItem('poker_guest_claim'));
    assert.deepEqual(Object.keys(rec).sort(), ['savedAt', 'token']);
  } finally {
    console.warn = quiet;
    TS.clearStashedGuestCredential();
  }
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
  // ...but removes THIS account's own "Not now" binding first (review fix)
  const rel = notMine.indexOf('releaseGuestCredentialFrom(userId, token)');
  assert.ok(rel >= 0, 'unbinds a key this account had bound');
  assert.ok(rel < notMine.indexOf('recordGuestNotMine(userId, token)'));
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
