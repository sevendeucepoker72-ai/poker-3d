// 2026-12-27 (owner: "the end of hand thing is sometimes way too fast and
// people can't see what happened") - what the table shows after a tournament
// hand ends: the board street by street after an all-in, then the winner, the
// busted player in his chair and the bust / finish notices only once the hand
// has been on screen. poker-server's handEndMs / runoutFrom / runoutStepMs are
// optional: without them everything is exactly as before.
// node:test, no dependency; the REAL pure module + static guards on the JSX.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { isRedHue } from '../../src/utils/noRedHue.js';

const SRC_DIR = new URL('../../src/', import.meta.url);
const H = await import(new URL('utils/handEndReveal.js', SRC_DIR).href);
const FIN = await import(new URL('utils/tournamentFinish.js', SRC_DIR).href);
const readSrc = (rel) => fs.readFileSync(new URL(rel, SRC_DIR), 'utf8');
const CANON = fs.readFileSync(new URL('../../canonical-features.txt', import.meta.url), 'utf8');

// ── A small table ───────────────────────────────────────────────────────────
const card = (rank, suit) => ({ rank, suit });
const BOARD = [card(7, 1), card(14, 1), card(10, 3), card(4, 3), card(11, 1)];
const NAMES = ['Casey R.', 'Morgan T.', 'Jordan P.', 'Riley K.'];
const seat = (i, over = {}) => ({
  state: 'occupied', playerName: NAMES[i], publicId: `p-${i}`, chipCount: 10000, currentBet: 0,
  folded: false, eliminated: false, hasCards: true, ...over,
});
const live = (over = {}) => ({
  tableId: 't1', handNumber: 12, phase: 'PreFlop', isTournament: true, tournamentId: 'ev1',
  handEndMs: 0, runoutFrom: null, runoutStepMs: 0, communityCards: [], pot: 6000, handResult: null,
  yourSeat: 0, isSpectator: false, yourCards: [card(14, 3), card(11, 2)], activeSeatIndex: 0,
  tournamentClock: { playersLeft: 14, avgStack: 20000, level: 6 }, tableHold: null,
  seats: [seat(0), seat(1), seat(2, { folded: true }), seat(3)], ...over,
});
// Casey is all-in for 9,000 and loses to Riley: main pot 18,300.
const done = (over = {}) => ({
  ...live(), phase: 'HandComplete', activeSeatIndex: -1, pot: 0, communityCards: BOARD,
  handEndMs: 10200, runoutFrom: 0, runoutStepMs: 1200,
  handResult: {
    winners: [{ seatIndex: 3, playerName: NAMES[3], chipsWon: 18300, handName: 'Flush' }],
    potBreakdown: [{ name: 'Main Pot', amount: 18300, winners: [{ seatIndex: 3, amount: 18300 }] }],
    showdownHands: [
      { seatIndex: 0, playerName: NAMES[0], holeCards: [card(14, 3), card(11, 2)] },
      { seatIndex: 3, playerName: NAMES[3], holeCards: [card(13, 1), card(12, 1)] },
    ],
  },
  tournamentClock: { playersLeft: 13, avgStack: 21500, level: 6 },
  seats: [
    seat(0, { chipCount: 0, holeCards: [card(14, 3), card(11, 2)] }), seat(1), seat(2, { folded: true }),
    seat(3, { chipCount: 27300, holeCards: [card(13, 1), card(12, 1)] }),
  ],
  ...over,
});

/** The controller on a clock the test turns by hand. */
function rig({ hidden = false, reduced = false } = {}) {
  const env = { t: 1000, hidden, reduced, timers: new Map(), id: 0, published: [], ran: [] };
  const c = H.createHandEndController({
    now: () => env.t,
    setTimer: (fn, ms) => { const id = ++env.id; env.timers.set(id, { at: env.t + ms, fn }); return id; },
    clearTimer: (id) => env.timers.delete(id),
    publish: (s) => env.published.push(s),
    isHidden: () => env.hidden,
    reducedMotion: () => env.reduced,
  });
  env.c = c;
  env.input = { gameState: null, mySeat: -1, isSpectating: false, connected: true, onTable: true };
  env.frame = (over) => { env.input = { ...env.input, ...over }; c.frame(env.input); return c.shown(); };
  env.go = (ms) => {
    const until = env.t + ms;
    for (;;) {
      const next = [...env.timers].filter(([, x]) => x.at <= until).sort((a, b) => a[1].at - b[1].at)[0];
      if (!next) break;
      env.timers.delete(next[0]);
      env.t = Math.max(env.t, next[1].at);
      next[1].fn();
    }
    env.t = until;
    return c.shown();
  };
  env.hold = (when, tag) => c.hold(when, () => env.ran.push(tag));
  return env;
}

// ── The plan and the view ───────────────────────────────────────────────────

test('plan: no timed hand end without the server fields, in a live phase, or at a table that does not time it', () => {
  const old = done(); delete old.handEndMs; delete old.runoutFrom; delete old.runoutStepMs;
  assert.equal(H.handEndPlan(old), null, 'an older server');
  assert.equal(H.handEndPlan(done({ handEndMs: 0, runoutFrom: null, runoutStepMs: 0 })), null, 'a cash table');
  assert.equal(H.handEndPlan(live({ handEndMs: 6000 })), null, 'a hand still being played');
  for (const bad of [null, undefined, 'x', {}, done({ handEndMs: '6000' }), done({ handEndMs: NaN }), done({ handEndMs: -5 })]) {
    assert.equal(H.handEndPlan(bad), null);
  }
});

test('plan: the contract times (street k at k x step, the winner 600 ms after the last card)', () => {
  const p0 = H.handEndPlan(done());
  assert.deepEqual(p0.steps, [{ at: 1200, cards: 3 }, { at: 2400, cards: 4 }, { at: 3600, cards: 5 }]);
  assert.equal(p0.resultAt, 4200);
  assert.equal(p0.totalMs, 10200);
  const p3 = H.handEndPlan(done({ runoutFrom: 3 }));
  assert.deepEqual(p3.steps, [{ at: 1200, cards: 4 }, { at: 2400, cards: 5 }]);
  assert.equal(p3.resultAt, 3000);
  const p4 = H.handEndPlan(done({ runoutFrom: 4 }));
  assert.deepEqual(p4.steps, [{ at: 1200, cards: 5 }]);
  assert.equal(p4.resultAt, 1800);
  // No run-out: the winner at once.
  const none = H.handEndPlan(done({ runoutFrom: null, runoutStepMs: 0, handEndMs: 6000 }));
  assert.deepEqual([none.steps, none.resultAt, none.base], [[], 0, 5]);
  // The short window of a table nobody watches: no street by street.
  assert.deepEqual(H.handEndPlan(done({ handEndMs: 1500 })).steps, []);
  // Everybody folded on the flop: three cards, no run-out.
  assert.equal(H.handEndPlan(done({ handEndMs: 3000, runoutFrom: null, runoutStepMs: 0, communityCards: BOARD.slice(0, 3) })).board, 3);
});

test('view: cards and winner at each moment of a before-the-flop all-in; a jump shows the end at once', () => {
  const p = H.handEndPlan(done());
  const at = (ms, o) => { const v = H.handEndView(p, ms, o); return [v.boardCards, v.resultShown, v.open]; };
  assert.deepEqual(at(0), [0, false, true]);
  assert.deepEqual(at(1199), [0, false, true]);
  assert.deepEqual(at(1200), [3, false, true]);
  assert.deepEqual(at(2400), [4, false, true]);
  assert.deepEqual(at(3600), [5, false, true]);
  assert.deepEqual(at(4199), [5, false, true]);
  assert.deepEqual(at(4200), [5, true, true]);
  assert.deepEqual(at(10199), [5, true, true]);
  assert.deepEqual(at(10200), [5, true, false]);
  assert.deepEqual(at(0, { jump: true }), [5, true, true]);
  // nextAt walks through every change and ends.
  const stops = [];
  for (let t = 0, v = H.handEndView(p, 0); v.nextAt !== null; t = v.nextAt, v = H.handEndView(p, t)) stops.push(v.nextAt);
  assert.deepEqual(stops, [1200, 2400, 3600, 4200, 7200, 10200]);
  // A level-up popup: half way through the time the result has.
  assert.equal(H.handEndView(p, 7199).popupsOk, false);
  assert.equal(H.handEndView(p, 7200).popupsOk, true);
  assert.equal(H.handEndView(null, 0).popupsOk, true, 'no window: as before');
});

// ── The state the table is drawn from ───────────────────────────────────────

test('while the board comes out NOTHING in the state gives the winner away', () => {
  const gs = done();
  const before = live({ seats: gs.seats.map((s) => ({ ...s, chipCount: 1 })) });
  const frozen = JSON.stringify(gs);
  for (const [ms, cards, phase] of [[0, 0, 'PreFlop'], [1200, 3, 'Flop'], [2400, 4, 'Turn'], [3600, 5, 'River']]) {
    const s = H.shownHandState(gs, H.handEndView(H.handEndPlan(gs), ms), { end: gs, before });
    assert.equal(s.phase, phase);
    assert.equal(s.communityCards.length, cards);
    assert.equal(s.handResult, null);
    assert.equal(s.isChoppedPot, false);
    assert.equal(s.chopDetails, null);
    assert.equal(s.activeSeatIndex, -1, 'nobody to act');
    assert.equal(s.runoutReveal, true, 'the cards are face up');
    assert.equal(s.pot, 18300, 'the pot is still in the middle');
    assert.deepEqual(s.pots.map((p) => [p.name, p.amount]), [['Main Pot', 18300]]);
    assert.equal(s.seats[3].chipCount, 9000, "the winner's stack without what he won");
    assert.equal(s.seats[0].chipCount, 0);
    assert.equal(s.seats[0].eliminated, false);
    assert.equal(s.seats[3].holeCards.length, 2);
    assert.equal(s.tournamentClock.playersLeft, 14, 'nobody has gone out yet');
    assert.equal(s.tournamentClock.avgStack, 20000);
    assert.equal(s.tournamentClock.level, 6);
  }
  assert.equal(JSON.stringify(gs), frozen, 'the server frame itself is never changed (it is the merge base)');
  const end = H.shownHandState(gs, H.handEndView(H.handEndPlan(gs), 4200), { end: gs, before });
  assert.equal(end, gs, 'the winner on screen: the frame itself');
});

// Real poker-server output (2026-12-27): the frame that ends an all-in already
// carries the new ratings - the winner's badge went Silver III -> Gold I at once,
// 4.2 s before his pot was shown.
test('the level badges stay as they were until the winner is shown', () => {
  const withRank = (gs, ranks) => ({ ...gs, seats: gs.seats.map((s, i) => (ranks[i] ? { ...s, rank: ranks[i] } : s)) });
  const before = withRank(live(), ['Silver III', 'Silver II', null, 'Silver III']);
  const end = withRank(done(), ['Silver II', 'Silver II', null, 'Gold I']);
  const plan = H.handEndPlan(end);
  const ranks = (gs) => gs.seats.map((s) => s.rank);
  for (const at of [0, 1200, 2400, 3600, 4199]) {
    const gs = H.shownHandState(end, H.handEndView(plan, at), { end, before });
    assert.deepEqual(ranks(gs), ['Silver III', 'Silver II', undefined, 'Silver III'], `at ${at} ms`);
  }
  assert.deepEqual(ranks(H.shownHandState(end, H.handEndView(plan, 4200), { end, before })), ['Silver II', 'Silver II', undefined, 'Gold I']);
  // a badge that only comes with the end frame waits too; somebody else in the chair keeps his own
  const none = H.shownHandState(end, H.handEndView(plan, 0), { end, before: live() });
  assert.ok(none.seats.every((s) => !('rank' in s)));
  const other = { ...before, seats: before.seats.map((s, i) => (i === 3 ? { ...s, playerName: 'Avery S.', publicId: 'p-9' } : s)) };
  assert.equal(H.shownHandState(end, H.handEndView(plan, 0), { end, before: other }).seats[3].rank, 'Gold I');
  assert.equal(end.seats[3].rank, 'Gold I', 'the server frame is never changed');
});

test('a split pot and side pots: every winner back to his stack before the pots were paid', () => {
  const gs = done({
    isChoppedPot: true, chopDetails: [{ playerName: NAMES[0], share: 500 }],
    handResult: {
      winners: [{ seatIndex: 0, chipsWon: 500 }, { seatIndex: 3, chipsWon: 500 }, { seatIndex: 3, chipsWon: 1000 }],
      potBreakdown: [{ name: 'Main Pot', amount: 1000 }, { name: 'Side Pot 1', amount: 1000 }],
    },
    seats: [seat(0, { chipCount: 500 }), seat(1), seat(2), seat(3, { chipCount: 1500 })],
  });
  const s = H.shownHandState(gs, H.handEndView(H.handEndPlan(gs), 0), { end: gs });
  assert.deepEqual([s.seats[0].chipCount, s.seats[3].chipCount, s.pot], [0, 0, 2000]);
  assert.equal(s.chopDetails, null);
});

test('a busted player keeps his chair for the whole window; one who left in an earlier hand does not come back', () => {
  const first = done();
  const later = done({
    isSpectator: true, yourSeat: -1, yourCards: [],
    seats: first.seats.map((s, i) => (i === 0 ? { ...s, eliminated: true, holeCards: undefined } : s)),
  });
  const before = live();
  const plan = H.handEndPlan(first);
  for (const ms of [0, 5000, 10199]) {
    const s = H.shownHandState(later, H.handEndView(plan, ms), { end: first, before });
    assert.equal(s.seats[0].eliminated, false, `${ms} ms: no "Open" chair`);
    assert.equal(s.seats[0].playerName, NAMES[0]);
    assert.equal(s.yourSeat, 0, 'he still sees the hand from his chair');
    assert.equal(s.isSpectator, false);
    assert.equal(s.yourCards.length, 2);
  }
  assert.equal(H.shownHandState(later, H.handEndView(plan, 10200), { end: first, before }), later, 'the window is over');
  // Out before this hand: his chair stays empty.
  const gone = done({ seats: first.seats.map((s, i) => (i === 1 ? { ...s, eliminated: true, hasCards: false } : s)) });
  const goneBefore = live({ seats: before.seats.map((s, i) => (i === 1 ? { ...s, eliminated: true, hasCards: false } : s)) });
  const g = H.shownHandState(gone, H.handEndView(H.handEndPlan(gone), 5000), { end: gone, before: goneBefore });
  assert.equal(g.seats[1].eliminated, true);
  assert.equal(H.shownHandState(gone, H.handEndView(H.handEndPlan(gone), 5000), { end: gone, before: null }).seats[1].eliminated, true, 'joined late: the same');
});

test('the record of the hand on screen waits for its winner; other hands and older servers are untouched', () => {
  const recs = [{ handNumber: 11, tableId: 't1' }, { handNumber: 12, tableId: 't1' }];
  const masked = { gameState: { ...live(), handNumber: 12 } };
  assert.deepEqual(H.handRecordsForShown(recs, masked).map((r) => r.handNumber), [11]);
  assert.equal(H.handRecordsForShown(recs, { gameState: done() }), recs, 'shown with the result');
  const other = [{ handNumber: 12, tableId: 't2' }];
  assert.equal(H.handRecordsForShown(other, masked), other, "another table's hand 12");
  const oldGs = live(); delete oldGs.handEndMs;
  assert.equal(H.handRecordsForShown(recs, { gameState: oldGs }), recs);
  assert.equal(H.handRecordsForShown(recs, { gameState: null }), recs);
});

// ── The controller ──────────────────────────────────────────────────────────

test('an older server / a cash table: the very same frame object at once, no timer, a held notice runs at once', () => {
  const r = rig();
  for (const strip of [true, false]) {
    const a = live(); const b = done();
    for (const g of [a, b]) {
      if (strip) { delete g.handEndMs; delete g.runoutFrom; delete g.runoutStepMs; } else { g.handEndMs = 0; g.isTournament = false; }
    }
    assert.equal(r.frame({ gameState: a }).gameState, a);
    r.hold('end', 'live');
    const s = r.frame({ gameState: b });
    assert.equal(s.gameState, b);
    assert.deepEqual([s.open, s.resultShown, s.popupsOk, s.handKey], [false, true, true, null]);
    r.hold('result', 'x'); r.hold('end', 'y');
    assert.deepEqual(r.ran.splice(0), ['live', 'x', 'y']);
    assert.equal(r.timers.size, 0);
  }
});

test('an all-in before the flop: 0, 3, 4, 5 cards, then the winner, then the end; notices in that order, once', () => {
  const r = rig();
  r.frame({ gameState: live(), mySeat: 0 });
  // The server sends the progress toasts just BEFORE the frame that ends the hand.
  r.hold('result', 'mission');
  assert.deepEqual(r.ran, []);
  const gs = done();
  let s = r.frame({ gameState: gs });
  assert.deepEqual([s.gameState.phase, s.gameState.communityCards.length, s.resultShown, s.open], ['PreFlop', 0, false, true]);
  r.hold('end', 'bust');
  r.hold('result', 'xp');
  s = r.go(1200); assert.equal(s.gameState.communityCards.length, 3);
  s = r.go(1200); assert.equal(s.gameState.communityCards.length, 4);
  s = r.go(1200); assert.equal(s.gameState.communityCards.length, 5);
  assert.deepEqual(r.ran, [], 'the river is out, the winner is not');
  s = r.go(600);
  assert.deepEqual([s.gameState.handResult === gs.handResult, s.resultShown, s.open], [true, true, true]);
  assert.deepEqual(r.ran, ['mission', 'xp']);
  r.hold('result', 'late');
  assert.deepEqual(r.ran, ['mission', 'xp', 'late'], 'the winner is already on screen');
  s = r.go(5999); assert.equal(s.open, true);
  assert.deepEqual(r.ran, ['mission', 'xp', 'late']);
  s = r.go(1);
  assert.deepEqual([s.open, s.gameState], [false, gs]);
  assert.deepEqual(r.ran, ['mission', 'xp', 'late', 'bust']);
  r.go(60000);
  assert.equal(r.ran.length, 4, 'never twice');
  // The same hand again (a full resync) does not start over.
  s = r.frame({ gameState: { ...gs } });
  assert.equal(s.open, false);
});

test('a new hand or another table is shown the moment it arrives, and every held notice comes', () => {
  for (const next of [live({ handNumber: 13 }), live({ tableId: 't9', handNumber: 40 })]) {
    const r = rig();
    r.frame({ gameState: live(), mySeat: 0 });
    r.frame({ gameState: done() });
    r.hold('result', 'xp'); r.hold('end', 'bust');
    r.go(500);
    const s = r.frame({ gameState: next });
    assert.equal(s.gameState, next, 'his turn is never delayed');
    assert.equal(s.open, false);
    assert.deepEqual(r.ran, ['xp', 'bust']);
    r.go(60000);
    assert.equal(r.ran.length, 2);
    assert.equal(r.timers.size, 0);
  }
});

test('the table is gone, or the table screen was left: everything held comes at once', () => {
  for (const change of [{ gameState: null }, { onTable: false }]) {
    const r = rig();
    r.frame({ gameState: live(), mySeat: 0 });
    r.frame({ gameState: done() });
    r.hold('end', 'finish');
    assert.deepEqual(r.ran, []);
    r.frame(change);
    assert.deepEqual(r.ran, ['finish']);
    r.go(60000);
    assert.deepEqual(r.ran, ['finish']);
  }
  // Also a notice that came just before the end of the hand, and the hand never ended here.
  const r = rig();
  r.frame({ gameState: live(), mySeat: 0 });
  r.hold('result', 'toast');
  r.frame({ gameState: null });
  assert.deepEqual(r.ran, ['toast']);
  r.go(5000);
  assert.deepEqual(r.ran, ['toast']);
});

test('a notice in the middle of a hand waits no longer than the short grace', () => {
  const r = rig();
  r.frame({ gameState: live(), mySeat: 0 });
  r.hold('result', 'scratch card');
  r.go(H.EVENT_GRACE_MS - 1);
  assert.deepEqual(r.ran, []);
  r.go(1);
  assert.deepEqual(r.ran, ['scratch card']);
});

test('a hidden tab and reduced motion: straight to the end state, the window still runs', () => {
  for (const o of [{ hidden: true }, { reduced: true }]) {
    const r = rig(o);
    r.frame({ gameState: live(), mySeat: 0 });
    const gs = done();
    const s = r.frame({ gameState: gs });
    assert.deepEqual([s.gameState, s.resultShown, s.open], [gs, true, true]);
    r.hold('end', 'bust');
    r.go(10200);
    assert.deepEqual(r.ran, ['bust']);
  }
  // Hidden half way: the end state, and it stays when he comes back.
  const r = rig();
  r.frame({ gameState: live(), mySeat: 0 });
  r.frame({ gameState: done() });
  r.go(1300);
  r.hidden = true; r.c.visibility();
  assert.equal(r.c.shown().resultShown, true);
  r.hidden = false; r.c.visibility();
  assert.equal(r.c.shown().gameState.communityCards.length, 5);
});

test('joined or reconnected in the middle of the window: the whole result, no made-up countdown', () => {
  // First frame ever.
  let r = rig();
  let s = r.frame({ gameState: done() });
  assert.deepEqual([s.gameState.communityCards.length, s.resultShown, s.open, s.startedAt], [5, true, true, null]);
  // The connection dropped during the hand; it is over when he is back.
  r = rig();
  r.frame({ gameState: live(), mySeat: 0 });
  r.frame({ connected: false });
  r.frame({ connected: true });
  s = r.frame({ gameState: done() });
  assert.deepEqual([s.resultShown, s.startedAt], [true, null]);
  // It dropped DURING the window and the same hand comes back: no second window.
  r = rig();
  r.frame({ gameState: live(), mySeat: 0 });
  r.frame({ gameState: done() });
  r.hold('end', 'bust');
  r.go(3000);
  r.frame({ connected: false });
  r.frame({ connected: true, gameState: done() });
  s = r.go(7200);
  assert.equal(s.open, false);
  assert.deepEqual(r.ran, ['bust']);
});

test('his own bust: the seat and the spectator switch wait with the hand', () => {
  const r = rig();
  r.frame({ gameState: live(), mySeat: 0 });
  r.frame({ gameState: done() });
  const spec = done({ isSpectator: true, yourSeat: -1, yourCards: [], seats: done().seats.map((x, i) => (i === 0 ? { ...x, eliminated: true } : x)) });
  let s = r.frame({ gameState: spec, mySeat: -1, isSpectating: true });
  assert.deepEqual([s.mySeat, s.isSpectating, s.gameState.yourSeat], [0, false, 0]);
  s = r.go(10200);
  assert.deepEqual([s.mySeat, s.isSpectating, s.gameState], [-1, true, spec]);
});

test('the same result in a new object (a resync, an extra seat, his switch to watching) is the SAME result, also after the window', () => {
  const copy = (g) => JSON.parse(JSON.stringify(g));
  const r = rig();
  r.frame({ gameState: live(), mySeat: 0 });
  const first = done({ runoutFrom: null, runoutStepMs: 0, handEndMs: 6000 });
  r.frame({ gameState: first });
  r.go(3000);
  let s = r.frame({ gameState: copy(first) });
  assert.equal(s.gameState.handResult, first.handResult, 'in the window');
  r.go(3000);
  // Everything else of the newer frame counts.
  const after = { ...copy(first), tableHold: { reason: 'short_table' } };
  s = r.frame({ gameState: after });
  assert.deepEqual([s.open, s.gameState.tableHold], [false, after.tableHold]);
  assert.equal(s.gameState.handResult, first.handResult, 'after the window: nothing plays twice');
  assert.equal(r.frame({ gameState: after }).gameState, s.gameState, 'one object per frame');
  assert.equal(after.handResult === first.handResult, false, 'the server frame itself is not changed');
  // Now he only watches: the server leaves his mucked cards out of the list.
  const watching = copy(first);
  watching.yourSeat = -1; watching.isSpectator = true;
  watching.handResult.showdownHands = watching.handResult.showdownHands.slice(1);
  s = r.frame({ gameState: watching, mySeat: -1, isSpectating: true });
  assert.equal(s.gameState.handResult, first.handResult);
  assert.equal(s.isSpectating, true);
  // A result that really is another one goes through, and so does the next hand's.
  const other = copy(first); other.handResult.winners[0].chipsWon = 5;
  assert.equal(r.frame({ gameState: other, mySeat: 0, isSpectating: false }).gameState, other);
  r.frame({ gameState: live({ handNumber: 13 }) });
  const next = done({ handNumber: 13 });
  assert.equal(r.frame({ gameState: next }).open, true);
  assert.equal(r.go(10200).gameState, next);
  // A cash table / an older server: the very object of the frame, every time.
  const cash = { ...copy(first), isTournament: false, handEndMs: 0, handNumber: 14 };
  const again = copy(cash);
  r.frame({ gameState: cash });
  assert.equal(r.frame({ gameState: again }).gameState, again);
});

test('leaving the table goes by the server: a player whose bust is still on screen has no seat to keep', () => {
  const spec = done({ isSpectator: true, yourSeat: -1 });
  assert.deepEqual(H.seatOnServer({ gameState: spec, mySeat: 0, isSpectating: true }), { gameState: spec, yourSeat: -1, phase: 'HandComplete', isSpectating: true });
  const mine = live();
  assert.deepEqual(H.seatOnServer({ gameState: mine, mySeat: 0, isSpectating: false }), { gameState: mine, yourSeat: 0, phase: 'PreFlop', isSpectating: false });
  const old = live(); delete old.yourSeat; delete old.isSpectator;
  assert.equal(H.seatOnServer({ gameState: old, mySeat: 4, isSpectating: false }).yourSeat, 4, 'a frame without yourSeat: the store');
  assert.deepEqual(H.seatOnServer({ gameState: null, mySeat: -1, isSpectating: false }), { gameState: null, yourSeat: -1, phase: 'WaitingForPlayers', isSpectating: false });
  // Every way off the table asks it (Back / Back to Lobby, his other tournament, the dialog, Customize Avatar).
  const view = between(HUD, 'function tableLeaveView() {', '\n}');
  assert.match(view, /seatOnServer\(useTableStore\.getState\(\)\)/);
  // The lines below it use the same names as before: they ARE the server's now.
  for (const [a, b, names] of [
    ['const goToTournamentSeat = useCallback(', '}, [tourneyStartOffer', 'gameState, phase, isSpectating, onTournamentSeat'],
    ['const handleBackToLobby = useCallback(', '}, [leaveTable, setScreen, isMyTurn', 'gameState, yourSeat, phase, isSpectating, onTournamentSeat'],
    ['const confirmTournamentLeave = useCallback(', '}, [tournamentLeaveVia', 'gameState, isSpectating, onTournamentSeat'],
    ['{/* Customize Avatar', "setScreen('customizer');", 'gameState, yourSeat, phase, isSpectating, onTournamentSeat'],
  ]) {
    const body = between(HUD, a, b);
    const at = body.indexOf(`const { ${names} } = tableLeaveView();`);
    assert.ok(at > 0, a);
    assert.ok(at < body.search(/if \([^)]*onTournamentSeat\)/), `${a}: read before it is used`);
    assert.match(body.slice(at), /stopSpectating\(\);/, a);
  }
  // Auto Deal never deals at a tournament table, also while he only looks seated.
  assert.match(HUD, /if \(autoDeal && phase === 'HandComplete' && !isSpectating && !onTournamentSeat && !timedHandKey\) \{/);
});

test('wiring: the showdown put away stays away for that hand, by the hand it was opened for', () => {
  const away = between(HUD, 'const putShowdownAway = useCallback(', '}, []);');
  assert.match(away, /showdownPutAwayRef\.current = showdownHandRef\.current;/);
  assert.match(HUD, /const timedHandKey = timesHandEnd\(gameState\) \? handKeyOf\(gameState\) : '';/);
  assert.match(HUD, /if \(!timedHandKey \|\| showdownPutAwayRef\.current !== timedHandKey\) setShowShowdown\(true\);/);
});

test('the table goes quiet on the same hand (it broke, or the event ended): the result stays its whole time', () => {
  const r = rig();
  r.frame({ gameState: live(), mySeat: 0 });
  const gs = done();
  r.frame({ gameState: gs });
  r.go(5000);
  const quiet = { ...gs, phase: 'WaitingForPlayers', communityCards: [], handResult: null, handEndMs: 0 };
  let s = r.frame({ gameState: quiet });
  assert.equal(s.gameState.handResult, gs.handResult);
  assert.equal(s.open, true);
  s = r.go(5200);
  assert.equal(s.gameState, quiet);
});

test('the time left: endsAt is the end of the window on the controller clock', () => {
  const r = rig();
  r.frame({ gameState: live(), mySeat: 0 });
  const s = r.frame({ gameState: done() });
  assert.equal(s.endsAt - r.t, 10200);
  assert.equal(s.startedAt, r.t);
  assert.equal(r.go(10200).endsAt, 0);
});

test('a held notice that throws does not stop the next one', () => {
  const r = rig();
  const err = console.error; console.error = () => {};
  try {
    r.frame({ gameState: live(), mySeat: 0 });
    r.frame({ gameState: done() });
    r.c.hold('end', () => { throw new Error('boom'); });
    r.hold('end', 'second');
    r.go(10200);
  } finally { console.error = err; }
  assert.deepEqual(r.ran, ['second']);
});

// ── The finish ──────────────────────────────────────────────────────────────

test('Game Over: over the table it belongs to; as a toast when he left the screen or plays at another table', () => {
  const here = { isTournament: true, tournamentId: 'ev1' };
  assert.equal(FIN.finishShownAs({ onTableScreen: true, gameState: here, tournamentId: 'ev1' }), 'overlay');
  assert.equal(FIN.finishShownAs({ onTableScreen: true, gameState: null, tournamentId: 'ev1' }), 'overlay', 'its table is closed already');
  assert.equal(FIN.finishShownAs({ onTableScreen: false, gameState: here, tournamentId: 'ev1' }), 'toast');
  assert.equal(FIN.finishShownAs({ onTableScreen: true, gameState: { isTournament: true, tournamentId: 'ev2' }, tournamentId: 'ev1' }), 'toast');
  assert.equal(FIN.finishShownAs({ onTableScreen: true, gameState: { isTournament: false }, tournamentId: 'ev1' }), 'toast');
  assert.equal(FIN.frameIsOfTournament({ phase: 'HandComplete' }, 'ev1'), true, 'an older server sends no marks');
  assert.equal(FIN.frameIsOfTournament(null, 'ev1'), false);
});

// ── Static guards: who waits for what ───────────────────────────────────────
const APP = readSrc('App.jsx');
const HUD = readSrc('components/game/GameHUD.jsx');
const TABLE = readSrc('components/scene/PokerTable2D.jsx');
const STRIP = readSrc('components/game/ShowdownStrip.jsx');
const STRIP_CSS = readSrc('components/game/ShowdownStrip.css');
const STORE = readSrc('store/shownTableStore.js');
const between = (src, a, b) => {
  const i = src.indexOf(a); assert.ok(i >= 0, `missing: ${a}`);
  const j = src.indexOf(b, i + a.length); assert.ok(j > i, `missing: ${b}`);
  return src.slice(i, j);
};

test('wiring: everything that DRAWS the table reads the shown store; tableStore is never written by it', () => {
  assert.match(HUD, /const gameState = useShownTableStore\(\(s\) => s\.gameState\);/);
  assert.match(HUD, /const mySeat = useShownTableStore\(\(s\) => s\.mySeat\);/);
  assert.match(TABLE, /const gameState\s+= useShownTableStore\(s => s\.gameState\);/);
  for (const f of ['components/scene/GameScene.jsx', 'components/game/SessionTracker.jsx', 'components/ui/LevelUpPopup.jsx', 'components/ui/MultiTableView.jsx']) {
    const src = readSrc(f);
    assert.match(src, /useShownTableStore\(\(s\) => s\.gameState/, f);
    assert.doesNotMatch(src, /useTableStore\(\(s\) => s\.gameState/, f);
  }
  assert.doesNotMatch(STORE, /useTableStore\.setState|setGameState/);
});

test('wiring: App.jsx holds the notices that give a hand away; a move to another table is never held', () => {
  for (const [a, b] of [
    ["socket.on('achievementUnlocked'", '});'], ["socket.on('missionComplete'", '});'], ["socket.on('bountyAwarded'", '});'],
    ["socket.on('insuranceSettled'", '});'], ['const onScratchCardEarned = () => {', '};'],
  ]) assert.match(between(APP, a, b), /notifyWithResult\(\{/, a);
  assert.match(between(APP, "socket.on('levelUp'", '});'), /holdUntilResult\(/);
  const elim = between(APP, "socket.on('playerEliminated'", "socket.on('tournamentFinishedForEntrant'");
  const own = elim.slice(0, elim.indexOf('const handleTournamentFinishedForEntrant'));
  assert.equal((own.match(/notifyAfterHand\(\{/g) || []).length, 4, 'every elimination toast');
  assert.doesNotMatch(own, /addNotification\(/);
  const fin = between(APP, "socket.on('tournamentFinished', (data) => {", '// Multi-table events');
  assert.ok(fin.indexOf('holdUntilWindowEnd(() => {') < fin.indexOf('setQuickGameResult(result)'));
  assert.match(fin, /finishShownAs\(\{/);
  assert.doesNotMatch(between(APP, "socket.on('playerMoved'", "socket.on('purchaseResult'"), /holdUntil|notifyAfterHand|notifyWithResult/);
});

test('wiring: GameHUD - his bust screen after the hand; no Deal now while the hand is on screen; the 5 s stay for a table without a window', () => {
  const bust = between(HUD, 'const showBust = () => {', "socket.on('eliminatedToSpectator', elimHandler);");
  assert.match(bust, /holdUntilWindowEnd\(showBust\);/);
  assert.match(bust, /eliminationShownElsewhere\(/);
  // (and not in the moment between the window's end and the next hand's frame;
  // a table without a timed hand end offers it as before)
  const dealGate = '{!handWindowOpen && (dealNowReady || !timedHandKey) && (<>';
  assert.ok(HUD.indexOf(dealGate) > 0);
  assert.ok(HUD.indexOf(dealGate) < HUD.indexOf('Deal now\n'));
  assert.match(HUD, /const \[dealNowReady, setDealNowReady\] = useState\(true\);/);
  assert.match(HUD, /if \(handWindowOpen\) \{ setDealNowReady\(false\); return undefined; \}/);
  assert.match(HUD, /const showdownDelay = quickShowdown \? 1500 : \(windowMs > 0 \? windowMs : 5000\);/);
  assert.match(HUD, /windowMs > 0 \? Math\.max\(1200, windowMs - 600\) : 3500\)/);
  // Actions are still built from the server's own state.
  assert.match(HUD, /const isWaiting = phase === 'WaitingForPlayers' \|\| phase === 'HandComplete' \|\| runoutOn;/);
});

/** Degrees, or null for a grey / black / white. */
function hueOf([r, g, b]) {
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  if (d < 12) return null;
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return Math.round(((h * 60) + 360) % 360);
}

test('the gold edge is on the paid hand: his own when he won chips, else the main pot winner', () => {
  const five = (r) => [card(r, 1), card(r, 2), card(r, 3), card(4, 3), card(11, 1)];
  const result = { winners: [
    { seatIndex: 2, chipsWon: 9000, bestFiveCards: five(7) },
    { seatIndex: 0, chipsWon: 3000, bestFiveCards: five(10) },
  ] };
  assert.deepEqual(H.winningFive(result, 0), five(10), 'he won the side pot');
  assert.deepEqual(H.winningFive(result, 1), five(7), 'he lost: the main pot winner, not his own five');
  assert.deepEqual(H.winningFive(result, -1), five(7), 'somebody watching');
  assert.equal(H.winningFive({ winners: [{ seatIndex: 2, chipsWon: 900, bestFiveCards: [] }] }, 0), null, 'everybody folded');
  assert.equal(H.winningFive({ winners: [{ seatIndex: 2, chipsWon: 900 }] }, 0), null);
  assert.equal(H.winningFive(null, 0), null);
  // only at a table that times the end of a hand: every other table keeps its own rule
  const own = five(12);
  const timed = (handResult) => done({ handResult });
  assert.deepEqual(H.goldFiveOf(timed(result), 1, own), five(7));
  const folded = { winners: [{ seatIndex: 2, chipsWon: 900, handName: 'Won by fold', bestFiveCards: [] }] };
  assert.deepEqual(H.goldFiveOf(timed(folded), 2, own), own, 'everybody folded to him');
  assert.deepEqual(H.goldFiveOf(timed(folded), 0, own), [], 'he folded: his cards are not the winning hand');
  assert.deepEqual(H.goldFiveOf(timed(null), 0, undefined), []);
  const cash = { ...done({ handResult: folded }), isTournament: false, handEndMs: 0 };
  assert.deepEqual(H.goldFiveOf(cash, 0, own), own, 'a cash table: as before');
  assert.deepEqual(H.goldFiveOf(null, 0, null), []);
  assert.match(HUD, /const goldFive = goldFiveOf\(gameState, yourSeat, handStrength\?\.bestFive\);/);
});

test('the showdown strip keeps every line the old sheet had, leaves the board alone, and is blue / gold with no blur', () => {
  const use = between(HUD, '<ShowdownStrip', '{/* Won by fold');
  for (const part of ['perPotUsable(handResult)', 'potWinnerRows(pot)', 'showdownRowHandName(', 'OWN_MUCKED_TEXT', 'muckedShowdownRows(', 'MUCKED_TEXT', "renderChopBanner('app-chop-in-panel')", 'renderMiniCard(', 'shownHandRows.length === 0']) {
    assert.ok(use.includes(part), part);
  }
  assert.ok(STRIP.includes('Waiting for cards to reveal...'));
  assert.ok(STRIP.includes("document.querySelector('.hud-community')"), 'measured from the board');
  assert.doesNotMatch(HUD, /<div className="showdown-overlay"[^>]*>\s*<div className="showdown-panel" /, 'the black sheet is gone');
  assert.doesNotMatch(STRIP_CSS, /backdrop-filter|inset:\s*0;|blur\(/);
  assert.match(STRIP_CSS, /\.hud:has\(\.showdown-strip\) \.app-spectator-banner \{ visibility: hidden; \}/, 'nothing lies across it for somebody watching');
  const colours = [
    ...[...STRIP_CSS.matchAll(/#([0-9a-f]{6})\b/gi)].map((m) => [m[0], [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16))]),
    ...[...STRIP_CSS.matchAll(/rgba?\(\s*(\d+),\s*(\d+),\s*(\d+)/g)].map((m) => [m[0], m.slice(1, 4).map(Number)]),
  ];
  assert.ok(colours.length > 15);
  for (const [text, rgb] of colours) {
    const hue = hueOf(rgb);
    assert.ok(hue === null || (!isRedHue(hue) && hue >= 38), `no red, no orange: ${text} (${hue})`);
  }
  assert.match(STRIP_CSS, /@media \(prefers-reduced-motion: reduce\) \{[^]*\.hand-end-line \{ display: none; \}/);
  assert.ok(/^[\x20-\x7e]*$/.test([...STRIP.matchAll(/>([^<>{}]+)</g)].map((m) => m[1].replace(/\s+/g, ' ')).join('')), 'plain ASCII on screen');
  assert.ok(CANON.split('\n').includes('hand-end-line'), 'canonical-features.txt');
});
