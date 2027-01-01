// 2027-01-01 (league audit of five nights) - getting the connection back at once.
// src/services/reconnectNow.js with the REAL socket.io-client over a real
// WebSocket, and its "connected but dead" check with a made-up clock.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { io } from 'socket.io-client';
import { miniIo, until } from './helpers/miniIo.mjs';
import {
  ANSWER_MS, createAliveCheck, FIRST_MOMENT_MS, QUIET_MS, RECONNECT_ATTEMPTS, RECONNECT_DELAY_MAX_MS, reconnectNow, TRY_GRACE_MS, watchTries,
} from '../../src/services/reconnectNow.js';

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
  watchTries(sock, { now });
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

test('the tries go on for about five minutes, never more than five seconds (and a half) apart', () => {
  let total = 0;
  for (let n = 0; n < RECONNECT_ATTEMPTS; n += 1) total += Math.min(800 * 2 ** n, RECONNECT_DELAY_MAX_MS);
  assert.ok(total >= 4.5 * 60_000 && total <= 6 * 60_000, `${total / 1000} s`);
});

test('the wiring: no bare emit, no bare connect(), the phone stays awake while he plays a tournament', () => {
  const read = (rel) => fs.readFileSync(new URL(`../../src/${rel}`, import.meta.url), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|[^:'"`\\])\/\/[^\n]*/g, '$1');
  const has = (rel, text) => read(rel).split(text).length - 1;
  assert.equal(has('components/game/GameHUD.jsx', 'useWakeLock(isMyTurn || isMyDraw || (onTournamentSeat && !sittingOutHere));'), 1);
  for (const f of ['components/game/GameHUD.jsx', 'store/tableStore.js']) {
    assert.equal(has(f, "emit('playerBack'") + has(f, "emit('sitOut'"), 0, f);
  }
  assert.equal(has('services/socketService.js', '_socket.connect()'), 1, 'only after the server itself closed it (no pause runs then)');
  assert.equal(has('services/socketAuth.js', 'socket.connect()') + has('App.jsx', 'socket.connect()'), 0);
});

// --- connected but dead ------------------------------------------------------
function world({ table = true } = {}) {
  const w = { t: 1_000_000, timers: [], asks: 0, dead: 0, up: true, visible: true, table, engine: null };
  const engine = () => { const h = new Set(); return { on: (e, f) => h.add(f), off: (e, f) => h.delete(f), say: () => h.forEach((f) => f()), h }; };
  w.alive = createAliveCheck({
    ask: () => { if (!w.table) return false; w.asks += 1; return true; },
    dead: () => { w.dead += 1; },
    connected: () => w.up, visible: () => w.visible, now: () => w.t,
    later: (f, ms) => w.timers.push({ at: w.t + ms, f }),
  });
  w.connect = () => { w.engine = engine(); w.up = true; w.alive.opened(w.engine); return w.engine; };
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
  w.run(900); w.engine.say(); w.run(10_000);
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
  assert.ok(FIRST_MOMENT_MS < 1_000);
});

test('a tap the server always answers: silence after it means the same, a new tap starts its own wait', () => {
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
