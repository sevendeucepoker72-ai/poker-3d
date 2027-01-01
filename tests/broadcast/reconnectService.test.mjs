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
  assert.equal(first.auth.previous, undefined, 'the page had no connection before');
  first.silent = true;
  const r = S.emitPlayerAction('call', 200, 7);
  assert.equal(r.sent, true, 'it looked connected');
  const t = await until(() => srv.conns.length === 2);
  assert.ok(t && t < 1_500, `a fresh connection by itself (${t} ms)`);
  const next = srv.last();
  assert.ok(await until(() => sock.connected && next.auth));
  assert.equal(next.auth.previous, first.sid, 'it names the connection this page will never use again');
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
  assert.deepEqual(dropped.splice(0), [{ type: 'call', reason: 'other_table' }]);
  c = await lose();
  c.emit('loginResult', { success: true });
  await wait(60);
  assert.deepEqual(actions(c), []);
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
  comesBack();
  assert.ok(await until(() => sent(c, 'requestState').length >= 1));
  await wait(1_500);                                       // (a quick answer is asked for once more)
  assert.equal(srv.conns.length, n, 'alive: nothing happens');
  assert.ok(sent(c, 'requestState').length <= 3);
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
  assert.equal(srv.last().auth.previous, c.sid);
});

test('a sign-out carries nothing over to the next person', async () => {
  const c = srv.last();
  c.silent = true;
  S.emitPlayerAction('allIn', undefined, 11);
  S.emitSeatWish('playerBack', {});
  const n = srv.conns.length;
  S.disconnect();
  assert.ok(await until(() => srv.conns.length === n + 1 && sock.connected && srv.last().auth, 4_000));
  assert.equal(S.hasPendingAction(), false);
  seatBack(srv.last());
  await wait(100);
  assert.deepEqual([actions(srv.last()), sent(srv.last(), 'playerBack')], [[], []]);
});
