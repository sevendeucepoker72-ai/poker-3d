// 2027-01-01 (league audit of five nights) - getting the connection back at once.
// src/services/reconnectNow.js with the REAL socket.io-client over a real
// WebSocket, and its "connected but dead" check with a made-up clock.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { io } from 'socket.io-client';
import { miniIo, until } from './helpers/miniIo.mjs';
import {
  ANSWER_MAX_MS, ANSWER_MS, askServer, createAliveCheck, FIRST_MOMENT_MS, QUIET_IN_HAND_MS, QUIET_MS, RECONNECT_ATTEMPTS, RECONNECT_DELAY_MAX_MS,
  reconnectNow, roundTripOf, TRY_GRACE_MS, watchTries,
} from '../../src/services/reconnectNow.js';
import { seatHintOf } from '../../src/utils/tableFlows.js';

const LONG_PAUSE = { transports: ['websocket'], reconnectionDelay: 15_000, reconnectionDelayMax: 15_000, randomizationFactor: 0 };
const client = (port, opts) => { const s = io(`http://127.0.0.1:${port}`, { forceNew: true, ...LONG_PAUSE, ...opts }); return s; };

test('the phone wakes up in the middle of the pause: connect() does nothing, reconnectNow() connects at once', async () => {
  let srv = await miniIo();
  const { port } = srv;
  const sock = client(port);
  let tokens = 0;
  const heard = [];
  sock.on('hello', (x) => heard.push(x));
  watchTries(sock, { beforeTry: () => { tokens += 1; sock.auth = { token: `t${tokens}` }; } });
  try {
    assert.ok(await until(() => sock.connected));
    await srv.close();
    assert.ok(await until(() => !sock.connected));
    srv = await miniIo({ port });                         // the network is back
    sock.emit('kept', 1);                                 // tapped while disconnected
    sock.connect();
    assert.equal(await until(() => sock.connected, 700), null, 'as it was: socket.io sits out its pause');
    assert.equal(tokens, 0);
    assert.equal(reconnectNow(sock), 'fresh');
    assert.ok(await until(() => sock.connected, 1_500), 'now');
    assert.equal(srv.conns.length, 1, 'one connection');
    assert.deepEqual(srv.last().auth, { token: 't1' }, 'the latest token goes with it');
    assert.ok(await until(() => srv.last().got.length === 1));
    assert.deepEqual(srv.last().got, [['kept', 1]], 'what was waiting goes out');
    srv.last().emit('hello', 'again');
    assert.ok(await until(() => heard.length === 1), 'the same socket: its listeners hear it');
    assert.equal(reconnectNow(sock), 'connected', 'nothing to do');
    assert.equal(reconnectNow(null), 'none');
  } finally { sock.disconnect(); await srv.close(); }
});

test('the question: socket.io answers it, the game does not hear it and this page does not either', async () => {
  const srv = await miniIo();
  const sock = client(srv.port);
  try {
    assert.ok(await until(() => sock.connected));
    const heard = [];
    sock.onAny((ev) => heard.push(ev));
    for (const ev of ['connect', 'disconnect', 'connect_error']) sock.on(ev, () => heard.push(ev));
    let packets = 0;
    sock.io.engine.on('packet', () => { packets += 1; });
    for (let i = 1; i <= 5; i += 1) {
      assert.equal(askServer(sock), true);
      assert.ok(await until(() => packets === i), 'a sign of life');
    }
    assert.equal(srv.last().asked, 5);
    assert.deepEqual([srv.last().got, heard, sock.connected, srv.conns.length], [[], [], true, 1]);
    for (const nothing of [null, {}, { io: {} }, { io: { engine: {} } }]) assert.equal(askServer(nothing), false, 'nothing to ask with: nothing is ever cut');
  } finally { sock.disconnect(); await srv.close(); }
});

test('what the page learns when its dead connection is given up goes into the handshake of that very try', async () => {
  const srv = await miniIo();
  const sock = client(srv.port);
  let learned = 'nothing';
  sock.on('disconnect', () => { learned = 'no seat'; });
  watchTries(sock, { beforeTry: () => { sock.auth = { learned }; } });
  try {
    assert.ok(await until(() => sock.connected));
    assert.equal(reconnectNow(sock, { evenIfConnected: true }), 'fresh');
    assert.ok(await until(() => srv.conns.length === 2 && sock.connected && srv.last().auth));
    assert.deepEqual(srv.last().auth, { learned: 'no seat' });
  } finally { sock.disconnect(); await srv.close(); }
});

test('after a fresh try that fails, socket.io goes on trying by itself', async () => {
  let srv = await miniIo();
  const { port } = srv;
  const sock = client(port, { reconnectionDelay: 200, reconnectionDelayMax: 200 });
  watchTries(sock);
  try {
    assert.ok(await until(() => sock.connected));
    await srv.close();
    assert.ok(await until(() => !sock.connected));
    assert.equal(reconnectNow(sock), 'fresh');             // still no network
    await new Promise((r) => setTimeout(r, 450));
    assert.equal(sock.connected, false);
    srv = await miniIo({ port });
    assert.ok(await until(() => sock.connected, 2_500));
  } finally { sock.disconnect(); await srv.close(); }
});

test('a try that only just began, and the very first one of the page, are left alone', () => {
  const calls = [];
  const on = {};
  const mgr = { _readyState: 'opening', on: (ev, f) => { on[ev] = f; } };
  const sock = { connected: false, io: mgr, connect: () => calls.push('connect'), disconnect: () => calls.push('disconnect') };
  let t = 1_000;
  const now = () => t;
  watchTries(sock, { now, later: () => {} });
  t += 15_000;
  assert.equal(reconnectNow(sock, { now }), 'on_the_wire', 'a slow phone: the page is still opening its first connection');
  on.open();                                                // it had one
  on.reconnect_attempt();
  t += TRY_GRACE_MS - 1;
  assert.equal(reconnectNow(sock, { now }), 'on_the_wire');
  t += 1;
  assert.equal(reconnectNow(sock, { now }), 'fresh', 'that one hangs');
  assert.deepEqual(calls, ['disconnect', 'connect']);
  assert.equal(reconnectNow(sock, { now }), 'on_the_wire', 'visible + pageshow + online arrive together: one try');
  mgr._readyState = 'closed';                               // the pause between two tries
  assert.equal(reconnectNow(sock, { now }), 'fresh');
  const other = { connected: false, io: {}, connect: () => calls.push('plain') };
  assert.equal(reconnectNow(other), 'fresh', 'another client version: connect() as before');
  assert.equal(calls.at(-1), 'plain');
});

test('a try the server just answered is left alone: on a slow line it may be one answer from connected', () => {
  const calls = [];
  const on = {};
  const mgr = { _readyState: 'opening', on: (ev, f) => { on[ev] = f; } };
  const sock = { connected: false, io: mgr, connect: () => calls.push('connect'), disconnect: () => calls.push('disconnect') };
  let t = 1_000;
  const now = () => t;
  const timers = [];
  const run = (ms) => { const end = t + ms; for (;;) { timers.sort((a, b) => a.at - b.at); if (!timers.length || timers[0].at > end) break; const x = timers.shift(); t = Math.max(t, x.at); x.f(); } t = end; };
  watchTries(sock, { now, later: (f, ms) => timers.push({ at: t + ms, f }) });
  assert.equal(roundTripOf(sock, now), 0, 'nothing known yet');
  run(4_500);
  mgr._readyState = 'open';
  on.open();                                                // the page's very first one: the engine is open, the server's word is not here yet
  run(TRY_GRACE_MS - 1);
  assert.equal(reconnectNow(sock, { now }), 'on_the_wire');
  assert.equal(roundTripOf(sock, now), TRY_GRACE_MS - 1, 'one round trip, known when it connects');
  run(1_000);
  assert.equal(timers.length, 0, 'and nothing goes on counting');
  on.reconnect_attempt();                                   // later: a drop, and a new try
  run(5_000);
  on.open();
  run(1_500);
  assert.equal(reconnectNow(sock, { now }), 'on_the_wire', 'a window event 6.5 s into the try, 1.5 s after the engine opened');
  run(TRY_GRACE_MS);
  assert.equal(reconnectNow(sock, { now }), 'fresh', 'that one hangs');
  assert.deepEqual(calls, ['disconnect', 'connect']);
  assert.equal(roundTripOf(null), 0);
  // a quick line, but the phone is busy for two and a half seconds with its first screen: the line is not called slow
  on.open();
  run(40);
  t += 2_500;                                               // (the page does not run)
  assert.ok(roundTripOf(sock, now) <= 400, 'only the time in which it ran');
  on.open();                                                // opened, and never a word: the counting ends by itself
  run(120_000);
  assert.equal(timers.length, 0);
});

test('the tries go on for about five minutes, never more than five seconds (and a half) apart', () => {
  let total = 0;
  for (let n = 0; n < RECONNECT_ATTEMPTS; n += 1) total += Math.min(800 * 2 ** n, RECONNECT_DELAY_MAX_MS);
  assert.ok(total >= 4.5 * 60_000 && total <= 6 * 60_000, `${total / 1000} s`);
});

test('the wiring: no bare emit, no bare connect(), the phone stays awake while he plays a tournament', () => {
  const read = (rel) => fs.readFileSync(new URL(`../../src/${rel}`, import.meta.url), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|[^:'"`\\])\/\/[^\n]*/g, '$1');
  const has = (rel, text) => read(rel).split(text).length - 1;
  assert.equal(has('components/game/GameHUD.jsx', 'useWakeLock(!isAFK && (isMyTurn || isMyDraw || (onTournamentSeat && !sittingOutHere)));'), 1);
  assert.equal(has('components/game/GameHUD.jsx', "const endedHandForRebuy = phase === 'HandComplete' ? `${shownTableIdForRebuy}:${gameState?.handNumber}` : null;"), 1,
    'a hand that is over at the deal follows the last HandComplete directly: the re-buy is once per hand');
  assert.equal(has('components/game/GameHUD.jsx', 'active: isSeated && !sittingOutHere && !heldByTheClock,'), 1, 'ten minutes without a touch are not counted while a tournament is held');
  for (const [f, call] of [
    ['services/tournamentReturn.js', 'sock.emit(RETURN_TO_TOURNAMENT_EVENT, payload, (r) => handleReturnToTournamentResult(r, \'ack\'));\n    checkConnection();'],
    ['components/ui/QualifierLobby.jsx', '});\n    checkConnection();'],
  ]) assert.equal(has(f, call), 1, `${f}: a tap for the seat asks whether the connection is alive`);
  for (const f of ['components/game/GameHUD.jsx', 'store/tableStore.js']) {
    assert.equal(has(f, "emit('playerBack'") + has(f, "emit('sitOut'"), 0, f);
  }
  assert.equal(has('services/socketService.js', '_socket.connect()'), 1, 'only after the server itself closed it (no pause runs then)');
  assert.equal(has('services/socketAuth.js', 'socket.connect()') + has('App.jsx', 'socket.connect()'), 0);
});

test('what the page knows about his seat: seated, in a hand, an extra cash table', () => {
  const gs = (over) => ({ tableId: 'T1', yourSeat: 3, phase: 'Turn', ...over });
  const at = (over, more = {}) => ({ gameState: gs(over), isSpectating: false, ...more });
  const nothing = { seated: false, inHand: false, extra: false };
  assert.deepEqual(seatHintOf(null), nothing);
  assert.deepEqual(seatHintOf({ gameState: null }, 'lobby'), nothing);
  assert.deepEqual(seatHintOf(at({})), { seated: true, inHand: true, extra: false });
  assert.deepEqual(seatHintOf(at({}), 'lobby'), { seated: true, inHand: false, extra: false }, 'in the lobby with his seat still known');
  assert.deepEqual(seatHintOf(at({ yourSeat: -1 })), nothing, 'watching');
  assert.deepEqual(seatHintOf(at({ isSpectator: true })), nothing);
  assert.deepEqual(seatHintOf(at({}, { isSpectating: true })), nothing);
  for (const over of [{ phase: 'WaitingForPlayers' }, { phase: undefined }, { tournamentClock: { paused: true } }]) {
    assert.deepEqual(seatHintOf(at(over)), { seated: true, inHand: false, extra: false }, JSON.stringify(over));
  }
  assert.equal(seatHintOf(at({ tournamentClock: { paused: false } })).inHand, true);
  // a break, and the ten minutes before the first cards: from 30 s before its end, and when it should be over by now
  const end = 1_900_000_000_000;
  for (const field of ['resumesAt', 'dealsAt']) {
    const held = (left, more) => seatHintOf(at({ phase: 'WaitingForPlayers', tournamentClock: { paused: true, [field]: end, ...more } }), 'table', end - left).inHand;
    assert.deepEqual([held(300_000), held(31_000), held(29_000), held(0), held(-120_000)], [false, false, true, true, true], field);
    assert.deepEqual([held(-9_000, { skewMs: 60_000 }), held(-31_000, { skewMs: 60_000 })], [false, true], 'the server\'s clock counts');
  }
  const tabs = (extraSeat) => new Map([['T1', at({})], ['T2', { ...at({ tableId: 'T2', yourSeat: extraSeat }), extra: true }]]);
  assert.deepEqual(seatHintOf(at({}, { activeTables: tabs(5) })), { seated: true, inHand: true, extra: true });
  assert.equal(seatHintOf(at({}, { activeTables: tabs(-1) })).extra, false, 'only watched');
  assert.equal(seatHintOf({ gameState: null, activeTables: tabs(5) }, 'lobby').seated, true, 'the other table tab');
});

// --- connected but dead ------------------------------------------------------
function world({ table = true, ...rules } = {}) {
  const w = { t: 1_000_000, timers: [], asks: 0, dead: 0, up: true, visible: true, table, engine: null };
  const engine = () => { const h = new Set(); return { on: (e, f) => h.add(f), off: (e, f) => h.delete(f), say: () => h.forEach((f) => f()), h }; };
  w.alive = createAliveCheck({
    ask: () => { if (!w.table) return false; w.asks += 1; return true; },
    dead: () => { w.dead += 1; },
    connected: () => w.up, visible: () => w.visible, now: () => w.t,
    later: (f, ms) => w.timers.push({ at: w.t + ms, f }),
    ...rules,
  });
  w.connect = (roundTrip) => { w.engine = engine(); w.up = true; w.alive.opened(w.engine, roundTrip); return w.engine; };
  w.sleep = (ms) => { w.t += ms; };                          // the page sleeps: no timer runs
  w.run = (ms) => {
    const end = w.t + ms;
    for (;;) {
      w.timers.sort((a, b) => a.at - b.at);
      if (!w.timers.length || w.timers[0].at > end) break;
      const next = w.timers.shift();
      w.t = Math.max(w.t, next.at);
      next.f();
    }
    w.t = end;
  };
  w.connect();
  return w;
}

test('a live connection that answers is never cut; a dead one is, in a good four seconds', () => {
  const w = world();
  assert.equal(w.alive.check(), true);
  w.run(FIRST_MOMENT_MS); w.engine.say(); w.run(10_000);
  assert.deepEqual([w.asks, w.dead], [1, 0]);
  w.alive.check();
  w.run(ANSWER_MS + 249);
  assert.equal(w.dead, 0);
  w.run(1);
  assert.equal(w.dead, 1);
  // the fresh connection: the old one's packets mean nothing, its questions are over
  const old = w.engine;
  w.connect();
  assert.equal(old.h.size, 0);
  w.run(20_000);
  assert.equal(w.dead, 1);
});

test('what was still waiting in the phone is not an answer: asked once more', () => {
  const w = world();
  w.alive.check(); w.run(20); w.engine.say();               // read on waking up, then nothing
  w.run(ANSWER_MS + 250);
  assert.deepEqual([w.asks, w.dead], [2, 0]);
  w.run(ANSWER_MS + 250);
  assert.equal(w.dead, 1);
  const quick = world();                                    // a quick live connection: two questions, no more
  quick.alive.check(); quick.run(40); quick.engine.say(); quick.run(ANSWER_MS + 220);
  assert.equal(quick.asks, 2);
  quick.run(40); quick.engine.say(); quick.run(ANSWER_MS * 3);
  assert.deepEqual([quick.asks, quick.dead], [2, 0]);
  const slow = world();                                     // a slow phone: a second and a half until the last old one is drawn
  slow.alive.check();
  for (let n = 0; n < 15; n += 1) { slow.run(100); slow.engine.say(); }
  slow.run(ANSWER_MS * 2 + 500);
  assert.equal(slow.dead, 1);
  assert.ok(FIRST_MOMENT_MS < ANSWER_MS);
});

test('a tap the server always answers: silence after it means the same', () => {
  const w = world({ table: false });
  w.alive.sent(); w.run(1_000); w.engine.say(); w.run(10_000);
  assert.equal(w.dead, 0);
  w.alive.check();                                          // nothing to ask for: nothing waits
  w.run(10_000);
  assert.deepEqual([w.asks, w.dead], [0, 0]);
  w.alive.sent(); w.run(3_000); w.engine.say(); w.run(500);
  w.alive.sent();                                           // heard before this one, not after it
  w.run(ANSWER_MS + 249);
  assert.equal(w.dead, 0);
  w.run(1);
  assert.equal(w.dead, 1);
});

test('he taps again and again because nothing happens: the first tap still counts', () => {
  for (const every of [300, 1_000, 2_000, 3_000, 4_000]) {
    const w = world();
    w.run(100);
    const from = w.t;
    while (!w.dead && w.t < from + 20_000) { w.alive.sent(); w.run(every); }
    assert.equal(w.dead, 1, `a tap every ${every} ms`);
    assert.ok(w.t - from <= ANSWER_MS + 250 + every, `every ${every} ms: ${w.t - from} ms`);
    w.connect();                                            // the old taps' waits say nothing about the fresh connection
    w.run(20_000);
    assert.equal(w.dead, 1, 'one fresh connection, not one per tap');
  }
  const answered = world();                                 // a living line: any number of taps
  for (let n = 0; n < 30; n += 1) { answered.alive.sent(); answered.run(500); answered.engine.say(); answered.run(500); }
  for (let n = 0; n < 40; n += 1) { const q = answered.asks; answered.run(500); if (answered.asks > q) answered.engine.say(); }
  assert.equal(answered.dead, 0);
  assert.ok(answered.asks <= 12, `${answered.asks} questions for 30 taps`);
});

test('a slow line gets three of its own round trips, a quick one four seconds, none more than twelve', () => {
  const cutAfter = (roundTrip) => {
    const w = world();
    w.connect(roundTrip);
    w.run(100);
    w.alive.check();
    const from = w.t;
    while (!w.dead && w.t < from + 60_000) w.run(50);
    return w.t - from - 250;
  };
  assert.equal(cutAfter(0), ANSWER_MS);
  assert.equal(cutAfter(80), ANSWER_MS);
  assert.equal(cutAfter(2_000), 6_000);
  assert.equal(cutAfter(30_000), ANSWER_MAX_MS, 'one slow moment while connecting must not switch the check off');
  const w = world();                                        // five seconds there and back: every answer comes, nothing is cut
  w.connect(5_000);
  for (let n = 0; n < 6; n += 1) { w.alive.sent(); w.run(5_000); w.engine.say(); w.run(3_000); }
  w.run(20_000);
  assert.equal(w.dead, 0);
  w.connect(0);                                             // the next connection is quick again
  w.run(100); w.alive.check(); w.run(ANSWER_MS + 250);
  assert.equal(w.dead, 1);
});

test('while a hand is played a silence is asked about after six seconds: a turn is only twenty long', () => {
  let inHand = true;
  const w = world({ quietMs: () => (inHand ? QUIET_IN_HAND_MS : QUIET_MS) });
  const from = w.t;
  while (!w.dead && w.t < from + 40_000) { w.run(2_000); w.alive.tick(); }
  assert.ok(w.t - from <= QUIET_IN_HAND_MS + 2_000 + ANSWER_MS + 250 + 2_000, `${w.t - from} ms`);
  const calm = world({ quietMs: () => (inHand ? QUIET_IN_HAND_MS : QUIET_MS) });
  inHand = false;                                           // a break: a ping every 20 s is enough
  for (let s = 0; s < 120; s += 2) { calm.run(2_000); if (s % 20 === 0) calm.engine.say(); calm.alive.tick(); }
  assert.deepEqual([calm.asks, calm.dead], [0, 0]);
  inHand = true;                                            // somebody thinks for 20 s: asked a few times, answered, never cut
  for (let s = 0; s < 20; s += 2) { const n = calm.asks; calm.run(2_000); calm.alive.tick(); if (calm.asks > n) { calm.run(100); calm.engine.say(); } }
  assert.ok(calm.asks >= 1 && calm.asks <= 6, `${calm.asks} questions`);
  assert.equal(calm.dead, 0);
});

test('"not yet": the one big answer, or an extra cash table, gives a silent line more time, not for ever', () => {
  const w = world({ notYet: (silent, waits) => silent < 2 * waits });
  const from = w.t;
  w.alive.check();
  w.run(ANSWER_MS + 250);
  assert.deepEqual([w.asks, w.dead], [2, 0], 'asked once more instead');
  w.run(1_500); w.engine.say(); w.run(20_000);              // the stall was six seconds long
  assert.equal(w.dead, 0);
  assert.ok(w.t > from);
  w.alive.check();
  w.run(ANSWER_MS * 2 + 500);
  assert.equal(w.dead, 1, 'silent twice as long: dead after all');
  // and it counts from the first unanswered question, also when a tap comes in between
  const taps = world({ notYet: (silent, waits) => silent < 2 * waits });
  const t0 = taps.t;
  while (!taps.dead && taps.t < t0 + 40_000) { taps.alive.sent(); taps.run(1_000); }
  assert.equal(taps.dead, 1);
  assert.ok(taps.t - t0 <= 2 * (ANSWER_MS + 250) + 1_500, `${taps.t - t0} ms`);
});

test('quiet longer than a ping takes: asked; hidden, asleep or already down: never cut', () => {
  const w = world();
  for (let s = 0; s < 120; s += 4) { w.run(4_000); if (s % 20 === 0) w.engine.say(); w.alive.tick(); }
  assert.deepEqual([w.asks, w.dead], [0, 0], 'a ping every 20 s is enough');
  w.run(QUIET_MS); w.alive.tick();
  assert.equal(w.asks, 1);
  w.visible = false; w.run(10_000);
  assert.equal(w.dead, 0, 'hidden meanwhile: asked when he is back');
  w.alive.tick(); assert.equal(w.asks, 1);
  w.visible = true;
  w.alive.check();                                          // he is back, and the page sleeps for a minute
  w.sleep(60_000); w.run(300);
  assert.deepEqual([w.asks, w.dead], [3, 0], 'a late timer proves nothing: asked again');
  w.run(ANSWER_MS + 250);
  assert.equal(w.dead, 1);
  const down = world();
  down.alive.check(); down.up = false; down.run(10_000);
  assert.equal(down.dead, 0, 'it ended by itself');
  assert.equal(down.alive.check(), false);
});
