/**
 * 2026-12-27 (owner: "The turn timer needs to be changed to 20 seconds instead
 * of 30") - the numbers of the turn countdown, from the length the SERVER
 * sends (gameState.turnTimeout: 20 s at a tournament table, 30 s elsewhere,
 * 3 s for a sat-out seat). Pure and import-free (node:test).
 */

/** Only for a server that sends no turn length at all (it plays 30 s). */
export const TURN_FALLBACK_MS = 30000;

const okMs = (v) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : TURN_FALLBACK_MS);

/** The whole turn in seconds: what a countdown shows before its first tick. */
export function fullTurnSeconds(timeoutMs) {
  return Math.max(1, Math.ceil(okMs(timeoutMs) / 1000));
}

/**
 * Whole seconds left of a turn that started at `startedAt` (server clock,
 * `now` too): never above the turn's own length (a clock that is a little off),
 * never below 0. No start time yet (a reconnect settling): the whole turn.
 */
export function turnSecondsLeft({ startedAt, timeoutMs, now }) {
  const full = fullTurnSeconds(timeoutMs);
  if (!startedAt) return full;
  const left = Math.ceil((okMs(timeoutMs) - (now - startedAt)) / 1000);
  return Math.max(0, Math.min(full, left));
}

/** When the keyboard hints start to fade and are gone: 80% and 100% of the turn. */
export function hintFadeTimes(timeoutMs) {
  const full = okMs(timeoutMs);
  return { fadeAt: Math.round(full * 0.8), goneAt: full };
}
