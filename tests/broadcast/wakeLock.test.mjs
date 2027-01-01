// 2027-01-01 (league audit of five nights) - the phone stays awake while he plays a
// tournament. The REAL hooks/useWakeLock.js on the tiny fake hook runtime
// (helpers/fakeReactHooks.mjs), with a made-up navigator.wakeLock.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

const FAKE_REACT = new URL('./helpers/fakeReactHooks.mjs', import.meta.url).href;
const HOOK_URL = new URL('../../src/hooks/useWakeLock.js', import.meta.url).href;
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === 'react' && context.parentURL === HOOK_URL) return { url: FAKE_REACT, shortCircuit: true };
    return nextResolve(specifier, context);
  },
});
const doc = new EventTarget();
doc.visibilityState = 'visible';
globalThis.document = doc;
const { default: useWakeLock } = await import(HOOK_URL);
const { renderHook } = await import(FAKE_REACT);

const soon = () => new Promise((r) => { setTimeout(r, 5); });
function phone({ refuse = 0 } = {}) {
  const p = { asked: 0, held: new Set(), refuse };
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
      wakeLock: {
        request: async () => {
          p.asked += 1;
          await null;
          if (p.refuse > 0) { p.refuse -= 1; throw new Error('NotAllowedError'); }
          const lock = new EventTarget();
          lock.release = async () => { p.held.delete(lock); await null; lock.dispatchEvent(new Event('release')); };
          p.held.add(lock);
          return lock;
        },
      },
    },
  });
  p.takeAway = () => { for (const l of [...p.held]) l.release(); };   // the system does that in low power, or while hidden
  return p;
}
const tap = () => doc.dispatchEvent(new Event('pointerup'));

test('held while he plays, given back when he sits out', async () => {
  const p = phone();
  const h = renderHook(useWakeLock, false);
  await soon();
  assert.equal(p.asked, 0);
  h.rerender(true); await soon();
  assert.equal(p.held.size, 1);
  for (let n = 0; n < 5; n += 1) tap();
  await soon();
  assert.equal(p.asked, 1, 'a tap asks for nothing while it is held');
  h.rerender(false); await soon();
  assert.equal(p.held.size, 0);
  tap(); await soon();
  assert.equal(p.asked, 1, 'sat out: a tap does not bring it back');
  h.unmount();
});

test('refused once, or taken away: the next tap gets it back, and only one of it', async () => {
  const p = phone({ refuse: 1 });
  const h = renderHook(useWakeLock, true);
  await soon();
  assert.equal(p.held.size, 0, 'refused: no user action yet');
  tap(); tap(); tap();
  await soon();
  assert.deepEqual([p.held.size, p.asked], [1, 2], 'three quick taps: one request');
  p.takeAway(); await soon();
  assert.equal(p.held.size, 0);
  doc.dispatchEvent(new Event('visibilitychange')); tap();
  await soon();
  assert.deepEqual([p.held.size, p.asked], [1, 3]);
  // his turn ends and the next begins at once: the old lock's late "released" must not hide the new one
  h.rerender(false); h.rerender(true); await soon();
  assert.equal(p.held.size, 1);
  tap(); await soon();
  assert.equal(p.held.size, 1);
  h.unmount(); await soon();
  assert.equal(p.held.size, 0, 'the table closes: the screen may sleep again');
});
