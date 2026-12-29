/**
 * What the rest of the app has to know about the open Last Hand screen
 * (2026-12-27). No React and no store in here: Node tests load it as it is
 * (tests/broadcast/lastHandScreen.test.mjs).
 *
 * 1. It covers everything (z-index 9200). A notice that takes itself away again
 *    ("Game Over", 8 s) was over before he had closed the screen: he never saw
 *    how his tournament ended. whenLastHandClosed(fn) waits for the closing.
 * 2. It closes BY ITSELF when his turn starts, and its Older / Play it back /
 *    Newer buttons lie exactly where the table has Fold / Raise / All-In. A
 *    player tapping through his hands folded or raised with the next tap.
 *    stopLateTaps() drops the taps and keys that were meant for the screen.
 *    (GameHUD uses it for the showdown strip too: it lies over the same buttons,
 *    says "Tap to close", and goes by itself when the next hand is dealt.)
 * 3. The standings list (2026-12-29, components/standings/LiveStandings.jsx) is such
 *    a screen too: it counts as open here, closes itself at his turn, and drops the
 *    late taps however it goes (the second tap of a double tap on Close, too).
 * 4. A slow phone (2026-12-29): it shows the closed screen until the table has been
 *    drawn, and hands a tap on when it finds the time. Counted from the closing, and
 *    judged when they were handed on, taps he made on the open list called for him.
 */

let open = 0;
const waiting = new Set();

/** The screen is up. Returns what to call when it is gone. */
export function lastHandOpened() {
  let mine = true;
  open += 1;
  return () => {
    if (!mine) return;
    mine = false;
    open -= 1;
    if (open > 0) return;
    const now = [...waiting];
    waiting.clear();
    now.forEach((fn) => fn());
  };
}

/** Run `fn` with no Last Hand screen over the app: at once (returns null), or when it closes (returns a cancel). */
export function whenLastHandClosed(fn) {
  if (open === 0) { fn(); return null; }
  const run = () => fn();
  waiting.add(run);
  return () => { waiting.delete(run); };
}

/** The first moments after the table is to be seen again; each dropped tap adds a little (he is still tapping), up to the last one. */
export const LATE_TAP_MS = 600;
export const LATE_TAP_MORE_MS = 400;
export const LATE_TAP_MAX_MS = 1500;
/** The same for the showdown strip: this long after it went. */
export const LATE_STRIP_TAP_MS = 400;

/**
 * Which presses still belong to the closed screen. `stops(type, now, { byKey })`
 * is asked for every press event in order; `now` = when he pressed; true = drop it.
 *  - a tap is judged by its first event (pointerdown) as a whole, so half of it
 *    never comes through;
 *  - a finger that was already down when the screen closed never counts;
 *  - a key is judged by itself, and a click made by a key (`byKey`) too.
 */
export function lateTaps(closedAt, firstMs = LATE_TAP_MS) {
  let until = closedAt + firstMs;
  const last = closedAt + LATE_TAP_MAX_MS;
  let tapIsNew = false;
  const late = (now) => {
    if (now >= until) return false;
    until = Math.max(until, Math.min(last, now + LATE_TAP_MORE_MS));
    return true;
  };
  return {
    stops(type, now, { byKey = false } = {}) {
      if (type === 'keydown') return late(now);
      if (byKey) return now < until;
      if (type === 'pointerdown') tapIsNew = !late(now);
      return !tapIsNew;
    },
  };
}

const PRESS_EVENTS = ['pointerdown', 'pointerup', 'touchstart', 'touchend', 'mousedown', 'mouseup', 'click', 'keydown'];
const inTextField = (el) => !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable === true);

/** How long ago he pressed: a busy phone hands a press on late. (A browser with another clock: just now.) */
function pressedMsAgo(e) {
  const ms = performance.now() - e.timeStamp;
  return ms > 0 && ms < 10000 ? ms : 0;
}

/** Runs `fn` when the page has been drawn again, after `atMostMs` in any case (a page nobody sees is not drawn). */
function onceDrawn(fn, atMostMs) {
  let ran = false;
  const run = () => { if (!ran) { ran = true; fn(); } };
  if (typeof requestAnimationFrame !== 'function') { run(); return; }
  requestAnimationFrame(() => setTimeout(run, 0));
  setTimeout(run, atMostMs);
}

/**
 * Drop the taps and keys meant for the screen (or strip) that has just gone. To be called
 * as it leaves the page (in a layout effect): until the table is drawn he still sees the
 * screen, and every press is for it. `keys: false` when he closed it with a tap: its double
 * is dropped, a key he presses then is meant for the table.
 */
export function stopLateTaps(firstMs = LATE_TAP_MS, { keys = true } = {}) {
  if (typeof window === 'undefined') return;
  let taps = null; // the table has not been drawn yet
  const on = { capture: true, passive: false };
  const onPress = (e) => {
    const byKey = e.type === 'keydown' || (e.type === 'click' && e.detail === 0);
    if (byKey && !keys) return;
    if (e.type === 'keydown' && (e.ctrlKey || e.metaKey || e.altKey || inTextField(e.target))) return;
    if (taps && !taps.stops(e.type, Date.now() - pressedMsAgo(e), { byKey })) return;
    e.stopImmediatePropagation();
    if (e.cancelable) e.preventDefault();
  };
  PRESS_EVENTS.forEach((type) => window.addEventListener(type, onPress, on));
  onceDrawn(() => {
    taps = lateTaps(Date.now(), firstMs);
    setTimeout(() => PRESS_EVENTS.forEach((type) => window.removeEventListener(type, onPress, on)), LATE_TAP_MAX_MS + LATE_TAP_MORE_MS);
  }, LATE_TAP_MAX_MS);
}
