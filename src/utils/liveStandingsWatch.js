/**
 * When the standings at the table are asked for, and when an answer is shown
 * (2026-12-29, owner: "they want to know the standings while they play").
 *
 * Pure module: the clock, the timers, the socket, the hold and the store are
 * handed in (store/liveStandingsStore.js wires them; a fake clock drives this in
 * tests/broadcast/liveStandingsWatch.test.mjs). What an answer MEANS is
 * utils/liveStandings.js.
 *
 * Asked: at once when he comes to the event; every 10 s, every 3 s while the
 * list is open; at once when the result of a hand is shown, and once more 3 s
 * later (the server marks a busted player out a moment after his hand); at once
 * when the store says so (wake). Never two questions within 700 ms (what is
 * wanted meanwhile is asked once, when they are over), none in a hidden tab, none
 * after the final list.
 *
 * Shown: every answer goes through `hold`, so a hand that is still being turned
 * over is not given away; of the answers that wait only the newest is shown, and
 * none of an event he has left.
 */

const EVERY_MS = 10000;
const OPEN_EVERY_MS = 3000;  // while the list is open, and once after a hand
const NONE_EVERY_MS = 30000; // after the server said it has no such event
const MIN_GAP_MS = 700;
const SLOW_MS = 8000;        // asked this long ago and still nothing to show

const NOTHING = Object.freeze({ tournamentId: null, answer: null, open: false, slow: false });

/**
 * deps: now(), setTimer(fn, ms) -> id, clearTimer(id), emit(tournamentId) asks the
 * server (false = it could not be sent), hold(fn) runs fn when the hand on screen
 * has nothing left to give away, publish({ tournamentId, answer, open, slow }),
 * isHidden().
 *
 *   start(tournamentId)  he is at a table of this event (the same one again: nothing)
 *   stop()               he left it: the list goes at once, no timer stays
 *   answer(payload)      every 'tournamentStandings' of the socket. The lobby's
 *                        bracket uses the same event: another event's answer is
 *                        not his, a null only counts while a question is open
 *   handShown(key)       the result of this hand is on screen (once per hand)
 *   setOpen(bool)        the list is open
 *   wake()               ask now: the tab is back, or the table after a dropped
 *                        connection, the table says another number of players left,
 *                        or the server his place
 *   state()              what was published last
 */
export function createStandingsWatch({ now, setTimer, clearTimer, emit, hold, publish, isHidden }) {
  let shown = NOTHING;
  let run = null; // the event he is at: a new object for every start
  let askedAt = -Infinity;
  let askTimer = null;
  let slowTimer = null;

  const tell = (change) => {
    const to = { ...shown, ...change };
    if (Object.keys(to).every((k) => to[k] === shown[k])) return;
    shown = to;
    publish(shown);
  };
  const stopAskTimer = () => { if (askTimer !== null) clearTimer(askTimer); askTimer = null; };
  const stopSlowTimer = () => { if (slowTimer !== null) clearTimer(slowTimer); slowTimer = null; };

  function every() {
    if (run.wanted) return MIN_GAP_MS;
    if (run.none) return NONE_EVERY_MS;
    return shown.open || run.again ? OPEN_EVERY_MS : EVERY_MS;
  }

  /** Asks when it is time, else sets the timer for it. */
  function next() {
    stopAskTimer();
    if (!run || run.over || isHidden()) return;
    const t = now();
    if (t < askedAt) askedAt = t; // (a device clock that was set back)
    const wait = askedAt + every() - t;
    if (wait > 0) { askTimer = setTimer(next, wait); return; }
    const before = askedAt;
    run.wanted = false;
    run.again = run.hand;
    run.hand = false;
    run.asking = true;
    askedAt = t;
    if (!run.answers && !shown.slow && slowTimer === null) {
      slowTimer = setTimer(() => { slowTimer = null; tell({ slow: true }); }, SLOW_MS);
    }
    const { id } = run;
    next(); // (the next one is planned before this one goes out)
    if (emit(id) === false) askedAt = before; // not sent: it takes no time from the next one
  }

  const want = () => { if (run) { run.wanted = true; next(); } };

  /**
   * The server marks his row by the account of the connection. A new connection
   * (a phone that was locked) is signed in a moment after it asks: until then the
   * row the server marked before stays his.
   */
  function withOwnRow(list) {
    const rows = Array.isArray(list.players) ? list.players : [];
    const own = rows.find((p) => p?.isYou === true);
    if (own) { run.ownId = own.playerId; return list; }
    if (run.ownId == null || !rows.some((p) => p?.playerId === run.ownId)) return list;
    return { ...list, players: rows.map((p) => (p?.playerId === run.ownId ? { ...p, isYou: true } : p)) };
  }

  function stop() {
    run = null;
    stopAskTimer();
    stopSlowTimer();
    tell(NOTHING);
  }

  return {
    start(tournamentId) {
      const id = String(tournamentId ?? '');
      if (!id) { stop(); return; }
      if (run?.id === id) return;
      stopSlowTimer();
      run = { id, wanted: true, hand: false, again: false, asking: false, none: false, over: false, answers: 0, ownId: null, hands: new Set() };
      tell({ ...NOTHING, tournamentId: id });
      next();
    },
    stop,
    answer(payload) {
      if (!run) return;
      if (payload === null || payload === undefined) {
        if (!run.asking) return;
        run.asking = false;
        run.none = true;
        next();
        return;
      }
      if (typeof payload !== 'object' || String(payload.tournamentId) !== run.id) return;
      run.asking = false;
      run.none = false;
      run.over = payload.status === 'finished'; // (the final list does not change any more)
      run.answers += 1;
      stopSlowTimer();
      const mine = run;
      const nr = run.answers;
      const list = withOwnRow(payload);
      hold(() => { if (run === mine && mine.answers === nr) tell({ answer: list, slow: false }); });
      next();
    },
    handShown(key) {
      if (!run || !key || run.hands.has(key)) return;
      run.hands.add(key);
      run.hand = true;
      want();
    },
    setOpen(open) {
      if (!run || shown.open === !!open) return;
      tell({ open: !!open });
      if (shown.open && now() - askedAt >= OPEN_EVERY_MS) want();
      else next();
    },
    wake: want,
    state: () => shown,
  };
}
