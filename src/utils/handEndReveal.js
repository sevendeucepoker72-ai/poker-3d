/**
 * 2026-12-27 (owner: "the end of hand thing is sometimes way too fast and
 * people can't see what happened") - what the table SHOWS after a hand ends.
 *
 * The server settles a hand at once and sends everything in one frame. A
 * tournament table's frame now also says how long the finished hand stays on
 * screen (contract, all optional):
 *   handEndMs     ms, > 0 only at HandComplete of a tournament table
 *   runoutFrom    0 | 3 | 4: the board cards that were out when the betting
 *                 closed and the rest was dealt in one go; null = no run-out
 *   runoutStepMs  ms per street of the run-out (street k is shown at k * step,
 *                 the winner 600 ms after the last card)
 *
 * This file is pure and import-free (loaded by node:test): the plan of one
 * finished hand, what may be seen at a given moment, the state the table is
 * drawn from at that moment, and a small controller that runs it against a
 * clock. The live wiring is store/shownTableStore.js.
 *
 * WITHOUT the new fields nothing here changes anything: the shown state is the
 * very same object the server's frame made (same reference), and a held notice
 * runs at once.
 */

/** The winner shows this long after the last card of a run-out (contract). */
export const WINNER_AFTER_LAST_CARD_MS = 600;
/** An event of a hand can arrive just before the frame that ends the hand. */
export const EVENT_GRACE_MS = 400;

const LIVE_PHASES = new Set(['PreFlop', 'Flop', 'Turn', 'River', 'Showdown']);
const DONE_PHASES = new Set(['HandComplete', 'WaitingForPlayers']);
const STREET_OF_BOARD = { 0: 'PreFlop', 3: 'Flop', 4: 'Turn', 5: 'River' };

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const listOf = (v) => (Array.isArray(v) ? v : []);
const idOf = (v) => (v === undefined || v === null ? '' : String(v));

export function isLiveHandPhase(phase) {
  return LIVE_PHASES.has(phase);
}

/** Does this frame come from a server that times the end of a hand? */
export function timesHandEnd(gs) {
  return !!gs && typeof gs === 'object' && typeof gs.handEndMs === 'number' && gs.isTournament === true;
}

/** One finished hand at one table ('' = the frame names no hand). */
export function handKeyOf(gs) {
  if (!gs || typeof gs !== 'object' || gs.handNumber === undefined || gs.handNumber === null) return '';
  return `${idOf(gs.tableId)}:${idOf(gs.handNumber)}`;
}

/**
 * The plan of the finished hand in `gs`, or null (no timed hand end: an older
 * server, a cash table, a hand still being played).
 *   totalMs   the whole window
 *   steps     [{ at, cards }] the run-out's streets (empty: no run-out)
 *   resultAt  when the winner may be shown
 *   base      board cards seen before the first step
 */
export function handEndPlan(gs) {
  if (!gs || typeof gs !== 'object' || gs.phase !== 'HandComplete') return null;
  const totalMs = num(gs.handEndMs);
  if (totalMs <= 0) return null;
  const board = listOf(gs.communityCards).length;
  const plan = { key: handKeyOf(gs), totalMs, base: board, board, steps: [], resultAt: 0 };
  const from = gs.runoutFrom;
  const step = num(gs.runoutStepMs);
  if ((from === 0 || from === 3 || from === 4) && step > 0 && board > from && gs.handResult) {
    const steps = [];
    for (const cards of [3, 4, 5]) {
      if (cards > from && cards <= board) steps.push({ at: (steps.length + 1) * step, cards });
    }
    const resultAt = steps.length * step + WINNER_AFTER_LAST_CARD_MS;
    // (a window too short for the run-out - nobody was watching when the hand
    // ended - shows the end at once)
    if (steps.length > 0 && resultAt < totalMs) {
      plan.base = from;
      plan.steps = steps;
      plan.resultAt = resultAt;
    }
  }
  return plan;
}

/**
 * What may be seen `elapsedMs` after the hand ended.
 *   boardCards   how many board cards
 *   resultShown  the winner (and everything that gives him away)
 *   open         the window is still on
 *   popupsOk     a full-screen popup (level up) may cover the table: half way
 *                through the time the result has
 *   nextAt       ms after the hand's end at which this answer changes; null = never
 * `jump`: no street by street (reduced motion, a hidden tab, a hand first seen
 * when it was already over).
 */
export function handEndView(plan, elapsedMs, { jump = false } = {}) {
  if (!plan) return { boardCards: null, resultShown: true, open: false, popupsOk: true, nextAt: null };
  const t = Math.max(0, num(elapsedMs));
  const open = t < plan.totalMs;
  const resultAt = jump ? 0 : plan.resultAt;
  const resultShown = !open || t >= resultAt;
  let boardCards = plan.board;
  if (!resultShown) {
    boardCards = plan.base;
    for (const s of plan.steps) if (t >= s.at) boardCards = s.cards;
  }
  const popupsAt = resultAt + Math.floor((plan.totalMs - resultAt) / 2);
  const later = [plan.totalMs];
  if (!resultShown) {
    later.push(resultAt);
    for (const s of plan.steps) later.push(s.at);
  }
  if (t < popupsAt) later.push(popupsAt);
  const ahead = later.filter((at) => at > t);
  return {
    boardCards, resultShown, open, popupsOk: !open || t >= popupsAt,
    nextAt: open && ahead.length > 0 ? Math.min(...ahead) : null,
  };
}

/** Chips the finished hand paid a seat (all its pots). */
function wonBySeat(gs) {
  const won = new Map();
  for (const w of listOf(gs?.handResult?.winners)) {
    if (!w || !Number.isInteger(w.seatIndex)) continue;
    won.set(w.seatIndex, (won.get(w.seatIndex) || 0) + num(w.chipsWon));
  }
  return won;
}

/** Same person in the same chair? */
function samePlayer(a, b) {
  if (!a || !b || a.state !== 'occupied' || b.state !== 'occupied') return false;
  if (a.publicId && b.publicId) return a.publicId === b.publicId;
  return idOf(a.playerName) === idOf(b.playerName);
}

/**
 * The seats of a finished hand while its window is on: a player it busted (or
 * the table move took away) keeps his chair, his cards and his name until the
 * window is over; he is not an empty "Open" seat over the winning hand.
 * A chair that was free, or busted in an earlier hand, is drawn as the frame has it.
 */
function heldSeats(gs, end, before) {
  const seats = listOf(gs.seats);
  const endSeats = listOf(end.seats);
  const count = Math.max(seats.length, endSeats.length);
  let changed = false;
  const out = [];
  for (let i = 0; i < count; i++) {
    const now = seats[i];
    const was = endSeats[i];
    if (!was || was.state !== 'occupied') { out.push(now); continue; }
    const goneBefore = before
      ? listOf(before.seats)[i]?.eliminated === true
      : was.eliminated === true && was.hasCards !== true;
    if (goneBefore) { out.push(now); continue; }
    let seat = samePlayer(now, was) ? now : was;
    if (seat.eliminated === true) seat = { ...seat, eliminated: false };
    if (seat !== now) changed = true;
    out.push(seat);
  }
  return changed ? out : gs.seats;
}

/** The viewer was put out of his seat after the hand ended (busted: now a spectator). */
function viewerLostSeat(gs, end) {
  const wasSeated = !!end && end.isSpectator !== true && Number.isInteger(end.yourSeat) && end.yourSeat >= 0;
  const isSeated = gs.isSpectator !== true && Number.isInteger(gs.yourSeat) && gs.yourSeat >= 0;
  return wasSeated && !isSeated;
}

/**
 * The state the table is drawn from.
 *   gs      the newest frame of the finished hand
 *   view    handEndView()
 *   end     the first frame that said the hand is over
 *   before  the last frame of the same hand while it was still being played (or null)
 * While the result is hidden this is the hand on the street that is showing:
 * no winner, no result, the winners' stacks without what they won, every
 * player's level badge as it was, the whole pot still in the middle, nobody to act. `runoutReveal: true` lets the table
 * turn the all-in players' cards face up.
 */
export function shownHandState(gs, view, { end = null, before = null } = {}) {
  if (!gs || !view || !view.open) return gs;
  const base = end || gs;
  const seats = heldSeats(gs, base, before);
  const lost = viewerLostSeat(gs, base);
  const seatKeys = lost ? {
    yourSeat: base.yourSeat, yourCards: base.yourCards, isSpectator: false,
    handResult: base.handResult ?? gs.handResult, mySitOutLimit: base.mySitOutLimit,
  } : null;
  if (view.resultShown) {
    if (!lost && seats === gs.seats) return gs;
    return { ...gs, ...(seatKeys || {}), seats };
  }
  const won = wonBySeat(gs);
  const pots = listOf(gs.handResult?.potBreakdown);
  const pot = pots.length > 0
    ? pots.reduce((sum, p) => sum + num(p?.amount), 0)
    : [...won.values()].reduce((sum, v) => sum + v, 0);
  const clock = gs.tournamentClock;
  const clockBefore = before?.tournamentClock;
  return {
    ...gs,
    ...(seatKeys || {}),
    phase: STREET_OF_BOARD[view.boardCards] || 'River',
    communityCards: listOf(gs.communityCards).slice(0, view.boardCards),
    handResult: null,
    isChoppedPot: false,
    chopDetails: null,
    pot,
    pots: pots.map((p) => ({ name: p?.name || 'Main Pot', amount: num(p?.amount), eligiblePlayers: [] })),
    activeSeatIndex: -1,
    currentBetToMatch: 0,
    tableHold: before ? (before.tableHold ?? null) : null,
    // (the places left and the average stack move when somebody busts)
    ...(clock && clockBefore ? {
      tournamentClock: { ...clock, playersLeft: clockBefore.playersLeft, avgStack: clockBefore.avgStack },
    } : {}),
    seats: listOf(seats).map((s, i) => {
      if (!s || typeof s !== 'object') return s;
      const paid = won.get(i) || 0;
      const seat = { ...s, currentBet: 0 };
      if (paid > 0) seat.chipCount = Math.max(0, num(s.chipCount) - paid);
      // (the server re-rates the players with the hand: a badge that goes from
      // silver to gold names the winner before the cards are out)
      const was = before ? listOf(before.seats)[i] : null;
      if (samePlayer(was, s) && was.rank !== s.rank) {
        if (was.rank === undefined) delete seat.rank;
        else seat.rank = was.rank;
      }
      delete seat.mucked;
      return seat;
    }),
    runoutReveal: true,
  };
}

/**
 * The five cards that get the gold edge on the table while the result is up:
 * his own when he won chips, else the first winner's (the main pot). The table
 * used to mark the viewer's OWN best five even when he lost, so a beaten pair
 * looked like the winning hand. null = no shown winning hand (everybody folded).
 */
export function winningFive(handResult, yourSeat) {
  const winners = listOf(handResult?.winners).filter((w) => w && num(w.chipsWon) > 0);
  const winner = winners.find((w) => w.seatIndex === yourSeat) || winners[0];
  const five = listOf(winner?.bestFiveCards);
  return five.length > 0 ? five : null;
}

/**
 * The five cards with the gold edge. A table that does not time the end of a
 * hand keeps its own rule (the viewer's best five). One that does: the paid
 * hand; everybody folded = his own five only when HE won the pot.
 */
export function goldFiveOf(gs, yourSeat, ownFive) {
  const own = listOf(ownFive);
  if (!timesHandEnd(gs)) return own;
  const paid = winningFive(gs.handResult, yourSeat);
  if (paid) return paid;
  return (wonBySeat(gs).get(yourSeat) || 0) > 0 ? own : [];
}

/**
 * Where the player stands at the table on screen by the SERVER's newest state
 * (tableStore), not by the finished hand that is still being shown: a player who
 * just busted is drawn in his chair for a few seconds, but leaving the table
 * then is a watcher leaving, never "your seat stays in play".
 */
export function seatOnServer(table) {
  const gs = table?.gameState || null;
  return {
    gameState: gs,
    yourSeat: gs?.yourSeat ?? table?.mySeat ?? -1,
    phase: gs?.phase || 'WaitingForPlayers',
    isSpectating: table?.isSpectating === true || gs?.isSpectator === true,
  };
}

/**
 * The hand records to read while a result is hidden: the record of the hand on
 * screen arrives with (just before) its result, so it waits for the winner.
 */
export function handRecordsForShown(records, shown) {
  const list = listOf(records);
  const gs = shown?.gameState;
  if (list.length === 0 || !timesHandEnd(gs) || !LIVE_PHASES.has(gs.phase)) return records;
  const isThisHand = (r) => !!r && idOf(r.handNumber) === idOf(gs.handNumber)
    && (r.tableId === undefined || r.tableId === null || idOf(r.tableId) === idOf(gs.tableId));
  return list.some(isThisHand) ? list.filter((r) => !isThisHand(r)) : records;
}

/**
 * Runs the end of one table's hands against a clock.
 *
 *   frame(input)  every change of the table on screen:
 *                 { gameState, mySeat, isSpectating, connected, onTable }
 *   visibility()  the tab was hidden or came back
 *   hold(when, fn)  when = 'result' | 'end': fn runs when the winner is shown /
 *                 when the window is over; at once when nothing is held. It
 *                 ALWAYS runs, once: a new hand, another table, no table, the
 *                 table screen left, all let it go.
 *   shown()       the last published value
 *
 * deps: now(), setTimer(fn, ms), clearTimer(id), publish(shown), isHidden(),
 * reducedMotion(), later(fn) (runs a held notice outside the frame's own update).
 */
export function createHandEndController(deps) {
  const {
    now, setTimer, clearTimer, publish = () => {}, isHidden = () => false,
    reducedMotion = () => false, later = (fn) => fn(),
  } = deps;
  let input = { gameState: null, mySeat: -1, isSpectating: false, connected: true, onTable: true };
  let cur = null;        // the finished hand on screen
  let last = null;       // the newest frame of the table on screen (not of a lost connection)
  let lostFrame = null;  // the frame on screen when the connection dropped: nobody watched from there on
  const seen = [];       // the hands whose window was already started
  let held = [];         // { when, fn }
  let grace = [];        // { when, fn, timer }
  let timer = null;
  let shown = null;
  let kept = null;       // the finished hand's result as first shown

  /**
   * A finished hand's result does not change, but a full frame (a resync, an
   * extra seat, his own switch to watching: without his mucked cards) carries it
   * in a new object. The HUD plays the winner banner, the confetti, the showdown
   * and the hand count once per result OBJECT, so the first one is kept for as
   * long as the hand is on the table, also after its window.
   */
  const steady = (gs) => {
    if (!timesHandEnd(gs) || gs.phase !== 'HandComplete' || !gs.handResult) return gs;
    const key = handKeyOf(gs);
    if (!key) return gs;
    if (!kept || kept.key !== key) { kept = { key, end: gs, from: gs, out: gs }; return gs; }
    if (gs.handResult === kept.end.handResult) return gs;
    if (kept.from !== gs) {
      const sameResult = viewerLostSeat(gs, kept.end)
        || JSON.stringify(gs.handResult) === JSON.stringify(kept.end.handResult);
      kept.from = gs;
      kept.out = sameResult ? { ...gs, handResult: kept.end.handResult } : gs;
    }
    return kept.out;
  };

  const run = (fn) => {
    later(() => { try { fn(); } catch (e) { try { console.error('[hand-end] a held notice failed:', e); } catch { /* ignore */ } } });
  };
  const viewNow = () => (cur ? handEndView(cur.plan, now() - cur.startedAt, { jump: cur.jump }) : null);
  const releaseHeld = (view) => {
    if (held.length === 0) return;
    const open = !!view && view.open;
    const ready = held.filter((h) => !open || (h.when === 'result' && view.resultShown));
    if (ready.length === 0) return;
    held = held.filter((h) => !ready.includes(h));
    for (const h of ready) run(h.fn);
  };
  const stopTimer = () => { if (timer !== null) { clearTimer(timer); timer = null; } };

  const update = () => {
    stopTimer();
    let view = viewNow();
    if (view && !view.open) { cur = null; view = null; }
    const gs = steady(input.gameState);
    let gameState = gs;
    let { mySeat, isSpectating } = input;
    if (view) {
      // (the table went quiet on the same hand - it is finished, or it broke:
      // its last frame of the hand stays until the window is over)
      const from = gs.phase === 'HandComplete' ? gs : cur.lastDone;
      const memo = `${view.boardCards}|${view.resultShown}`;
      if (cur.memoFrom !== from || cur.memoKey !== memo) {
        cur.memoFrom = from;
        cur.memoKey = memo;
        cur.memo = shownHandState(from, view, { end: cur.end, before: cur.before });
      }
      gameState = cur.memo;
      if (from !== gs || viewerLostSeat(gs, cur.end)) {
        mySeat = cur.mySeat;
        isSpectating = cur.isSpectating;
      }
      timer = setTimer(update, Math.max(1, view.nextAt - (now() - cur.startedAt)));
    }
    const next = {
      gameState, mySeat, isSpectating,
      open: !!view, resultShown: view ? view.resultShown : true, popupsOk: view ? view.popupsOk : true,
      // (a hand first seen when it was over: nobody knows how long is left)
      startedAt: view && !cur.joined ? cur.startedAt : null,
      resultAt: view ? (cur.jump ? 0 : cur.plan.resultAt) : 0,
      totalMs: view ? cur.plan.totalMs : 0,
      endsAt: view ? cur.startedAt + cur.plan.totalMs : 0,
      handKey: view ? cur.plan.key : null,
    };
    const same = shown && Object.keys(next).every((k) => shown[k] === next[k]);
    if (!same) { shown = next; publish(shown); }
    releaseHeld(view);
  };

  const start = (plan, gs) => {
    const watched = !!last && idOf(last.tableId) === idOf(gs.tableId);
    seen.push(plan.key);
    if (seen.length > 20) seen.shift();
    cur = {
      plan, startedAt: now(), end: gs, lastDone: gs,
      before: watched && handKeyOf(last) === plan.key && LIVE_PHASES.has(last.phase) ? last : null,
      joined: !watched,
      jump: !watched || isHidden() || reducedMotion(),
      mySeat: input.mySeat, isSpectating: input.isSpectating,
    };
    // (yourSeat is on the frame itself; the store's own seat follows a moment later)
    if (Number.isInteger(gs.yourSeat)) cur.mySeat = gs.yourSeat;
    cur.isSpectating = !!gs.isSpectator;
    for (const g of grace) { clearTimer(g.timer); held.push({ when: g.when, fn: g.fn }); }
    grace = [];
  };

  const frame = (nextInput) => {
    input = { ...input, ...nextInput };
    const gs = steady(input.gameState);
    if (input.connected === false) { last = null; lostFrame = gs; }
    if (cur) {
      const sameHand = !!gs && input.onTable !== false && handKeyOf(gs) === cur.plan.key && DONE_PHASES.has(gs.phase);
      if (!sameHand) cur = null;
      else if (gs.phase === 'HandComplete') cur.lastDone = gs;
    }
    if (!cur && gs && input.onTable !== false) {
      const plan = handEndPlan(gs);
      if (plan && plan.key && !seen.includes(plan.key)) start(plan, gs);
    }
    if (gs && input.connected !== false && gs !== lostFrame) { last = gs; lostFrame = null; }
    if (!gs || input.onTable === false) {
      const waiting = grace;
      grace = [];
      for (const g of waiting) { clearTimer(g.timer); run(g.fn); }
    }
    update();
  };

  const visibility = () => {
    if (cur && isHidden()) cur.jump = true;
    update();
  };

  const hold = (when, fn) => {
    const view = viewNow();
    if (cur && view && view.open) {
      if (when === 'result' && view.resultShown) { run(fn); return; }
      held.push({ when, fn });
      return;
    }
    const gs = input.gameState;
    if (input.onTable !== false && timesHandEnd(gs) && LIVE_PHASES.has(gs.phase)) {
      const entry = { when, fn, timer: null };
      entry.timer = setTimer(() => {
        grace = grace.filter((g) => g !== entry);
        run(fn);
      }, EVENT_GRACE_MS);
      grace.push(entry);
      return;
    }
    run(fn);
  };

  return { frame, visibility, hold, shown: () => shown };
}
