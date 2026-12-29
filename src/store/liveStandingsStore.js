/**
 * The standings of the event he is playing or watching (2026-12-29): the last
 * answer of the game server that may be SHOWN, as it came. Read it through
 * utils/liveStandings.js.
 *
 * utils/liveStandingsWatch.js decides when to ask and when an answer may be
 * shown; this file is its wiring: the app's socket, the table's connection, the
 * shown table (store/shownTableStore.js: "the winner is on screen") and the tab.
 * Nothing listens and nothing is asked while no table screen watches an event.
 * It only reads the table stores; it never changes them.
 */
import { create } from 'zustand';
import { getSocket } from '../services/socketService';
import { handKeyOf } from '../utils/handEndReveal';
import { createStandingsWatch } from '../utils/liveStandingsWatch';
import { handEndNow, holdUntilResult, useShownTableStore } from './shownTableStore';
import { useTableStore } from './tableStore';

export const useLiveStandingsStore = create(() => ({ tournamentId: null, answer: null, open: false, slow: false }));

const ANSWER_EVENT = 'tournamentStandings'; // (the lobby's bracket listens to it too)
const OUT_EVENT = 'eliminatedToSpectator';  // the server tells him his place (the table screen listens to it too)

const tabHidden = () => {
  try { return document.visibilityState === 'hidden'; } catch { return false; }
};

let heard = null; // the socket whose answers are read

/**
 * The connection is back, the table on screen is still the one from before: he has not
 * seen how the hand ended (his own all-in, perhaps), and an answer would say it. So it is
 * asked with the first new state of the table, or after a while if none comes.
 */
const TABLE_BACK_MS = 5000;
let backAt = null; // since when that is so
const tableIsOld = () => backAt !== null && handEndNow() - backAt < TABLE_BACK_MS;

/** A reconnect keeps the socket; a new sign-in can make another one: then the listener moves. */
function listenTo(socket) {
  if (socket === heard) return;
  heard?.off(ANSWER_EVENT, onAnswer);
  heard?.off(OUT_EVENT, onOut);
  heard = socket;
  heard?.on(ANSWER_EVENT, onAnswer);
  heard?.on(OUT_EVENT, onOut);
}

const watch = createStandingsWatch({
  now: handEndNow,
  setTimer: (fn, ms) => setTimeout(fn, ms),
  clearTimer: (id) => clearTimeout(id),
  emit: (tournamentId) => {
    listenTo(getSocket());
    // (without a connection socket.io would keep the question and send it later)
    if (!heard?.connected || tableIsOld()) return false;
    heard.emit('getTournamentStandings', { tournamentId });
    return true;
  },
  hold: holdUntilResult,
  publish: (state) => useLiveStandingsStore.setState(state),
  isHidden: tabHidden,
});

function onAnswer(payload) {
  watch.answer(payload);
}

/** In a hand-for-hand round his place is final only now, and no number of players changes: the list must not say "not set yet" beside it. */
function onOut(data) {
  if (data?.tournamentId != null && String(data.tournamentId) === useLiveStandingsStore.getState().tournamentId) watch.wake();
}

/** The number of players left that the table's strip shows. */
const leftOn = (s) => s.gameState?.tournamentClock?.playersLeft;

/** What makes the watch ask at once; returns the undo. */
function listenToTable() {
  const offTable = useTableStore.subscribe((s, was) => {
    if (s.connected && !was.connected) backAt = handEndNow();
    if (backAt !== null && s.gameState !== was.gameState) { backAt = null; watch.wake(); }
  });
  // (a run-out is drawn in the phase of its street, with the players left as they
  // were, until the winner is shown)
  const offShown = useShownTableStore.subscribe((s, was) => {
    if (s.resultShown && s.gameState?.phase === 'HandComplete') watch.handShown(handKeyOf(s.gameState));
    // A bust or a new player, at any table: the button never says "of 14" for long beside "13 left".
    // (At a table of another event the screen starts that one itself: nothing more is asked about this one.)
    if (leftOn(s) > 0 && leftOn(s) !== leftOn(was) && s.gameState.tournamentId === was.gameState?.tournamentId) watch.wake();
  });
  const onVisible = () => { if (!tabHidden()) watch.wake(); };
  try { document.addEventListener('visibilitychange', onVisible); } catch { /* no document */ }
  return () => {
    offTable();
    offShown();
    try { document.removeEventListener('visibilitychange', onVisible); } catch { /* no document */ }
  };
}

let stopListening = null;
let watcher = null; // the last caller of watchStandings: an earlier one's stop is not his

/**
 * The table on screen belongs to this event: its standings are kept up to date
 * until the returned stop() is called (twice does no harm).
 */
export function watchStandings(tournamentId) {
  const me = {};
  watcher = me;
  if (!stopListening) stopListening = listenToTable();
  listenTo(getSocket());
  watch.start(tournamentId);
  return () => {
    if (watcher !== me) return;
    watcher = null;
    stopListening();
    stopListening = null;
    backAt = null;
    listenTo(null);
    watch.stop();
  };
}

/** The list is open: asked every 3 s. It closes by itself when he leaves the event. */
export const openStandings = () => watch.setOpen(true);
export const closeStandings = () => watch.setOpen(false);
