/**
 * 2026-12-27 (owner: "the end of hand thing is sometimes way too fast and
 * people can't see what happened") - the table as it is SHOWN.
 *
 * tableStore.gameState is what the server says now: the merge base of the next
 * delta, and what every action is built from. It is never changed here. The
 * components that DRAW the table read this store instead: the same object at
 * all times, except in the first seconds after a hand at a tournament table
 * ends, when the board comes out street by street, the winner follows, and a
 * busted player keeps his chair until everybody has seen the hand
 * (utils/handEndReveal.js holds the rules).
 *
 * holdUntilResult / holdUntilWindowEnd: a notice that gives the hand away waits
 * for the winner / for the end of the window. It always runs, once.
 */
import { create } from 'zustand';
import { useTableStore } from './tableStore';
import { useGameStore } from './gameStore';
import { createHandEndController } from '../utils/handEndReveal';

const nowMs = () => {
  // (a phone that slept can stop one clock, a corrected device clock can move
  // the other: the later one counts)
  const wall = Date.now() - wallStart;
  const mono = typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() - monoStart : wall;
  return Math.max(wall, mono);
};
const wallStart = Date.now();
const monoStart = typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : 0;

const tabHidden = () => {
  try { return typeof document !== 'undefined' && document.visibilityState === 'hidden'; } catch { return false; }
};
const reducedMotion = () => {
  try { return typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches; } catch { return false; }
};

const inputOf = (t, g) => ({
  gameState: t.gameState, mySeat: t.mySeat, isSpectating: t.isSpectating,
  // (`connected` starts false: only a DROPPED connection means the hand was not watched)
  connected: !(wasConnected && !t.connected),
  onTable: g.screen === 'table',
});
let wasConnected = false;

export const useShownTableStore = create(() => ({
  gameState: useTableStore.getState().gameState,
  mySeat: useTableStore.getState().mySeat,
  isSpectating: useTableStore.getState().isSpectating,
  open: false, resultShown: true, popupsOk: true,
  startedAt: null, resultAt: 0, totalMs: 0, endsAt: 0, handKey: null,
}));

const controller = createHandEndController({
  now: nowMs,
  setTimer: (fn, ms) => setTimeout(fn, ms),
  clearTimer: (id) => clearTimeout(id),
  publish: (shown) => useShownTableStore.setState(shown),
  isHidden: tabHidden,
  reducedMotion,
  later: (fn) => { Promise.resolve().then(fn); },
});

const feed = () => {
  const t = useTableStore.getState();
  if (t.connected) wasConnected = true;
  controller.frame(inputOf(t, useGameStore.getState()));
};
useTableStore.subscribe((s, p) => {
  if (s.gameState !== p.gameState || s.mySeat !== p.mySeat || s.isSpectating !== p.isSpectating || s.connected !== p.connected) feed();
});
useGameStore.subscribe((s, p) => { if (s.screen !== p.screen) feed(); });
try { document.addEventListener('visibilitychange', () => controller.visibility()); } catch { /* no document */ }
feed();

/** The clock the window's times are on (shownTable.startedAt). */
export const handEndNow = nowMs;

/** How long the finished hand stays on screen from now, in ms; 0 = no window. */
export function handWindowLeftMs() {
  const s = useShownTableStore.getState();
  return s.open ? Math.max(0, s.endsAt - nowMs()) : 0;
}

/** Run `fn` when the winner of the hand on screen is shown; at once when nothing is hidden. */
export function holdUntilResult(fn) {
  controller.hold('result', fn);
}

/** Run `fn` when the hand on screen has been up for its whole time; at once when no hand is. */
export function holdUntilWindowEnd(fn) {
  controller.hold('end', fn);
}

/**
 * Run `fn` once the player has had `ms` to look: a tab in the background does
 * not count (a result that opened and closed there was never seen). Returns a cancel.
 */
export function afterSeen(ms, fn) {
  let id = null;
  let off = () => {};
  const go = () => { off(); id = setTimeout(fn, ms); };
  if (!tabHidden()) { go(); return () => clearTimeout(id); }
  const onVisible = () => { if (!tabHidden()) go(); };
  document.addEventListener('visibilitychange', onVisible);
  off = () => document.removeEventListener('visibilitychange', onVisible);
  return () => { off(); clearTimeout(id); };
}
