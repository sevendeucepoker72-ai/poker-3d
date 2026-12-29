// The standings while they play (2026-12-29): when the app asks for them and when an
// answer may be shown (src/utils/liveStandingsWatch.js on a clock the test turns by
// hand), and the wiring to the socket, the table and the tab
// (src/store/liveStandingsStore.js with the REAL shown table and the real rules of a
// hand's end; stand-ins only for the socket and the two stores under them).
// Made-up names.
import { mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

const SRC = new URL('../../src/', import.meta.url);
const W = await import(new URL('utils/liveStandingsWatch.js', SRC).href);
const { createHandEndController } = await import(new URL('utils/handEndReveal.js', SRC).href);
const { liveStandings, standingsButton } = await import(new URL('utils/liveStandings.js', SRC).href);

const row = (key, name, stack, more = {}) => ({ playerId: key, playerName: name, chipCount: stack, stack, finishPosition: null, ...more });
/** An answer of the server; `n` tells one from the next. */
const list = (n = 1, more = {}) => ({
  tournamentId: 't-1', status: 'running', players: [row('e1', 'Casey R.', 1000 + n, { isYou: true }), row('e2', 'Drew L.', 5000)], ...more,
});

/** Timers on a clock turned by hand. */
function handClock() {
  const c = { t: 1000, timers: new Map(), id: 0 };
  c.now = () => c.t;
  c.setTimer = (fn, ms) => { c.id += 1; c.timers.set(c.id, { at: c.t + ms, fn }); return c.id; };
  c.clearTimer = (id) => { c.timers.delete(id); };
  c.go = (ms) => {
    const until = c.t + ms;
    for (;;) {
      const due = [...c.timers].filter(([, x]) => x.at <= until).sort((a, b) => a[1].at - b[1].at)[0];
      if (!due) break;
      c.timers.delete(due[0]);
      c.t = Math.max(c.t, due[1].at);
      due[1].fn();
    }
    c.t = until;
  };
  return c;
}

/** The watch: `asked` = [ms since the start of the test, event], `published` = what the screen gets. */
function rig(over = {}) {
  const clock = handClock();
  const env = Object.assign(clock, { hidden: false, holding: false, held: [], asked: [], published: [] });
  env.w = W.createStandingsWatch({
    now: clock.now, setTimer: clock.setTimer, clearTimer: clock.clearTimer,
    emit: (id) => { env.asked.push([clock.t - 1000, id]); },
    hold: (fn) => { if (env.holding) env.held.push(fn); else fn(); },
    publish: (s) => { env.published.push(s); },
    isHidden: () => env.hidden,
    ...over,
  });
  env.times = () => env.asked.map(([t]) => t);
  env.release = () => { env.holding = false; env.held.splice(0).forEach((fn) => fn()); };
  return env;
}
const EMPTY = { tournamentId: null, answer: null, open: false, slow: false };

// ── Asking ─────────────────────────────────────────────────────────────────

test('he comes to the event: asked at once, then every 10 seconds', () => {
  const env = rig();
  assert.deepEqual(env.w.state(), EMPTY);
  env.w.start('t-1');
  assert.deepEqual(env.asked, [[0, 't-1']]);
  assert.deepEqual(env.published, [{ tournamentId: 't-1', answer: null, open: false, slow: false }]);
  env.go(100); env.w.answer(list(1));
  assert.equal(env.w.state().answer.players[0].stack, 1001);
  env.go(29900);
  assert.deepEqual(env.times(), [0, 10000, 20000, 30000]);
});

test('every 3 seconds while the list is open, every 10 again when it is closed', () => {
  const env = rig();
  env.w.start('t-1'); env.w.answer(list());
  env.go(5000);
  env.w.setOpen(true);
  assert.equal(env.w.state().open, true);
  assert.deepEqual(env.times(), [0, 5000], 'the last question is 5 s old: asked as the list opens');
  env.go(7000);
  assert.deepEqual(env.times(), [0, 5000, 8000, 11000]);
  env.w.setOpen(false);
  assert.equal(env.w.state().open, false);
  env.go(9000);
  assert.deepEqual(env.times(), [0, 5000, 8000, 11000, 21000]);
});

test('opened right after a question: the next one 3 seconds after that question', () => {
  const env = rig();
  env.w.start('t-1'); env.w.answer(list());
  env.go(1000); env.w.setOpen(true); env.w.setOpen(false); env.w.setOpen(true);
  assert.deepEqual(env.times(), [0]);
  env.go(2000);
  assert.deepEqual(env.times(), [0, 3000]);
});

test('the same event again changes nothing', () => {
  const env = rig();
  env.w.start('t-1'); env.w.answer(list()); env.w.setOpen(true);
  const before = env.w.state();
  env.go(1000); env.w.start('t-1');
  assert.equal(env.w.state(), before);
  assert.deepEqual(env.times(), [0]);
});

test('never two questions within 700 ms: what is wanted meanwhile is asked once, when they are over', () => {
  const env = rig();
  env.w.start('t-1'); env.w.answer(list());
  for (const [ms, ask] of [[100, () => env.w.wake()], [200, () => env.w.handShown('table-1:1')], [200, () => env.w.wake()]]) { env.go(ms); ask(); }
  assert.deepEqual(env.times(), [0]);
  env.go(199);
  assert.deepEqual(env.times(), [0]);
  env.go(1);
  assert.deepEqual(env.times(), [0, 700]);
  env.go(2999);
  assert.deepEqual(env.times(), [0, 700]);
  env.go(10001);
  assert.deepEqual(env.times(), [0, 700, 3700, 13700], 'once more after the hand, then every 10 seconds again');
});

test('the result of a hand is shown: asked at once, once for each hand', () => {
  const env = rig();
  env.w.start('t-1'); env.w.answer(list());
  env.go(4000);
  env.w.handShown('table-1:7'); env.w.handShown('table-1:7');
  assert.deepEqual(env.times(), [0, 4000]);
  env.go(2000); env.w.handShown('table-1:7'); env.w.handShown(''); env.w.handShown(null); env.w.handShown(undefined);
  assert.deepEqual(env.times(), [0, 4000]);
  env.w.handShown('table-1:8');
  env.go(1000); env.w.handShown('table-1:7');
  assert.deepEqual(env.times(), [0, 4000, 6000]);
});

test('a player is marked out a moment after the hand that busts him: asked once more 3 seconds later', () => {
  const env = rig();
  env.w.start('t-1'); env.w.answer(list());
  env.go(4000); env.w.handShown('table-1:7');
  env.go(2999);
  assert.deepEqual(env.times(), [0, 4000]);
  env.go(1);
  assert.deepEqual(env.times(), [0, 4000, 7000]);
  env.go(29999);
  assert.deepEqual(env.times(), [0, 4000, 7000, 17000, 27000], 'once, then every 10 seconds');
  env.w.handShown('table-1:8'); env.w.answer(null);
  env.go(29999);
  assert.deepEqual(env.times().slice(5), [36999], 'not when the server knows no such event');
  env.w.answer(list()); env.w.handShown('table-1:9'); env.w.answer(list(1, { status: 'finished' }));
  const asked = env.asked.length;
  env.go(60000);
  assert.equal(env.asked.length, asked, 'nor after the final list');
});

test('a hidden tab asks nothing; back in sight it asks once', () => {
  const env = rig();
  env.w.start('t-1'); env.w.answer(list());
  env.go(5000); env.hidden = true;
  env.go(60000); env.w.handShown('table-1:1'); env.w.wake(); env.w.setOpen(true); env.go(60000);
  assert.deepEqual(env.times(), [0]);
  assert.equal(env.timers.size, 0, 'nothing runs in the background');
  env.hidden = false; env.w.wake();
  assert.deepEqual(env.times(), [0, 125000]);
  env.go(3000);
  assert.deepEqual(env.times(), [0, 125000, 128000], 'and goes on');
});

test('a table opened in a hidden tab is asked for when he looks at it', () => {
  const env = rig();
  env.hidden = true;
  env.w.start('t-1'); env.go(30000);
  assert.deepEqual(env.asked, []);
  assert.equal(env.w.state().slow, false, 'nothing was asked: nothing is slow');
  env.hidden = false; env.w.wake();
  assert.deepEqual(env.times(), [30000]);
});

test('the device clock is set back an hour, or ahead: the next question still comes', () => {
  const env = rig();
  env.w.start('t-1'); env.w.answer(list());
  env.go(4000);
  const back = env.t - 3600000;
  for (const x of env.timers.values()) x.at += back - env.t; // (timers count time, not the clock)
  env.t = back;
  env.go(6000);
  assert.equal(env.asked.length, 1);
  env.go(10000);
  assert.equal(env.asked.length, 2);
  env.go(10000);
  assert.equal(env.asked.length, 3);
  env.t += 7200000;
  env.w.wake();
  assert.equal(env.asked.length, 4);
});

test('a timer that fires a moment early does not ask early', () => {
  const env = rig();
  env.w.start('t-1'); env.w.answer(list());
  env.go(5000); env.w.wake(); // asked at 5000
  const [[id, timer]] = env.timers;
  env.timers.delete(id); env.t = timer.at - 0.4; timer.fn();
  assert.equal(env.asked.length, 2);
  assert.equal(env.timers.size, 1);
  env.go(1);
  assert.equal(env.asked.length, 3);
});

// ── Answers ────────────────────────────────────────────────────────────────

test('an answer for another event is not his (the lobby\'s bracket uses the same event)', () => {
  const env = rig();
  env.w.start('t-1'); env.w.answer(list(1));
  const before = env.w.state();
  for (const other of [list(2, { tournamentId: 't-2' }), list(3, { tournamentId: null }), list(4, { tournamentId: undefined }), {}, [], 'x', 5, true]) env.w.answer(other);
  assert.equal(env.w.state(), before);
  env.w.answer(list(5, { tournamentId: 't-2', status: 'finished' }));
  env.go(10000);
  assert.equal(env.asked.length, 2, 'and does not end his asking');
  env.w.start('77'); env.w.answer(list(6, { tournamentId: 77 }));
  assert.equal(env.w.state().answer.tournamentId, 77, 'a number for an id is the same id');
});

test('the server knows no such event: the last list stays, asked every 30 seconds until it does', () => {
  const env = rig();
  env.w.start('t-1'); env.w.answer(list(1));
  env.go(10000); env.w.answer(null);
  assert.equal(env.w.state().answer.players[0].stack, 1001, 'the last list stays');
  env.go(29999);
  assert.deepEqual(env.times(), [0, 10000]);
  env.go(1);
  assert.deepEqual(env.times(), [0, 10000, 40000]);
  env.w.setOpen(true); env.go(5000); env.w.setOpen(false);
  assert.deepEqual(env.times(), [0, 10000, 40000], 'the open list does not ask faster');
  env.go(5000); env.w.answer(undefined); env.w.setOpen(true);
  assert.deepEqual(env.times(), [0, 10000, 40000, 50000], 'but opening it asks');
  env.go(2000); env.w.handShown('table-1:3');
  assert.deepEqual(env.times(), [0, 10000, 40000, 50000, 52000], 'and so does a new result');
  env.w.answer(list(2)); env.w.setOpen(false);
  env.go(13000);
  assert.deepEqual(env.times().slice(5), [55000, 65000], 'the list is back: as before');
});

test('a null that answers somebody else\'s question changes nothing', () => {
  const env = rig();
  env.w.start('t-1'); env.w.answer(list(1));
  env.go(3000); env.w.answer(null); // (his own question was answered long ago)
  env.go(7000);
  assert.deepEqual(env.times(), [0, 10000], 'still every 10 seconds');
  env.w.answer(null); env.w.answer(null);
  env.go(30000);
  assert.deepEqual(env.times(), [0, 10000, 40000]);
});

test('the final list: shown, and nothing is asked any more', () => {
  const env = rig();
  env.w.start('t-1'); env.w.setOpen(true); env.w.answer(list(1, { status: 'finished' }));
  assert.equal(env.w.state().answer.status, 'finished');
  assert.equal(env.timers.size, 0);
  env.go(60000); env.w.wake(); env.w.handShown('table-1:9'); env.w.setOpen(false); env.w.setOpen(true); env.go(60000);
  assert.deepEqual(env.times(), [0]);
  assert.equal(env.w.state().open, true, 'the list still opens');
  env.w.start('t-2');
  assert.deepEqual(env.asked.at(-1), [120000, 't-2'], 'the next event is asked for');
});

test('"slow": 8 seconds without anything to show, until the list is here', () => {
  const env = rig();
  env.w.start('t-1');
  env.go(7999);
  assert.equal(env.w.state().slow, false);
  env.go(1);
  assert.equal(env.w.state().slow, true);
  env.go(20000);
  assert.deepEqual(env.times(), [0, 10000, 20000], 'it goes on asking');
  assert.deepEqual(env.published.map((s) => s.slow), [false, true]);
  env.w.answer(list());
  assert.deepEqual([env.w.state().slow, !!env.w.state().answer], [false, true]);
  env.go(60000);
  assert.equal(env.w.state().slow, false, 'with a list on the screen nothing is slow, answered or not');
  env.w.start('t-2'); env.w.answer(null); env.go(8000);
  assert.equal(env.w.state().slow, true, 'the server answers, but has no list to show');
});

test('an answer that comes in time is never slow, also while it waits for the winner', () => {
  const env = rig();
  env.w.start('t-1'); env.go(7000);
  env.holding = true; env.w.answer(list());
  env.go(9000);
  assert.equal(env.w.state().slow, false);
  env.release();
  assert.ok(env.w.state().answer);
});

// ── Leaving ────────────────────────────────────────────────────────────────

test('he leaves: the list goes at once, no timer stays, a late answer is dropped', () => {
  const env = rig();
  env.w.start('t-1'); env.w.answer(list()); env.w.setOpen(true); env.go(500); env.w.wake();
  assert.ok(env.timers.size > 0);
  env.w.stop();
  assert.deepEqual(env.w.state(), EMPTY);
  assert.deepEqual(env.published.at(-1), EMPTY);
  assert.equal(env.timers.size, 0);
  const n = env.published.length;
  env.w.answer(list(2)); env.w.answer(null); env.w.wake(); env.w.handShown('table-1:2'); env.w.setOpen(true); env.w.stop(); env.go(60000);
  assert.deepEqual(env.times(), [0]);
  assert.equal(env.published.length, n);
  assert.equal(env.timers.size, 0);
});

test('he leaves before the first answer: the 8 second timer goes too', () => {
  const env = rig();
  env.w.start('t-1'); env.go(1000); env.w.stop();
  assert.equal(env.timers.size, 0);
  env.go(20000);
  assert.equal(env.w.state().slow, false);
});

test('the next event never shows the last one\'s list', () => {
  const env = rig();
  env.w.start('t-1'); env.w.answer(list(1)); env.w.setOpen(true); env.go(2000);
  env.w.start('t-2');
  assert.deepEqual(env.w.state(), { tournamentId: 't-2', answer: null, open: false, slow: false });
  assert.deepEqual(env.asked, [[0, 't-1'], [2000, 't-2']]);
  env.w.answer(list(2));
  assert.equal(env.w.state().answer, null, 'a late answer about the first one');
  assert.ok(env.published.every((s) => !s.answer || s.answer.tournamentId === s.tournamentId));
  env.w.start('');
  assert.deepEqual(env.w.state(), EMPTY);
  assert.equal(env.timers.size, 0);
});

test('left and back at once: still no two questions within 700 ms', () => {
  const env = rig();
  env.w.start('t-1'); env.w.stop(); env.w.start('t-1');
  assert.deepEqual(env.times(), [0]);
  env.go(100); env.w.answer(list());
  assert.ok(env.w.state().answer, 'the answer to the first question is still about his event');
  env.go(600);
  assert.deepEqual(env.times(), [0, 700]);
});

// ── A hand that is still being turned over ─────────────────────────────────

test('answers that wait for the winner: only the newest is shown', () => {
  const env = rig();
  env.w.start('t-1'); env.w.answer(list(1));
  env.holding = true;
  env.go(3000); env.w.answer(list(2)); env.go(3000); env.w.answer(list(3));
  assert.equal(env.held.length, 2);
  assert.equal(env.w.state().answer.players[0].stack, 1001);
  const n = env.published.length;
  env.release();
  assert.equal(env.w.state().answer.players[0].stack, 1003);
  assert.equal(env.published.length, n + 1, 'the one in between was never on the screen');
});

test('an answer that waits is never shown after he left, at the next event, or when he came back', () => {
  const left = rig();
  left.w.start('t-1'); left.holding = true; left.w.answer(list(1)); left.w.stop(); left.release();
  assert.deepEqual(left.w.state(), EMPTY);
  const next = rig();
  next.w.start('t-1'); next.holding = true; next.w.answer(list(1)); next.w.start('t-2'); next.release();
  assert.equal(next.w.state().answer, null);
  const back = rig();
  back.w.start('t-1'); back.holding = true; back.w.answer(list(1)); back.w.stop(); back.w.start('t-1'); back.release();
  assert.equal(back.w.state().answer, null, 'he is at the table a second time: a new list is on its way');
});

test('the final list waits for the winner too', () => {
  const env = rig();
  env.w.start('t-1'); env.w.answer(list(1));
  env.go(2000); env.holding = true; env.w.answer(list(2, { status: 'finished' }));
  assert.equal(env.w.state().answer.status, 'running');
  env.release();
  assert.equal(env.w.state().answer.status, 'finished');
});

test('with the real rules of a hand\'s end: nothing gives an all-in away', () => {
  const env = rig();
  const hands = createHandEndController({ now: env.now, setTimer: env.setTimer, clearTimer: env.clearTimer });
  env.w = W.createStandingsWatch({
    now: env.now, setTimer: env.setTimer, clearTimer: env.clearTimer, emit: (id) => { env.asked.push([env.t - 1000, id]); },
    hold: (fn) => hands.hold('result', fn), publish: (s) => { env.published.push(s); }, isHidden: () => false,
  });
  const chips = () => env.w.state().answer?.players[0].stack ?? null;
  const live = (n) => ({ tableId: 'table-1', handNumber: n, phase: 'PreFlop', isTournament: true, handEndMs: 0, communityCards: [], seats: [] });
  const over = (n) => ({ ...live(n), phase: 'HandComplete', handEndMs: 10200, runoutFrom: 0, runoutStepMs: 1200, communityCards: [1, 2, 3, 4, 5], handResult: { winners: [] } });
  hands.frame({ gameState: live(12), mySeat: 0 });
  env.w.start('t-1'); env.w.answer(list(1));
  assert.equal(chips(), null, 'the hand may have ended a moment ago: wait for its frame');
  env.go(400);
  assert.equal(chips(), 1001, 'it did not: 0.4 seconds later the list is there');
  // the server settles the all-in; an answer from after it comes just before the frame of the hand's end
  env.go(3000); env.w.answer(list(2)); env.go(50);
  hands.frame({ gameState: over(12) });
  env.go(1000); env.w.answer(list(3));
  env.go(3199);
  assert.equal(chips(), 1001, 'the cards are still coming');
  env.go(1);
  assert.equal(chips(), 1003, 'the winner is on the screen: the newest list');
  env.w.answer(list(4));
  assert.equal(chips(), 1004, 'the result is up: nothing to hide');
});

// ── His own row over a reconnect ───────────────────────────────────────────

test('the connection is new and not signed in yet: the row the server marked before stays his', () => {
  const env = rig();
  env.w.start('t-1'); env.w.answer(list(1));
  const unmarked = (n) => { const a = list(n); delete a.players[0].isYou; return a; };
  const sent = unmarked(2);
  env.w.answer(sent);
  assert.equal('isYou' in sent.players[0], false, 'the answer itself is not changed');
  const m = liveStandings(env.w.state().answer, { ownName: 'Casey R.' });
  assert.deepEqual([m.you.key, m.you.chips, standingsButton(m).label], ['e1', 1002, "Standings. You're 2nd of 2"]);
  const out = unmarked(3); out.players[0].finishPosition = 2;
  env.w.answer(out);
  assert.equal(liveStandings(env.w.state().answer).you.in, false, 'also when he went out meanwhile');
  const other = list(4); delete other.players[0].isYou; other.players[1].isYou = true;
  env.w.answer(other); env.w.answer(unmarked(5));
  assert.equal(liveStandings(env.w.state().answer).you.key, 'e2', 'the server\'s own mark always goes first');
});

test('a watcher is never given a row, and nothing is remembered from one event to the next', () => {
  const env = rig();
  const none = list(1); delete none.players[0].isYou;
  env.w.start('t-1'); env.w.answer(none);
  assert.equal(env.w.state().answer, none);
  env.w.answer(list(2)); env.w.stop(); env.go(5000); env.w.start('t-1'); env.w.answer(none);
  assert.equal(env.w.state().answer, none);
  const gone = list(3); gone.players = [row('e2', 'Drew L.', 5000)];
  env.w.answer(list(3)); env.w.answer(gone);
  assert.equal(env.w.state().answer, gone, 'his row is not in the list: nobody else gets the mark');
  for (const players of [null, 'x', [null, 5, {}]]) { env.w.answer(list(4, { players })); assert.deepEqual(env.w.state().answer.players, players); }
});

// ── Whatever happens ───────────────────────────────────────────────────────

test('a stand-in server that answers inside the question', () => {
  let n = 0;
  const env = rig({ emit: () => { n += 1; env.w.answer(list(n)); } });
  env.w.start('t-1');
  assert.equal(env.w.state().answer.players[0].stack, 1001);
  env.go(25000);
  assert.equal(n, 3);
  assert.equal(env.timers.size, 1);
  const off = rig({ emit: () => { off.w.stop(); } });
  off.w.start('t-1');
  assert.deepEqual([off.w.state(), off.timers.size], [EMPTY, 0]);
});

test('a question that cannot be sent does not end the asking', () => {
  let n = 0;
  const env = rig({ emit: () => { n += 1; if (n === 1) throw new Error('no socket'); } });
  assert.throws(() => env.w.start('t-1'), /no socket/);
  env.go(10000);
  assert.equal(n, 2);
});

test('20,000 random steps: never two questions within 700 ms, none in the background, no timer left over', () => {
  let s = 4711;
  const rnd = (n) => { s = (s * 1103515245 + 12345) % 2147483648; return Math.floor((s / 2147483648) * n); };
  const env = rig({ emit: (id) => { env.asked.push([env.t, id]); assert.equal(env.hidden, false); assert.equal(id, env.at); } });
  env.at = null;
  const steps = [
    () => { env.at = `t-${rnd(3)}`; env.w.start(env.at); }, () => { env.at = null; env.w.stop(); },
    () => env.w.answer(list(rnd(99), { tournamentId: `t-${rnd(3)}` })), () => env.w.answer(list(rnd(99), { tournamentId: env.at })), () => env.w.answer(null),
    () => env.w.answer(list(1, { tournamentId: env.at, status: rnd(4) ? 'running' : 'finished' })),
    () => env.w.handShown(`table-1:${rnd(50)}`), () => env.w.setOpen(rnd(2) === 1), () => env.w.wake(),
    () => { env.hidden = !env.hidden; env.w.wake(); }, () => { env.holding = true; }, () => env.release(),
    () => env.go(rnd(900)), () => env.go(rnd(900)), () => env.go(rnd(15000)),
  ];
  for (let i = 0; i < 20000; i++) {
    steps[rnd(steps.length)]();
    const state = env.w.state();
    assert.ok(env.timers.size <= 2, `${env.timers.size} timers`);
    if (!env.at) { assert.equal(env.timers.size, 0); assert.deepEqual(state, EMPTY); }
    assert.equal(state.tournamentId, env.at);
    if (state.answer) { assert.equal(state.answer.tournamentId, env.at); assert.equal(state.slow, false); }
  }
  assert.ok(env.asked.length > 1000);
  env.asked.forEach(([t], i) => { if (i > 0) assert.ok(t - env.asked[i - 1][0] >= 700, `asked at ${env.asked[i - 1][0]} and ${t}`); });
});

// ── The store: the real socket event, the real shown table, the real tab ───

mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1766970000000 });
const clockStart = Date.now();
performance.now = () => Date.now() - clockStart;

const tab = { visibilityState: 'visible', listeners: new Set() };
tab.addEventListener = (type, fn) => { if (type === 'visibilitychange') tab.listeners.add(fn); };
tab.removeEventListener = (type, fn) => { tab.listeners.delete(fn); };
tab.show = (state) => { tab.visibilityState = state; [...tab.listeners].forEach((fn) => fn()); };
globalThis.document = tab;

/** A small store with the app stores' three functions; `writes` = who wrote to it after the test set it up. */
const smallStore = (first) => `
  let state = ${JSON.stringify(first)}; const subs = new Set(); let writes = 0;
  const store = { getState: () => state, subscribe: (fn) => { subs.add(fn); return () => subs.delete(fn); },
    setState: (p) => { writes += 1; store.put(p); }, put: (p) => { const was = state; state = { ...state, ...p }; for (const fn of [...subs]) fn(state, was); },
    get subs() { return subs.size; }, get writes() { return writes; } };`;
const standIn = (code) => `data:text/javascript,${encodeURIComponent(code)}`;
const tableUrl = standIn(`${smallStore({ gameState: null, mySeat: -1, isSpectating: false, connected: false })} export const useTableStore = store;`);
const gameUrl = standIn(`${smallStore({ screen: 'table' })} export const useGameStore = store;`);
const socketUrl = standIn('export const box = { socket: null }; export const getSocket = () => box.socket;');
const stores = new Set(['store/liveStandingsStore.js', 'store/shownTableStore.js'].map((rel) => new URL(rel, SRC).href));
registerHooks({
  resolve(specifier, context, next) {
    if (stores.has(context.parentURL)) {
      if (specifier === './tableStore') return { url: tableUrl, shortCircuit: true };
      if (specifier === './gameStore') return { url: gameUrl, shortCircuit: true };
      if (specifier === '../services/socketService') return { url: socketUrl, shortCircuit: true };
    }
    if (/^\.\.?\//.test(specifier) && !/\.\w+$/.test(specifier) && String(context.parentURL).startsWith(SRC.href)) return next(`${specifier}.js`, context);
    return next(specifier, context);
  },
});
const { useTableStore } = await import(tableUrl);
const { box } = await import(socketUrl);
const { useShownTableStore } = await import(new URL('store/shownTableStore.js', SRC).href);
let shownSubs = 0;
const subscribe = useShownTableStore.subscribe;
useShownTableStore.subscribe = (fn) => { const off = subscribe(fn); shownSubs += 1; return () => { shownSubs -= 1; off(); }; };
/** Who listens: to the table store, to the shown table, to the tab. */
const listening = () => [useTableStore.subs, shownSubs, tab.listeners.size];
const alone = listening();
const S = await import(new URL('store/liveStandingsStore.js', SRC).href);
const afterImport = listening();

/** A socket.io socket as far as this needs one. */
function fakeSocket(connected = true) {
  const handlers = new Map();
  const of = (type) => handlers.get(type) || handlers.set(type, new Set()).get(type);
  return {
    connected, sent: [],
    on(type, fn) { of(type).add(fn); return this; },
    off(type, fn) { if (fn) of(type).delete(fn); else of(type).clear(); return this; },
    emit(type, data) { this.sent.push([type, data]); },
    say(type, data) { [...of(type)].forEach((fn) => fn(data)); },
    heard: (type) => of(type).size,
  };
}
const EV = 'tournamentStandings';
/** (the mocked clock is at the END of a tick while its timers run: small ones) */
const go = (ms) => { for (let left = ms; left > 0; left -= 100) mock.timers.tick(Math.min(100, left)); };
/** What was held for the winner runs in a moment of its own (a microtask). */
const settle = async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); };
const shownStack = () => S.useLiveStandingsStore.getState().answer?.players[0].stack ?? null;

/** The table waits for its next hand. */
const waiting = (n) => ({ gameState: { tableId: 'table-1', handNumber: n, phase: 'WaitingForPlayers', seats: [] } });
/** A table with a connection and nothing of the test before it. */
function fresh(socket = fakeSocket()) {
  go(5000);
  tab.visibilityState = 'visible';
  box.socket = socket;
  useTableStore.put({ ...waiting(1), mySeat: 0, connected: true });
  return socket;
}

test('the store: importing it starts nothing', () => {
  assert.deepEqual(afterImport, alone);
  assert.deepEqual(S.useLiveStandingsStore.getState(), EMPTY);
  assert.equal(box.socket, null);
});

test('the store: he comes to the table, the answers come in, he leaves', async () => {
  const socket = fresh();
  const stop = S.watchStandings('t-1');
  assert.deepEqual(socket.sent, [['getTournamentStandings', { tournamentId: 't-1' }]]);
  assert.equal(socket.heard(EV), 1);
  socket.say(EV, list(1)); await settle();
  assert.deepEqual(S.useLiveStandingsStore.getState(), { tournamentId: 't-1', answer: list(1), open: false, slow: false });
  S.openStandings();
  assert.equal(S.useLiveStandingsStore.getState().open, true);
  go(6000);
  assert.equal(socket.sent.length, 3, 'every 3 seconds');
  S.closeStandings();
  assert.equal(S.useLiveStandingsStore.getState().open, false);
  stop();
  assert.deepEqual(S.useLiveStandingsStore.getState(), EMPTY);
  assert.equal(socket.heard(EV), 0);
  assert.deepEqual(listening(), alone, 'nothing listens any more');
  stop(); stop();
  go(60000); useTableStore.put({ connected: false }); useTableStore.put({ connected: true }); tab.show('visible');
  assert.equal(socket.sent.length, 3);
});

test('the store: the lobby keeps its own listener on the same event', () => {
  const socket = fresh();
  let lobby = 0;
  socket.on(EV, () => { lobby += 1; });
  const stop = S.watchStandings('t-1');
  stop();
  socket.say(EV, null);
  assert.equal(lobby, 1);
});

test('the store: mounted twice (React StrictMode), and a late stop of an earlier table', async () => {
  const socket = fresh();
  S.watchStandings('t-1')();
  const stop = S.watchStandings('t-1');
  assert.equal(socket.heard(EV), 1);
  assert.deepEqual(listening(), alone.map((n) => n + 1), 'everything once');
  go(700);
  assert.equal(socket.sent.length, 2, 'not two at once');
  const second = S.watchStandings('t-2');
  stop();
  assert.equal(S.useLiveStandingsStore.getState().tournamentId, 't-2', 'the stop of the table before does not end this one');
  go(700);
  assert.deepEqual(socket.sent.at(-1), ['getTournamentStandings', { tournamentId: 't-2' }]);
  second();
  assert.deepEqual(listening(), alone);
  const junk = S.watchStandings(null);
  assert.deepEqual(S.useLiveStandingsStore.getState(), EMPTY);
  junk();
  assert.deepEqual(listening(), alone);
});

test('the store: no socket yet, or one without a connection: asked when it is there, never kept for later', async () => {
  fresh(null);
  useTableStore.put({ connected: false });
  const stop = S.watchStandings('t-1');
  const socket = fakeSocket(false);
  box.socket = socket;
  go(10000);
  assert.deepEqual(socket.sent, [], 'socket.io would send all of them together later');
  socket.connected = true; useTableStore.put({ connected: true });
  assert.deepEqual(socket.sent, [], 'not before the table is there again');
  useTableStore.put(waiting(2));
  assert.equal(socket.sent.length, 1);
  socket.say(EV, list(3)); await settle();
  assert.equal(shownStack(), 1003);
  stop();
});

test('the store: the connection dropped and is back: asked with the table\'s first new state, never before he can see it', async () => {
  // (his all-in was called while he was away: the answer would tell him before the table does)
  const socket = fresh();
  const stop = S.watchStandings('t-1');
  S.openStandings();
  socket.say(EV, list(1)); await settle();
  go(2000);
  socket.connected = false; useTableStore.put({ connected: false });
  go(4000);
  const asked = socket.sent.length;
  socket.connected = true; useTableStore.put({ connected: true });
  go(4500);
  assert.equal(socket.sent.length, asked, 'also not by the open list\'s own 3 seconds');
  useTableStore.put({ mySeat: 3 });
  assert.equal(socket.sent.length, asked, 'only a state of the table counts');
  useTableStore.put(waiting(2));
  assert.equal(socket.sent.length, asked + 1);
  assert.equal(socket.heard(EV), 1);
  go(3000);
  assert.equal(socket.sent.length, asked + 2, 'and on as before');
  stop();
});

test('the store: the connection is back and no new state comes: asked all the same, after 5 seconds', () => {
  const socket = fresh();
  const stop = S.watchStandings('t-1');
  socket.connected = false; useTableStore.put({ connected: false });
  go(1000);
  socket.connected = true; useTableStore.put({ connected: true });
  go(4000);
  assert.equal(socket.sent.length, 1);
  go(8000);
  assert.equal(socket.sent.length, 2);
  stop();
});

test('the store: a new socket gets the listener, the old one loses it', async () => {
  const socket = fresh();
  const stop = S.watchStandings('t-1');
  const next = fakeSocket();
  go(2000); useTableStore.put({ connected: false }); box.socket = next; useTableStore.put({ connected: true }); useTableStore.put(waiting(2));
  assert.deepEqual([socket.heard(EV), next.heard(EV), next.sent.length], [0, 1, 1]);
  next.say(EV, list(8)); await settle();
  assert.equal(shownStack(), 1008);
  stop();
  assert.equal(next.heard(EV), 0);
});

test('the store: a hidden tab is quiet, and asks when he is back', () => {
  const socket = fresh();
  const stop = S.watchStandings('t-1');
  go(1000); tab.show('hidden'); go(120000);
  assert.equal(socket.sent.length, 1);
  tab.show('visible');
  assert.equal(socket.sent.length, 2);
  stop();
});

/** The frames of one hand; `timed`: a server that says how long the end of the hand stays. */
const playing = (n, timed) => ({ tableId: 'table-1', handNumber: n, phase: 'Turn', isTournament: true, tournamentId: 't-1', communityCards: [1, 2, 3, 4], seats: [], yourSeat: 0, ...(timed ? { handEndMs: 0 } : {}) });
const ended = (n, timed) => ({
  ...playing(n, timed), phase: 'HandComplete', communityCards: [1, 2, 3, 4, 5], handResult: { winners: [] },
  ...(timed ? { handEndMs: 9000, runoutFrom: 0, runoutStepMs: 1200 } : {}),
});

test('the store: an all-in is turned over: nothing new is shown or asked before the winner is', async () => {
  const socket = fresh();
  useTableStore.put({ gameState: playing(20, true) });
  const stop = S.watchStandings('t-1');
  socket.say(EV, list(1)); go(400); await settle();
  assert.equal(shownStack(), 1001);
  go(2600);
  useTableStore.put({ gameState: ended(20, true) });
  socket.say(EV, list(2)); await settle();
  go(4199); await settle();
  assert.deepEqual([shownStack(), socket.sent.length], [1001, 1], 'three streets and 0.6 seconds');
  go(1); await settle();
  assert.deepEqual([shownStack(), socket.sent.length], [1002, 2], 'the winner is there: the held list, and a new question');
  useTableStore.put({ gameState: { ...ended(20, true), seats: [null] } }); // another frame of the same hand
  go(700); await settle();
  assert.equal(socket.sent.length, 2, 'once for each hand');
  assert.equal(useTableStore.writes, 0, 'the table store is only read');
  stop();
});

test('the store: a server that does not time the end of a hand: asked when the hand is over', async () => {
  const socket = fresh();
  useTableStore.put({ gameState: playing(30, false) });
  const stop = S.watchStandings('t-1');
  socket.say(EV, list(1)); await settle();
  assert.equal(shownStack(), 1001, 'nothing is held there');
  go(3000); useTableStore.put({ gameState: playing(30, false) });
  assert.equal(socket.sent.length, 1);
  useTableStore.put({ gameState: ended(30, false) }); useTableStore.put({ gameState: { ...ended(30, false), pot: 0 } });
  assert.equal(socket.sent.length, 2);
  go(2000); useTableStore.put({ gameState: playing(31, false) }); useTableStore.put({ gameState: ended(31, false) });
  assert.equal(socket.sent.length, 3);
  stop();
  useTableStore.put({ gameState: ended(32, false) });
  assert.equal(socket.sent.length, 3);
});

test('the store: the strip says another number of players left (a bust at another table, a new player): asked at once', () => {
  const socket = fresh();
  const left = (n, more = {}) => ({ gameState: { ...playing(33, true), tournamentClock: n === null ? null : { playersLeft: n }, ...more } });
  useTableStore.put(left(14));
  const stop = S.watchStandings('t-1');
  go(2000); useTableStore.put(left(14, { pot: 300 }));
  assert.equal(socket.sent.length, 1, 'the same number: nothing');
  useTableStore.put(left(13));
  assert.equal(socket.sent.length, 2);
  go(2000); useTableStore.put(left(14));
  assert.equal(socket.sent.length, 3);
  go(2000); useTableStore.put(left(null)); useTableStore.put(left(0)); useTableStore.put({ gameState: null });
  assert.equal(socket.sent.length, 3, 'no number is not a new one');
  useTableStore.put(left(14)); useTableStore.put(left(22, { tournamentId: 't-2' }));
  assert.equal(socket.sent.length, 3, 'the table of another event says nothing about this one');
  stop();
  useTableStore.put(left(12));
  assert.equal(socket.sent.length, 3);
});

test('the store: the server tells him his place (hand-for-hand: a while after his hand): asked at once', async () => {
  const socket = fresh();
  const stop = S.watchStandings('t-1');
  socket.say(EV, list(1)); await settle();
  go(2000); socket.say('eliminatedToSpectator', { tournamentId: 't-2', position: 4 }); socket.say('eliminatedToSpectator', null);
  assert.equal(socket.sent.length, 1, 'another event\'s place, or none at all, says nothing about this one');
  socket.say('eliminatedToSpectator', { tournamentId: 't-1', position: 10 });
  assert.equal(socket.sent.length, 2);
  stop();
  assert.equal(socket.heard('eliminatedToSpectator'), 0);
  socket.say('eliminatedToSpectator', { tournamentId: 't-1', position: 10 }); go(5000);
  assert.equal(socket.sent.length, 2);
});

test('the store: an all-in that busts somebody: the smaller number waits for the winner, and so does the question', async () => {
  const socket = fresh();
  useTableStore.put({ gameState: { ...playing(34, true), tournamentClock: { playersLeft: 14 } } });
  const stop = S.watchStandings('t-1');
  go(3000);
  useTableStore.put({ gameState: { ...ended(34, true), tournamentClock: { playersLeft: 14 } } });
  go(300); useTableStore.put({ gameState: { ...ended(34, true), tournamentClock: { playersLeft: 13 } } });
  go(3800); await settle();
  assert.equal(socket.sent.length, 1);
  go(100); await settle();
  assert.equal(socket.sent.length, 2, 'the winner is there');
  stop();
});

test('the store: he leaves while an answer waits for the winner: it is never shown', async () => {
  const socket = fresh();
  useTableStore.put({ gameState: playing(40, true) });
  const stop = S.watchStandings('t-1');
  go(1000); useTableStore.put({ gameState: ended(40, true) });
  socket.say(EV, list(5));
  stop();
  useTableStore.put({ gameState: null }); go(20000); await settle();
  assert.deepEqual(S.useLiveStandingsStore.getState(), EMPTY);
  assert.deepEqual(listening(), alone);
});
