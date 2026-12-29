// The standings at the table (2026-12-29): what the card, the notes and the small
// board say, and where the small board fits (src/utils/standingsBoard.js); plus the
// wiring of the screen (components/standings, GameHUD) read from source.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as B from '../../src/utils/standingsBoard.js';
import { ordinal } from '../../src/utils/qualifierList.js';

const src = (rel) => readFileSync(fileURLToPath(new URL(`../../src/${rel}`, import.meta.url)), 'utf8');
const bare = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');

const row = (place, name, chips, more = {}) => ({ key: name, place, tied: false, name, chips, bb: chips / 400, table: 1, you: false, seats: 0, ...more });
const gone = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => ({ key: `out${from + i}`, place: from + i, placeText: ordinal(from + i), name: `Out ${from + i}`, you: false, seats: 0, disqualified: false }));
const model = (more = {}) => ({
  tournamentId: 't1', name: 'Online League', status: 'running', finished: false, kind: 'league', leagueId: 'L',
  entries: 32, left: 14, avg: 22857, bb: 400, even: false, tables: 2, seatPlaces: 0,
  rows: [
    row(1, 'Drew L.', 48300), row(2, 'Morgan T.', 31150), row(3, 'Avery S.', 21850), row(4, 'Casey R.', 20150, { you: true }),
    ...Array.from({ length: 10 }, (_, i) => row(5 + i, `Player ${5 + i}`, 19000 - i * 500)),
  ],
  out: gone(15, 32), prizeLines: [],
  you: { key: 'Casey R.', in: true, place: 4, tied: false, placeText: '4th', chips: 20150, bb: 50, table: 1, seats: 0, next: { place: 3, chips: 1700 } },
  ...more,
});
const card = (m) => B.standingsCard(m, ordinal);

test('chips: whole numbers in the list, short ones on the small board', () => {
  assert.equal(B.chipsText(243500), '243,500');
  assert.equal(B.chipsText(0), '0');
  assert.equal(B.chipsText(null), '');
  assert.equal(B.chipsText(NaN), '');
  assert.equal(B.shortChipsText(20150), '20,150');
  assert.equal(B.shortChipsText(99999), '99,999');
  assert.equal(B.shortChipsText(100000), '100K');
  assert.equal(B.shortChipsText(243580), '243.5K', 'cut, never rounded up');
  assert.equal(B.shortChipsText(999990), '999.9K');
  assert.equal(B.shortChipsText(1250000), '1.2M');
  assert.equal(B.shortChipsText(undefined), '');
  assert.equal(B.bbText(50), '50 BB');
  assert.equal(B.bbText(7.5), '7.5 BB');
  assert.equal(B.bbText(null), '');
  assert.equal(B.seatsText(3), '3 seats');
  assert.equal(B.seatsText(1), '1 seat');
  assert.equal(B.seatsText(0), '');
});

test('his card: the place, his chips and what is between him and the next place', () => {
  assert.deepEqual(card(model()), {
    place: '4th', of: 'of 14', title: "You're 4th of 14", facts: ['20,150 chips', '50 BB'], gap: '1,700 chips behind 3rd',
  });
  const tied = model({ you: { ...model().you, tied: true, place: 3, next: { place: 2, chips: 500 } } });
  assert.equal(card(tied).title, "You're tied for 3rd of 14");
  assert.equal(card(tied).place, '3rd');
});

test('the chip leader reads how far he is ahead; two leaders with the same chips read nothing', () => {
  const you = { key: 'Drew L.', in: true, place: 1, tied: false, placeText: '1st', chips: 48300, bb: 120, table: 1, seats: 0, next: null };
  assert.equal(card(model({ you })).gap, '17,150 chips ahead of 2nd');
  assert.equal(card(model({ you: { ...you, tied: true } })).gap, '');
  assert.equal(card(model({ you, left: 1, rows: [row(1, 'Drew L.', 640000)] })).gap, '');
});

test('one chip, one point: in the singular', () => {
  assert.equal(card(model({ you: { ...model().you, next: { place: 2, chips: 1 } } })).gap, '1 chip behind 2nd');
  const lead = { key: 'Drew L.', in: true, place: 1, tied: false, placeText: '1st', chips: 48300, bb: 120, table: 1, seats: 0, next: null };
  assert.equal(card(model({ you: lead, rows: [row(1, 'Drew L.', 48300), row(2, 'Morgan T.', 48299)] })).gap, '1 chip ahead of 2nd');
  assert.deepEqual(card(model({ you: { ...model().you, chips: 1, bb: 0 } })).facts, ['1 chip', '0 BB']);
  const rows = [{ rank: 1, name: 'A', points: 541, games: 22 }, { rank: 2, name: 'Casey R.', points: 540, games: 14, you: true }];
  assert.equal(B.seasonCard({ rows, total: 2, me: { rank: 2, points: 540, games: 14 } }, ordinal).gap, '1 point behind 1st');
});

test('everybody with the same chips: no place, and it says why', () => {
  const rows = Array.from({ length: 32 }, (_, i) => row(null, `Player ${i}`, 20000));
  const m = model({ even: true, left: 32, rows, out: [], you: { ...model().you, place: null, next: null, chips: 20000 } });
  assert.deepEqual(card(m), {
    place: '', of: '', title: '32 players left', facts: ['20,000 chips', '50 BB'],
    gap: 'Everybody has the same chips. Places show after the first pots.',
  });
  // a small blind was folded, nobody has won a pot yet
  const folded = rows.map((r, i) => (i === 31 ? { ...r, chips: 19975 } : r));
  assert.equal(card(model({ even: true, left: 32, rows: folded, out: [], you: m.you })).gap, 'Nobody is ahead yet. Places show after the first pots.');
  assert.equal(card(model({ even: true, left: 32, rows: folded, out: [], you: null })).gap, 'Nobody is ahead yet. Places show after the first pots.', 'a watcher too');
  // the last two, late at night
  const two = card(model({ even: true, left: 2, entries: 20, rows: rows.slice(0, 2), you: { ...m.you, chips: 320000 } }));
  assert.deepEqual([two.title, two.gap], ['2 of 20 players left', 'Everybody has the same chips.']);
});

test('a player who watches, a player who is out, a final result', () => {
  assert.deepEqual(card(model({ you: null })), { place: '', of: '', title: '14 of 32 players left', facts: [], gap: '' });
  assert.equal(card(model({ you: null, entries: 36 })).title, '14 of 32 players left (36 entries)', 'a re-entry is no 33rd player');
  assert.equal(card(model({ you: null, entries: null })).title, '14 of 32 players left', 'an older server without entries');
  assert.equal(card(model({ you: null, entries: 14, out: [] })).title, '14 players left');
  assert.equal(card(model({ you: null, entries: 1, left: 1, rows: [row(1, 'Drew L.', 20000)], out: [] })).title, '1 player left');
  const out = model({ you: { in: false, place: 9, placeText: '9th', tied: false, next: null, chips: null, bb: null } });
  assert.deepEqual(card(out), { place: '9th', of: 'out', title: 'You finished 9th', facts: [], gap: '14 of 32 players left' });
  assert.equal(card({ ...out, lateEntryOpen: true }).gap, 'Your place can still move down until late entry closes.');
  assert.equal(card(model({ lateEntryOpen: true })).gap, '1,700 chips behind 3rd', 'only for a player who is out');
  const open = model({ you: { in: false, place: null, placeText: '', tied: false, next: null, chips: null, bb: null, pending: true } });
  assert.deepEqual(card(open), { place: '', of: '', title: "You're out", facts: [], gap: 'Your place shows when every table has finished this hand.' });
  const dq = model({ you: { in: false, place: null, placeText: 'Disqualified', tied: false, next: null, pending: false } });
  assert.equal(card(dq).title, '14 of 32 players left');
  const done = model({ finished: true, left: 0, rows: [], out: gone(1, 32), entries: 36, you: { in: false, place: 1, placeText: '1st', tied: false, next: null } });
  assert.deepEqual(card(done), { place: '1st', of: 'final', title: 'You finished 1st', facts: [], gap: '32 players played' });
  assert.equal(card(model({ finished: true, left: 0, rows: [], out: gone(1, 32), you: null })).title, 'Final places');
  assert.equal(card(null), null);
});

test('the line under the title says only what is known', () => {
  assert.deepEqual(B.standingsSubline(model(), { level: 6, sb: 200, bb: 400 }), ['Level 6', 'Blinds 200/400', 'Average 22,857']);
  assert.deepEqual(B.standingsSubline(model({ avg: null }), null), []);
  assert.deepEqual(B.standingsSubline(model({ finished: true }), { level: 14 }), ['Level 14']);
  assert.deepEqual(B.standingsSubline(null, { level: 6, sb: 200, bb: 400 }), ['Level 6', 'Blinds 200/400']);
});

test('the bar behind a row is his share of the leader\'s stack', () => {
  assert.equal(B.chipsShare(48300, 48300), 100);
  assert.equal(B.chipsShare(20150, 48300), 42);
  assert.equal(B.chipsShare(10, 48300), 1);
  assert.equal(B.chipsShare(0, 48300), 0);
  assert.equal(B.chipsShare(100, 0), 0);
});

test('"seat-winning places end here" stands under the last place that wins one, and only when places follow', () => {
  const rows = [1, 2, 2, 4, 5].map((p, i) => row(p, `P${i}`, 100 - i));
  assert.equal(B.seatLineAfter(rows, 3), 2);
  assert.equal(B.seatLineAfter(rows, 1), 0);
  assert.equal(B.seatLineAfter(rows, 2), -1, 'the players on both sides of the line have the same chips');
  assert.equal(B.seatLineAfter([1, 2, 3, ...Array(24).fill(4), 28, 29, 30].map((p, i) => row(p, `P${i}`, 100)), 10), -1, 'the first minutes: not under the 27th row');
  for (const places of [5, 10]) assert.equal(B.seatLineAfter(rows, places), -1, 'everybody left is in a seat-winning place');
  assert.equal(B.seatLineAfter(rows, 0), -1, 'a league night');
  assert.equal(B.seatLineAfter(rows.map((r) => ({ ...r, place: null })), 2), -1, 'no places yet');
});

test('the league board opens on the running season, as on the website and in the app', () => {
  const json = { success: true, data: { seasons: [
    { season_key: 'summer_2026', season_name: 'Summer', is_current: false },
    { season_key: 'fall_2026', season_name: 'Fall', is_current: true },
  ] } };
  assert.deepEqual(B.currentSeasonOf(json), { key: 'fall_2026', name: 'Fall' });
  assert.equal(B.seasonTitle({ key: 'fall_2026', name: 'Fall' }), 'Fall season');
  assert.equal(B.seasonTitle({ key: 'x', name: 'Winter Season' }), 'Winter Season');
  for (const none of [null, {}, { data: { seasons: [] } }, { data: { seasons: [{ season_key: 'a', is_current: false }, null] } }]) assert.equal(B.currentSeasonOf(none), null);
  assert.equal(B.seasonTitle(null), 'This championship year');
});

test('his card on the season board: his rank and points, or that he has none', () => {
  const rows = [{ rank: 1, name: 'A', points: 1073, games: 22 }, { rank: 2, name: 'B', points: 560, games: 20 }, { rank: 3, name: 'Casey R.', points: 540, games: 14, you: true }];
  assert.deepEqual(B.seasonCard({ rows, total: 148, me: { rank: 3, points: 540, games: 14 } }, ordinal), {
    place: '3rd', of: 'of 148', title: "You're 3rd", facts: ['540 points', '14 nights'], gap: '20 points behind 2nd',
  });
  const far = B.seasonCard({ rows, total: 148, me: { rank: 120, points: 1, games: 1 } }, ordinal);
  assert.deepEqual(far.facts, ['1 point', '1 night']);
  assert.equal(B.seasonCard({ rows, total: 148, me: null }, ordinal).title, '148 players with points');
  assert.equal(B.seasonCard({ rows, total: 148, me: null }, ordinal).gap, 'You are not on this board yet.');
  assert.equal(B.seasonCard({ rows, total: 148, me: null }, ordinal, false).gap, '', 'the app does not know which account is his: it says nothing about him');
  assert.equal(B.seasonCard({ rows: [], total: 0, me: null }, ordinal).title, 'No points yet this season');
  assert.equal(B.seasonCard(null, ordinal), null);
});

test('the small board: as many rows as there is room for above the first seat in its way', () => {
  const at = { x: 8, y: 73, width: 188, bottom: 900 };
  assert.equal(B.boardRows(at, []), B.BOARD.max);
  // a seat under it (its circle starts at y 260)
  assert.equal(B.boardRows(at, [{ x: 150, y: 260, w: 80, h: 80 }]), Math.floor((260 - 8 - 73 - 38) / 24));
  // the same seat one pixel further than the gap to the right: beside it
  assert.equal(B.boardRows(at, [{ x: 204, y: 90, w: 80, h: 80 }]), B.BOARD.max);
  assert.equal(B.boardRows(at, [{ x: 203, y: 90, w: 80, h: 80 }]), 0);
  // the top bar above it does not count; a box with no size neither
  assert.equal(B.boardRows(at, [{ x: 0, y: 10, w: 400, h: 50 }, { x: 10, y: 100, w: 0, h: 0 }]), B.BOARD.max);
  // the window's own bottom edge
  assert.equal(B.boardRows({ ...at, bottom: 260 }, []), Math.floor((260 - 8 - 73 - 38) / 24));
  // fewer than three rows is no board
  assert.equal(B.boardRows(at, [{ x: 20, y: 73 + 38 + 8 + 71, w: 50, h: 50 }]), 0);
});

test('the widest board with enough rows wins; else the one with the most rows; else none', () => {
  const at = { x: 8, y: 73, bottom: 900 };
  assert.deepEqual(B.boardFit(at, []), { width: 220, rows: 9 });
  // a seat's plate from x 206 on, high up: only the narrow boards pass beside it
  assert.deepEqual(B.boardFit(at, [{ x: 206, y: 150, w: 90, h: 60 }]), { width: 188, rows: 9 });
  // four rows at every width: the widest of them
  const low = [{ x: 0, y: 73 + 38 + 8 + 4 * 24, w: 400, h: 50 }];
  assert.deepEqual(B.boardFit(at, low), { width: 220, rows: 4 });
  // four players left need no more than four rows
  assert.deepEqual(B.boardFit(at, [{ x: 206, y: 73 + 38 + 8 + 4 * 24, w: 90, h: 60 }], 4), { width: 220, rows: 4 });
  assert.equal(B.boardFit(at, [{ x: 0, y: 80, w: 400, h: 50 }]), null);
});

test('the board only gets smaller while things move; once they stand still it takes clearly more room, never a little more', () => {
  const at = (rows, width, top = 73) => ({ left: 8, top, rows, width });
  assert.deepEqual(B.boardStep(null, at(4, 172)), at(4, 172));
  assert.equal(B.boardStep(at(9, 220), null, true), null, 'no room is no board');
  assert.deepEqual(B.boardStep(at(9, 220), at(6, 188)), at(6, 188));
  assert.deepEqual(B.boardStep(at(6, 188), at(9, 220)), at(6, 188));
  assert.deepEqual(B.boardStep(at(6, 188), at(9, 172)), at(6, 172));
  assert.deepEqual(B.boardStep(at(6, 188), at(9, 220, 109)), at(9, 220, 109), 'its corner moved: another place');
  // standing still
  assert.deepEqual(B.boardStep(at(3, 188), at(9, 220), true), at(9, 220));
  assert.deepEqual(B.boardStep(at(4, 220), at(8, 172), true), at(8, 172));
  assert.deepEqual(B.boardStep(at(8, 172), at(6, 220), true), at(6, 220));
  assert.deepEqual(B.boardStep(at(7, 204), at(8, 220), true), at(7, 204), 'one row or one width more is not worth a move');
  assert.deepEqual(B.boardStep(at(9, 220), at(8, 204), true), at(8, 204), 'less room is less room');
  // however often a seat's plate gets wider and narrower: the board settles
  let place = at(9, 220);
  const seen = [];
  for (let hand = 0; hand < 6; hand++) { place = B.boardStep(place, at(hand % 2 ? 9 : 8, 220), true); seen.push(place.rows); }
  assert.deepEqual(seen, [8, 8, 8, 8, 8, 8]);
  // the wiring
  const view = bare(src('components/standings/LiveStandings.jsx'));
  assert.match(view, /const next = boardStep\(was, measureBoard\(needRef\.current\), settled\);\s*settled = false;/);
  assert.match(view, /const again = \[150, 500, 1300\]\.map\(\(ms\) => setTimeout\(soon, ms\)\)\.concat\(setTimeout\(still, 2600\)\);/);
  assert.match(view, /const moved = \(\) => \{ soon\(\); clearTimeout\(after\); after = setTimeout\(still, 500\); \};/);
  for (const what of ["'resize'", "'orientationchange'", 'TABLE_GEOMETRY_EVENT']) {
    assert.ok(view.includes(`window.addEventListener(${what}, moved);`) && view.includes(`window.removeEventListener(${what}, moved);`), what);
  }
  assert.match(view, /if \(was && document\.querySelector\('\.hud \.session-tracker-panel'\)\) return;/, 'his opened session panel takes no room');
  assert.match(view, /\.concat\(\[\.\.\.document\.querySelectorAll\(SEATS_BESIDE\)\]\.map\(boxOf\)\.map\(withItsTags\), ovalBoxes\(\)\)/, 'the bubble, the WINNER tag and the dealer button have their room');
});

test('the screen: in the table\'s top row, for a player and for a watcher, and it never costs him his turn', () => {
  const hud = bare(src('components/game/GameHUD.jsx'));
  const top = hud.slice(hud.indexOf("className={`hud-top${cinematicEnabled ? ' app-top' : ''}`}"), hud.indexOf('hud-options-wrapper'));
  assert.match(top, /<StandingsKey view=\{standings\} onOpen=\{showStandings\} \/>/, 'inside the top row, not behind a seated / watching check');
  assert.match(hud, /useLiveStandings\(\{ gameState, clock: showTournamentClock \? tournamentClock : null, ownName: playerName \}\)/);
  assert.match(hud, /const gameState = useShownTableStore\(\(s\) => s\.gameState\);/, 'of the shown table');
  assert.match(hud, /<OverlayBoundary name="Standings" onClose=\{closeStandingsList\}>\s*\{standingsOpen && <StandingsSheet view=\{standings\} \/>\}/);
  assert.match(hud, /if \(!showReplay\) closeReplayRef\.current = standingsOpen \? closeStandingsList : null;/, 'Back closes the list');
  assert.match(hud, /const showStandings = \(\) => \{ setShowOptions\(false\); openStandingsList\(\); \};/);
  assert.match(hud, /\{standingsEventId && \([\s\S]{0,300}?onClick=\{showStandings\}/, 'a line in Options');
  assert.match(hud, /<StandingsBoard view=\{standings\} onOpen=\{showStandings\}/, 'the small board');
  const view = bare(src('components/standings/LiveStandings.jsx'));
  assert.match(view, /className="standings-btn" onClick=\{onOpen\}/, 'the button opens it');
  assert.match(view, /<Quiet><Key /);
  assert.match(view, /<Quiet><Board /);
  assert.match(view, /, document\.body\);\s*\}\s*$/, 'the list is drawn on <body>');
  const flags = bare(src('components/scene/appHudFlags.js'));
  assert.match(flags, /\['app-h-st', '\.standings-btn'\]/);
  assert.match(flags, /\['app-h-stm', '\.standings-mini'\]/);
  const hook = bare(src('components/standings/useLiveStandings.js'));
  assert.match(hook, /useEffect\(\(\) => \(eventId \? watchStandings\(eventId\) : undefined\), \[eventId\]\)/, 'it is asked for while such a table is shown');
  assert.match(hook, /String\(answer\.tournamentId\) === String\(eventId\)/, 'and only this event\'s answer is shown');
  assert.match(hook, /open: !!eventId && openNow/);
});

test('the open list: his turn closes it, and no key and no second tap reaches the table through it', () => {
  const view = bare(src('components/standings/LiveStandings.jsx'));
  const list = view.slice(view.indexOf('export function StandingsSheet('));
  // His turn (utils/lastHands turnStep is tested in lastHands.test.mjs).
  assert.match(list, /const turn = useOwnTurn\(true\);/, 'false would read no table at all: the list would never close');
  assert.match(list, /const next = turnStep\(turnState\.current, \{ mine: myTurn, startedAt: turnStartedAt \}\);\s*turnState\.current = next;\s*if \(next\.action === 'close'\) closeRef\.current\(\);/);
  assert.match(list, /\}, \[myTurn, turnStartedAt\]\);/);
  assert.match(list, /\{myTurn && <TurnNotice /);
  assert.match(list, /useEffect\(\(\) => lastHandOpened\(\), \[\]\);/, 'Game Over waits for it');
  // Late taps and a double tap on Close / Back to the table: under them lie the buttons, the seats and the
  // felt, where a tap calls. In the commit that takes the list away, whatever closed it (lastHandScreen.test.mjs).
  assert.match(list, /const closedBy = useRef\('itself'\);\s*useLayoutEffect\(\(\) => \(\) => \{ if \(closedBy\.current !== 'escape'\) stopLateTaps\(LATE_TAP_MS, \{ keys: closedBy\.current === 'itself' \}\); \}, \[\]\);/);
  assert.match(list, /const close = \(\) => \{ closedBy\.current = 'tap'; onClose\(\); \};/);
  assert.match(list, /className="standings-sheet__close" onClick=\{close\}/);
  assert.match(list, /onBack=\{close\}/);
  assert.equal((view.match(/closedBy\.current = /g) || []).length, 2, 'his tap and Escape; everything else went by itself');
  assert.equal((view.match(/stopLateTaps\(/g) || []).length, 1, 'one guard, for every way out');
  assert.match(list, /<div className="standings-root" ref=\{screenRef\}>\s*<div className="standings-sheet" role="dialog" aria-modal="true" aria-label="Standings" data-tab=\{tab \|\| 'none'\}>/, 'a tap beside the list does nothing');
  // Keys: none reaches the table's hotkeys; Escape closes, Tab stays inside.
  assert.match(list, /const onKey = \(e\) => \{\s*e\.stopPropagation\(\);\s*if \(e\.key === 'Tab'\) \{ trapTabKey\(e, screenRef\.current, document\.activeElement\); return; \}\s*if \(e\.key === 'Escape'\) \{ e\.preventDefault\(\); closedBy\.current = 'escape'; closeRef\.current\(\); return; \}/);
  assert.match(list, /window\.addEventListener\('keydown', onKey, true\);\s*return \(\) => window\.removeEventListener\('keydown', onKey, true\);/);
  // Space is his Check / Call key: after a mouse click on the button the focus does not go back to it.
  assert.match(view, /try \{ return el && \(el\.matches\(':focus-visible'\) \|\| !window\.matchMedia\('\(pointer: fine\)'\)\.matches\) \? el : null; \} catch \{ return el; \}/);
  assert.match(list, /const \[opener\] = useState\(openerOf\);/);
  assert.match(view, /r\.rank === 1 && <Crown label="First in points" \/>/, 'first in points is not the chip leader');
});

test('the table\'s strip, the watcher\'s line and "You placed ..." say what the standings beside them say', () => {
  const hud = bare(src('components/game/GameHUD.jsx'));
  assert.match(hud, /const stripClock = useMemo\(\(\) => \(standingsCount && tournamentClock \? \{ \.\.\.tournamentClock, \.\.\.standingsCount \} : tournamentClock\)/);
  assert.match(hud, /<AppStatStrip\s[\s\S]{0,900}?clock=\{showTournamentClock \? stripClock : null\}/);
  assert.match(hud, /<TournamentClockStrip clock=\{stripClock\} \/>/);
  assert.match(hud, /const appTopExtras = cinematicEnabled \? \{[\s\S]{0,500}?clock: showTournamentClock \? stripClock : null,/, 'the line "14 left of 32" under the strip');
  assert.match(hud, /const eliminatedPosition = toldPosition && standingsBust \? \{ \.\.\.toldPosition, \.\.\.standingsBust \} : toldPosition;/);
  assert.equal((hud.match(/toldPosition/g) || []).length, 4, 'and the banner goes by nothing that was told once');
  const banner = hud.slice(hud.indexOf('{eliminatedPosition && ('), hud.indexOf('{tournamentSpectator && tournamentSpectator.tableIds'));
  assert.match(banner, /You placed \{ordinal\(eliminatedPosition\.position\)\}/);
  assert.match(banner, /out of \{eliminatedPosition\.totalPlayers\} players/);
  assert.match(hud, /\{spectatorLine && \(/);
});

test('League points: when the night is over the board is asked for again, past the browser\'s own copy', () => {
  // (the master sends max-age=60, stale-while-revalidate=720: without no-cache Chrome showed a board of 13 minutes ago)
  const board = bare(src('services/leagueBoard.js'));
  assert.match(board, /fetch\(`\$\{API_BASE\}\$\{path\}`, \{ signal: stop\.signal, cache: 'no-cache' \}\)/);
  assert.match(board, /if \(!fresh && kept && /);
  const view = bare(src('components/standings/LiveStandings.jsx'));
  assert.match(view, /useLeagueBoard\(leagueId, tab === 'season', !!\(model && model\.finished\)\)/);
  assert.match(view, /loadLeagueBoard\(leagueId, \{ fresh: nightOver \}\)/);
  assert.match(view, /if \(left > 0\) \{ left -= 1; timer = setTimeout\(load, POINTS_AGAIN_MS\); \}/, 'only so many times');
  assert.match(view, /model\.finished \? "Tonight's points can take a few minutes to show here\." : "Tonight's points are added after the last hand\."/);
});

test('the look: no red, no blur, no :has(), nothing under 12 px, 44 px controls, the board\'s measures are the module\'s', () => {
  const css = bare(src('components/standings/LiveStandings.css'));
  assert.doesNotMatch(css, /backdrop-filter|filter:\s*blur|:has\(|100dvh/);
  for (const [, hex] of css.matchAll(/#([0-9a-f]{6})\b/gi)) {
    const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16));
    assert.ok(!(r > 150 && g < 110 && b < 110), `#${hex} is red`);
  }
  for (const [, size] of css.matchAll(/font-size:\s*(\d+)px/g)) assert.ok(Number(size) >= 12, `font-size ${size}px`);
  for (const [, size] of css.matchAll(/font:[^;]*?\b(\d+)px\//g)) assert.ok(Number(size) >= 12, `font ${size}px`);
  const block = (sel) => css.slice(css.indexOf(`${sel} {`), css.indexOf('}', css.indexOf(`${sel} {`)));
  assert.match(block('.standings-btn'), /height: 44px/);
  assert.match(block('.standings-tab'), /min-height: 44px/);
  assert.match(css, /\.standings-sheet__close, \.standings-again \{[^}]*min-height: 44px/);
  // 28 + 2 = BOARD.head, 24 = BOARD.row, 7 + the edges inside BOARD.foot + the gap
  assert.match(block('.standings-mini__head'), /height: 28px;\s*margin-bottom: 2px/);
  assert.equal(B.BOARD.head, 30);
  assert.match(block('.standings-mini__row'), new RegExp(`height: ${B.BOARD.row}px`));
  assert.match(block('.standings-mini__gap'), new RegExp(`height: ${B.BOARD.row}px`));
  const z = Number(/\.standings-sheet \{[^}]*?z-index: (\d+)/.exec(css)[1]);
  assert.ok(z < Number(/zIndex: (\d+)/.exec(src('components/game/TableReconnectBanner.jsx'))[1]), 'under "Reconnecting"');
});
