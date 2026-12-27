// 2026-12-27 - the Last Hand screen and the showdown strip joined on one table:
// taps meant for them never play the hand under them, and the end of his
// tournament (Game Over) is not over before he has closed the screen.
// node:test, no dependency. The rules (components/replay/lastHandScreen.js) with a
// made-up clock and a stand-in window + static guards for the wiring.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const SRC = new URL('../../src/', import.meta.url);
const S = await import(new URL('components/replay/lastHandScreen.js', SRC).href);
const read = (rel) => fs.readFileSync(new URL(rel, SRC), 'utf8');
const bare = (src) => src.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|[^:'"`\\])\/\/[^\n]*/g, '$1');
const TAP = ['pointerdown', 'touchstart', 'pointerup', 'touchend', 'mousedown', 'mouseup', 'click'];
/** One whole tap at `at` (30 ms down): how many of its events come through. */
const tap = (t, at) => TAP.filter((type, i) => !t.stops(type, at + (i < 2 ? 0 : 30))).length;

test('Game Over waits for the closing of the screen, runs once, and can be called off', () => {
  const ran = [];
  assert.equal(S.whenLastHandClosed(() => ran.push('none open')), null);
  assert.deepEqual(ran, ['none open'], 'no screen: at once');
  const closed = S.lastHandOpened();
  const second = S.lastHandOpened();
  const off = S.whenLastHandClosed(() => ran.push('called off'));
  assert.equal(typeof S.whenLastHandClosed(() => ran.push('shown')), 'function');
  off();
  closed(); closed();
  assert.deepEqual(ran, ['none open'], 'one is still open (the same one closing twice does not count twice)');
  second();
  assert.deepEqual(ran, ['none open', 'shown']);
  S.lastHandOpened()();
  assert.equal(ran.length, 2, 'once');
});

test('quick taps as his turn closes the screen play nothing; the next real tap plays', () => {
  const t = S.lateTaps(1000);
  for (const at of [1010, 1190, 1370, 1550, 1730]) assert.equal(tap(t, at), 0, `tap ${at - 1000} ms after`);
  assert.equal(tap(t, 2140), 7, 'he stopped tapping: a new tap is his');
  // he goes on tapping: it ends all the same, and never in the middle of a tap
  const u = S.lateTaps(0);
  let at = 0;
  while (tap(u, at) === 0) at += 150;
  assert.ok(at >= S.LATE_TAP_MAX_MS && at < S.LATE_TAP_MAX_MS + 150, `ends at the latest at ${S.LATE_TAP_MAX_MS} ms (${at})`);
  const half = S.lateTaps(0);
  assert.equal(half.stops('pointerdown', 590), true);
  assert.equal(half.stops('click', 1700), true, 'the end of a dropped tap is dropped, however late');
});

test('a finger already down when it closed, keys and key-made clicks', () => {
  const t = S.lateTaps(0);
  assert.equal(t.stops('click', 900), true, 'pressed on the closed screen, let go on Raise');
  assert.equal(t.stops('click', 900, { byKey: true }), false, 'Enter on a table button later is his');
  assert.equal(S.lateTaps(0).stops('keydown', 100), true, 'Space = Check / Call');
  assert.equal(S.lateTaps(0).stops('keydown', 700), false);
  const strip = S.lateTaps(0, S.LATE_STRIP_TAP_MS);
  assert.equal(tap(strip, 250), 0);
  assert.equal(tap(S.lateTaps(0, S.LATE_STRIP_TAP_MS), 450), 7);
});

test('the wiring on the window: dropped before anything on the page hears it, then gone', (ctx) => {
  ctx.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 5000 });
  const heard = new Map();
  globalThis.window = {
    addEventListener: (type, fn, on) => { assert.equal(on.capture, true); assert.equal(on.passive, false); heard.set(type, fn); },
    removeEventListener: (type, fn, on) => { assert.equal(on.capture, true); if (heard.get(type) === fn) heard.delete(type); },
  };
  try {
    S.stopLateTaps();
    const send = (type, more = {}) => {
      let stopped = 0;
      const e = { type, detail: 1, cancelable: true, target: { tagName: 'BUTTON' }, stopImmediatePropagation: () => { stopped += 1; }, preventDefault: () => { stopped += 1; }, ...more };
      heard.get(type)?.(e);
      return stopped;
    };
    assert.equal(send('pointerdown'), 2);
    assert.equal(send('touchstart'), 2, 'the table gestures listen on the document');
    assert.equal(send('click', { cancelable: false }), 1);
    assert.equal(send('keydown', { key: ' ' }), 2);
    assert.equal(send('keydown', { key: 'x', target: { tagName: 'INPUT' } }), 0, 'writing in the chat');
    assert.equal(send('keydown', { key: 'r', ctrlKey: true }), 0, 'the browser\'s own');
    ctx.mock.timers.tick(S.LATE_TAP_MAX_MS + S.LATE_TAP_MORE_MS);
    assert.equal(heard.size, 0);
  } finally { delete globalThis.window; }
});

test('the screen, the strip and the two Game Over notices use it', () => {
  const viewer = bare(read('components/replay/HandReplayViewer.jsx'));
  assert.match(viewer, /action === 'close'\) \{ stopLateTaps\(\); closeRef\.current\(\); \}/);
  assert.match(viewer, /useEffect\(\(\) => lastHandOpened\(\), \[\]\)/);
  const hud = bare(read('components/game/GameHUD.jsx'));
  assert.match(hud, /if \(stripUpRef\.current && !showdownOverlayOpen\) stripGoneAtRef\.current = Date\.now\(\);/);
  assert.match(hud, /if \(isMyTurn && !showdownOverlayOpen && Date\.now\(\) - stripGoneAtRef\.current < LATE_STRIP_TAP_MS\) stopLateTaps\(LATE_STRIP_TAP_MS\);/);
  const app = bare(read('App.jsx'));
  assert.match(app, /holdUntilWindowEnd\(\(\) => \{\s*const wait = whenLastHandClosed\(\(\) => \{\s*const as = finishShownAs[\s\S]*?\}\);\s*if \(wait\) finishCloseTimers\.add\(wait\);/);
  const quick = app.slice(app.indexOf("socket.on('quickGameOver'"), app.indexOf("socket.on('quickGameStarted'"));
  assert.match(quick, /setQuickGameResult\(data\);\s*const wait = whenLastHandClosed\(\(\) => \{\s*const t = setTimeout/);
  assert.match(quick, /if \(wait\) finishCloseTimers\.add\(wait\);/);
});
