// Platform sweep 2026-12-22 (p3d-afk-stale-timestamp-resits-on-return) - the
// REAL hooks/useAFKTracker.js, run on a tiny fake hook runtime
// (helpers/fakeReactHooks.mjs; its `import 'react'` is redirected there) with
// mocked timers and Date. The bug: the tracker's listeners are off while he
// sits out (or watches), so the "I'm back" tap never counted and the first
// tick measured idle time from the last touch BEFORE the sit-out: a break of
// 10+ minutes, or any return from an AFK sit-out, fired onAFK ('playerAFK')
// about one second after coming back. Every activation now starts a fresh
// 10 minutes. node:test, no dependency.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

const FAKE_REACT = new URL('./helpers/fakeReactHooks.mjs', import.meta.url).href;
const HOOK_URL = new URL('../../src/hooks/useAFKTracker.js', import.meta.url).href;
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === 'react' && context.parentURL === HOOK_URL) return { url: FAKE_REACT, shortCircuit: true };
    return nextResolve(specifier, context);
  },
});

// The browser globals the hook listens on (no DOM needed: plain EventTargets).
globalThis.window = new EventTarget();
const doc = new EventTarget();
doc.hidden = false;
globalThis.document = doc;

const { useAFKTracker } = await import(HOOK_URL);
const { renderHook } = await import(FAKE_REACT);

const MIN = 60 * 1000;
const T0 = Date.parse('2026-12-22T19:00:00.000Z');

function harness(t, active) {
  t.mock.timers.enable({ apis: ['setInterval', 'Date'], now: T0 });
  const calls = { afk: 0, back: 0, warn: [] };
  const props = (on) => ({
    active: on,
    onAFK: () => { calls.afk += 1; },
    onBack: () => { calls.back += 1; },
    onWarning: (secs) => { calls.warn.push(secs); },
  });
  const h = renderHook(useAFKTracker, props(active));
  t.after(() => h.unmount());
  // mock.timers.tick(ms) moves Date to the END before it fires the due
  // intervals, so walk the clock one second at a time (each 1 s tick sees its
  // own time, as in a browser).
  const tick = (ms) => {
    for (let left = ms; left > 0; left -= 1000) t.mock.timers.tick(Math.min(1000, left));
  };
  return { h, calls, props, tick };
}

test("I'm back after a 15-minute sit-out: no AFK in the first ticks, then a full fresh 10 minutes", (t) => {
  const { h, calls, props, tick } = harness(t, true);
  tick(1 * MIN);
  window.dispatchEvent(new Event('click'));    // last touch before the break
  h.rerender(props(false));                    // sits out
  tick(15 * MIN);                              // the break (tracker off)
  h.rerender(props(true));                     // server answered sitOutToggled false
  tick(5000);
  assert.equal(calls.afk, 0, 'not marked away again a second after coming back');
  assert.deepEqual(calls.warn, [], 'no "you will be marked away" warning either');
  h.rerender(props(true));
  assert.equal(h.result.secsUntilAFK, 595, 'the countdown restarted from 10 minutes');
  assert.equal(h.result.isAFK, false);
  // CONTROL: real idleness after the return still goes AFK on time.
  tick(9 * MIN - 5000);                        // 9:00 after the return
  assert.deepEqual(calls.warn, [60], 'the 1-minute warning at 9 minutes');
  assert.equal(calls.afk, 0);
  tick(1 * MIN);                               // 10:00 after the return
  assert.equal(calls.afk, 1, 'AFK at 10 minutes of real idleness');
});

test('return from an AFK sit-out a few seconds later: not re-sat (every return used to re-fire)', (t) => {
  const { h, calls, props, tick } = harness(t, true);
  tick(10 * MIN);
  assert.equal(calls.afk, 1, 'CONTROL: 10 idle minutes seated = AFK');
  assert.deepEqual(calls.warn, [60]);
  h.rerender(props(false));                    // the server sat him out
  tick(20 * 1000);
  h.rerender(props(true));                     // "I'm back"
  tick(3000);
  assert.equal(calls.afk, 1, 'no second playerAFK right after the return');
  assert.deepEqual(calls.warn, [60], 'no new warning right after the return');
  // A second break + return behaves the same.
  h.rerender(props(false));
  tick(30 * MIN);
  h.rerender(props(true));
  tick(2000);
  assert.equal(calls.afk, 1);
});

test('a watcher who spectates 12 minutes and then takes a seat is not marked away', (t) => {
  const { h, calls, props, tick } = harness(t, false);
  tick(12 * MIN);
  h.rerender(props(true));                     // seated
  tick(2000);
  assert.equal(calls.afk, 0);
  assert.deepEqual(calls.warn, []);
});

test('CONTROL: activity while seated still resets the clock, and onBack fires after AFK', (t) => {
  const { calls, tick } = harness(t, true);
  tick(8 * MIN);
  window.dispatchEvent(new Event('touchstart'));
  tick(8 * MIN);                               // 16 minutes seated, 8 since the touch
  assert.equal(calls.afk, 0);
  tick(2 * MIN);                               // 10 since the touch
  assert.equal(calls.afk, 1);
  window.dispatchEvent(new Event('keydown'));
  assert.equal(calls.back, 1, 'activity after AFK calls onBack (playerBack)');
});
