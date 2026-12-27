/**
 * lastHands - everything the Last Hand screen KNOWS (2026-12-27, owner: "the
 * last hand feature needs to back atleast 5 hands and needs improved
 * majorly"). The screen (components/replay/HandReplayViewer.jsx) only draws.
 *
 *  - which hands: the table's own list (tableStore.handHistories, cleared when
 *    he leaves the table) and the lobby hand log (progressStore.handLog, kept)
 *    as ONE list, one entry per `<tableId>:<handNumber>`, oldest first. His own
 *    hands (dealt in) are numbered; a hand he only watched (after a bust, or
 *    sat out) is marked and never pushes one of his out;
 *  - which one is open: the entry is held by its key, so another hand that
 *    finishes behind the screen never changes what he is reading;
 *  - what it says: his result line, the players in the order that matters,
 *    side pots, the five winning cards, and each street in plain lines;
 *  - when it must get out of the way: his turn (turnStep).
 *
 * Every server field newer than the first record shape is optional
 * (buttonSeat, endedAt, tableName, tournamentName, runoutFrom,
 * winners[].bestFive): a stored hand without them reads just as well.
 * Rule 18: a hand NAME only next to that player's shown cards.
 *
 * Pure (no React, no DOM, no store), run by tests/broadcast/lastHands.test.mjs.
 */

import {
  handKey, ownHandResult, ownHoleCardsOf, rowNotDealtIn, rowIsMidHandJoiner, potTotal, recordStakes,
  winnerHandText, plainActionText, parseLogAction, autoActionNote, recordIsTournament,
} from './handLog.js';
import { sanitizeShownCards } from './tablePayload.js';
import { evaluateHandStrength } from './handStrength.js';
import { buildReplaySteps } from '../components/replay/replaySteps.js';

/** How many of his own hands the screen goes back through. */
export const LAST_HANDS_MAX = 50;
/** How many watched hands ride along (never instead of his own). */
export const WATCHED_HANDS_MAX = 20;

const isInt = (n) => Number.isInteger(n);
const list = (v) => (Array.isArray(v) ? v : []);
const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const sameId = (a, b) => a != null && b != null && String(a) === String(b);
/** 1234567 -> '1,234,567' (the same on every phone). */
export const chips = (n) => Math.round(num(n)).toLocaleString('en-US');
const nameText = (v, seat) => {
  const t = typeof v === 'string' ? v.trim() : '';
  return t || (isInt(seat) && seat >= 0 ? `Seat ${seat + 1}` : 'Player');
};

const RANK_WORDS = { 14: 'Ace', 13: 'King', 12: 'Queen', 11: 'Jack' };
const SUIT_WORDS = ['hearts', 'diamonds', 'clubs', 'spades'];
/** 'Ace of spades' (what a screen reader says for a card). */
export function cardWords(card) {
  if (!card || typeof card !== 'object') return 'hidden card';
  const suit = typeof card.suit === 'number' ? SUIT_WORDS[card.suit] : card.suit;
  return `${RANK_WORDS[card.rank] || card.rank} of ${suit}`;
}

// ── Which hands ────────────────────────────────────────────────────────────

/** A record the screen can show at all. */
export const usable = (rec) => !!rec && typeof rec === 'object' && list(rec.players).some((p) => p && isInt(p.seatIndex));

/** A list of real cards or nothing: a hand with one damaged card in it is a hidden hand, never half of one. */
const wholeHand = (v) => (Array.isArray(v) && v.length ? sanitizeShownCards(v) : v);
/**
 * A stored record as the screen can draw it. One damaged old hand (a missing
 * player row, a card that is null) must never take the whole screen down with
 * it: rows without a seat go, a hand with a card that is no card reads as not
 * shown, and the board keeps its real cards. A sound record comes back as it is.
 */
export function cleanRecord(rec) {
  if (!usable(rec)) return rec;
  const out = {};
  const players = rec.players.filter((p) => p && isInt(p.seatIndex)).map((p) => {
    const cards = wholeHand(p.holeCards);
    return cards === p.holeCards || (cards && cards.length === p.holeCards.length) ? p : { ...p, holeCards: null };
  });
  if (players.length !== rec.players.length || players.some((p, i) => p !== rec.players[i])) out.players = players;
  if (Array.isArray(rec.communityCards)) {
    const board = rec.communityCards.filter((c) => sanitizeShownCards([c]));
    if (board.length !== rec.communityCards.length) out.communityCards = board;
  }
  if (rec.viewerHoleCards && !wholeHand(rec.viewerHoleCards)) out.viewerHoleCards = null;
  return Object.keys(out).length ? { ...rec, ...out } : rec;
}

const epochMs = (v) => {
  if (v == null || v === '') return null;
  if (v instanceof Date) return Number.isFinite(v.getTime()) ? v.getTime() : null;
  const n = typeof v === 'number' ? v : (/^\d+$/.test(String(v)) ? Number(v) : Date.parse(v));
  return Number.isFinite(n) && n > 0 ? n : null;
};
/** When the hand ended (epoch ms), or null when no copy says. */
export function handTimeOf(rec) {
  if (!rec || typeof rec !== 'object') return null;
  return epochMs(rec.endedAt) ?? epochMs(rec.receivedAt) ?? epochMs(rec.timestamp);
}

/** The same by the server's clock only (a phone's clock may be hours off). */
const serverTimeOf = (rec) => epochMs(rec.endedAt) ?? epochMs(rec.timestamp);

// How the table shows an all-in run-out of a tournament hand (the hand-end
// contract, 2026-12-27): one street every 1.2 s, the winner 0.6 s after the last.
const RUNOUT_STEP_MS = 1200;
const RUNOUT_TAIL_MS = 600;
/**
 * How long (ms) this hand must still stay out of the list: the server sends
 * the finished hand at once, while the table is still turning the board over.
 * Its chip, or the button, must not tell who won before the table does.
 * 0 = it may be shown (every hand but a tournament run-out that just came in).
 */
export function revealWait(rec, now) {
  if (!rec || typeof rec !== 'object' || ![0, 3, 4].includes(rec.runoutFrom) || !recordIsTournament(rec)) return 0;
  const came = epochMs(rec.receivedAt);
  if (came === null || !Number.isFinite(now)) return 0;
  const hold = (rec.runoutFrom === 0 ? 3 : 5 - rec.runoutFrom) * RUNOUT_STEP_MS + RUNOUT_TAIL_MS;
  const left = came + hold - now;
  return left > 0 && left <= hold ? left : 0;
}

/** One hand's key in the list: `<tableId>:<handNumber>`; a record without a table falls back to its own id. */
export function handIdOf(rec) {
  if (!rec || typeof rec !== 'object') return '';
  const key = handKey(rec);
  if (key) return key;
  if (typeof rec.handId === 'string' && rec.handId) return `id:${rec.handId}`;
  return `n:${rec.handNumber ?? ''}:${handTimeOf(rec) ?? ''}`;
}

/** Two copies of one hand: `a`, plus every field only `b` has. */
function mergeCopies(a, b) {
  let out = a;
  for (const k of Object.keys(b)) {
    if ((a[k] === undefined || a[k] === null) && b[k] !== undefined && b[k] !== null) {
      if (out === a) out = { ...a };
      out[k] = b[k];
    }
  }
  return out;
}

/**
 * The lobby hand log and the table's own list as one, oldest first, each hand
 * once. Both lists are already in order, so a hand only the table's list has
 * goes right after its neighbour there: no clock is needed (a phone's clock
 * may be off from the server's stamps). Lists with no hand in common are put
 * together by time; with no time either, the table's (live) hands come last.
 * `join(second, first)` = one record of a hand both lists have (the store's
 * hydrateHandLog keeps the server's copy as it is).
 */
export function mergeHandLists(logRecords, tableRecords, join = mergeCopies) {
  const slots = [];
  const at = new Map();
  for (const rec of list(logRecords)) {
    if (!usable(rec)) continue;
    const id = handIdOf(rec);
    if (at.has(id)) { const s = at.get(id); s.rec = mergeCopies(s.rec, rec); continue; }
    const slot = { rec, before: [], after: [] };
    at.set(id, slot);
    slots.push(slot);
  }
  const tail = [];
  let prev = null;
  let head = [];
  // hands from before the first one both lists have: in front of it, and in
  // front of every older hand the server's own clock says came later
  const putBefore = (records, slot) => {
    for (const rec of records) {
      const t = serverTimeOf(rec);
      const later = t === null ? null : slots.slice(0, slots.indexOf(slot)).find((s) => { const st = s.rec && serverTimeOf(s.rec); return st !== null && st > t; });
      (later || slot).before.push(rec);
    }
  };
  for (const rec of list(tableRecords)) {
    if (!usable(rec)) continue;
    const id = handIdOf(rec);
    const slot = at.get(id);
    // the table's copy went through the store's checks: it comes first
    if (slot && slot.rec) {
      slot.rec = join(rec, slot.rec);
      if (!prev && head.length) { putBefore(head, slot); head = []; }
      prev = slot;
      continue;
    }
    if (at.has(id)) continue;
    at.set(id, {});
    if (prev) prev.after.push(rec); else head.push(rec);
  }
  for (const rec of head) {
    const t = handTimeOf(rec);
    const next = t === null ? null : slots.find((s) => { const st = handTimeOf(s.rec); return st !== null && st > t; });
    if (next) next.before.push(rec); else tail.push(rec);
  }
  return [...slots.flatMap((s) => [...s.before, s.rec, ...s.after]), ...tail];
}

/** The record with `yourSeat` filled from the server's `viewerSeat` when only that says which seat was his. */
function seatStamped(rec) {
  if (isInt(rec.yourSeat) && rec.yourSeat >= 0) return rec;
  if (!isInt(rec.viewerSeat) || rec.viewerSeat < 0) return rec;
  return { ...rec, yourSeat: rec.viewerSeat };
}

/** His result when he was DEALT INTO this hand, else null (watched, sat out, sat down mid-hand). */
export function dealtInResult(rec, myName) {
  if (!usable(rec)) return null;
  const r = ownHandResult(seatStamped(rec), myName);
  if (!r) return null;
  const row = list(rec.players).find((p) => p && p.seatIndex === r.seat);
  if (rowNotDealtIn(rec, row) && !list(r.holeCards).length) return null;
  return r;
}

/** The newest `max` records; when there are more, the hands he only watched go first (oldest first), then his oldest. */
export function trimKeepingOwn(records, max, myName) {
  const all = list(records);
  let over = all.length - max;
  if (over <= 0) return all;
  const own = all.map((r) => !!dealtInResult(r, myName));
  const kept = all.filter((_, i) => { if (own[i] || over <= 0) return true; over -= 1; return false; });
  return over > 0 ? kept.slice(over) : kept;
}

/** Cards players showed after a hand was over: { [handKey]: { [seat]: cards } } merged into its record. */
export function withShownCards(rec, shownCards) {
  const by = shownCards && typeof shownCards === 'object' ? shownCards[handIdOf(rec)] : null;
  if (!by || typeof by !== 'object') return rec;
  let changed = false;
  const players = list(rec.players).map((p) => {
    const cards = p && wholeHand(by[p.seatIndex]);
    if (!Array.isArray(cards) || !cards.length || (Array.isArray(p.holeCards) && p.holeCards.length)) return p;
    changed = true;
    return { ...p, shownAfter: cards };
  });
  return changed ? { ...rec, players } : rec;
}

/**
 * The entries of the screen, oldest first:
 * { key, rec, own, n, total, mine } - `own` = he was dealt in, `n` of `total`
 * counts his own hands only, `mine` = his result (ownHandResult) or null.
 * Watched hands: only those of the newest hand's table, never more than
 * WATCHED_HANDS_MAX and never at the cost of one of his own. With `now` (ms),
 * a hand whose board the table is still turning over is left out (revealWait).
 */
export function buildLastHands({ logRecords, tableRecords, myName, shownCards, now = null, max = LAST_HANDS_MAX, maxWatched = WATCHED_HANDS_MAX } = {}) {
  const all = mergeHandLists(logRecords, tableRecords);
  // (a table that has gone on to a later hand is done turning cards over)
  const lastOf = new Map(all.map((r) => [String(r.tableId ?? ''), r]));
  const merged = all.filter((r) => lastOf.get(String(r.tableId ?? '')) !== r || !revealWait(r, now)).map(cleanRecord);
  const newest = merged[merged.length - 1] || null;
  const entries = merged.map((raw) => {
    const rec = withShownCards(seatStamped(raw), shownCards);
    const mine = dealtInResult(rec, myName);
    return { key: handIdOf(rec), rec, own: !!mine, mine };
  });
  const own = entries.filter((e) => e.own).slice(-Math.max(5, max));
  const watched = entries.filter((e) => !e.own && newest && sameId(e.rec.tableId, newest.tableId)).slice(-maxWatched);
  const keep = new Set([...own, ...watched]);
  const numbers = new Map(own.map((e, i) => [e, i + 1]));
  return entries.filter((e) => keep.has(e)).map((e) => ({ ...e, n: numbers.get(e) || 0, total: own.length }));
}

/** One record as an entry of its own (a shared link, or a hand no list has any more). */
export function soloEntry(rec, myName = '', { shared = false } = {}) {
  const stamped = usable(rec) ? seatStamped(cleanRecord(rec)) : rec;
  const mine = shared ? null : dealtInResult(stamped, myName);
  return { key: handIdOf(rec), rec: stamped, own: !!mine, mine, n: 0, total: 0, ...(shared ? { shared: true } : {}) };
}

/** The hand the Last Hand button opens: his own newest, else the newest one he watched; null = no button. */
export function handToOpen(entries) {
  const all = list(entries);
  for (let i = all.length - 1; i >= 0; i--) if (all[i].own) return all[i];
  return all[all.length - 1] || null;
}

/**
 * Where he is: the entries with the open one always among them (it may have
 * dropped off the far end while he was reading), its index and its neighbours.
 */
export function openView(entries, open) {
  const all = list(entries);
  let items = all;
  let index = open ? all.findIndex((e) => e.key === open.key) : -1;
  if (index < 0 && open) { items = [open, ...all]; index = 0; }
  const entry = index >= 0 ? items[index] : null;
  return {
    items,
    index,
    entry,
    older: index > 0 ? items[index - 1] : null,
    newer: index >= 0 && index < items.length - 1 ? items[index + 1] : null,
  };
}

/** 'Last hand' / '1 hand ago' / '3 hands ago' / 'Hand you watched' / 'Hand 118' (a shared link). */
export function titleOf(entry) {
  if (!entry) return 'Last hand';
  if (entry.shared) return entry.rec && entry.rec.handNumber ? `Hand ${entry.rec.handNumber}` : 'Shared hand';
  if (!entry.own) return 'Hand you watched';
  const ago = entry.total - entry.n;
  if (!entry.n || ago <= 0) return 'Last hand';
  return ago === 1 ? '1 hand ago' : `${ago} hands ago`;
}
/** 'Hand 3 of 14' ('' for a hand that is not in his list). */
export function positionOf(entry) {
  return entry && entry.n > 0 ? `Hand ${entry.n} of ${entry.total}` : '';
}

// ── Getting out of the way: his turn ───────────────────────────────────────

const NO_TURN_PHASES = new Set(['WaitingForPlayers', 'HandComplete', 'Showdown']);
/**
 * Is it his turn at the table on screen: { mine, startedAt, timeoutMs } from
 * the live state (a draw round runs on its own clock, for everyone at once).
 */
export function ownTurnOf(gs) {
  const off = { mine: false, startedAt: 0, timeoutMs: 0 };
  if (!gs || typeof gs !== 'object' || gs.isSpectator === true) return off;
  const seat = isInt(gs.yourSeat) ? gs.yourSeat : -1;
  if (seat < 0 || !list(gs.yourCards).length || NO_TURN_PHASES.has(gs.phase)) return off;
  const row = list(gs.seats).find((s) => s && s.seatIndex === seat) || list(gs.seats)[seat];
  if (!row || row.folded === true || row.eliminated === true) return off;
  if (gs.isDrawPhase === true && num(gs.drawStartedAt) > 0) {
    if (list(gs.drawsCompleted).includes(seat)) return off;
    return { mine: true, startedAt: num(gs.drawStartedAt), timeoutMs: num(gs.drawTimeout) || 30000 };
  }
  if (gs.activeSeatIndex !== seat) return off;
  return { mine: true, startedAt: num(gs.turnStartedAt), timeoutMs: num(gs.turnTimeout) || 30000 };
}

/**
 * The turn the open screen has to give way to: the one at the table on screen,
 * else his turn at ANOTHER table he plays (`elsewhere`; the soonest to run
 * out). The screen covers the table tabs, so nothing else would tell him.
 */
export function turnToShow(gameState, activeTables) {
  const here = ownTurnOf(gameState);
  if (here.mine || !activeTables || typeof activeTables.forEach !== 'function') return here;
  let other = null;
  activeTables.forEach((entry) => {
    const gs = entry && entry.gameState;
    if (!gs || (gameState && sameId(gs.tableId, gameState.tableId))) return;
    const t = ownTurnOf(gs);
    if (!t.mine || !(t.startedAt > 0)) return;
    if (!other || t.startedAt + t.timeoutMs < other.startedAt + other.timeoutMs) other = { ...t, elsewhere: true };
  });
  return other || here;
}

/** Whole seconds left on that turn (null = the clock is not known). */
export function turnSecondsLeft(turn, now) {
  if (!turn || !turn.mine || !(turn.startedAt > 0) || !(turn.timeoutMs > 0) || !Number.isFinite(now)) return null;
  const total = Math.ceil(turn.timeoutMs / 1000);
  return Math.max(0, Math.min(total, Math.ceil((turn.startedAt + turn.timeoutMs - now) / 1000)));
}

/**
 * What the open screen does when the turn changes. `state` = { ready, turn }:
 * ready = no turn of his was running (or a NEW one started) since it opened.
 *  - opened between hands / on somebody else's turn, his turn starts: 'close'
 *    (he sees the table);
 *  - opened during his own turn: 'warn' (the countdown and the way back), and
 *    the turn after that one closes it;
 *  - `busy` (he is writing a report): 'warn', closed as soon as he is done.
 */
export function turnStep(state, turn, busy = false) {
  const prev = state || { ready: true, turn: 0 };
  if (!turn || !turn.mine) return { ready: true, turn: 0, action: 'none' };
  const fresh = prev.turn > 0 && turn.startedAt > 0 && prev.turn !== turn.startedAt;
  const ready = prev.ready || fresh;
  if (ready && !busy) return { ready, turn: turn.startedAt, action: 'close' };
  return { ready, turn: turn.startedAt, action: 'warn' };
}
/** The state the screen opens with. */
export function turnStart(turn) {
  return turn && turn.mine ? { ready: false, turn: turn.startedAt } : { ready: true, turn: 0 };
}

/**
 * A key while the screen is open: what it does here. Everything else stops at
 * the screen ('hold'), so no fold / call / raise key reaches the table behind
 * it. 'pass' = the browser's own chord (Ctrl+C ...), still kept from the table.
 */
export function keyAction(e, { replaying = false } = {}) {
  if (!e || typeof e.key !== 'string') return 'hold';
  if (e.key === 'Escape') return 'escape';
  if (e.key === 'Tab') return 'tab';
  if (e.ctrlKey || e.metaKey || e.altKey) return 'pass';
  if (e.key === 'ArrowLeft') return replaying ? 'back' : 'older';
  if (e.key === 'ArrowRight') return replaying ? 'next' : 'newer';
  return 'hold';
}

/** A finished swipe: 'older' (finger to the right), 'newer' (to the left) or null (a scroll, a tap). */
export function swipeOf(dx, dy) {
  if (!Number.isFinite(dx) || !Number.isFinite(dy)) return null;
  if (Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.8) return null;
  return dx > 0 ? 'older' : 'newer';
}

// ── What it says: the result ───────────────────────────────────────────────

/** Short chips for the strip: 12,050 / 243.5K / 1.2M. */
export function shortChips(n) {
  const v = Math.abs(Math.round(num(n)));
  const cut = (x, unit) => { const r = Math.floor(x * 10) / 10; return `${r >= 100 || Number.isInteger(r) ? Math.floor(r) : r.toFixed(1)}${unit}`; };
  if (v >= 1e9) return cut(v / 1e9, 'B');
  if (v >= 1e6) return cut(v / 1e6, 'M');
  if (v >= 1e5) return cut(v / 1e3, 'K');
  return chips(v);
}

/** The strip's line under his cards: { text, tone } - '+2,075', '-300', 'Fold', 'Even', 'Watched'. */
export function stripAmount(entry) {
  if (!entry || !entry.own || !entry.mine) return { text: 'Watched', tone: 'watched' };
  const m = entry.mine;
  const net = typeof m.net === 'number' ? m.net : (m.won ? m.chipsWon : null);
  if (net > 0) return { text: `+${shortChips(net)}`, tone: 'win' };
  if (net < 0) return { text: `-${shortChips(net)}`, tone: m.folded ? 'fold' : 'loss' };
  if (m.folded) return { text: 'Fold', tone: 'fold' };
  return { text: net === 0 ? 'Even' : 'Lost', tone: net === 0 ? 'even' : 'loss' };
}

/** The strip's chip in words, for a screen reader: 'Hand 3, won 2,075' / 'Hand 4, folded, cost 300'. */
export function stripWords(entry) {
  if (!entry || !entry.own || !entry.mine) return 'A hand you watched';
  const m = entry.mine;
  const net = typeof m.net === 'number' ? m.net : (m.won ? m.chipsWon : null);
  const what = net > 0 ? `won ${chips(net)}`
    : m.folded && !m.won ? `folded${net < 0 ? `, cost ${chips(-net)}` : ''}`
      : net < 0 ? `lost ${chips(-net)}` : net === 0 ? 'broke even' : 'lost';
  return `Hand ${entry.n}, ${what}`;
}

/**
 * What the hand did to a seat's stack (insurance included), or null when the
 * record has no stacks. A seat that folded and won nothing can only have gone
 * down: a rise there is chips he added, not a win (as in handLog ownHandResult).
 */
const netOf = (row, won) => {
  if (!row || typeof row.endChips !== 'number' || typeof row.startChips !== 'number') return null;
  const moved = row.endChips - row.startChips;
  return (row.folded === true && !won ? Math.min(0, moved) : moved) + num(row.insuranceDelta);
};

/** Everyone who took chips, most first: { seat, name, me, amount (from the pots), net, handName ('' unless he showed his cards) }. */
export function winnersOf(rec, mySeat = -1) {
  const bySeat = new Map();
  for (const w of list(rec && rec.winners)) {
    if (!w || typeof w !== 'object') continue;
    const seat = isInt(w.seatIndex) ? w.seatIndex : -1;
    const row = list(rec.players).find((p) => p && p.seatIndex === seat);
    const shown = !!row && list(row.holeCards).length > 0;
    const cur = bySeat.get(seat) || { seat, name: nameText(row ? row.name : w.name, seat), me: seat >= 0 && seat === mySeat, amount: 0, net: netOf(row, true), handName: '' };
    cur.amount += Math.max(0, num(w.chipsWon));
    if (!cur.handName && shown) cur.handName = winnerHandText(w.handName) || winnerHandText(row.handName);
    bySeat.set(seat, cur);
  }
  return [...bySeat.values()].filter((w) => w.amount > 0).sort((a, b) => b.amount - a.amount);
}

/** ' with a Full House' / ' with Two Pair, Kings and 7s' ('' without a name). */
export const withHand = (name) => (name ? ` with ${/^(straight|flush|full house|royal flush|pair|\d-card)/i.test(name) ? 'a ' : ''}${name}` : '');

const joinNames = (names) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`);

/** The pots when there is more than one: [{ label, amount, winners: [{ name, me, amount }] }], else []. */
export function sidePotsOf(rec, mySeat = -1) {
  const pots = list(rec && rec.pots).filter((p) => p && num(p.amount) > 0);
  if (pots.length < 2) return [];
  const nameOf = (seat) => nameText(list(rec.players).find((p) => p && p.seatIndex === seat)?.name, seat);
  return pots.map((p, i) => {
    const seats = list(p.winners).filter(isInt);
    const share = new Map(list(p.winnerAmounts).filter((w) => w && isInt(w.seatIndex)).map((w) => [w.seatIndex, num(w.amount)]));
    return {
      label: i === 0 ? 'Main pot' : (pots.length > 2 ? `Side pot ${i}` : 'Side pot'),
      amount: num(p.amount),
      winners: seats.map((s) => ({ seat: s, name: nameOf(s), me: s === mySeat, amount: share.has(s) ? share.get(s) : (seats.length === 1 ? num(p.amount) : null) })),
    };
  });
}

/** The hand's own log in order ([] = an old record, or a game whose record has none: only each player's own list). */
const logOf = (rec) => list(rec && rec.actionLog).filter((a) => a && typeof a === 'object' && isInt(a.seatIndex) && typeof a.action === 'string');

const STREET_WORDS = { PreFlop: 'before the flop', Flop: 'on the flop', Turn: 'on the turn', River: 'on the river' };
/** { [seat]: 'before the flop' | 'on the flop' | ... } for every fold the record tells the street of. */
function foldStreets(rec) {
  const out = {};
  let street = 'PreFlop';
  for (const a of logOf(rec)) {
    if (typeof a.street === 'string' && a.street) street = a.street;
    if (parseLogAction(a.action).kind === 'fold') out[a.seatIndex] = STREET_WORDS[street] || '';
  }
  return out;
}

/**
 * The big line of the screen: { tone, headline, detail }.
 * tone: 'win' | 'loss' | 'fold' | 'even' | 'watched' (nobody's own hand).
 * Every 'won' / 'lost' number on the screen is what the hand did to a STACK;
 * the pot and what he put in are said in `detail`, so "You won 2,075" and the
 * table's "wins 3,575" are plainly the same hand.
 */
export function resultLine(entry) {
  const { parts, ...line } = resultParts(entry);
  return { ...line, detail: parts.join('. ') };
}
/** The same with `parts`: the sentences of `detail`, so a narrow phone breaks the line between two of them. */
export function resultParts(entry) {
  const rec = entry && entry.rec;
  const m = entry && entry.mine;
  const winners = winnersOf(rec, m ? m.seat : -1);
  if (!m) {
    if (!winners.length) return { tone: 'watched', headline: 'Hand over', parts: [] };
    const pot = potTotal(rec);
    const sides = sidePotsOf(rec).length > 0;
    if (winners.length > 1 && !sides) return { tone: 'watched', headline: 'Split pot', parts: [`${joinNames(winners.map((w) => w.name))} shared ${chips(pot)}`] };
    const top = winners[0];
    return {
      tone: 'watched',
      headline: `${top.name} won ${chips(top.net > 0 ? top.net : top.amount)}`,
      parts: [sides ? `${chips(pot)} in the pots` : `The pot was ${chips(pot)}`],
    };
  }
  const net = m.net;
  const pot = m.pot || potTotal(rec);
  const put = typeof net === 'number' ? m.chipsWon - net + (m.insuranceDelta || 0) : null; // what he put into the pot
  const others = winners.filter((w) => !w.me);
  const row = list(rec.players).find((p) => p && p.seatIndex === m.seat) || {};
  const say = (...words) => words.filter(Boolean);
  const insurance = m.insuranceDelta ? `Insurance ${m.insuranceDelta > 0 ? 'paid you' : 'cost you'} ${chips(Math.abs(m.insuranceDelta))}` : '';
  const winner = !others.length ? ''
    : others.length > 1 && !sidePotsOf(rec, m.seat).length ? `${joinNames(others.map((w) => w.name))} split the pot`
      : others[0].handName ? `${others[0].name} won${withHand(others[0].handName)}` : `${others[0].name} took the pot of ${chips(pot)}`;
  if (m.folded && !m.won) {
    const cost = typeof net === 'number' && net < 0 ? `It cost you ${chips(-net)}` : 'It cost you nothing';
    return { tone: 'fold', headline: 'You folded', parts: say(cost, winner) };
  }
  if (m.won) {
    const got = !others.length ? `The pot was ${chips(pot)}`
      : sidePotsOf(rec, m.seat).length ? `You took ${chips(m.chipsWon)} of the ${chips(pot)} in the pots`
        : `You split a pot of ${chips(pot)}`;
    if (net === null) return { tone: 'win', headline: `You won ${chips(m.chipsWon)}`, parts: say(got) };
    const parts = say(got, put > 0 ? `You put in ${chips(put)}` : '', insurance);
    if (net > 0) return { tone: 'win', headline: `You won ${chips(net)}`, parts };
    if (net === 0) return { tone: 'even', headline: 'You broke even', parts };
    return { tone: 'loss', headline: `You lost ${chips(-net)}`, parts };
  }
  if (net === null) return { tone: 'loss', headline: 'You lost', parts: say(winner) };
  if (net === 0) return { tone: 'even', headline: 'You broke even', parts: say(insurance, winner) };
  if (net > 0) return { tone: 'win', headline: `You won ${chips(net)}`, parts: say(insurance, winner) };
  const out = num(row.startChips) > 0 && num(row.endChips) + (m.insuranceDelta || 0) <= 0;
  return { tone: 'loss', headline: `You lost ${chips(-net)}`, parts: say(winner, out ? 'That was all your chips' : '', insurance) };
}

/** Short words for one player's part in the hand (never a hand name for cards nobody saw). */
function rowNote(r) {
  if (r.won && r.handName) return r.handName;
  if (r.won) return r.uncontested ? 'Everyone else folded' : (r.mucked ? 'Mucked' : '');
  if (r.folded) return r.foldedAt ? `Folded ${r.foldedAt}` : 'Folded';
  if (r.mucked) return 'Mucked';
  if (r.handName) return r.handName;
  return r.cards ? '' : 'Cards not shown';
}

/**
 * The players in the order that matters: winners (most first), then he
 * himself, then shown hands, mucked hands, the rest; everyone who only folded
 * is in `folded` (one quiet line). Each row: { seat, name, me, won, amount,
 * net, cards, showedAfter, handName, mucked, folded, foldedAt, note, tags }.
 */
export function playersOf(entry) {
  const rec = entry && entry.rec;
  if (!usable(rec)) return { rows: [], folded: [], satOut: [] };
  const mySeat = entry.mine ? entry.mine.seat : -1;
  const winners = winnersOf(rec, mySeat);
  const folds = foldStreets(rec);
  const tags = seatTags(rec);
  const players = list(rec.players).filter((p) => p && isInt(p.seatIndex) && !rowIsMidHandJoiner(rec, p));
  const live = players.filter((p) => p.folded !== true);
  const rows = []; const folded = []; const satOut = [];
  for (const p of players) {
    const seat = p.seatIndex;
    const me = seat === mySeat;
    if (!me && rowNotDealtIn(rec, p)) { satOut.push(nameText(p.name, seat)); continue; }
    const w = winners.find((x) => x.seat === seat);
    const shown = list(p.holeCards).length ? p.holeCards : null;
    const after = !shown && list(p.shownAfter).length ? p.shownAfter : null;
    const mineCards = me ? ownHoleCardsOf(rec, seat) : null;
    const cards = shown || after || (list(mineCards).length ? mineCards : null);
    const r = {
      seat, me, name: nameText(p.name, seat), won: !!w, amount: w ? w.amount : 0,
      net: me && entry.mine ? entry.mine.net : netOf(p, !!w),
      cards, shown: !!shown, showedAfter: !!after, onlyHeSees: me && !!cards && !shown && !after,
      handName: shown ? (w && w.handName) || winnerHandText(p.handName) : '',
      mucked: p.mucked === true, folded: p.folded === true, foldedAt: folds[seat] || '', uncontested: live.length < 2, tags: tags[seat] || [],
    };
    r.note = rowNote(r);
    if (r.folded && !me && !after && !w) folded.push(r); else rows.push(r);
  }
  const rank = (r) => (r.won ? 0 : r.me ? 1 : r.shown ? 2 : r.mucked ? 3 : r.folded ? 5 : 4);
  rows.sort((a, b) => rank(a) - rank(b) || b.amount - a.amount || a.seat - b.seat);
  folded.sort((a, b) => a.seat - b.seat);
  return { rows, folded, satOut };
}

/** { [seat]: ['Dealer', 'Small blind', 'Big blind'] } - the dealer only when the record says who had the button. */
export function seatTags(rec) {
  const out = {};
  const add = (seat, t) => { if (!isInt(seat) || seat < 0) return; (out[seat] = out[seat] || []).push(t); };
  // (Stud has no dealer button: the server still counts one)
  if (rec && isInt(rec.buttonSeat) && !/stud|razz/i.test(rec.variant || '')) add(rec.buttonSeat, 'Dealer');
  const log = logOf(rec);
  const posts = log.length ? log : list(rec && rec.players).flatMap((p) => list(p && p.actions).map((action) => ({ seatIndex: p.seatIndex, action: String(action) })));
  for (const a of posts) {
    const k = parseLogAction(a.action).kind;
    if (k === 'sb') add(a.seatIndex, 'Small blind');
    if (k === 'bb') add(a.seatIndex, 'Big blind');
  }
  return out;
}

const HIGH_BOARD_GAMES = /^(texas-holdem|holdem|omaha|omaha-5|omaha-6|short-deck|pineapple|crazy-pineapple)$/i;
const cardId = (c) => (c && typeof c === 'object' ? `${c.rank}-${c.suit}` : '');
/**
 * The five cards that won the (main) pot, as a Set of ids for isBest(): the
 * server's own (`winners[].bestFive`) when sent, else worked out from cards
 * that were SHOWN. Empty when nobody showed, the pot was split, or the game is
 * not a high-card board game.
 */
export function winningCards(rec) {
  const none = new Set();
  const pot0 = list(list(rec && rec.pots)[0]?.winners).filter(isInt);
  const seats = pot0.length ? pot0 : list(rec && rec.winners).map((w) => w && w.seatIndex).filter(isInt);
  if (new Set(seats).size !== 1) return none;
  const row = list(rec.players).find((p) => p && p.seatIndex === seats[0]);
  if (!row || !list(row.holeCards).length) return none;
  const sent = list(rec.winners).find((w) => w && w.seatIndex === seats[0] && list(w.bestFive).length === 5);
  if (sent) return new Set(sent.bestFive.map(cardId));
  const variant = rec.variant || 'texas-holdem';
  const board = list(rec.communityCards);
  if (!HIGH_BOARD_GAMES.test(variant) || board.length < 5) return none;
  try {
    const best = evaluateHandStrength(row.holeCards, board, { variant });
    return new Set(list(best && best.bestFive).map(cardId));
  } catch { return none; }
}
export const isBest = (set, card) => !!set && set.has(cardId(card));

/** 'Blinds 200 / 400, ante 50' ('' when the record cannot tell). */
export function stakesText(rec) {
  const s = recordStakes(rec);
  const parts = [];
  if (s.bb > 0) parts.push(`Blinds ${chips(s.sb)} / ${chips(s.bb)}`);
  if (s.ante > 0) parts.push(`${parts.length ? 'ante' : 'Ante'} ${chips(s.ante)}`);
  return parts.join(', ');
}

/** The small print: where and when - ['Online League - Table 2', '9:42 PM', 'Hand 118']. */
export function whereAndWhen(rec, now = null) {
  const out = [];
  if (!rec || typeof rec !== 'object') return out;
  const table = typeof rec.tableName === 'string' ? rec.tableName.trim() : '';
  const event = typeof rec.tournamentName === 'string' ? rec.tournamentName.trim() : '';
  if (event && !table.toLowerCase().includes(event.toLowerCase())) out.push(event);
  if (table) out.push(table);
  const t = handTimeOf(rec);
  if (t !== null) {
    const d = new Date(t);
    const today = Number.isFinite(now) && new Date(now).toDateString() === d.toDateString();
    const time = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }).replace(/\u202f/g, ' ');
    out.push(today ? time : `${d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}, ${time}`);
  }
  if (rec.handNumber != null && rec.handNumber !== '') out.push(`Hand number ${rec.handNumber}`);
  return out;
}

// ── What happened, street by street ────────────────────────────────────────

/** A game with a board (Stud and the draw games have none). */
export const isBoardGame = (rec) => /^(texas-holdem|holdem|omaha.*|short-deck|pineapple|crazy-pineapple)$/i.test((rec && rec.variant) || 'texas-holdem');
const DRAW_GAMES = /^(five-card-draw|triple-draw|badugi)$/i;
const STREET_TITLE = { PreFlop: 'Preflop', ThirdStreet: 'Third street', FourthStreet: 'Fourth street', FifthStreet: 'Fifth street', SixthStreet: 'Sixth street', SeventhStreet: 'Seventh street', Bet1: 'First bets', Bet2: 'Second bets', Bet3: 'Third bets', Bet4: 'Last bets', Draw1: 'First draw', Draw2: 'Second draw', Draw3: 'Third draw' };
/** 'ThirdStreet' -> 'Third street', for the replay's heading; a word it does not know stays. */
export const streetTitle = (phase) => STREET_TITLE[phase] || (typeof phase === 'string' ? phase : '');

/**
 * The hand in plain lines: [{ key, title, cards (this street's new board
 * cards), pot (in the middle when the street began), lines, quiet }].
 * line: { who, seats, me, text, tone } - players who fold or check one after
 * the other share a line; `quiet` = the words of a street without any betting.
 * The pots and the order are the replay's own (replaySteps), so the list and
 * 'Play it back' can never tell two different stories.
 * A record without a log (an old one) only knows what each player did, not
 * when: one part, a line per player, and no street is guessed.
 */
export function streetsOf(entry) {
  const rec = entry && entry.rec;
  const mySeat = entry && entry.mine ? entry.mine.seat : -1;
  if (!usable(rec)) return [];
  if (!logOf(rec).length) return movesByPlayer(rec, mySeat);
  const steps = buildReplaySteps(rec);
  if (!steps.length) return [];
  const streets = [];
  const start = { key: 'PreFlop', title: STREET_TITLE.PreFlop, cards: [], pot: 0, lines: [], quiet: '' };
  let cur = start;
  streets.push(start);
  let shown = 0;
  const open = (phase, step) => {
    if (cur.key === phase) return;
    cur = { key: phase, title: STREET_TITLE[phase] || phase, cards: step.communityCards.slice(shown), pot: step.pot, lines: [], quiet: '' };
    shown = step.communityCards.length;
    streets.push(cur);
  };
  const push = (line) => {
    const last = cur.lines[cur.lines.length - 1];
    if (last && last.text === line.text && (line.tone === 'fold' || line.tone === 'check') && !last.me && !line.me) {
      last.names.push(line.names[0]); last.seats.push(line.seats[0]);
    } else cur.lines.push(line);
  };
  for (const st of steps) {
    if (st.type === 'community' || st.type === 'street') { open(st.phase, st); continue; }
    if (st.type === 'antes') { cur.pot = st.pot; continue; }
    if (st.type !== 'action' && st.type !== 'blinds') continue;
    if (st.type === 'action' && st.phase && st.phase !== cur.key) open(st.phase, st);
    const p = st.playerStates.find((x) => x.seatIndex === st.activeSeat);
    const text = p && p.currentAction ? p.currentAction : '';
    if (!text) continue;
    const kind = parseLogAction(text).kind;
    if (kind === 'ante') { cur.pot = st.pot; continue; }
    if (st.type === 'blinds' && cur === start) cur.pot = st.pot;
    const allIn = num(p.chips) <= 0 && ['call', 'bet', 'raise', 'sb', 'bb', 'dead'].includes(kind);
    const me = st.activeSeat === mySeat;
    push({
      names: [me ? 'You' : nameText(p.name, st.activeSeat)], seats: [st.activeSeat], me,
      text: `${plainActionText(text, allIn)}${autoActionNote(st)}`,
      tone: kind === 'fold' ? 'fold' : kind === 'check' ? 'check' : (kind === 'sb' || kind === 'bb' || kind === 'dead' || kind === 'return') ? 'post' : kind === 'call' ? 'call' : 'bet',
    });
  }
  // a game without a preflop starts at its own first street: Stud's bring-in is
  // part of third street, a draw game's blinds and first bets are 'First bets'
  if (streets.length > 1 && streets[1].key === 'ThirdStreet') {
    streets[1].lines.unshift(...start.lines);
    streets[1].pot = start.lines.length ? start.pot : streets[1].pot;
    streets.shift();
  } else if (streets.length > 1 && !start.lines.length) streets.shift();
  if (streets[0] === start && DRAW_GAMES.test(rec.variant || '')) start.title = STREET_TITLE.Bet1;
  for (const s of streets) {
    if (!s.lines.length) s.quiet = 'No more betting';
    s.lines = s.lines.map(({ names, ...l }) => ({ ...l, who: joinNames(names) }));
  }
  return streets;
}

/** What each player did, for a record that has no log: 'Morgan T.' 'Small blind 10, Call 30, Fold'. */
function movesByPlayer(rec, mySeat) {
  const lines = [];
  for (const p of list(rec.players)) {
    if (!p || !isInt(p.seatIndex) || rowNotDealtIn(rec, p)) continue;
    const words = list(p.actions).filter((a) => typeof a === 'string' && parseLogAction(a).kind !== 'ante').map((a) => plainActionText(a)).filter(Boolean);
    if (!words.length) continue;
    const me = p.seatIndex === mySeat;
    lines.push({ who: me ? 'You' : nameText(p.name, p.seatIndex), seats: [p.seatIndex], me, text: words.join(', '), tone: 'call' });
  }
  return lines.length ? [{ key: 'Moves', title: 'What each player did', cards: [], pot: 0, lines, quiet: '' }] : [];
}

/** The last lines under the streets: who took the pot(s) - 'Riley K.' 'took 17,250 with a Flush'. */
export function endingLines(entry) {
  const rec = entry && entry.rec;
  if (!usable(rec)) return [];
  const mySeat = entry.mine ? entry.mine.seat : -1;
  return winnersOf(rec, mySeat).map((w) => ({ seat: w.seat, who: w.me ? 'You' : w.name, me: w.me, text: `took ${chips(w.amount)}${withHand(w.handName)}` }));
}

// ── Cards shown after the hand (muckedHandRevealed) ─────────────────────────

const SHOWN_HANDS_MAX = 40;
/** The store's map with one more shown hand: { [handKey]: { [seat]: cards } }, the newest SHOWN_HANDS_MAX hands. */
export function noteShown(map, { tableId, handNumber, seatIndex, cards } = {}) {
  const cur = map && typeof map === 'object' ? map : {};
  const key = handKey({ tableId, handNumber });
  if (!key || !isInt(seatIndex) || seatIndex < 0 || !Array.isArray(cards) || !cards.length) return cur;
  const out = { ...cur, [key]: { ...(cur[key] || {}), [seatIndex]: cards } };
  const keys = Object.keys(out);
  for (const k of keys.slice(0, Math.max(0, keys.length - SHOWN_HANDS_MAX))) delete out[k];
  return out;
}
