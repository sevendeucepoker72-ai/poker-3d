/**
 * The standings while they play (2026-12-29, owner: "When people are playing in
 * league or the weekly qualifier they want to know the standings while they
 * play. It should show"): the server's standings answer turned into what the
 * button, the list and the small board on the table screen show.
 *
 * Pure module (AGENT.md rule 22: no React, no store, no DOM);
 * tests/broadcast/liveStandings.test.mjs loads it in Node. The words around the
 * numbers are utils/standingsBoard.js, the asking is store/liveStandingsStore.js.
 *
 * What it keeps to:
 *  - Still in: places by chips. `stack` (a newer server: the chips INCLUDING
 *    what he has in the pot of the hand being played) goes before `chipCount`.
 *    Equal chips share a place (1, 2, 2, 4); while everybody has the same chips
 *    nobody has one.
 *  - Out: the place the SERVER stored, in the list as the lobby's Results list shows
 *    it (utils/tournamentLists.js: a tie as "3rd (tie)"), for himself as the server
 *    told him; never worked out here. While the tables play hand for hand a bust has
 *    no place until every table has finished the hand (the server sends
 *    `placePending`): then none is shown, never one that still changes.
 *  - `seats` is what a PLACE wins ("seat-winning places", AGENT.md rule 30),
 *    from the server's own package; it never says who gets one. Players still in with
 *    the same chips share their places: seats show there only when all of these places
 *    win the same.
 *  - One number of players left on one screen (newestCount), and one place for him
 *    (ownBust): the table's own strip and its bust line are fed from here.
 *  - League prize words are onlineLeagueCardLines' own, while the server says
 *    points / prize are on. League points are never worked out here.
 *  - Rows are keyed by the server's opaque token; no id is ever a name.
 * Every field of a newer server is optional and nothing here throws on junk.
 */

import { qualifierTableEvidence } from './qualifierHelpTools.js';
import { isLeagueItem, leagueAwardsFieldOk, normalizeSeatPackage, onlineLeagueCardLines } from './qualifierList.js';
import { LIST_NAME_FALLBACK, LIST_NAME_MAX, TIE_SUFFIX_TEXT, ordinalOf, standingsLists } from './tournamentLists.js';

const isObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

/** A finite number (also one sent as text), else null. */
function num(v) {
  if (typeof v !== 'number' && (typeof v !== 'string' || !v.trim())) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

/** A whole number of at least `min`, else null. */
function whole(v, min) {
  const n = num(v);
  return n !== null && n >= min ? Math.floor(n) : null;
}

const cleanName = (v) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, LIST_NAME_MAX) : '');
const idText = (v) => (typeof v === 'string' || typeof v === 'number' ? String(v).trim() : '');

/**
 * { tournamentId } when the table on screen is one of an Online League night or
 * a qualifier (seated or watching); null at every other table.
 */
export function standingsEventOf(gameState) {
  const tournamentId = qualifierTableEvidence(gameState) ? idText(gameState.tournamentId) : '';
  return tournamentId ? { tournamentId } : null;
}

/** { at(place) -> seats that place wins, last: the last place that wins one (0 = none) }. */
function seatsByPlace(event, kind) {
  if (kind !== 'qualifier') return { at: () => 0, last: 0 };
  const pkg = normalizeSeatPackage(event.seatPackage);
  if (pkg) return { at: (place) => pkg[place] || 0, last: Math.max(...Object.keys(pkg).map(Number)) };
  const last = whole(event.seatsForTop, 1) || 0;
  return { at: (place) => (place >= 1 && place <= last ? 1 : 0), last };
}

/** 7.5 under ten big blinds, whole ones from ten on. */
function bigBlinds(chips, bb) {
  if (!bb) return null;
  const tenths = Math.round((chips / bb) * 10) / 10;
  return tenths < 10 ? tenths : Math.round(chips / bb);
}

/**
 * The approved league lines. Their own "(nights with N+ finishers)" stays while
 * the night has not got its N players: `field` is people, a re-entry is no
 * second finisher.
 */
function leagueLines(event, field) {
  const min = whole(event.leagueAwardsMinField, 1);
  const lines = onlineLeagueCardLines({
    kind: 'league',
    leaguePoints: event.leaguePoints,
    leaguePrize: event.leaguePrize,
    leagueAwardsMinField: leagueAwardsFieldOk(min, field) ? null : min,
  });
  return [lines.points, lines.prize].filter(Boolean);
}

/**
 * The key of his own row, or null. The server marks it (`isYou`, by account).
 * Only an answer of an OLDER server, which marks nothing, goes by name, and
 * only when exactly one row has it: a watcher never reads a namesake's place as
 * his own.
 */
function ownKeyOf(lists, marked, olderServer, ownName) {
  const all = [...lists.stillIn, ...lists.busted];
  const own = all.find((r) => marked.has(r.key));
  if (own || !olderServer) return own ? own.key : null;
  const name = cleanName(ownName);
  const same = name && name !== LIST_NAME_FALLBACK ? all.filter((r) => r.name === name) : [];
  return same.length === 1 ? same[0].key : null;
}

/**
 * The model of one answer (`tournamentStandings`), or null without one:
 * { tournamentId, name, status, finished, kind, leagueId, entries, left, avg, bb,
 *   even, tables, seatPlaces, lateEntryOpen, rows, out, you, prizeLines }
 *   even  nobody is ahead (the start of the night): no places yet
 *   lateEntryOpen  a new player (or one who comes back in) can still move down who is out
 *   rows  still in, most chips first: { key, place (null = no places yet), tied,
 *         name, chips, bb, table, you, seats }. Inside a tie his own row first,
 *         then by key, so nobody jumps from one answer to the next.
 *   out   best place first: { key, place (stored), placeText ("9th", "Disqualified"),
 *         name, you, seats, disqualified, pending }; pending = his place is not
 *         settled yet (no place, no seats, on top of the list). A tie keeps each
 *         one's stored place ("3rd (tie)", "4th (tie)"; the lobby says "3rd (tie)"
 *         twice): his notice, his card and the seats go by that one.
 *   you   { key, in, place, tied, placeText, chips, bb, table, seats, next };
 *         out: the stored place (what the server told him), no chips, and `pending`.
 *         next = the place above him and the chips he is behind it.
 * `clock` (tournamentClock's playersLeft / entries / avgStack / bb) fills in what
 * an older server does not send.
 */
export function liveStandings(answer, options) {
  if (!isObject(answer)) return null;
  const { ownName = '', clock = null } = options || {};
  const sent = Array.isArray(answer.players) ? answer.players : [];
  // (only a player still in has a `stack` - also one whom staff removed and who bought
  // back in: his row keeps the `disqualified` of the entry before)
  const lists = standingsLists({
    ...answer,
    players: sent.map((p) => (isObject(p) && whole(p.stack, 0) !== null ? { ...p, chipCount: whole(p.stack, 0), disqualified: false } : p)),
  });
  if (!lists.tournamentId) return null;

  const event = isObject(answer.event) ? answer.event : null;
  const kind = event ? (isLeagueItem(event) ? 'league' : 'qualifier') : null;
  const number = (field, min) => whole(event?.[field], min) ?? whole(clock?.[field], min);
  const bb = number('bb', 1);
  const entries = number('entries', 1);
  const win = seatsByPlace(event, kind);

  const tableOf = new Map();
  const marked = new Set();
  const pending = new Set();
  let olderServer = !event;
  sent.forEach((p, i) => {
    if (!isObject(p)) return;
    const key = p.playerId != null && p.playerId !== '' ? String(p.playerId) : `row-${i}`; // (standingsLists' key)
    const table = whole(p.table, 1);
    if (table && !tableOf.has(key)) tableOf.set(key, table);
    if (p.isYou === true) marked.add(key);
    if (p.placePending === true && !lists.finished) pending.add(key);
    if ('stack' in p || 'table' in p || 'isYou' in p) olderServer = false;
  });
  const ownKey = ownKeyOf(lists, marked, olderServer, ownName);

  const still = lists.stillIn
    .map((r) => ({ key: r.key, name: r.name, chips: r.chips ?? 0, you: r.key === ownKey }))
    .sort((a, b) => b.chips - a.chips || b.you - a.you || (a.key < b.key ? -1 : 1));
  // Nobody is ahead: all have the same chips, or nobody has won a pot yet (the most anyone
  // has is what they all started with) - then only who folded a blind is behind, and
  // everybody else would read "1st".
  const even = !lists.finished && still.length > 1
    && (still[0].chips === still[still.length - 1].chips || still[0].chips === whole(event?.startingStack, 1));
  const placed = !even && !lists.finished; // (whoever a finished event left without a place has none)
  let place = 0;
  let seats = 0;
  const rows = still.map((r, i) => {
    if (i === 0 || r.chips !== still[i - 1].chips) {
      place = i + 1;
      let last = place; // (of the players with the same chips)
      while (still[last]?.chips === r.chips) last += 1;
      seats = win.at(place) === win.at(last) ? win.at(place) : 0;
    }
    return {
      key: r.key,
      place: placed ? place : null,
      tied: placed && (still[i - 1]?.chips === r.chips || still[i + 1]?.chips === r.chips),
      name: r.name,
      chips: r.chips,
      bb: bigBlinds(r.chips, bb),
      table: tableOf.get(r.key) ?? null,
      you: r.you,
      seats: placed ? seats : 0,
    };
  });
  const isPending = (r) => !r.disqualified && pending.has(r.key);
  const out = [...lists.busted.filter(isPending), ...lists.busted.filter((r) => !isPending(r))].map((r) => ({
    key: r.key,
    place: r.disqualified || isPending(r) ? null : r.place,
    placeText: isPending(r) ? '' : r.tied ? ordinalOf(r.place) + TIE_SUFFIX_TEXT : r.placeText,
    name: r.name,
    you: r.key === ownKey,
    seats: r.disqualified || isPending(r) ? 0 : win.at(r.place),
    disqualified: r.disqualified,
    pending: isPending(r),
  }));

  let you = null;
  const at = rows.findIndex((r) => r.you);
  const outRow = out.find((r) => r.you);
  if (at >= 0) {
    const r = rows[at];
    const above = r.place > 1 ? rows[at - 1] : null; // (his row is the first of its tie: this one has more chips)
    you = {
      key: r.key, in: true, place: r.place, tied: r.tied, placeText: ordinalOf(r.place) + (r.tied ? TIE_SUFFIX_TEXT : ''),
      chips: r.chips, bb: r.bb, table: r.table, seats: r.seats,
      next: above ? { place: above.place, chips: above.chips - r.chips } : null,
    };
  } else if (outRow) {
    const { tied } = lists.busted.find((r) => r.key === outRow.key);
    you = {
      key: outRow.key, in: false, place: outRow.place, tied: tied && !outRow.pending, placeText: outRow.placeText,
      chips: null, bb: null, table: null, seats: outRow.seats, next: null, pending: outRow.pending,
    };
  }

  const people = rows.length + out.filter((r) => !r.disqualified).length;
  return {
    tournamentId: lists.tournamentId,
    name: lists.name,
    status: lists.status,
    finished: lists.finished,
    kind,
    leagueId: kind === 'league' ? idText(event.leagueId) || null : null,
    entries,
    left: rows.length || (lists.finished ? 0 : number('playersLeft', 0) ?? 0),
    avg: number('avgStack', 1),
    bb,
    even,
    tables: whole(event?.tables, 0) ?? new Set(tableOf.values()).size,
    seatPlaces: win.last,
    lateEntryOpen: event?.lateEntryOpen === true && !lists.finished,
    rows,
    out,
    you,
    prizeLines: kind === 'league' ? leagueLines(event, Math.min(people, entries ?? people)) : [],
  };
}

/**
 * The words on the table's button and what a screen reader says:
 * { top: '4th', bottom: 'of 14', label: "Standings. You're 4th of 14" }.
 * Without a place of his own: '14' / 'left'. All empty = nothing known yet.
 */
export function standingsButton(model, clock) {
  const you = model?.you;
  const place = you?.place ? ordinalOf(you.place) : '';
  if (model?.finished) {
    return place
      ? { top: place, bottom: 'final', label: `Standings. You finished ${place}` }
      : { top: 'Final', bottom: 'places', label: 'Final places' };
  }
  if (place && !you.in) return { top: place, bottom: 'out', label: `Standings. You finished ${place}` };
  const n = model?.left || whole(clock?.playersLeft, 1);
  if (!n) return { top: '', bottom: '', label: 'Standings' };
  const left = n.toLocaleString('en-US');
  if (place) return { top: place, bottom: `of ${left}`, label: `Standings. You're ${place} of ${left}` };
  return { top: left, bottom: 'left', label: `Standings. ${left} ${n === 1 ? 'player' : 'players'} left` };
}

/**
 * The number of players left, once for the whole screen. The table's own clock gets a
 * new one with the table's next state only: after a bust that is the next deal, in a
 * hand-for-hand round the end of it. The standings are asked at once. So the one of the
 * two that said something new LAST is right:
 * { clock, model, count } - count { playersLeft, entries, avgStack } = the standings'
 * numbers, null = the table's own. `was` = what this returned before; the same object
 * comes back while neither has said anything new. After the last hand one player is
 * left: the table's own clock stays at two.
 */
export function newestCount(was, clock, model) {
  const left = model?.finished ? 1 : model?.left;
  const avgStack = model?.finished ? null : model?.avg;
  const ofClock = clock ? `${clock.playersLeft}/${clock.entries}/${clock.avgStack}` : '';
  const ofModel = left > 0 ? `${left}/${model.entries}/${avgStack}` : '';
  if (was && was.clock === ofClock && was.model === ofModel) return was;
  const count = ofModel && was?.model !== ofModel ? { playersLeft: left, entries: model.entries, avgStack } : null;
  return { clock: ofClock, model: ofModel, count };
}

/**
 * What the table's own line "You placed 14th out of 14 players" says while the standings
 * know his place: { position, totalPlayers }, else null (the line keeps what the server
 * told him when he went out). While late entry is open every new player moves him down.
 */
export function ownBust(model) {
  const you = model?.you;
  return you && !you.in && you.place ? { position: you.place, totalPlayers: model.rows.length + model.out.length } : null;
}

/**
 * The rows of the small board on a computer, at most `max` entries: the leaders,
 * then `{ gap: true, key }` where places are left out, then his own row with a
 * neighbour on each side (one of them goes when there is no room). A gap never
 * stands for one single row: that row is shown instead.
 */
export function miniRows(model, max) {
  const rows = Array.isArray(model?.rows) ? model.rows : [];
  const room = Math.floor(Number(max));
  if (!(room >= 1)) return [];
  if (rows.length <= room) return [...rows];
  const leaders = rows.slice(0, room);
  const own = rows.findIndex((r) => r.you);
  let to = Math.min(own + 1, rows.length - 1);
  if (own < 0 || to < room) return leaders;
  let from = own - 1;
  // Room for the first row and a gap, or a neighbour goes: the one below him first.
  if (to - from + 3 > room) to = own;
  if (to - from + 3 > room) from = own;
  const first = room - 1 - (to - from + 1);
  if (first < 1) return room > 1 ? [rows[0], rows[own]] : [rows[own]];
  if (from - first < 2) return leaders;
  return [...rows.slice(0, first), { gap: true, key: 'gap' }, ...rows.slice(from, to + 1)];
}

/**
 * The Online League's points board (GET /public/leaderboard?leagueId=...) as
 * { rows: [{ rank, name, points, games, you }], me: { rank, points, games } | null,
 *   total }, or null when the answer is no board. The master's own numbers, in its
 * order; `ownId` = his master id ('' = not known: no row is his).
 */
export function seasonBoard(json, ownId) {
  const data = isObject(json) && json.success !== false && isObject(json.data) ? json.data : null;
  if (!data || !Array.isArray(data.players)) return null;
  const own = idText(ownId).toLowerCase();
  const line = (p) => ({ rank: num(p.rank), points: num(p.points), games: num(p.gamesPlayed) });
  const rows = data.players.filter(isObject).map((p) => ({
    ...line(p),
    name: cleanName(p.displayName) || cleanName(p.name) || LIST_NAME_FALLBACK,
    you: !!own && idText(p.playerId).toLowerCase() === own,
  }));
  const row = rows.find((r) => r.you);
  let me = isObject(data.me) ? line(data.me) : null;
  if (!me || me.rank === null) me = row ? { rank: row.rank, points: row.points, games: row.games } : null;
  return { rows, me, total: whole(data.total, 0) ?? rows.length };
}
