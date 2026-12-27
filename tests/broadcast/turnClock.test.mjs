// 2026-12-27 (owner: "The turn timer needs to be changed to 20 seconds instead
// of 30") - the app follows the server's turn length everywhere: the countdown
// and its first number, the keyboard-hint fade, and the rules page's line
// (only with the list item's turnSeconds). An older server sends 30 s / no
// turnSeconds and nothing changes.
// node:test, no dependency; loads the REAL pure modules (+ static guards on JSX).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const SRC_DIR = new URL('../../src/', import.meta.url);
const T = await import(new URL('utils/turnClock.js', SRC_DIR).href);
const L = await import(new URL('utils/qualifierList.js', SRC_DIR).href);
const R = await import(new URL('content/qualifierRules.js', SRC_DIR).href);
const readSrc = (rel) => fs.readFileSync(new URL(rel, SRC_DIR), 'utf8');
const HUD = readSrc('components/game/GameHUD.jsx');

test('the whole turn: 20 s, 30 s, 3 s; a server that says nothing plays 30', () => {
  assert.equal(T.fullTurnSeconds(20000), 20);
  assert.equal(T.fullTurnSeconds(30000), 30);
  assert.equal(T.fullTurnSeconds(3000), 3);
  for (const bad of [undefined, null, 0, -5, NaN, Infinity, '20000']) assert.equal(T.fullTurnSeconds(bad), 30, String(bad));
});

test('seconds left: from the start of the turn, never above its length, never below 0', () => {
  const left = (now, over = {}) => T.turnSecondsLeft({ startedAt: 1000000, timeoutMs: 20000, now, ...over });
  assert.equal(left(1000000), 20);
  assert.equal(left(1000001), 20);
  assert.equal(left(1001000), 19);
  assert.equal(left(1019500), 1);
  assert.equal(left(1020000), 0);
  assert.equal(left(1090000), 0);
  assert.equal(left(990000), 20, 'a clock that runs behind never shows 30 on a 20 s turn');
  assert.equal(left(1090000, { startedAt: 0 }), 20, 'no start time yet: the whole turn');
  assert.equal(left(1005000, { timeoutMs: undefined }), 25, 'no length: 30');
});

test('the keyboard hints fade at 80% of the turn and are gone at its end', () => {
  assert.deepEqual(T.hintFadeTimes(20000), { fadeAt: 16000, goneAt: 20000 });
  assert.deepEqual(T.hintFadeTimes(30000), { fadeAt: 24000, goneAt: 30000 }, 'a 30 s table: as before');
  assert.deepEqual(T.hintFadeTimes(undefined), { fadeAt: 24000, goneAt: 30000 });
});

test('GameHUD has no second length of its own: every number comes from the server clock', () => {
  assert.doesNotMatch(HUD, /setTimeout\([^;]*\b(?:24|30)000\)/);
  assert.doesNotMatch(HUD, /setTimeLeft\(|useState\(30\)/);
  assert.match(HUD, /const serverTurnTimeout\s+= gameState\?\.turnTimeout \|\| TURN_FALLBACK_MS;/);
  assert.match(HUD, /hintFadeTimes\(clockTimeout\)/);
  assert.match(HUD, /const turnSecs = fullTurnSeconds\(clockTimeout\);/);
  // The seat rings read the shared store: start and length are set together.
  assert.match(HUD, /setTurnTiming\(serverTurnStartedAt, serverTurnTimeout\);/);
});

// ── The rules page ──────────────────────────────────────────────────────────
const linesOf = (sections) => sections.flatMap((s) => s.rules || []).map((r) => (typeof r === 'string' ? r : r.text));
const CLOCK_20 = 'You have 20 seconds to act each time. There is no time bank.';
const CLOCK_30 = 'You have 30 seconds to act each time. There is no time bank.';

test('rules: 20 seconds only from a server that says so; else the 30-second line', () => {
  const q = { id: 'q1', kind: 'weekly' };
  const now20 = linesOf(R.qualifierRulesFor({ ...q, turnSeconds: 20 }));
  assert.ok(now20.includes(CLOCK_20));
  assert.ok(!now20.includes(CLOCK_30));
  for (const bad of [undefined, null, 0, -20, 2.5, 'soon', true, 500]) {
    const lines = linesOf(R.qualifierRulesFor({ ...q, turnSeconds: bad }));
    assert.ok(lines.includes(CLOCK_30), String(bad));
    assert.ok(!lines.some((t) => /undefined|NaN|\{turnSeconds\}/.test(t)), String(bad));
  }
  assert.ok(linesOf(R.qualifierRulesFor(null)).includes(CLOCK_30), 'the page without a qualifier');
});

test('rules: one turn that runs out sits a player out (the "first 20 hands away" line was wrong)', () => {
  const lines = linesOf(R.qualifierRulesFor({ id: 'q1', kind: 'weekly', turnSeconds: 20 }));
  assert.ok(lines.includes("If your time runs out once, you are sat out. From your next turn on you get only 3 seconds each time, until you tap I'm back or sign back in."));
  for (const t of lines) {
    assert.doesNotMatch(t, /20 hands/);
    assert.match(t, /^[\x20-\x7e\u2122]*$/, t);
  }
  assert.equal(R.QUALIFIER_RULES_UPDATED, '2026-12-27');
});

test('the list item carries turnSeconds; absent or broken = null', () => {
  const item = (over) => L.normalizeQualifierItem({ qualifierId: 'q1', name: 'Weekly', status: 'registering', ...over });
  assert.equal(item({ turnSeconds: 20 }).turnSeconds, 20);
  assert.equal(item({}).turnSeconds, null);
  assert.equal(item({ turnSeconds: -1 }).turnSeconds, null);
});
