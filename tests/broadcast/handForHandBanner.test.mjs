// 2026-12-08 (owner's pick, verbatim: "Show 'hand-for-hand on' the first time
// only. Later on/off flips update the table banner without a pop-up message.")
// - poker-server now pops the hand-for-hand announcement up only the FIRST time
// per tournament (and once more at the real end, the bubble bursting); every
// later on / off flip changes only the table's clock fields (gameState
// tournamentClock.handForHand / handForHandRound / handForHandText, sent ONLY
// while it is on). This is the table banner those flips update: the
// "hand-for-hand" word in the level strip (classic skin and APP Precision) and,
// between hands, the waiting line (no Deal now: the server holds the table).
// node:test, no dependency; loads the REAL pure modules (+ static guards on the
// JSX, the CSS and the canonical-features manifest).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const SRC_DIR = new URL('../../src/', import.meta.url);
const C = await import(new URL('utils/tournamentClock.js', SRC_DIR).href);
const A = await import(new URL('utils/serverAnnouncement.js', SRC_DIR).href);
const readSrc = (rel) => fs.readFileSync(new URL(rel, SRC_DIR), 'utf8');
const CANON = fs.readFileSync(new URL('../../canonical-features.txt', import.meta.url), 'utf8');

const SERVER_TEXT = 'Hand-for-hand: waiting for the other tables to finish their hand';
/** A running qualifier's clock frame (level 7, 400/800), as poker-server builds it. */
const rawClock = (over = {}) => ({
  level: 7, levels: 26, sb: 400, bb: 800, ante: 100, next: { sb: 500, bb: 1000, ante: 100 },
  levelRemainingMs: 300_000, levelDurationMs: 720_000, serverNow: 1_000_000, paused: false,
  playersLeft: 11, entries: 45, avgStack: 204_545, paidPlaces: 10, ...over,
});
const ON = { handForHand: true, handForHandRound: 3, handForHandText: SERVER_TEXT };

test('normalize: the hand-for-hand fields while on; absent = off (no latch); junk read safely', () => {
  const on = C.normalizeTournamentClock(rawClock(ON));
  assert.equal(on.handForHand, true);
  assert.equal(on.handForHandRound, 3);
  assert.equal(on.handForHandText, SERVER_TEXT);
  // Gathering (round null): still on.
  const gathering = C.normalizeTournamentClock(rawClock({ ...ON, handForHandRound: null }));
  assert.equal(gathering.handForHand, true);
  assert.equal(gathering.handForHandRound, null);
  // Off = the keys are absent (poker-server handForHandClockFields returns {}).
  const off = C.normalizeTournamentClock(rawClock());
  assert.equal(off.handForHand, false);
  assert.equal(off.handForHandRound, null);
  assert.equal(off.handForHandText, null);
  // Only a real true counts; the round / text are read only while on.
  for (const v of ['true', 1, 'yes', null, undefined, false]) {
    const c = C.normalizeTournamentClock(rawClock({ handForHand: v, handForHandRound: 2, handForHandText: 'x' }));
    assert.deepEqual([c.handForHand, c.handForHandRound, c.handForHandText], [false, null, null], String(v));
  }
  // Text: trimmed, cut to 200, junk / blank = null (the default line is used).
  assert.equal(C.normalizeTournamentClock(rawClock({ ...ON, handForHandText: `  ${SERVER_TEXT}  ` })).handForHandText, SERVER_TEXT);
  assert.equal(C.normalizeTournamentClock(rawClock({ ...ON, handForHandText: 'x'.repeat(500) })).handForHandText.length, 200);
  for (const t of ['', '   ', 7, {}, null]) assert.equal(C.normalizeTournamentClock(rawClock({ ...ON, handForHandText: t })).handForHandText, null, String(t));
});

test('the waiting line: the server text, else the default; null when off / no clock', () => {
  assert.equal(C.HAND_FOR_HAND_WAITING_TEXT, SERVER_TEXT, 'the same words as poker-server QUALIFIER_HAND_FOR_HAND_TEXT');
  assert.equal(C.handForHandWaitingText(C.normalizeTournamentClock(rawClock(ON))), SERVER_TEXT);
  assert.equal(C.handForHandWaitingText(C.normalizeTournamentClock(rawClock({ handForHand: true }))), SERVER_TEXT);
  assert.equal(C.handForHandWaitingText(C.normalizeTournamentClock(rawClock({ handForHand: true, handForHandText: 'Hand-for-hand: round 4' }))), 'Hand-for-hand: round 4');
  assert.equal(C.handForHandWaitingText(C.normalizeTournamentClock(rawClock())), null);
  for (const c of [null, undefined, 'x', {}, { handForHand: 'true' }]) assert.equal(C.handForHandWaitingText(c), null);
});

test('the level strip: "hand-for-hand" while on (after the countdown / the hold word); never while off', () => {
  const on = C.clockStripParts(C.normalizeTournamentClock(rawClock(ON)), 300_000);
  assert.equal(on.tail, 'in 5:00 · hand-for-hand');
  assert.equal(C.clockStripText(C.normalizeTournamentClock(rawClock(ON)), 300_000), 'Level 7/26 · 400/800 · ante 100 · next 500/1,000 in 5:00 · hand-for-hand');
  const off = C.clockStripParts(C.normalizeTournamentClock(rawClock()), 300_000);
  assert.equal(off.tail, 'in 5:00');
  assert.equal(/hand-for-hand/.test(C.clockStripText(C.normalizeTournamentClock(rawClock()), 300_000)), false);
  // A break while it is on: both words.
  const brk = C.normalizeTournamentClock(rawClock({ ...ON, paused: true, pauseReason: 'break', resumesAt: 2_000_000 }));
  assert.equal(C.clockStripParts(brk, 300_000).tail, 'in 5:00 · on break · hand-for-hand');
  // The final level (no countdown words): the joiner still separates it.
  const top = C.clockStripParts(C.normalizeTournamentClock(rawClock({ ...ON, level: 26 })), 300_000);
  assert.equal(top.tail, 'hand-for-hand');
  assert.equal(top.joiner, ' · ');
});

test('on / off / on flips: each frame decides the banner (the delta merge replaces the whole clock); hand-for-hand is never a "held" table', () => {
  const frames = [rawClock(ON), rawClock(), rawClock({ ...ON, handForHandRound: null }), rawClock()];
  const seen = frames.map((tc) => {
    const view = C.tableTournamentClock({ isTournament: true, tournamentClock: tc });
    return [C.handForHandWaitingText(view.clock) !== null, view.held, view.show];
  });
  assert.deepEqual(seen, [[true, false, true], [false, false, true], [true, false, true], [false, false, true]]);
  // A resume event keeps the hand-for-hand fields (resumedClock spreads the clock).
  const paused = C.normalizeTournamentClock({ ...rawClock(ON), paused: true, pauseReason: 'director', receivedAt: 10 });
  assert.equal(C.resumedClock(paused, 20).handForHand, true);
});

test('the pop-up: poker-server decides (first time only); the client shows every announcement it gets, no kind filter', () => {
  assert.deepEqual(A.serverAnnouncementNotification({ kind: 'hand_for_hand', on: true, message: 'Hand-for-hand is on.', tournamentId: 't', at: 1 }),
    { type: 'system', title: 'Announcement', message: 'Hand-for-hand is on.' });
  const app = readSrc('App.jsx');
  assert.equal(/\.kind\s*===\s*'hand_for_hand'/.test(app), false, 'never a client-side hand-for-hand filter');
});

test('wiring: GameHUD waiting line + no Deal now while on; APP Precision extras word; gold, no red', () => {
  const hud = readSrc('components/game/GameHUD.jsx');
  assert.match(hud, /const handForHandWaiting = isTournamentState === true \? handForHandWaitingText\(tournamentClock\) : null;/);
  assert.ok(hud.includes("handForHandWaiting ? 'hud-hfh-waiting' : ''"));
  assert.ok(hud.includes("{handForHandWaiting || (shortTableHeld ? SHORT_TABLE_WAITING_TEXT : (phase === 'HandComplete' ? 'Starting next hand…' : 'Waiting for players…'))}"));
  assert.ok(hud.includes('{!tournamentHeld && !shortTableHeld && !handForHandWaiting && ('));
  // The held banner (prestart / break / director pause) still wins over it.
  assert.ok(hud.indexOf('{tournamentHeld ? (') < hud.indexOf('{handForHandWaiting || ('));
  const top = readSrc('components/game/AppPrecisionTop.jsx');
  assert.ok(top.includes("if (clock.handForHand === true) out.push({ k: 'hfh', t: HAND_FOR_HAND_TAG, cls: 'app-info__hfh' });"));
  const css = readSrc('components/scene/AppPrecision.css');
  assert.match(css, /\.app-info__hfh \{ color: #ffd24a; font-weight: 700; \}/);
  for (const src of [readSrc('utils/tournamentClock.js'), top]) {
    assert.equal(/#(?:f00|ff0000|e53935|d32f2f|c62828|ff4d4f|ef4444|dc2626)\b/i.test(src), false, 'no red');
  }
});

test('canonical-features: the hand-for-hand banner tokens are locked', () => {
  const lines = CANON.split(/\r?\n/);
  for (const t of ['hud-hfh-waiting', 'app-info__hfh', SERVER_TEXT]) assert.ok(lines.includes(t), t);
});
