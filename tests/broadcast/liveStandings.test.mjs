// The standings while they play (2026-12-29): what the app makes of the game
// server's standings answer (src/utils/liveStandings.js) - places, ties, his own
// row, seats, the out list, the button, the small board, the league's points board;
// an older server, damaged answers. Pure functions in Node. Made-up names.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { liveStandings, miniRows, newestCount, ownBust, seasonBoard, standingsButton, standingsEventOf } from '../../src/utils/liveStandings.js';
import { noteQualifierTournamentId, resetQualifierTournamentIdsForTest } from '../../src/utils/qualifierHelpTools.js';
import { onlineLeagueCardLines } from '../../src/utils/qualifierList.js';

const read = (rel) => readFileSync(new URL(`../../src/${rel}`, import.meta.url), 'utf8');

/** A small seeded random number generator: the same run every time. */
const randomOf = (seed) => { let s = seed; return () => { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648; }; };
const shuffled = (list, rnd) => {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
};
const frozen = (v) => { if (v && typeof v === 'object') { Object.values(v).forEach(frozen); Object.freeze(v); } return v; };

// ── The server's answers ───────────────────────────────────────────────────

/** Still in: `stack` is what he has with the pot, `chipCount` what is in front of him. */
const still = (key, name, stack, more = {}) => ({ playerId: key, playerName: name, chipCount: stack, stack, finishPosition: null, ...more });
const gone = (key, name, place, more = {}) => ({ playerId: key, playerName: name, chipCount: 0, finishPosition: place, ...more });
const answer = (players, more = {}) => ({ tournamentId: 't-1', name: 'Online League', status: 'running', eliminationOrder: [], players, ...more });
const league = (more = {}) => ({
  kind: 'league', type: 'online_league', leagueId: 'league-1', leaguePoints: true, leaguePrize: 'chair_month', leagueAwardsMinField: 1,
  seatPackage: null, seatsForTop: 0, entries: 8, playersLeft: 5, avgStack: 32000, startingStack: 20000, level: 6, bb: 400, tables: 2, ...more,
});
const weekly = (more = {}) => ({
  kind: 'qualifier', type: 'weekly', leagueId: null, leaguePoints: null, leaguePrize: null, leagueAwardsMinField: null,
  seatPackage: { 1: 3, 2: 2, 3: 2, 4: 2, 5: 1, 6: 1, 7: 1, 8: 1, 9: 1, 10: 1 }, seatsForTop: 10,
  entries: 40, playersLeft: 14, avgStack: 57142, startingStack: 20000, level: 9, bb: 1000, tables: 2, ...more,
});
const NIGHT = () => answer([
  still('e3', 'Casey R.', 20150, { isYou: true, table: 1 }),
  still('e1', 'Drew L.', 48300, { table: 1 }),
  still('e5', 'Quinn D.', 9100, { table: 2 }),
  still('e2', 'Morgan T.', 31150, { table: 2 }),
  still('e4', 'Avery S.', 20150, { table: 2 }),
  gone('e7', 'Parker W.', 7),
  gone('e6', 'Riley K.', 6),
  gone('e8', 'Taylor B.', 8),
], { event: league() });
/** `n` players still in with these chips: keys k0, k1, ... */
const field = (chips, more = {}) => answer(chips.map((c, i) => still(`k${i}`, `Player ${i}`, c)), more);
const column = (list, key) => list.map((r) => r[key]);

// ── Which tables have standings ────────────────────────────────────────────

test('an Online League or qualifier table has standings, seated or watching', () => {
  const at = (more) => standingsEventOf({ tableId: 'table-1', isTournament: true, tableKind: 'tournament', tournamentId: 't-1', ...more });
  assert.deepEqual(at({ isQualifier: true, yourSeat: 3 }), { tournamentId: 't-1' });
  assert.deepEqual(at({ isQualifier: true, isSpectator: true, yourSeat: -1 }), { tournamentId: 't-1' });
  assert.deepEqual(at({ qualifierId: 'q-1' }), { tournamentId: 't-1' });
  assert.deepEqual(at({ tableName: 'Qualifier Table 2' }), { tournamentId: 't-1' });
  assert.deepEqual(at({ isQualifier: true, tournamentId: 77 }), { tournamentId: '77' });
});

test('no other table has them: cash, Sit & Go, a qualifier table that names no event', () => {
  resetQualifierTournamentIdsForTest();
  assert.equal(standingsEventOf({ tableId: 'table-1', isTournament: false, tableKind: 'cash', tournamentId: null }), null);
  const sitAndGo = { tableId: 'table-1', isTournament: true, tableKind: 'tournament', tournamentId: 't-9', tableName: 'Sit & Go', isQualifier: false };
  assert.equal(standingsEventOf(sitAndGo), null);
  assert.equal(standingsEventOf({ isQualifier: true }), null);
  assert.equal(standingsEventOf({ isQualifier: true, tournamentId: '  ' }), null);
  assert.equal(standingsEventOf({ isQualifier: true, tournamentId: { id: 1 } }), null);
  for (const junk of [null, undefined, 'x', 5, [], {}]) assert.equal(standingsEventOf(junk), null);
  // an older server's table: known by the event's id once the page was told it is a qualifier's
  noteQualifierTournamentId('t-9');
  assert.deepEqual(standingsEventOf(sitAndGo), { tournamentId: 't-9' });
  resetQualifierTournamentIdsForTest();
});

// ── The whole model ────────────────────────────────────────────────────────

test('a league night: every key of the model, in the shape the screen reads', () => {
  assert.deepEqual(liveStandings(NIGHT(), { ownName: 'Casey R.', clock: null }), {
    tournamentId: 't-1', name: 'Online League', status: 'running', finished: false,
    kind: 'league', leagueId: 'league-1', entries: 8, left: 5, avg: 32000, bb: 400, even: false, tables: 2, seatPlaces: 0, lateEntryOpen: false,
    rows: [
      { key: 'e1', place: 1, tied: false, name: 'Drew L.', chips: 48300, bb: 121, table: 1, you: false, seats: 0 },
      { key: 'e2', place: 2, tied: false, name: 'Morgan T.', chips: 31150, bb: 78, table: 2, you: false, seats: 0 },
      { key: 'e3', place: 3, tied: true, name: 'Casey R.', chips: 20150, bb: 50, table: 1, you: true, seats: 0 },
      { key: 'e4', place: 3, tied: true, name: 'Avery S.', chips: 20150, bb: 50, table: 2, you: false, seats: 0 },
      { key: 'e5', place: 5, tied: false, name: 'Quinn D.', chips: 9100, bb: 23, table: 2, you: false, seats: 0 },
    ],
    out: [
      { key: 'e6', place: 6, placeText: '6th', name: 'Riley K.', you: false, seats: 0, disqualified: false, pending: false },
      { key: 'e7', place: 7, placeText: '7th', name: 'Parker W.', you: false, seats: 0, disqualified: false, pending: false },
      { key: 'e8', place: 8, placeText: '8th', name: 'Taylor B.', you: false, seats: 0, disqualified: false, pending: false },
    ],
    you: {
      key: 'e3', in: true, place: 3, tied: true, placeText: '3rd (tie)', chips: 20150, bb: 50, table: 1, seats: 0,
      next: { place: 2, chips: 11000 },
    },
    prizeLines: [
      'Every finisher earns league points; top 5 earn a weekly qualifier credit',
      'Winner: a 1-month seat subscription to a live game',
    ],
  });
});

test('nothing without an answer for an event', () => {
  for (const none of [null, undefined, 'x', 5, true, [], {}, { players: [] }, { tournamentId: '' }, { tournamentId: null, players: [still('e1', 'Casey R.', 5)] }]) {
    assert.equal(liveStandings(none), null);
    assert.equal(liveStandings(none, { ownName: 'Casey R.', clock: { playersLeft: 3 } }), null);
  }
});

test('the answer itself is never changed', () => {
  const sent = frozen(NIGHT());
  const before = JSON.stringify(sent);
  liveStandings(sent, frozen({ ownName: 'Casey R.', clock: { bb: 100 } }));
  assert.equal(JSON.stringify(sent), before);
});

// ── Places ─────────────────────────────────────────────────────────────────

test('the chips in the pot count: an all-in player keeps his place', () => {
  const m = liveStandings(answer([
    still('e1', 'Casey R.', 12000, { chipCount: 0 }),
    still('e2', 'Drew L.', 9000, { chipCount: 9000 }),
    still('e3', 'Morgan T.', 15000, { chipCount: 3000 }),
  ]));
  assert.deepEqual(m.rows.map((r) => [r.name, r.chips, r.place]), [['Morgan T.', 15000, 1], ['Casey R.', 12000, 2], ['Drew L.', 9000, 3]]);
});

test('equal chips share a place: 1, 2, 2, 4', () => {
  const m = liveStandings(field([500, 900, 700, 700, 500, 500, 100]));
  assert.deepEqual(column(m.rows, 'chips'), [900, 700, 700, 500, 500, 500, 100]);
  assert.deepEqual(column(m.rows, 'place'), [1, 2, 2, 4, 4, 4, 7]);
  assert.deepEqual(column(m.rows, 'tied'), [false, true, true, true, true, true, false]);
});

test('while everybody has the same chips nobody has a place; one pot later they do', () => {
  const even = liveStandings({ ...field([20000, 20000, 20000]), event: weekly({ playersLeft: 3 }) });
  assert.equal(even.even, true);
  assert.deepEqual(column(even.rows, 'place'), [null, null, null]);
  assert.deepEqual(column(even.rows, 'tied'), [false, false, false]);
  assert.deepEqual(column(even.rows, 'seats'), [0, 0, 0]);
  const mine = liveStandings(answer([still('e1', 'Casey R.', 20000, { isYou: true }), still('e2', 'Drew L.', 20000)]));
  assert.deepEqual([mine.you.place, mine.you.tied, mine.you.placeText, mine.you.next, mine.you.chips], [null, false, '', null, 20000]);
  const later = liveStandings(field([20100, 19900, 20000]));
  assert.equal(later.even, false);
  assert.deepEqual(column(later.rows, 'place'), [1, 2, 3]);
});

test('until somebody has won a pot nobody has a place: a folded blind puts one behind, nobody ahead', () => {
  const at = (chips, me = 0) => liveStandings(answer(chips.map((c, i) => still(`k${i}`, `Player ${i}`, c, i === me ? { isYou: true } : {})), { event: league({ entries: 5, playersLeft: 5 }) }));
  for (const me of [0, 2]) { // (one of the many, and the one who folded his blind)
    const m = at([20000, 20000, 19900, 20000, 20000], me);
    assert.equal(m.even, true);
    assert.deepEqual(m.rows.map((r) => [r.chips, r.place, r.tied]), [20000, 20000, 20000, 20000, 19900].map((c) => [c, null, false]));
    assert.deepEqual([m.you.place, m.you.placeText, m.you.next], [null, '', null]);
    assert.deepEqual(standingsButton(m, null), { top: '5', bottom: 'left', label: 'Standings. 5 players left' });
  }
  const won = at([20000, 20000, 19900, 20100, 20000]); // the first pot
  assert.equal(won.even, false);
  assert.deepEqual(column(won.rows, 'place'), [1, 2, 2, 2, 5]);
  assert.deepEqual(standingsButton(won, null), { top: '2nd', bottom: 'of 5', label: "Standings. You're 2nd of 5" });
  // (an older server does not say what they started with)
  assert.deepEqual(column(liveStandings(field([20000, 20000, 19900])).rows, 'place'), [1, 1, 3]);
});

test('the last man standing is first before the server says the event is over', () => {
  const m = liveStandings(answer([still('e1', 'Casey R.', 160000, { isYou: true }), gone('e2', 'Drew L.', 2)]));
  assert.equal(m.even, false);
  assert.deepEqual([m.left, m.rows[0].place, m.rows[0].tied, m.you.place, m.you.next], [1, 1, false, 1, null]);
});

test('nobody jumps: the same chips give the same order, however the server lists them', () => {
  const rnd = randomOf(7);
  const players = [
    still('e4', 'Drew L.', 5000), still('e1', 'Morgan T.', 5000), still('e9', 'Casey R.', 5000, { isYou: true }), still('e3', 'Avery S.', 5000),
    still('e2', 'Riley K.', 8000), still('e8', 'Quinn D.', 1000),
  ];
  for (let i = 0; i < 50; i++) {
    const m = liveStandings(answer(shuffled(players, rnd)));
    assert.deepEqual(column(m.rows, 'key'), ['e2', 'e9', 'e1', 'e3', 'e4', 'e8'], 'his own row first inside the tie, then by key');
    assert.deepEqual(column(m.rows, 'place'), [1, 2, 2, 2, 2, 6]);
  }
});

test('how far it is to the next place up', () => {
  const next = (mine, others) => liveStandings(answer([still('me', 'Casey R.', mine, { isYou: true }), ...others.map((c, i) => still(`k${i}`, `Player ${i}`, c))])).you.next;
  assert.equal(next(900, [500, 100]), null, 'the leader');
  assert.equal(next(900, [900, 100]), null, 'tied for the lead: nobody is above him');
  assert.deepEqual(next(500, [900, 700, 700, 100]), { place: 2, chips: 200 }, 'the nearest bigger stack, two share it');
  assert.deepEqual(next(500, [900, 500, 500, 100]), { place: 1, chips: 400 }, 'past the players he is tied with');
  assert.deepEqual(next(0, [900, 1]), { place: 2, chips: 1 });
});

test('big blinds: one decimal under ten, whole ones from ten on', () => {
  const bbs = (chips, bb) => liveStandings({ ...field(chips), event: league({ bb }) }).rows.map((r) => r.bb);
  assert.deepEqual(bbs([20150, 4000, 3984, 3960, 2900, 120, 0], 400), [50, 10, 10, 9.9, 7.3, 0.3, 0]);
  assert.deepEqual(bbs([4200, 4180], 400), [11, 10], '10.5 and 10.45 are whole numbers too');
  assert.deepEqual(bbs([4200, 4180], null), [null, null]);
  assert.deepEqual(bbs([4200, 4180], 0), [null, null], 'never a division by nothing');
});

// ── Seats ──────────────────────────────────────────────────────────────────

test('the weekly: the seats each place wins, from the server\'s package', () => {
  const m = liveStandings({ ...field([12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1]), event: weekly() });
  assert.deepEqual(column(m.rows, 'seats'), [3, 2, 2, 2, 1, 1, 1, 1, 1, 1, 0, 0]);
  assert.equal(m.seatPlaces, 10);
  assert.equal(m.kind, 'qualifier');
  assert.equal(m.leagueId, null);
  assert.deepEqual(m.prizeLines, []);
});

test('the same chips on both sides of the last seat-winning place: no seat is shown there, nobody can say yet whose it is', () => {
  const m = liveStandings({ ...field([12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 3, 1]), event: weekly() });
  assert.deepEqual(m.rows.slice(8).map((r) => [r.place, r.seats]), [[9, 1], [10, 0], [10, 0], [12, 0]]);
  // (the first minutes: three pots played, 24 of 30 players still with what they started with)
  const early = liveStandings({ ...field([70, 65, 60, ...Array(24).fill(50), 40, 35, 30]), event: weekly() });
  assert.deepEqual(column(early.rows, 'seats'), [3, 2, 2, ...Array(27).fill(0)]);
});

test('the same chips inside the seat-winning places: the seats show when all of these places win the same', () => {
  const seats = (chips) => column(liveStandings({ ...field(chips), event: weekly() }).rows, 'seats');
  assert.deepEqual(seats([12, 11, 11, 11, 8, 8, 6]), [3, 2, 2, 2, 1, 1, 1]);
  assert.deepEqual(seats([12, 12, 10, 9, 8]), [0, 0, 2, 2, 1], '1st wins 3 seats, 2nd wins 2');
  assert.deepEqual(seats([12, 11, 10, 8, 8, 7]), [3, 2, 2, 0, 0, 1], '4th wins 2 seats, 5th wins 1');
});

test('no package, or one that cannot be read: one seat for each seat-winning place', () => {
  const seats = (seatPackage, seatsForTop) => {
    const m = liveStandings({ ...field([5, 4, 3, 2]), event: weekly({ seatPackage, seatsForTop }) });
    return [m.seatPlaces, column(m.rows, 'seats')];
  };
  assert.deepEqual(seats(null, 2), [2, [1, 1, 0, 0]]);
  assert.deepEqual(seats({ 1: 'many' }, 3), [3, [1, 1, 1, 0]]);
  assert.deepEqual(seats({ 1: 3, 2: 99 }, 3), [3, [1, 1, 1, 0]], 'half a package is no package');
  assert.deepEqual(seats({}, 1), [1, [1, 0, 0, 0]]);
  assert.deepEqual(seats(null, 0), [0, [0, 0, 0, 0]]);
  assert.deepEqual(seats(null, 'x'), [0, [0, 0, 0, 0]]);
  assert.deepEqual(seats({ 1: 3, 2: 2 }, 10), [2, [3, 2, 0, 0]], 'the package goes first');
});

test('a league night has no seats, whatever else the answer says', () => {
  const m = liveStandings({ ...field([5, 4, 3]), event: league({ seatPackage: { 1: 3 }, seatsForTop: 10 }) });
  assert.equal(m.seatPlaces, 0);
  assert.deepEqual(column(m.rows, 'seats'), [0, 0, 0]);
});

// ── Out ────────────────────────────────────────────────────────────────────

test('out: the place the server stored, best first, in a tie too; a disqualified player last', () => {
  const m = liveStandings(answer([
    still('e1', 'Drew L.', 9000), still('e2', 'Morgan T.', 7000),
    gone('e9', 'Taylor B.', null, { disqualified: true }),
    gone('e8', 'Parker W.', 12), gone('e7', 'Riley K.', 11, { tied: true }), gone('e6', 'Quinn D.', 10, { tied: true }), gone('e5', 'Avery S.', 9),
  ], { event: weekly() }));
  assert.deepEqual(m.out.map((r) => [r.name, r.place, r.placeText, r.seats, r.disqualified]), [
    ['Avery S.', 9, '9th', 1, false],
    ['Quinn D.', 10, '10th (tie)', 1, false],
    ['Riley K.', 11, '11th (tie)', 0, false], // the server gives the seat by the stored place, and told him this one
    ['Parker W.', 12, '12th', 0, false],
    ['Taylor B.', null, 'Disqualified', 0, true],
  ]);
  assert.equal(m.left, 2);
});

test('he is out: the place the server told him, no chips, no next place', () => {
  const m = (more) => liveStandings(answer([
    still('e1', 'Drew L.', 9000), still('e2', 'Morgan T.', 7000),
    gone('e4', 'Casey R.', 4, { isYou: true, ...more }), gone('e3', 'Riley K.', 3, { tied: more?.tied }),
  ], { event: weekly() })).you;
  assert.deepEqual(m(), { key: 'e4', in: false, place: 4, tied: false, placeText: '4th', chips: null, bb: null, table: null, seats: 2, next: null, pending: false });
  const tie = m({ tied: true });
  assert.deepEqual([tie.place, tie.tied, tie.placeText], [4, true, '4th (tie)'], 'the stored place counts, and the table told him that one; the list says that it is a tie');
  const dq = m({ finishPosition: null, disqualified: true });
  assert.deepEqual([dq.in, dq.place, dq.placeText, dq.seats], [false, null, 'Disqualified', 0]);
});

test('hand for hand: who is out has no place until every table has finished the hand, never one that still changes', () => {
  const rows = (more) => [
    still('e1', 'Drew L.', 9000), still('e2', 'Morgan T.', 7000),
    gone('e5', 'Riley K.', 5), gone('e4', 'Casey R.', 4, { isYou: true, ...more }), gone('e3', 'Avery S.', 3, more),
  ];
  const m = liveStandings(answer(rows({ placePending: true }), { event: weekly() }));
  assert.deepEqual(m.out.map((r) => [r.name, r.place, r.placeText, r.seats, r.pending]), [
    ['Avery S.', null, '', 0, true], ['Casey R.', null, '', 0, true], ['Riley K.', 5, '5th', 1, false],
  ]);
  assert.deepEqual(m.you, { key: 'e4', in: false, place: null, tied: false, placeText: '', chips: null, bb: null, table: null, seats: 0, next: null, pending: true });
  assert.equal(m.left, 2);
  assert.deepEqual(standingsButton(m, null), { top: '2', bottom: 'left', label: 'Standings. 2 players left' }, 'the button names no place either');
  const told = liveStandings(answer(rows(), { event: weekly() }));
  assert.deepEqual([told.you.place, told.you.pending, standingsButton(told, null).top], [4, false, '4th']);
  for (const junk of ['true', 1, {}, null]) assert.equal(liveStandings(answer(rows({ placePending: junk }), { event: weekly() })).you.place, 4, 'only `true` says so');
});

test('a tie, a disqualified player and a finished event have no open place', () => {
  const tie = liveStandings(answer([still('e1', 'Drew L.', 9000), gone('e2', 'Casey R.', 2, { isYou: true, tied: true, placePending: true }), gone('e3', 'Avery S.', 3, { tied: true, placePending: true })]));
  assert.deepEqual([tie.you.tied, tie.you.placeText, tie.out[0].placeText, tie.out[1].placeText], [false, '', '', '']);
  const dq = liveStandings(answer([still('e1', 'Drew L.', 9000), gone('e2', 'Casey R.', null, { isYou: true, disqualified: true, placePending: true })]));
  assert.deepEqual([dq.you.pending, dq.you.placeText, dq.out[0].pending], [false, 'Disqualified', false]);
  const done = liveStandings(answer([gone('e1', 'Drew L.', 1), gone('e2', 'Casey R.', 2, { isYou: true, placePending: true })], { status: 'finished' }));
  assert.deepEqual([done.you.place, done.you.pending], [2, false]);
});

test('a finished event: the winner is the first of the final places', () => {
  const m = liveStandings(answer([
    gone('e2', 'Drew L.', 2), gone('e1', 'Casey R.', 1, { isYou: true, chipCount: 160000 }), gone('e3', 'Morgan T.', 3),
  ], { status: 'finished', finishedAt: 1766970000000, event: weekly({ playersLeft: 1, tables: 0 }) }));
  assert.equal(m.finished, true);
  assert.deepEqual(m.rows, []);
  assert.deepEqual([m.left, m.even, m.tables], [0, false, 0]);
  assert.deepEqual(m.out.map((r) => [r.place, r.name, r.you, r.seats]), [[1, 'Casey R.', true, 3], [2, 'Drew L.', false, 2], [3, 'Morgan T.', false, 2]]);
  assert.deepEqual([m.you.in, m.you.place, m.you.placeText, m.you.seats], [false, 1, '1st', 3]);
});

test('a finished event that left somebody without a place gives him none', () => {
  const m = liveStandings(answer([gone('e1', 'Drew L.', 1), still('e2', 'Casey R.', 800, { isYou: true }), still('e3', 'Riley K.', 800)], { status: 'finished', event: weekly() }));
  assert.deepEqual(m.rows.map((r) => [r.place, r.tied, r.seats]), [[null, false, 0], [null, false, 0]]);
  assert.deepEqual([m.even, m.you.in, m.you.place, m.you.next], [false, true, null, null]);
});

test('a player who bought back in is one row: still in', () => {
  const m = liveStandings(answer([
    gone('e1', 'Casey R.', 9, { isYou: true }), still('e1', 'Casey R.', 6000, { isYou: true, table: 2 }), still('e2', 'Drew L.', 7000),
  ]));
  assert.deepEqual(m.rows.map((r) => [r.key, r.you, r.table]), [['e2', false, null], ['e1', true, 2]]);
  assert.deepEqual(m.out, []);
  assert.equal(m.you.in, true);
});

// ── His own row ────────────────────────────────────────────────────────────

test('staff removed him and he bought back in: he plays, so he is in the list, with a place', () => {
  const m = liveStandings(answer([
    still('e1', 'Drew L.', 9000), still('e2', 'Casey R.', 5000, { isYou: true, disqualified: true }), gone('e3', 'Avery S.', null, { disqualified: true }),
  ]));
  assert.deepEqual(m.rows.map((r) => [r.name, r.place, r.you]), [['Drew L.', 1, false], ['Casey R.', 2, true]]);
  assert.deepEqual(m.out.map((r) => [r.name, r.placeText]), [['Avery S.', 'Disqualified']]);
  assert.deepEqual([m.left, standingsButton(m, null).top], [2, '2nd']);
});

test('a watcher never reads a namesake\'s place as his own: the server marks rows by account', () => {
  const m = liveStandings(answer([still('e1', 'Casey R.', 9000), still('e2', 'Drew L.', 7000)], { event: league() }), { ownName: 'Casey R.' });
  assert.equal(m.you, null);
  assert.ok(m.rows.every((r) => !r.you));
  // (the same without the event block: the stacks and tables say it is a newer server)
  assert.equal(liveStandings(answer([still('e1', 'Casey R.', 9000), still('e2', 'Drew L.', 7000)]), { ownName: 'Casey R.' }).you, null);
});

test('two players with one name: the marked one is his', () => {
  const m = liveStandings(answer([still('e1', 'Casey R.', 9000), still('e2', 'Casey R.', 7000, { isYou: true }), still('e3', 'Drew L.', 8000)]), { ownName: 'Casey R.' });
  assert.equal(m.you.key, 'e2');
  assert.deepEqual(column(m.rows, 'you'), [false, false, true]);
});

test('only `true` marks a row', () => {
  const m = liveStandings(answer([still('e1', 'Casey R.', 9000, { isYou: 'yes' }), still('e2', 'Drew L.', 7000, { isYou: 1 })]));
  assert.equal(m.you, null);
});

// ── An older server ────────────────────────────────────────────────────────

const OLD = (players, more) => ({ tournamentId: 't-1', name: 'Online League', status: 'running', eliminationOrder: [], players, ...more });
const oldStill = (key, name, chipCount) => ({ playerId: key, playerName: name, chipCount, finishPosition: null });

test('an older server: chips without the pot, his row by his name, the numbers of the table\'s clock', () => {
  const clock = { playersLeft: 3, entries: 12, avgStack: 80000, bb: 1000, sb: 500, level: 9 };
  const m = liveStandings(OLD([oldStill('e1', 'Drew L.', 90000), oldStill('e2', 'Casey  R. ', 7500), oldStill('e3', 'Riley K.', 40000), gone('e4', 'Quinn D.', 4)]), { ownName: 'Casey R.', clock });
  assert.deepEqual([m.kind, m.leagueId, m.seatPlaces, m.tables, m.prizeLines], [null, null, 0, 0, []]);
  assert.deepEqual([m.entries, m.left, m.avg, m.bb], [12, 3, 80000, 1000]);
  assert.deepEqual(m.rows.map((r) => [r.place, r.name, r.bb, r.table, r.seats]), [[1, 'Drew L.', 90, null, 0], [2, 'Riley K.', 40, null, 0], [3, 'Casey R.', 7.5, null, 0]]);
  assert.deepEqual(m.you, { key: 'e2', in: true, place: 3, tied: false, placeText: '3rd', chips: 7500, bb: 7.5, table: null, seats: 0, next: { place: 2, chips: 32500 } });
  const bare = liveStandings(OLD([oldStill('e1', 'Drew L.', 90000), oldStill('e2', 'Casey R.', 7500)]));
  assert.deepEqual([bare.entries, bare.left, bare.avg, bare.bb, bare.rows[0].bb, bare.you], [null, 2, null, null, null, null]);
});

test('an older server: his row only when exactly one row has his name', () => {
  const you = (players, ownName) => liveStandings(OLD(players), { ownName }).you;
  const two = [oldStill('e1', 'Casey R.', 9000), oldStill('e2', 'Casey R.', 7000)];
  assert.equal(you(two, 'Casey R.'), null);
  assert.equal(you([oldStill('e1', 'Casey R.', 9000), gone('e2', 'Casey R.', 5)], 'Casey R.'), null, 'one in, one out');
  assert.equal(you([oldStill('e1', 'Casey R.', 9000)], 'casey r.'), null, 'exactly');
  assert.equal(you([oldStill('e1', 'Casey R.', 9000)], ''), null);
  assert.equal(you([oldStill('e1', 'Casey R.', 9000)], null), null);
  assert.equal(you([oldStill('e1', null, 9000), oldStill('e2', 'Drew L.', 7000)], 'Player'), null, 'a row without a name is nobody\'s');
  assert.deepEqual([you([oldStill('e1', 'Drew L.', 9000), gone('e2', 'Casey R.', 5)], 'Casey R.')].map((y) => [y.in, y.place]), [[false, 5]]);
});

test('the answer\'s own numbers go before the clock\'s; what it leaves out comes from the clock', () => {
  const clock = { playersLeft: 9, entries: 99, avgStack: 99, bb: 99 };
  const own = liveStandings({ ...field([5000, 4000]), event: league({ entries: 8, avgStack: 4500, bb: 200 }) }, { clock });
  assert.deepEqual([own.entries, own.left, own.avg, own.bb], [8, 2, 4500, 200]);
  const gaps = liveStandings({ ...field([5000, 4000]), event: league({ entries: null, avgStack: null, bb: null }) }, { clock });
  assert.deepEqual([gaps.entries, gaps.avg, gaps.bb], [99, 99, 99]);
  assert.equal(liveStandings(answer([]), { clock }).left, 9, 'no rows at all: the clock knows how many are left');
  assert.equal(liveStandings(answer([])).left, 0);
});

test('tables: the event\'s number, else as many as the rows name', () => {
  const rows = [still('e1', 'A', 5, { table: 1 }), still('e2', 'B', 4, { table: 3 }), still('e3', 'C', 3, { table: 3 }), still('e4', 'D', 2)];
  assert.equal(liveStandings(answer(rows, { event: league({ tables: 4 }) })).tables, 4);
  assert.equal(liveStandings(answer(rows)).tables, 2);
  assert.equal(liveStandings(field([3, 2])).tables, 0);
  assert.deepEqual(column(liveStandings(answer(rows)).rows, 'table'), [1, 3, 3, null]);
});

// ── Names, prize words, league id ──────────────────────────────────────────

test('names as the server sent them, tidied; never an id in place of one', () => {
  const m = liveStandings(answer([
    still('e1', '  Casey \n R. ', 9), still('e2', '', 8), still('e3', null, 7), still('e4', 42, 6), still('e5', 'A'.repeat(90), 5), gone('e6', undefined, 6),
  ]));
  assert.deepEqual(column(m.rows, 'name'), ['Casey R.', 'Player', 'Player', 'Player', 'A'.repeat(40)]);
  assert.equal(m.out[0].name, 'Player');
});

test('league prize words: the approved lines, only while the server says points and prize are on', () => {
  const lines = (more) => liveStandings({ ...NIGHT(), event: league(more) }).prizeLines;
  const card = onlineLeagueCardLines({ kind: 'league', leaguePoints: true, leaguePrize: 'chair_month', leagueAwardsMinField: 1 });
  assert.deepEqual(lines(), [card.points, card.prize]);
  assert.deepEqual(lines({ leaguePrize: null }), [card.points]);
  assert.deepEqual(lines({ leaguePoints: null }), [card.prize]);
  assert.deepEqual(lines({ leaguePoints: false }), [], 'no points, no prize');
  assert.deepEqual(lines({ leaguePoints: null, leaguePrize: 'something_new' }), []);
  assert.deepEqual(liveStandings({ ...NIGHT(), event: weekly({ leaguePoints: true, leaguePrize: 'chair_month' }) }).prizeLines, [], 'never at a qualifier');
});

test('"(nights with N+ finishers)" stays until the night has its N players', () => {
  const lines = (more) => liveStandings({ ...NIGHT(), event: league(more) }).prizeLines; // 8 players
  const short = onlineLeagueCardLines({ kind: 'league', leaguePoints: true, leaguePrize: 'chair_month', leagueAwardsMinField: 9 });
  const plain = onlineLeagueCardLines({ kind: 'league', leaguePoints: true, leaguePrize: 'chair_month' });
  assert.match(short.points, / \(nights with 9\+ finishers\)$/);
  assert.deepEqual(lines({ leagueAwardsMinField: 9, entries: 8 }), [short.points, short.prize]);
  assert.deepEqual(lines({ leagueAwardsMinField: 8, entries: 8 }), [plain.points, plain.prize]);
  assert.deepEqual(lines({ leagueAwardsMinField: 9, entries: 12 }), [short.points, short.prize], '8 players and 4 re-entries are 8 finishers');
  assert.deepEqual(lines({ leagueAwardsMinField: 8, entries: 7 }), [plain.points, plain.prize].map((t) => `${t} (nights with 8+ finishers)`), 'the server counts fewer: the note stays');
  assert.deepEqual(lines({ leagueAwardsMinField: null }), [plain.points, plain.prize]);
  assert.deepEqual(lines({ leagueAwardsMinField: '9' }), [short.points, short.prize], 'a number sent as text');
  const withDq = NIGHT();
  withDq.players[7] = gone('e8', 'Taylor B.', null, { disqualified: true });
  assert.deepEqual(liveStandings({ ...withDq, event: league({ leagueAwardsMinField: 8 }) }).prizeLines.length, 2);
  assert.match(liveStandings({ ...withDq, event: league({ leagueAwardsMinField: 8 }) }).prizeLines[0], /8\+ finishers/, 'a disqualified player is no finisher');
});

test('the league\'s id only on a league night', () => {
  const id = (event) => liveStandings({ ...NIGHT(), event }).leagueId;
  assert.equal(id(league()), 'league-1');
  assert.equal(id(league({ kind: undefined })), 'league-1', 'the type says league too');
  assert.equal(id(weekly({ leagueId: 'league-1' })), null);
  for (const junk of [null, undefined, '', '  ', {}, []]) assert.equal(id(league({ leagueId: junk })), null);
});

// ── Damaged answers ────────────────────────────────────────────────────────

test('damaged rows never break it', () => {
  const m = liveStandings(answer([
    null, 5, 'x', [], undefined, {},
    still('e1', 'Casey R.', '12500', { table: '2' }),
    still('e2', 'Drew L.', -400, { chipCount: 300 }),
    still('e3', 'Morgan T.', NaN, { chipCount: 'abc', table: 0 }),
    still('e1', 'Casey R.', 99),
    { playerId: null, playerName: 'Riley K.', chipCount: 70.9 },
    gone('e4', 'Quinn D.', '6'), gone('e5', 'Avery S.', -2, { chipCount: null }),
  ], { event: { kind: 5, entries: 'many', bb: '100', avgStack: -1, tables: 'x', seatPackage: 'x', leagueId: 4 } }));
  assert.deepEqual(m.rows.filter((r) => r.name !== 'Player').map((r) => [r.name, r.chips, r.table, r.bb]), [
    ['Casey R.', 12500, 2, 125], ['Drew L.', 300, null, 3], ['Riley K.', 70, null, 0.7], ['Morgan T.', 0, null, 0], ['Avery S.', 0, null, 0],
  ]);
  assert.equal(m.rows.length, new Set(column(m.rows, 'key')).size, 'every row has a key of its own');
  assert.deepEqual(m.out.map((r) => [r.name, r.place]), [['Quinn D.', 6]]);
  assert.deepEqual([m.entries, m.bb, m.avg, m.tables, m.kind], [null, 100, null, 1, 'qualifier']);
  for (const players of [null, 'x', 5, {}, undefined]) assert.deepEqual(liveStandings({ tournamentId: 't-1', players }).rows, []);
  for (const options of [undefined, null, {}, { clock: 'x' }, { clock: [] }, { ownName: 5 }, { ownName: {} }]) assert.equal(liveStandings(NIGHT(), options).left, 5);
  assert.equal(liveStandings({ ...NIGHT(), name: 7, status: 8, event: 'x' }).status, 'running');
});

test('5,000 random answers: nothing throws, and what is shown always adds up', () => {
  const rnd = randomOf(20261229);
  const pick = (...list) => list[Math.floor(rnd() * list.length)];
  const odd = () => pick(null, undefined, '', 'abc', '700', -5, 0, 3.7, NaN, true, {}, [], 'Casey R.');
  const num = () => (rnd() < 0.15 ? odd() : pick(0, 100, 100, 500, 500, 500, 2000, 9000, 20000));
  const player = (i) => {
    if (rnd() < 0.04) return odd();
    const p = { playerId: rnd() < 0.05 ? odd() : `e${Math.floor(rnd() * 14)}`, playerName: rnd() < 0.1 ? odd() : pick('Casey R.', 'Drew L.', 'Riley K.', 'Quinn D.'), chipCount: num(), finishPosition: rnd() < 0.6 ? null : pick(i + 1, 3, 4, odd()) };
    if (rnd() < 0.7) p.stack = num();
    if (rnd() < 0.7) p.table = pick(1, 2, 3, odd());
    if (rnd() < 0.1) p.isYou = pick(true, true, odd());
    if (rnd() < 0.2) p.tied = pick(true, false, odd());
    if (rnd() < 0.05) p.disqualified = pick(true, odd());
    return p;
  };
  for (let n = 0; n < 5000; n++) {
    const players = rnd() < 0.02 ? odd() : Array.from({ length: Math.floor(rnd() * 14) }, (_, i) => player(i));
    const event = rnd() < 0.3 ? undefined : { ...pick(league(), weekly()), ...(rnd() < 0.4 ? { entries: odd(), bb: odd(), seatPackage: pick(odd(), { 1: 2, 2: 1 }), seatsForTop: pick(odd(), 2), leagueAwardsMinField: pick(odd(), 4), leagueId: odd(), tables: odd() } : {}) };
    const sent = answer(players, { status: pick('running', 'running', 'finished', odd()), event });
    const m = liveStandings(sent, { ownName: pick('Casey R.', 'Player', odd()), clock: pick(null, { playersLeft: 4, entries: 9, avgStack: 500, bb: 100 }, { playersLeft: odd(), bb: odd() }) });
    const { rows, out, you } = m;
    assert.equal(new Set([...rows, ...out].map((r) => r.key)).size, rows.length + out.length, 'nobody twice');
    for (const r of rows) {
      assert.ok(Number.isInteger(r.chips) && r.chips >= 0 && typeof r.name === 'string' && r.name);
      assert.ok(r.bb === null || (Number.isFinite(r.bb) && r.bb >= 0));
      assert.ok(r.table === null || (Number.isInteger(r.table) && r.table > 0));
      assert.ok(Number.isInteger(r.seats) && r.seats >= 0);
      const bigger = rows.filter((x) => x.chips > r.chips).length;
      if (m.even || m.finished) assert.deepEqual([r.place, r.tied, r.seats], [null, false, 0]);
      else assert.deepEqual([r.place, r.tied], [bigger + 1, rows.filter((x) => x.chips === r.chips).length > 1]);
    }
    assert.ok(rows.every((r, i) => i === 0 || rows[i - 1].chips >= r.chips), 'most chips first');
    assert.equal([...rows, ...out].filter((r) => r.you).length, you ? 1 : 0, 'one own row or none');
    if (you?.in && you.next) {
      assert.ok(you.next.chips > 0 && you.next.place < you.place);
      assert.equal(Math.min(...rows.filter((r) => r.chips > you.chips).map((r) => r.chips)) - you.chips, you.next.chips);
    }
    if (you?.in && you.place > 1) assert.ok(you.next);
    assert.ok(m.prizeLines.every((t) => typeof t === 'string' && t));
    for (const max of [3, 5, 9]) assert.ok(miniRows(m, max).length <= max);
    const key = standingsButton(m, null);
    assert.ok(typeof key.label === 'string' && key.label && !/undefined|null|NaN/.test(JSON.stringify(key)));
  }
});

// ── The button ─────────────────────────────────────────────────────────────

test('the button: his place, or how many are left', () => {
  assert.deepEqual(standingsButton(liveStandings(NIGHT()), null), { top: '3rd', bottom: 'of 5', label: "Standings. You're 3rd of 5" }, 'a tie is said in the list');
  const fourteen = Array.from({ length: 14 }, (_, i) => still(`k${i}`, `Player ${i}`, 1400 - i * 10, i === 3 ? { isYou: true } : {}));
  assert.deepEqual(standingsButton(liveStandings(answer(fourteen)), null), { top: '4th', bottom: 'of 14', label: "Standings. You're 4th of 14" });
  assert.deepEqual(standingsButton(liveStandings(answer(fourteen.map(({ isYou, ...p }) => p))), null), { top: '14', bottom: 'left', label: 'Standings. 14 players left' }, 'a watcher');
  assert.deepEqual(standingsButton(liveStandings(answer(fourteen.map((p) => ({ ...p, stack: 5 })))), null), { top: '14', bottom: 'left', label: 'Standings. 14 players left' }, 'everybody with the same chips');
  assert.deepEqual(standingsButton(liveStandings(answer([still('e1', 'Drew L.', 5), gone('e2', 'Casey R.', 2)])), null), { top: '1', bottom: 'left', label: 'Standings. 1 player left' });
  assert.deepEqual(standingsButton(liveStandings(field(Array.from({ length: 1024 }, (_, i) => i))), null).top, '1,024');
});

test('the button: out, finished, disqualified', () => {
  const at = (more, status) => standingsButton(liveStandings(answer([still('e1', 'Drew L.', 5), still('e2', 'Riley K.', 4), gone('e9', 'Casey R.', 9, { isYou: true, ...more }), gone('e8', 'Quinn D.', 8, { tied: more?.tied })], { status })), null);
  assert.deepEqual(at(), { top: '9th', bottom: 'out', label: 'Standings. You finished 9th' });
  assert.deepEqual(at({ tied: true }), { top: '9th', bottom: 'out', label: 'Standings. You finished 9th' }, 'the place the table told him');
  assert.deepEqual(at({ finishPosition: null, disqualified: true }), { top: '2', bottom: 'left', label: 'Standings. 2 players left' });
  assert.deepEqual(at({ finishPosition: 1 }, 'finished'), { top: '1st', bottom: 'final', label: 'Standings. You finished 1st' });
  assert.deepEqual(at({ isYou: undefined }, 'finished'), { top: 'Final', bottom: 'places', label: 'Final places' });
  assert.deepEqual(at({ finishPosition: null, disqualified: true }, 'finished'), { top: 'Final', bottom: 'places', label: 'Final places' });
});

test('late entry is open: only `true` says so, and never after the end', () => {
  const at = (lateEntryOpen, status) => liveStandings(answer([still('e1', 'Drew L.', 9)], { status, event: league({ lateEntryOpen }) })).lateEntryOpen;
  assert.equal(at(true), true);
  for (const no of [false, undefined, null, 'true', 1]) assert.equal(at(no), false);
  assert.equal(at(true, 'finished'), false);
  assert.equal(liveStandings(answer([still('e1', 'Drew L.', 9)])).lateEntryOpen, false, 'an older server says nothing about it');
});

// ── The table's own strip and bust line beside the standings ────────────────

test('one screen says one number of players left: of the table\'s clock and the standings, whoever said something new last', () => {
  const clock = (playersLeft, avgStack = 59091) => ({ playersLeft, entries: 13, avgStack });
  const model = (left, more) => ({ finished: false, left, entries: 13, avg: 65000, ...more });
  let n = newestCount(null, clock(11), null);
  assert.equal(n.count, null, 'no standings yet: the table\'s own number');
  assert.equal(newestCount(n, clock(11), null), n, 'nothing new: the same object, so nothing is drawn again');
  n = newestCount(n, clock(11), model(10)); // somebody went out at his table: its clock hears of it with the next deal only
  assert.deepEqual(n.count, { playersLeft: 10, entries: 13, avgStack: 65000 });
  assert.equal(newestCount(n, clock(11), model(10)), n);
  n = newestCount(n, clock(10, 65000), model(10)); // the next deal
  assert.equal(n.count, null);
  n = newestCount(n, clock(9, 72222), model(10)); // a bust at another table: his table heard of it first
  assert.equal(n.count, null, 'never back to the older 10');
  n = newestCount(n, clock(9, 72222), model(9, { avg: 72222 }));
  assert.equal(n.count.playersLeft, 9);
  n = newestCount(n, clock(8, 81250), model(9, { avg: 72222 })); // no answers any more: the table's numbers go on
  assert.equal(n.count, null);
  n = newestCount(n, clock(9, 72222), model(9, { avg: 72222 })); // a late entry
  assert.equal(n.count, null);
  for (const none of [null, undefined, model(0)]) assert.equal(newestCount(n, clock(9), none).count, null);
  n = newestCount(n, clock(2, 325000), model(2, { avg: 325000 }));
  n = newestCount(n, clock(2, 325000), model(0, { finished: true, avg: 650000 })); // the last hand: the table's own clock stays at two
  assert.deepEqual(n.count, { playersLeft: 1, entries: 13, avgStack: null }, 'never "2 left" beside "1st / final"; one player has no average');
  assert.deepEqual(newestCount(null, null, model(10)).count, { playersLeft: 10, entries: 13, avgStack: 65000 }, 'a table without a clock');
});

test('"You placed 14th out of 14 players" follows the standings: every late entry moves him down', () => {
  const at = (place, more = {}, others = 13) => ownBust(liveStandings(answer([
    ...Array.from({ length: others }, (_, i) => still(`k${i}`, `Player ${i}`, 1400 - i * 10)), gone('me', 'Casey R.', place, { isYou: true, ...more }),
  ])));
  assert.deepEqual(at(14), { position: 14, totalPlayers: 14 });
  assert.deepEqual(at(17, {}, 16), { position: 17, totalPlayers: 17 });
  assert.equal(at(14, { placePending: true }), null, 'not settled: what the table says stays');
  assert.equal(at(null, { disqualified: true }), null);
  assert.equal(ownBust(liveStandings(answer([still('me', 'Casey R.', 900, { isYou: true }), still('e1', 'Drew L.', 800)]))), null, 'he is still in, or back in');
  assert.equal(ownBust(liveStandings(answer([still('e1', 'Drew L.', 800), gone('e2', 'Riley K.', 2)]))), null, 'he watches');
  assert.equal(ownBust(null), null);
});

test('the button before the first answer: the clock\'s number, else nothing', () => {
  assert.deepEqual(standingsButton(null, { playersLeft: 14 }), { top: '14', bottom: 'left', label: 'Standings. 14 players left' });
  assert.deepEqual(standingsButton(undefined, { playersLeft: 1 }).label, 'Standings. 1 player left');
  for (const clock of [null, undefined, {}, { playersLeft: null }, { playersLeft: 0 }, { playersLeft: 'x' }, 'x']) {
    assert.deepEqual(standingsButton(null, clock), { top: '', bottom: '', label: 'Standings' });
  }
});

// ── The small board on a computer ──────────────────────────────────────────

/** Places shown for a field of `n` with him in `mine` (0 = not in it): '..' is a gap, '*' his row. */
const board = (n, mine, max) => miniRows({ rows: Array.from({ length: n }, (_, i) => ({ key: `k${i}`, place: i + 1, you: i + 1 === mine })) }, max)
  .map((r) => (r.gap ? '..' : `${r.place}${r.you ? '*' : ''}`)).join(' ');

test('the small board: the leaders, and his own place with a neighbour on each side', () => {
  assert.equal(board(14, 9, 9), '1 2 3 4 5 .. 8 9* 10');
  assert.equal(board(14, 9, 7), '1 2 3 .. 8 9* 10');
  assert.equal(board(14, 9, 6), '1 2 .. 8 9* 10');
  assert.equal(board(14, 9, 5), '1 .. 8 9* 10');
  assert.equal(board(14, 9, 4), '1 .. 8 9*', 'the one below him goes first');
  assert.equal(board(14, 9, 3), '1 .. 9*');
  assert.equal(board(14, 9, 2), '1 9*');
  assert.equal(board(14, 9, 1), '9*');
  assert.equal(board(14, 9, 0), '');
});

test('the small board: he leads, he is last, next to last, or not in it', () => {
  assert.equal(board(14, 1, 5), '1* 2 3 4 5');
  assert.equal(board(14, 4, 5), '1 2 3 4* 5');
  assert.equal(board(14, 5, 5), '1 .. 4 5* 6');
  assert.equal(board(14, 5, 4), '1 .. 4 5*');
  assert.equal(board(14, 4, 4), '1 2 3 4*', 'a gap for one player shows him instead');
  assert.equal(board(14, 14, 5), '1 2 .. 13 14*');
  assert.equal(board(14, 13, 5), '1 .. 12 13* 14');
  assert.equal(board(14, 0, 5), '1 2 3 4 5');
  assert.equal(board(5, 3, 7), '1 2 3* 4 5');
  assert.equal(board(5, 5, 5), '1 2 3 4 5*');
  assert.equal(board(6, 6, 5), '1 2 .. 5 6*');
});

test('the small board, every field up to 24 and every size: the rules always hold', () => {
  for (let n = 0; n <= 24; n++) {
    for (let max = 0; max <= 11; max++) {
      for (let mine = 0; mine <= n; mine++) {
        const rows = Array.from({ length: n }, (_, i) => ({ key: `k${i}`, place: i + 1, you: i + 1 === mine }));
        const got = miniRows({ rows }, max);
        const say = `${n} players, he is ${mine}, room ${max}: ${board(n, mine, max)}`;
        if (n <= max) { assert.deepEqual(got, rows, say); continue; }
        assert.equal(got.length, max, `the room is used, never more: ${say}`);
        if (max === 0) continue;
        if (max > 1 || !mine) assert.equal(got[0].place, 1, say);
        if (mine) assert.ok(got.some((r) => r.you), say);
        assert.ok(!got[0].gap && !got[got.length - 1].gap, say);
        assert.equal(new Set(got.map((r) => r.key)).size, got.length, say);
        got.forEach((r, i) => {
          if (r.gap) { assert.ok(got[i + 1].place - got[i - 1].place > 2, `a gap for one player: ${say}`); return; }
          assert.equal(r, rows[r.place - 1], say);
          if (i > 0 && !got[i - 1].gap && max > 2) assert.equal(r.place, got[i - 1].place + 1, `places left out without a gap: ${say}`);
        });
        if (mine && max >= 5) for (const near of [mine - 1, mine + 1]) if (near >= 1 && near <= n) assert.ok(got.some((r) => r.place === near), `his neighbour ${near}: ${say}`);
      }
    }
  }
});

test('the small board: ties keep their shared places, junk gives nothing', () => {
  const m = liveStandings(field([9, 8, 8, 8, 5, 5, 3, 2]));
  assert.deepEqual(column(miniRows(m, 4), 'place'), [1, 2, 2, 2]);
  assert.deepEqual(miniRows(null, 5), []);
  assert.deepEqual(miniRows({}, 5), []);
  for (const max of [null, undefined, NaN, 'x', -3, 0.4]) assert.deepEqual(miniRows(m, max), []);
  assert.equal(miniRows(m, 4.9).length, 4);
  assert.equal(miniRows(m, Infinity).length, 8);
  assert.notEqual(miniRows(m, 20), m.rows, 'a list of its own');
});

// ── The league's points board ──────────────────────────────────────────────

const OWN = '0d9f3c1e-0000-4000-8000-00000000000a';
const ranked = (rank, name, points, more = {}) => ({ rank, playerId: `0d9f3c1e-0000-4000-8000-00000000000${rank}`, name, displayName: null, points, gamesPlayed: 20 - rank, wins: 1, ...more });
const BOARD = (more) => ({ success: true, data: { players: [ranked(1, 'Drew L.', 1073), ranked(2, 'Casey R.', 560, { playerId: OWN }), ranked(3, 'Morgan T.', 540)], me: null, total: 148, ...more } });

test('the league board: the master\'s ranks and points, his row, his own line', () => {
  assert.deepEqual(seasonBoard(BOARD(), OWN.toUpperCase()), {
    rows: [
      { rank: 1, name: 'Drew L.', points: 1073, games: 19, you: false },
      { rank: 2, name: 'Casey R.', points: 560, games: 18, you: true },
      { rank: 3, name: 'Morgan T.', points: 540, games: 17, you: false },
    ],
    me: { rank: 2, points: 560, games: 18 },
    total: 148,
  });
  const far = seasonBoard(BOARD({ players: [ranked(1, 'Drew L.', 1073)], me: { rank: 120, points: 15, gamesPlayed: 1, name: 'Casey R.' } }), OWN);
  assert.deepEqual(far.me, { rank: 120, points: 15, games: 1 }, 'he is not among the first 100');
  assert.equal(seasonBoard(BOARD({ me: { rank: 2, points: 561, gamesPlayed: 18 } }), OWN).me.points, 561, 'the master\'s own line about him goes first');
  assert.equal(seasonBoard(BOARD({ players: [ranked(1, 'Casey R.', 5, { playerId: OWN.toUpperCase() })] }), OWN).rows[0].you, true, 'an id in capitals is the same id');
});

test('the league board: nobody is "you" when his id is not known, and no id is in it', () => {
  for (const none of ['', null, undefined, '   ']) {
    const b = seasonBoard(BOARD({ players: [ranked(1, 'Drew L.', 5, { playerId: null }), ranked(2, 'Casey R.', 4, { playerId: '' })] }), none);
    assert.ok(b.rows.every((r) => r.you === false));
    assert.equal(b.me, null);
  }
  assert.doesNotMatch(JSON.stringify(seasonBoard(BOARD(), OWN)), /0d9f3c1e/);
});

test('the league board: display name first, damaged parts are left empty, no board is null', () => {
  const b = seasonBoard(BOARD({ players: [
    ranked(1, 'Drew L.', '1073', { displayName: ' Big  Slick ' }), null, 5, [], ranked(null, null, null, { gamesPlayed: 'x' }), ranked(3, 'M'.repeat(80), 12.5),
  ], total: 'x', me: { rank: null, points: 5 } }), OWN);
  assert.deepEqual(b.rows, [
    { rank: 1, name: 'Big Slick', points: 1073, games: 19, you: false },
    { rank: null, name: 'Player', points: null, games: null, you: false },
    { rank: 3, name: 'M'.repeat(40), points: 12.5, games: 17, you: false },
  ]);
  assert.equal(b.total, 3);
  assert.equal(b.me, null);
  assert.deepEqual(seasonBoard({ data: { players: [], total: 0 } }, OWN), { rows: [], me: null, total: 0 });
  for (const none of [null, undefined, 'x', 5, [], {}, { success: false, data: { players: [] } }, { success: true }, { success: true, data: null }, { success: true, data: { players: 'x' } }]) {
    assert.equal(seasonBoard(none, OWN), null);
  }
});

// ── The file itself ────────────────────────────────────────────────────────

test('the two standings modules are pure, and no prize or seat words are written here', () => {
  for (const rel of ['utils/liveStandings.js', 'utils/liveStandingsWatch.js']) {
    const code = read(rel).replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
    for (const [, from] of code.matchAll(/^import [^;]*? from '([^']+)'/gm)) {
      assert.match(from, /^\.\/(qualifierHelpTools|qualifierList|tournamentLists)\.js$/, `${rel} imports ${from}`);
    }
    assert.doesNotMatch(code, /\b(document|window|localStorage|setTimeout|setInterval|Date|performance|getSocket|useState|fetch)\b/, rel);
    assert.doesNotMatch(code, /subscription|credit|chair|championship|finisher/i, `${rel}: prize words belong to onlineLeagueCardLines`);
  }
});
