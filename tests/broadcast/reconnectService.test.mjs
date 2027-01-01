// 2027-01-01 (league audit of five nights) - a tap is not lost with the connection.
// The REAL src/services/socketService.js (through vite), the real socket.io-client
// and a few lines of game server over a real WebSocket. The four seconds without an
// answer run as 400 ms here (the only thing that is not real).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { miniIo, until } from './helpers/miniIo.mjs';

const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
const srv = await miniIo({
  onEvent: (c, ev, p) => {
    if (ev === 'requestState') c.emit('gameState', { full: true, state: { tableId: 'T1', stateVersion: c.version ?? 7 } });
  },
});

// --- a page ------------------------------------------------------------------
const store = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; };
const listeners = { document: {}, window: {} };
const listen = (where) => (ev, f) => { (listeners[where][ev] ||= []).push(f); };
const dropped = [];
globalThis.document = { visibilityState: 'visible', addEventListener: listen('document'), removeEventListener() {} };
globalThis.window = {
  addEventListener: listen('window'), removeEventListener() {}, localStorage: store(), sessionStorage: store(),
  dispatchEvent: (e) => { if (e.type === 'poker:queued-action-dropped') dropped.push(e.detail); return true; },
};
const comesBack = () => { for (const f of listeners.document.visibilitychange) f(); for (const f of listeners.window.pageshow) f(); };

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const CACHE = fs.mkdtempSync(path.join(os.tmpdir(), 'apk-reconnect-'));
process.env.VITE_SERVER_URL = `http://127.0.0.1:${srv.port}`;
const vite = await createServer({
  configFile: false, root: ROOT, cacheDir: CACHE, logLevel: 'error',
  server: { middlewareMode: true, hmr: false, watch: null, preTransformRequests: false },
  optimizeDeps: { noDiscovery: true, include: [] },
  appType: 'custom',
});
const realNow = Date.now;
let jump = 0;                                              // time that passes at once (the module keeps the clock it finds here)
Date.now = () => realNow() + jump;
const real = { setTimeout: globalThis.setTimeout, setInterval: globalThis.setInterval, log: console.log, warn: console.warn };
globalThis.setTimeout = (f, ms, ...a) => real.setTimeout(f, ms === 4_000 ? 400 : ms, ...a);
globalThis.setInterval = (f, ms, ...a) => { const t = real.setInterval(f, ms, ...a); t.unref(); return t; };
const S = await vite.ssrLoadModule('/src/services/socketService.js');
globalThis.setTimeout = real.setTimeout;
globalThis.setInterval = real.setInterval;
console.log = () => {}; console.warn = () => {};
after(async () => {
  console.log = real.log; console.warn = real.warn;
  S.getSocket()?.disconnect();
  await srv.close(); await vite.close();
  fs.rmSync(CACHE, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
});

S.setResyncHint(() => ({ tableId: 'T1', wasSeated: true }));
const sock = S.connectToServer();
const actions = (c) => c.got.filter(([ev]) => ev === 'action').map(([, a]) => a);
const sent = (c, ev) => c.got.filter(([e]) => e === ev).map(([, a]) => a);
/** The server's side of a sign-in that finds his seat. */
const seatBack = (c, over = {}) => { c.emit('reconnectedToTable', { tableId: 'T1', seatIndex: 3, sittingOut: false, ...over }); c.emit('loginResult', { success: true }); };

test('a tap on a connection that is dead without knowing it: a fresh connection, and the same tap once the seat is back', async () => {
  assert.ok(await until(() => sock.connected));
  const first = srv.last();
  assert.deepEqual(first.auth, { previous: [] }, 'the page had no connection before, and says so: a page that says nothing is an older app');
  first.silent = true;
  const r = S.emitPlayerAction('call', 200, 7);
  assert.equal(r.sent, true, 'it looked connected');
  const t = await until(() => srv.conns.length === 2);
  assert.ok(t && t < 1_500, `a fresh connection by itself (${t} ms)`);
  const next = srv.last();
  assert.ok(await until(() => sock.connected && next.auth));
  assert.deepEqual(next.auth.previous, [first.sid], 'it names the connection this page will never use again');
  assert.equal(S.hasPendingAction(), true);
  await wait(60);
  assert.deepEqual(actions(next), [], 'never before the seat is back');
  seatBack(next);
  assert.ok(await until(() => actions(next).length === 1));
  assert.deepEqual(actions(next)[0], { type: 'call', amount: 200, nonce: r.nonce, stateVersion: 7 }, 'the same tap: same nonce');
  next.emit('gameState', { full: false, delta: { stateVersion: 8 } });
  await wait(50);
  assert.equal(S.hasPendingAction(), false);
  assert.deepEqual(dropped, []);
});

test('answered taps are never sent again, whatever happens to the connection afterwards', async () => {
  for (const answer of [
    (c) => c.emit('gameState', { full: false, delta: { stateVersion: 9 } }),
    (c) => c.emit('error', { message: 'Not your turn' }),
  ]) {
    const c = srv.last();
    S.emitPlayerAction('fold', undefined, 8);
    assert.ok(await until(() => actions(c).some((a) => a.type === 'fold')));
    answer(c);
    await wait(40);
    const n = srv.conns.length;
    c.ws.terminate();
    assert.ok(await until(() => srv.conns.length === n + 1 && sock.connected && srv.last().auth, 4_000));
    seatBack(srv.last());
    await wait(80);
    assert.deepEqual(actions(srv.last()), []);
  }
  assert.deepEqual(dropped, [], 'and no "was not sent" notice');
});

test('a frame that says nothing new is no answer: the tap goes out again', async () => {
  const c = srv.last();
  const r = S.emitPlayerAction('check', undefined, 9);
  assert.ok(await until(() => actions(c).length === 1));
  c.emit('gameState', { full: false, delta: { stateVersion: 9, pot: 50 } });
  await wait(30);
  const n = srv.conns.length;
  c.ws.terminate();
  assert.ok(await until(() => srv.conns.length === n + 1 && sock.connected && srv.last().auth, 4_000));
  const next = srv.last();
  // his seat is still held by the connection that died: it comes a little later than the sign-in's answer
  next.emit('seatHeldByOldConnection', { tableId: 'T1', seatIndex: 3 });
  next.emit('loginResult', { success: true });
  await wait(60);
  assert.equal(S.hasPendingAction(), true, 'kept');
  assert.equal(S.emitPlayerAction('raise', 400, 9).queued, true, 'a new tap waits for the seat too');
  next.emit('reconnectedToTable', { tableId: 'T1', seatIndex: 3, sittingOut: false });
  assert.ok(await until(() => actions(next).length === 1));
  assert.equal(actions(next)[0].type, 'raise', 'the last tap counts');
  assert.notEqual(actions(next)[0].nonce, r.nonce);
  next.emit('gameState', { full: true, state: { tableId: 'T1', stateVersion: 10 } });
  await wait(30);
  assert.deepEqual(dropped, []);
});

test('while the older connection is asked he sits down somewhere else: his taps there go out at once', async () => {
  const c = srv.last();
  const n = srv.conns.length;
  c.ws.terminate();
  assert.ok(await until(() => srv.conns.length === n + 1 && sock.connected && srv.last().auth, 4_000));
  const next = srv.last();
  next.emit('seatHeldByOldConnection', { tableId: 'T1', seatIndex: 3 });
  next.emit('loginResult', { success: true });
  next.emit('gameState', { full: true, state: { tableId: 'T1', stateVersion: 10, yourSeat: -1, isSpectator: true } });
  await wait(40);
  assert.equal(S.emitPlayerAction('call', 5, 10).queued, true, 'only watching: still waiting for the seat');
  next.emit('gameState', { full: true, state: { tableId: 'T9', stateVersion: 10, yourSeat: 2 } });
  await wait(40);
  assert.deepEqual(actions(next), [], 'the tap was for T1: not played at T9');
  next.emit('gameState', { full: true, state: { tableId: 'T1', stateVersion: 10, yourSeat: 2 } });
  assert.ok(await until(() => actions(next).length === 1), 'seated at T1 another way: sent');
  assert.equal(S.emitPlayerAction('fold', undefined, 10).sent, true, 'and nothing waits any more');
  next.emit('gameState', { full: true, state: { tableId: 'T1', stateVersion: 11, yourSeat: 2 } });
  await wait(30);
  assert.deepEqual(dropped, []);
  // (the next tests count decisions from 10)
});

test('back at ANOTHER table, or no seat at all: the tap is not played, and he is told', async () => {
  const lose = async () => {
    const c = srv.last();
    S.emitPlayerAction('call', 10, 10);
    assert.ok(await until(() => actions(c).some((a) => a.amount === 10)));
    const n = srv.conns.length;
    c.ws.terminate();
    assert.ok(await until(() => srv.conns.length === n + 1 && sock.connected && srv.last().auth, 4_000));
    return srv.last();
  };
  let c = await lose();
  seatBack(c, { tableId: 'T2' });
  await wait(60);
  assert.deepEqual(actions(c), []);
  assert.deepEqual(dropped.splice(0), [{ type: 'call', reason: 'other_table', wentOut: true }], 'it had gone out: it may have counted');
  c = await lose();
  c.emit('loginResult', { success: true });
  await wait(60);
  assert.deepEqual(actions(c), []);
  assert.deepEqual(dropped.splice(0), [{ type: 'call', reason: 'no_seat_restored', wentOut: true }]);
  // tapped while there was no connection at all: it never went out, and that is what he is told
  const n = srv.conns.length;
  c.ws.terminate();
  assert.ok(await until(() => !sock.connected));
  assert.equal(S.emitPlayerAction('call', 10, 10).queued, true);
  assert.ok(await until(() => srv.conns.length === n + 1 && sock.connected && srv.last().auth, 4_000));
  srv.last().emit('loginResult', { success: true });
  await wait(60);
  assert.deepEqual(dropped.splice(0), [{ type: 'call', reason: 'no_seat_restored' }]);
});

test('"I\'m back" on a dead connection is sent again once the seat is back; an answered one is not', async () => {
  const c = srv.last();
  c.silent = true;
  S.emitSeatWish('playerBack', {});
  const n = srv.conns.length;
  assert.ok(await until(() => srv.conns.length === n + 1 && sock.connected && srv.last().auth, 4_000));
  const next = srv.last();
  assert.deepEqual(sent(next, 'playerBack'), [], 'not before the seat is back');
  seatBack(next, { sittingOut: true });
  assert.ok(await until(() => sent(next, 'playerBack').length === 1));
  next.emit('sitOutToggled', { sittingOut: false, reason: 'back', tableId: 'T1' });
  await wait(40);
  next.ws.terminate();
  // tapped while disconnected: kept as well (it used to go out before the sign-in)
  assert.ok(await until(() => !sock.connected));
  S.emitSeatWish('sitOut', { sittingOut: true });
  assert.ok(await until(() => srv.conns.length === n + 2 && sock.connected && srv.last().auth, 4_000));
  const third = srv.last();
  await wait(40);
  assert.deepEqual(sent(third, 'sitOut'), []);
  seatBack(third);
  assert.ok(await until(() => sent(third, 'sitOut').length === 1));
  assert.deepEqual([sent(third, 'sitOut')[0], sent(third, 'playerBack')], [{ sittingOut: true }, []]);
  third.emit('sitOutToggled', { sittingOut: true, tableId: 'T1' });
  await wait(40);
});

test('the app comes back to the front: a dead connection is found out, a live one is only asked', async () => {
  const c = srv.last();
  const n = srv.conns.length;
  const before = { asked: c.asked, got: c.got.length };
  comesBack();
  assert.ok(await until(() => c.asked > before.asked));
  await wait(1_500);                                       // (a quick answer is asked for once more)
  assert.equal(srv.conns.length, n, 'alive: nothing happens');
  assert.ok(c.asked - before.asked <= 2, `${c.asked - before.asked} questions`);
  assert.deepEqual(c.got.slice(before.got), [['requestState', { tableId: 'T1', wasSeated: true }], ['requestState', { tableId: 'T1', wasSeated: true }]],
    'and the picture of the table once for each of the two window events, as always');
  c.silent = true;
  comesBack();
  const t = await until(() => srv.conns.length === n + 1, 2_000);
  assert.ok(t && t < 1_500, `${t} ms`);
  assert.ok(await until(() => sock.connected && srv.last().auth));
});

test('down, with socket.io sitting out its pause: back to the front = a new try at once', async () => {
  const c = srv.last();
  const n = srv.conns.length;
  sock.io.reconnectionDelay(9_000); sock.io.reconnectionDelayMax(9_000); sock.io.randomizationFactor(0);
  c.ws.terminate();
  assert.ok(await until(() => !sock.connected));
  await wait(200);
  assert.equal(srv.conns.length, n);
  comesBack();
  const t = await until(() => srv.conns.length === n + 1, 2_000);
  assert.ok(t && t < 1_000, `${t} ms`);
  assert.ok(await until(() => sock.connected && srv.last().auth));
  const said = srv.last().auth.previous;
  assert.equal(said.at(-1), c.sid);
  assert.ok(said.length <= 12 && new Set(said).size === said.length, `${said.length} of its own connections, each once`);
});

/** The network drops and comes back: the page's next connection. */
const nextConnection = async () => {
  const n = srv.conns.length;
  sock.io.reconnectionDelay(50); sock.io.reconnectionDelayMax(50);
  srv.last().ws.terminate();
  assert.ok(await until(() => srv.conns.length === n + 1 && sock.connected && srv.last().auth, 4_000));
  return srv.last();
};

test('in the lobby too, and after a tap for the seat there: a dead connection is found out', async () => {
  S.setResyncHint(() => null);                              // no table on the screen
  let c = srv.last();
  let n = srv.conns.length;
  const asked = c.asked;
  comesBack();
  assert.ok(await until(() => c.asked > asked), 'asked');
  await wait(1_500);
  assert.equal(srv.conns.length, n, 'alive: nothing happens');
  c.silent = true;
  comesBack();
  assert.ok(await until(() => srv.conns.length === n + 1 && sock.connected && srv.last().auth, 2_500));
  c = srv.last(); n = srv.conns.length;
  c.silent = true;
  S.checkConnection();                                      // "Go to my table"
  assert.ok(await until(() => srv.conns.length === n + 1 && sock.connected && srv.last().auth, 2_500));
  S.setResyncHint(() => ({ tableId: 'T1', wasSeated: true }));
});

test('a quiet table is asked about without touching the game: no picture of the table, no list, no event at all', async () => {
  S.setSeatHint(() => ({ seated: true, inHand: true }));
  try {
    const c = await nextConnection();
    const n = srv.conns.length;
    for (let i = 0; i < 2; i += 1) {
      const { asked } = c;
      jump += 6_100;                                       // nothing heard for six seconds of a hand
      assert.ok(await until(() => c.asked > asked, 3_000), 'asked');
      await wait(1_500);                                   // (a quick answer is asked for once more)
    }
    const { asked } = c;
    S.emitSeatWish('playerBack', {});
    S.checkConnection();
    assert.ok(await until(() => c.asked > asked), 'a tap for the seat asks too');
    await wait(900);
    assert.deepEqual(c.got, [['playerBack', {}]], 'the game hears only what he tapped (a full table state while a result is up ran its banner and his hand count twice)');
    assert.equal(srv.conns.length, n, 'alive: nothing happens');
    c.emit('sitOutToggled', { sittingOut: false });
    await wait(30);
  } finally { S.setSeatHint(null); }
});

test('Sit Out / I\'m back after a drop: the newest goes last, and a Sit Out for a table that is gone never reaches the seat he has', async () => {
  const wishes = (c) => c.got.filter(([ev]) => ev === 'sitOut' || ev === 'playerBack');
  const on = async (taps, seat) => {
    await nextConnection();                                 // (one that began with the true clock)
    srv.last().ws.terminate();
    assert.ok(await until(() => !sock.connected));
    const n = srv.conns.length;
    for (const [ev, p] of taps) S.emitSeatWish(ev, p);
    assert.ok(await until(() => srv.conns.length === n + 1 && sock.connected && srv.last().auth, 4_000));
    const c = srv.last();
    seatBack(c, seat);
    await wait(80);
    const got = wishes(c);
    c.emit('sitOutToggled', { sittingOut: false });
    for (const [, p] of taps) if (p.tableId) c.emit('sitOutToggled', { sittingOut: false, tableId: p.tableId });
    await wait(30);
    return got;
  };
  const OUT = { sittingOut: true };
  assert.deepEqual(await on([['sitOut', { ...OUT, tableId: 'X9' }], ['sitOut', { ...OUT, tableId: 'T1' }], ['playerBack', { tableId: 'T1' }]]),
    [['playerBack', { tableId: 'T1' }]], 'X9 was an extra cash table: it ended with the connection');
  assert.deepEqual(await on([['sitOut', OUT], ['playerBack', { tableId: 'T1' }], ['sitOut', OUT]]),
    [['playerBack', { tableId: 'T1' }], ['sitOut', OUT]], 'his last word is the one that counts');
  assert.deepEqual(await on([['playerBack', { tableId: 'T1' }]], { tableId: 'T2' }),
    [['playerBack', { tableId: 'T1' }]], 'the tournament moved him meanwhile: he is back at the new table (the server knows his seat)');
  // (one table open: the tap names no table)
  assert.deepEqual(await on([['sitOut', OUT]], { tableId: 'LEAGUE' }), [], 'tapped at his cash table T1, and the league has started: it is not sent to the league seat');
  assert.deepEqual(await on([['sitOut', OUT]]), [['sitOut', OUT]], 'back at the same table: sent');
});

test('an idle window whose line died without a word (found by its own question) says it had no seat on that very try', async () => {
  const clock = Date.now;
  let skip = 0;
  Date.now = () => clock() + skip;
  S.setResyncHint(() => null);                              // in the lobby
  let hint = { seated: false };
  S.setSeatHint(() => hint);
  const signedIn = async (c) => { c.emit('loginResult', { success: true }); await wait(30); skip += 11_000; };
  const foundDead = async () => {
    const n = srv.conns.length;
    srv.last().silent = true;
    comesBack();
    assert.ok(await until(() => srv.conns.length === n + 1 && sock.connected && srv.last().auth, 3_000));
    return srv.last();
  };
  try {
    await signedIn(await nextConnection());
    let c = await foundDead();
    assert.equal(c.auth.seated, false, 'signed in for a while, and no seat (old: only from the next try on)');
    hint = { seated: true };                                // he sat down here after all
    await signedIn(c);
    c = await foundDead();
    assert.equal('seated' in c.auth, false, 'it has one');
  } finally {
    Date.now = clock;
    S.setSeatHint(null);
    S.setResyncHint(() => ({ tableId: 'T1', wasSeated: true }));
  }
});

test('an idle window that comes back by itself says it had no seat; one that may have a seat never says so', async () => {
  const clock = Date.now;
  let skip = 0;
  Date.now = () => clock() + skip;
  let hint = { seated: false };
  S.setSeatHint(() => hint);
  const signedIn = async (c, sec) => { c.emit('loginResult', { success: true }); await wait(30); skip += sec * 1_000; };
  try {
    let c = await nextConnection();
    await signedIn(c, 9);
    c = await nextConnection();
    assert.equal('seated' in c.auth, false, 'signed in only just now: the seat may still be on its way');
    await signedIn(c, 11);
    c = await nextConnection();
    assert.equal(c.auth.seated, false, 'signed in for a while, and no seat');
    c = await nextConnection();
    assert.equal(c.auth.seated, false, 'it broke again before the sign-in got through: still the same page');
    c.emit('seatHeldByOldConnection', { tableId: 'T1', seatIndex: 3 });
    await signedIn(c, 11);
    c = await nextConnection();
    assert.equal('seated' in c.auth, false, 'the server promised it one');
    c.emit('seatHeldByOldConnection', { tableId: 'T1', seatIndex: 3 });
    await signedIn(c, 16);
    c = await nextConnection();
    assert.equal(c.auth.seated, false, 'promised, but it never came: the older connection is alive (this window was opened while he plays on his phone)');
    await signedIn(c, 11);
    hint = { seated: true };
    c = await nextConnection();
    assert.equal('seated' in c.auth, false, 'it has one');
    await signedIn(c, 11);
    hint = {};
    c = await nextConnection();
    assert.equal('seated' in c.auth, false, 'it does not know');
    await signedIn(c, 11);
    S.setSeatHint(() => { throw new Error('stores are gone'); });
    c = await nextConnection();
    assert.equal('seated' in c.auth, false, 'nobody can say');
    S.setSeatHint(() => ({ seated: false }));
    await signedIn(c, 11);
    c = await nextConnection();
    assert.equal(c.auth.seated, false);
    hint = { seated: true };                                // he sits down after all
    S.setSeatHint(() => hint);
    c = await nextConnection();
    assert.equal('seated' in c.auth, false);
  } finally { Date.now = clock; S.setSeatHint(null); }
});

test('his saved hands are on their way, one big answer that is silent until all of it is here: the line is not cut', async () => {
  const c = await nextConnection();                         // (one that began with the true clock)
  const n = srv.conns.length;
  assert.ok(sock.connected);
  sock.emit('getDurableState');
  assert.ok(await until(() => sent(c, 'getDurableState').length === 1));
  c.silent = true;
  S.emitPlayerAction('call', 1, 20);
  await wait(1_600);
  assert.equal(srv.conns.length, n, 'asked again, not cut');
  c.silent = false;
  c.emit('durableState', {});
  c.emit('gameState', { full: false, delta: { stateVersion: 21 } });
  await wait(900);
  assert.equal(srv.conns.length, n);
  c.silent = true;                                          // it has arrived: silence is silence again
  S.checkConnection();
  assert.ok(await until(() => srv.conns.length === n + 1 && sock.connected && srv.last().auth, 2_500));
  assert.deepEqual(dropped, []);
});

test('an extra cash table ends with the connection: a silent line gets longer before it is cut', async () => {
  let extra = true;
  S.setSeatHint(() => ({ seated: true, extra }));
  const c = srv.last();
  const n = srv.conns.length;
  c.silent = true;
  comesBack();
  await wait(1_600);
  assert.equal(srv.conns.length, n, 'asked again, not cut (twice the time: reconnectNow.test.mjs)');
  extra = false;
  assert.ok(await until(() => srv.conns.length === n + 1 && sock.connected && srv.last().auth, 2_500), 'without one: cut');
  S.setSeatHint(null);
});

test('a sign-out carries nothing over to the next person', async () => {
  S.setSeatHint(() => ({ seated: false }));
  const c = srv.last();
  c.silent = true;
  S.emitPlayerAction('allIn', undefined, 11);
  S.emitSeatWish('playerBack', {});
  const n = srv.conns.length;
  S.disconnect();
  assert.ok(await until(() => srv.conns.length === n + 1 && sock.connected && srv.last().auth, 4_000));
  assert.equal(S.hasPendingAction(), false);
  assert.deepEqual(srv.last().auth, { previous: [] }, 'no token, none of his connections');
  seatBack(srv.last());
  await wait(100);
  assert.deepEqual([actions(srv.last()), sent(srv.last(), 'playerBack')], [[], []]);
  S.setSeatHint(null);
});
