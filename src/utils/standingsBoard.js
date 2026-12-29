/**
 * The standings at the table: what the button, the list and the small board on
 * a computer SAY and where the board fits (2026-12-29, owner: "When people are
 * playing in league or the weekly qualifier they want to know the standings
 * while they play. It should show"). The facts come from utils/liveStandings.js.
 *
 * Pure module (no React, no store, no DOM): components/standings, tested by
 * tests/broadcast/standingsBoard.test.mjs.
 */

const int = (v) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : null);

/** 243500 -> '243,500' ('' when it is not known). */
export function chipsText(v) {
  const n = int(v);
  return n === null ? '' : n.toLocaleString('en-US');
}

/** Short chips for the board on the table: exact to 99,999, then 243.5K / 1.2M (cut, never rounded up). */
export function shortChipsText(v) {
  const n = int(v);
  if (n === null) return '';
  if (n < 100000) return n.toLocaleString('en-US');
  const cut = (x, unit) => {
    const t = Math.floor(x * 10) / 10;
    return `${t >= 1000 || Number.isInteger(t) ? Math.floor(t) : t.toFixed(1)}${unit}`;
  };
  return n < 1000000 ? cut(n / 1000, 'K') : cut(n / 1000000, 'M');
}

/** 50 -> '50 BB' ('' when the blinds are not known). */
export function bbText(bb) {
  return typeof bb === 'number' && Number.isFinite(bb) && bb >= 0 ? `${bb.toLocaleString('en-US')} BB` : '';
}

/** 3 -> '3 seats', 1 -> '1 seat', 0 -> ''. */
export function seatsText(n) {
  const v = int(n);
  return v && v > 0 ? `${v} ${v === 1 ? 'seat' : 'seats'}` : '';
}

/** Out while the tables play hand for hand: his place is set when all of them are done with the hand. */
export const PLACE_PENDING_TEXT = 'Your place shows when every table has finished this hand.';
/** Out while late entry is open (content/qualifierRules.js says it the same way). */
export const PLACE_MOVES_TEXT = 'Your place can still move down until late entry closes.';

const playersText = (n) => `${n} ${n === 1 ? 'player' : 'players'}`;
/** '1,700 chips' / '1 chip'. */
const countText = (n, one) => `${chipsText(n)} ${n === 1 ? one : `${one}s`}`;

/** The words of a place: '4th' / 'tied for 4th'. `ordinal` = qualifierList's. */
function placeWords(row, ordinal) {
  return row.tied ? `tied for ${ordinal(row.place)}` : ordinal(row.place);
}

/**
 * The card on top of the list: { place, of, title, facts: [..], gap }
 *   place  the big number ('4th'), '' when he has none
 *   of     the small print under it ('of 14')
 *   title  the sentence ("You're 4th of 14")
 *   facts  his chips and big blinds ('20,150 chips', '50 BB')
 *   gap    '1,700 chips behind 3rd' / '3,100 chips ahead of 2nd' / what else there is to say
 * null = nothing is known yet.
 */
export function standingsCard(model, ordinal) {
  if (!model) return null;
  const { you, left, entries, rows, out } = model;
  // (people, as they stand in the lists: a re-entry is an entry, not one more player)
  const people = rows.length + out.length;
  const field = (people > left ? `${left} of ${people} players left` : `${playersText(left)} left`)
    + (entries > people && people ? ` (${entries} entries)` : '');
  if (model.finished) {
    const played = people ? `${playersText(people)} played` : '';
    if (you && you.place) return { place: ordinal(you.place), of: 'final', title: `You finished ${ordinal(you.place)}`, facts: [], gap: played };
    return { place: '', of: '', title: 'Final places', facts: [], gap: played };
  }
  if (you && !you.in) {
    if (you.pending) return { place: '', of: '', title: "You're out", facts: [], gap: PLACE_PENDING_TEXT };
    if (!you.place) return { place: '', of: '', title: field, facts: [], gap: '' };
    return { place: ordinal(you.place), of: 'out', title: `You finished ${ordinal(you.place)}`, facts: [], gap: model.lateEntryOpen ? PLACE_MOVES_TEXT : field };
  }
  let even = '';
  if (model.even) {
    even = rows.every((r) => r.chips === rows[0].chips) ? 'Everybody has the same chips.' : 'Nobody is ahead yet.';
    if (!out.length) even += ' Places show after the first pots.';
  }
  if (!you) return { place: '', of: '', title: field, facts: [], gap: even };
  const facts = [chipsText(you.chips) && countText(you.chips, 'chip'), bbText(you.bb)].filter(Boolean);
  if (!you.place) return { place: '', of: '', title: field, facts, gap: even };
  let gap = '';
  if (you.next && you.next.chips > 0) gap = `${countText(you.next.chips, 'chip')} behind ${ordinal(you.next.place)}`;
  else if (you.place === 1 && !you.tied) {
    const second = (rows || []).find((r) => r.place > 1);
    if (second && you.chips > second.chips) gap = `${countText(you.chips - second.chips, 'chip')} ahead of ${ordinal(second.place)}`;
  }
  return { place: ordinal(you.place), of: `of ${left}`, title: `You're ${placeWords(you, ordinal)} of ${left}`, facts, gap };
}

/** The small print under the title: ['Level 6', 'Blinds 200/400', 'Average 22,857'] (what is known of it). */
export function standingsSubline(model, clock) {
  const parts = [];
  if (clock && clock.level) parts.push(`Level ${clock.level}`);
  if (clock && clock.sb && clock.bb) parts.push(`Blinds ${chipsText(clock.sb)}/${chipsText(clock.bb)}`);
  if (model && !model.finished && model.avg) parts.push(`Average ${chipsText(model.avg)}`);
  return parts;
}

/** How much of the leader's stack a row has, in percent (the bar behind it). */
export function chipsShare(chips, most) {
  if (!(chips > 0) || !(most > 0)) return 0;
  return Math.max(1, Math.min(100, Math.round((chips / most) * 100)));
}

/**
 * Where the line "seat-winning places end here" goes: the index of the last row
 * whose place wins a seat, when a row without one follows it; else -1 (no
 * seats, everybody left is in a seat-winning place, places not known yet, or the
 * players on both sides of the line have the same chips: in the first minutes a
 * whole field can share the last seat-winning place).
 */
export function seatLineAfter(rows, seatPlaces) {
  if (!(seatPlaces > 0) || !Array.isArray(rows) || rows.length <= seatPlaces) return -1;
  return rows[seatPlaces].place > seatPlaces ? seatPlaces - 1 : -1;
}

/**
 * The season the league board opens with: the running one, as on the website
 * and in the player app (GET /public/seasons). null = none known: the board of
 * the championship year.
 */
export function currentSeasonOf(json) {
  const list = json && json.data && Array.isArray(json.data.seasons) ? json.data.seasons : [];
  const s = list.find((x) => x && x.is_current === true && typeof x.season_key === 'string' && x.season_key);
  if (!s) return null;
  return { key: s.season_key, name: typeof s.season_name === 'string' ? s.season_name.trim() : '' };
}

/** 'Fall season' / 'This championship year'. */
export function seasonTitle(season) {
  if (!season || !season.name) return 'This championship year';
  return /\bseason$/i.test(season.name) ? season.name : `${season.name} season`;
}

/** The card on top of the season's board (standingsCard's shape). */
export function seasonCard(board, ordinal, ownKnown = true) {
  if (!board) return null;
  const me = board.me;
  if (me && me.rank) {
    const facts = [countText(me.points, 'point')];
    if (me.games) facts.push(countText(me.games, 'night'));
    const above = me.rank > 1 ? board.rows.filter((r) => r.points > me.points).pop() : null;
    const gap = above ? `${countText(above.points - me.points, 'point')} behind ${ordinal(above.rank)}` : '';
    return { place: ordinal(me.rank), of: board.total ? `of ${board.total}` : '', title: `You're ${ordinal(me.rank)}`, facts, gap };
  }
  return {
    place: '', of: '', facts: [],
    title: board.total ? `${playersText(board.total)} with points` : 'No points yet this season',
    // (an account staff keeps off the public boards has points, but no place here)
    gap: ownKnown && board.total ? 'You are not on this board yet.' : '',
  };
}

// ── Where the small board fits (a computer, a tablet held sideways) ─────────

/** The board's measures in px (LiveStandings.css uses the same ones). */
export const BOARD = { widths: [220, 204, 188, 172], head: 30, row: 24, foot: 8, gap: 8, max: 9, min: 3, good: 6 };

const hits = (o, x, right) => o.x < right && o.x + o.w > x;

/** Rows that fit in a board `width` wide whose top left corner is at x / y, down to the first box in its way (0 = no room). */
export function boardRows({ x, y, width, bottom }, boxes, m = BOARD) {
  let floor = bottom - m.gap;
  for (const o of boxes) {
    if (!o || !(o.w > 0) || !(o.h > 0)) continue;
    if (!hits(o, x - m.gap, x + width + m.gap)) continue; // beside it
    if (o.y + o.h <= y - m.gap + 1) continue;             // above it
    floor = Math.min(floor, o.y - m.gap);
  }
  const rows = Math.floor((floor - y - m.head - m.foot) / m.row);
  return rows >= m.min ? Math.min(rows, m.max) : 0;
}

/**
 * Where the board goes and how many rows it has: { width, rows } or null (no
 * room: only the button). The widest one with `good` rows, else the one with
 * the most rows. `need` = the rows there are to show (a field of 4 is good
 * with 4).
 */
export function boardFit(place, boxes, need = Infinity, m = BOARD) {
  const good = Math.max(m.min, Math.min(m.good, need));
  let best = null;
  for (const width of m.widths) {
    const rows = boardRows({ ...place, width }, boxes, m);
    if (rows >= good) return { width, rows };
    if (rows > 0 && (!best || rows > best.rows)) best = { width, rows };
  }
  return best;
}

/**
 * The place the board has next at one table and window size: `was` = the one it has
 * (null = none yet), `now` = the one just measured, both { top, width, rows } or null.
 * It only ever gets smaller, so it never grows and shrinks while a hand is played. Only
 * once everything stands still (`settled`) it takes more room again, and only clearly
 * more (two rows or two widths): a place that was measured while the seats were still
 * on their way would else stay for good.
 */
export function boardStep(was, now, settled = false) {
  if (!was || !now || now.top !== was.top) return now;
  if (settled && (now.rows >= was.rows + 2 || now.width >= was.width + 32)) return now;
  return { ...now, rows: Math.min(now.rows, was.rows), width: Math.min(now.width, was.width) };
}
