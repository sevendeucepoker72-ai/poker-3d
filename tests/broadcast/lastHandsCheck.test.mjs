// 2026-12-27 - the Last Hand screen, the check round: what the first version got
// wrong when somebody tried to break it. Whose hand a stored row is, damaged old
// records, the order after a reconnect, the next player in the same browser,
// a turn at another table, the all-in board, Share Hand from the Options menu,
// the phone's Back button.
// node:test, no dependency; the REAL modules (progressStore with a stand-in for
// the table store) + static guards. Made-up names.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';

const SRC = new URL('../../src/', import.meta.url);
const STORE_URL = new URL('store/progressStore.js', SRC).href;
const fakeTable = `data:text/javascript,${encodeURIComponent(`
  let s = { handHistories: [], shownCards: {}, gameState: null };
  export const useTableStore = { getState: () => s, setState: (p) => { s = { ...s, ...p }; }, subscribe: () => () => {} };`)}`;
registerHooks({
  resolve(specifier, context, next) {
    if (context.parentURL === STORE_URL && specifier === './tableStore') return { url: fakeTable, shortCircuit: true };
    if (/^\.\.?\//.test(specifier) && !/\.\w+$/.test(specifier) && String(context.parentURL).startsWith(SRC.href)) return next(`${specifier}.js`, context);
    return next(specifier, context);
  },
});
const memory = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; };
globalThis.sessionStorage ??= memory();
globalThis.localStorage ??= memory();

const L = await import(new URL('utils/lastHands.js', SRC).href);
const H = await import(new URL('utils/handLog.js', SRC).href);
const { useProgressStore } = await import(STORE_URL);
const { useTableStore } = await import(fakeTable);
const read = (rel) => fs.readFileSync(new URL(rel, SRC), 'utf8');
const bare = (src) => src.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|[^:'"`\\])\/\/[^\n]*/g, '$1');

const ME = 'Casey R.';
const c = (t) => ({ rank: { T: 10, J: 11, Q: 12, K: 13, A: 14 }[t[0]] || Number(t[0]), suit: 'hdcs'.indexOf(t[1]) });
const cards = (s) => s.split(' ').map(c);
/** Seat 0 beats seat 1 for 400; `over` changes the record. */
const hand = (n, over = {}) => ({
  tableId: 't-1', handNumber: n, variant: 'holdem', yourSeat: 0, viewerSeat: 0,
  communityCards: cards('9h 5c 2d Kd 4s'),
  players: [
    { seatIndex: 0, name: ME, startChips: 1000, endChips: 1400, folded: false, holeCards: cards('9s 9d'), handName: 'Three of a Kind' },
    { seatIndex: 1, name: 'Riley K.', startChips: 1000, endChips: 600, folded: false, holeCards: cards('Ks Qd'), handName: 'One Pair' },
  ],
  actionLog: [{ seatIndex: 0, action: 'raised to 400', street: 'PreFlop' }, { seatIndex: 1, action: 'called 400', street: 'PreFlop' }],
  pots: [{ amount: 800, winners: [0] }],
  winners: [{ seatIndex: 0, name: ME, chipsWon: 800, handName: 'Three of a Kind' }],
  ...over,
});
const entries = (recs, more = {}) => L.buildLastHands({ tableRecords: recs, logRecords: [], myName: ME, ...more });

// ── Whose hand it is ───────────────────────────────────────────────────────

test('a stored hand he only watched is never his, whoever has his old chair', () => {
  // after his bust the row is still stored for his session, under his dead seat; Drew L. sits there now
  const row = (over) => {
    const r = hand(40, { handId: 't-1-40-0-1766800000000', ...over });
    delete r.yourSeat; delete r.viewerSeat;
    r.players[0].name = 'Drew L.'; r.winners[0].name = 'Drew L.';
    return r;
  };
  assert.equal(H.ownSeatOfRecord(row(), ME), -1);
  const [e] = entries([row()]);
  assert.equal(e.own, false);
  assert.equal(L.resultLine(e).headline, 'Drew L. won 400', 'not "You won"');
  // a row from before the server named the table and his seat: its hand id is all there is
  const old = row(); delete old.tableId;
  assert.equal(H.ownSeatOfRecord(old, ME), 0);
  // the server's own word needs no stamp of this app
  const mine = hand(41); delete mine.yourSeat;
  assert.equal(H.ownSeatOfRecord(mine, 'somebody else'), 0);
});

test('the next player in the same browser never opens the last one\'s hands', () => {
  const store = useProgressStore.getState();
  store.noteAccount('user-1');
  useProgressStore.getState().noteHandRecord(hand(1), ME);
  useTableStore.setState({ handHistories: [hand(1)], shownCards: { 't-1:1': { 1: cards('Ks Qd') } } });
  useProgressStore.getState().noteAccount('user-1');
  assert.equal(useTableStore.getState().handHistories.length, 1, 'the same player keeps his list');
  useProgressStore.getState().noteAccount('user-2');
  assert.deepEqual(useTableStore.getState().handHistories, []);
  assert.deepEqual(useTableStore.getState().shownCards, {});
  assert.deepEqual(useProgressStore.getState().handLog, []);
});

// ── The order after a reconnect ────────────────────────────────────────────

test('hydrate: a hand the server\'s list no longer has stays in its place, it does not become the last hand', () => {
  useProgressStore.setState({ handLog: [] });
  const stored = [hand(5), hand(6), hand(7)].map((h, i) => ({ ...h, timestamp: 1766800000000 + i * 60000 }));
  const old = { ...hand(2), timestamp: 1766790000000 };
  const justNow = hand(8);
  useProgressStore.setState({ handLog: [old, hand(6), hand(7), justNow] });
  useProgressStore.getState().hydrateHandLog(stored.slice().reverse()); // newest first, as the server sends them
  assert.deepEqual(useProgressStore.getState().handLog.map((h) => h.handNumber), [2, 5, 6, 7, 8]);
  const open = L.handToOpen(L.buildLastHands({ logRecords: useProgressStore.getState().handLog, tableRecords: [], myName: ME }));
  assert.equal(open.rec.handNumber, 8);
});

test('hydrate: the stored copy is kept and gets the live copy\'s stamps', () => {
  const live = { ...hand(6), tableKind: 'tournament', tournamentId: 'tour-9' };
  const row = { ...hand(6), handId: 'x', timestamp: 1766800000000 }; delete row.yourSeat;
  useProgressStore.setState({ handLog: [live] });
  useProgressStore.getState().hydrateHandLog([row]);
  const [kept, ...rest] = useProgressStore.getState().handLog;
  assert.equal(rest.length, 0);
  assert.deepEqual([kept.handId, kept.tableKind, kept.tournamentId, kept.yourSeat], ['x', 'tournament', 'tour-9', 0]);
});

// ── Damaged and odd records ────────────────────────────────────────────────

test('one damaged old hand never takes the screen down: null cards, missing rows', () => {
  const bad = hand(3);
  bad.players = [null, { ...bad.players[0], holeCards: [null, null] }, 7, { ...bad.players[1], holeCards: [c('Ks'), { rank: 99, suit: 1 }] }, { name: 'no seat' }];
  bad.communityCards = [null, ...cards('9h 5c 2d'), {}];
  bad.viewerHoleCards = [null];
  bad.actionLog = [null, { seatIndex: 0 }, 'x', ...bad.actionLog];
  bad.winners = [null, ...bad.winners]; bad.pots = [null, ...bad.pots];
  const list = entries([bad, hand(4)]);
  assert.equal(list.length, 2);
  for (const e of [list[0], L.soloEntry(bad, ME)]) {
    const { rows } = L.playersOf(e);
    assert.deepEqual(rows.map((r) => r.cards), [null, null], 'a hand with a card missing is a hand not shown');
    assert.ok(rows.every((r) => !r.handName));
    assert.equal(e.rec.communityCards.length, 3);
    for (const f of [L.resultLine, L.streetsOf, L.endingLines, L.stripAmount, L.stripWords]) assert.doesNotThrow(() => f(e));
  }
  const good = hand(9);
  assert.equal(L.cleanRecord(good), good, 'a sound record is not copied');
  for (const junk of [null, undefined, {}, { players: null }, { players: [null] }]) assert.equal(L.usable(L.cleanRecord(junk)), false);
});

test('an empty row in a stored hand is dropped where hands come in (it took the table screen down)', async () => {
  const T = await import(new URL('utils/tablePayload.js', SRC).href);
  const bad = hand(3); bad.players = [null, ...bad.players, undefined]; bad.winners = [null, ...bad.winners];
  const clean = T.sanitizeHandHistory(bad);
  assert.equal(clean.players.length, 2); assert.equal(clean.winners.length, 1);
  const good = hand(4);
  assert.equal(T.sanitizeHandHistory(good), good);
  const app = bare(read('App.jsx'));
  assert.match(app, /hh\.map\(sanitizeHandHistory\)/, 'the hands stored on the server');
  assert.match(app, /const history = sanitizeHandHistory\(raw\);/, 'a hand that just ended');
});

test('a stored hand with nothing in it: the screen says so instead of drawing nothing', () => {
  const view = bare(read('components/replay/HandReplayViewer.jsx'));
  assert.match(view, /if \(!entry \|\| !usable\(entry\.rec\)\) \{\s*return createPortal\(/);
  assert.doesNotMatch(view, /return null/);
});

test('a player who folded and added chips did not win them', () => {
  const r = hand(10);
  r.players.push({ seatIndex: 4, name: 'Morgan T.', startChips: 500, endChips: 1500, folded: true, actions: ['folded'] });
  r.actionLog.push({ seatIndex: 4, action: 'folded', street: 'PreFlop' });
  const { folded } = L.playersOf(entries([r])[0]);
  assert.equal(folded[0].net, 0);
});

test('a record without a log: what each player did, no street and no "No more betting" made up', () => {
  const r = hand(11, { actionLog: undefined });
  r.players[0].actions = ['posted SB 50', 'raised to 400', 'went all-in for 600'];
  r.players[1].actions = ['posted BB 100', 'called 300', 'folded'];
  const e = entries([r])[0];
  const s = L.streetsOf(e);
  assert.equal(s.length, 1);
  assert.deepEqual(s[0].lines.map((l) => `${l.who}: ${l.text}`), ['You: Small blind 50, Raise to 400, All-in for 600', 'Riley K.: Big blind 100, Call 300, Fold']);
  assert.equal(s[0].quiet, '');
  assert.deepEqual(L.seatTags(r), { 0: ['Small blind'], 1: ['Big blind'] });
  delete r.players[0].actions; delete r.players[1].actions;
  assert.deepEqual(L.streetsOf(entries([r])[0]), [], 'nothing saved, nothing said');
});

test('Stud starts at third street, a draw game at its first bets; blinds that take the last chip say so', () => {
  const stud = hand(12, { variant: 'seven-stud', communityCards: [], actionLog: [
    { seatIndex: 1, action: 'posted bring-in 10' }, { seatIndex: 0, action: 'raised to 400', street: 'ThirdStreet' }, { seatIndex: 1, action: 'called 390', street: 'ThirdStreet' },
  ] });
  const st = L.streetsOf(entries([stud])[0]);
  assert.deepEqual(st.map((s) => s.title), ['Third street']);
  assert.equal(st[0].lines.length, 3);
  assert.equal(st[0].lines[0].text, 'Bring-in 10');
  assert.deepEqual(L.seatTags({ ...stud, buttonSeat: 1 }), {}, 'Stud has no dealer button');
  assert.equal(L.isBoardGame(stud), false);
  assert.equal(L.isBoardGame(hand(1)), true);
  const draw = hand(13, { variant: 'five-card-draw', communityCards: [] });
  assert.equal(L.streetsOf(entries([draw])[0])[0].title, 'First bets');
  const short = hand(14);
  short.players[1] = { ...short.players[1], startChips: 60, endChips: 0 };
  short.players[0].endChips = 1060; short.pots[0].amount = 120; short.winners[0].chipsWon = 120;
  short.actionLog = [{ seatIndex: 1, action: 'posted BB 60' }, { seatIndex: 0, action: 'called 60', street: 'PreFlop' }];
  assert.equal(L.streetsOf(entries([short])[0])[0].lines[0].text, 'Big blind 60, all-in');
});

test('the server\'s "Unknown" is no hand name', () => {
  const r = hand(15);
  r.winners[0].handName = 'Unknown'; r.players[0].handName = 'Unknown';
  const e = entries([r])[0];
  assert.doesNotMatch(JSON.stringify([L.resultLine(e), L.playersOf(e), L.endingLines(e)]), /Unknown/);
});

test('two winners with the same name are two lines (their seats tell them apart)', () => {
  const r = hand(16);
  r.players[1].name = ME;
  r.pots = [{ amount: 800, winners: [0, 1] }];
  r.winners = [{ seatIndex: 0, name: ME, chipsWon: 400 }, { seatIndex: 1, name: ME, chipsWon: 400 }];
  assert.deepEqual(L.endingLines(entries([r])[0]).map((l) => l.seat).sort(), [0, 1]);
  assert.match(read('components/replay/LastHandParts.jsx'), /key=\{l\.seat\}/);
});

// ── The board of an all-in hand is turned over first ───────────────────────

test('an all-in hand of a tournament joins the list when its board is out, not before', () => {
  const now = 1766800000000;
  const run = (from, over = {}) => hand(20, { runoutFrom: from, tournamentId: 'tour-9', receivedAt: now, ...over });
  assert.deepEqual([0, 3, 4].map((f) => L.revealWait(run(f), now)), [4200, 3000, 1800], '1.2 s a street and 0.6 s before the winner');
  assert.equal(L.revealWait(run(3), now + 3000), 0);
  assert.equal(L.revealWait(run(null), now), 0, 'no run-out');
  assert.equal(L.revealWait(run(0, { tournamentId: null }), now), 0, 'a cash table shows it at once');
  assert.equal(L.revealWait(run(0, { receivedAt: undefined }), now), 0, 'a stored hand');
  assert.equal(L.revealWait(run(0), now - 3600000), 0, 'a clock that was set back never hides a hand for an hour');
  const list = (t) => entries([hand(19), run(3)], { now: t }).map((e) => e.rec.handNumber);
  assert.deepEqual(list(now + 100), [19]);
  assert.deepEqual(list(now + 3000), [19, 20]);
  assert.equal(L.handToOpen(entries([hand(19), run(3)], { now: now + 100 })).n, 1);
  assert.equal(entries([run(3), hand(21)], { now: now + 100 }).length, 2, 'the table has gone on to a later hand');
  assert.match(bare(read('components/replay/useLastHands.js')), /now: clock\(\)/);
});

// ── His turn at another table ──────────────────────────────────────────────

test('his turn at another table counts too; the table on screen comes first', () => {
  const gs = (id, over = {}) => ({ tableId: id, phase: 'Flop', yourSeat: 2, yourCards: cards('As Kd'), activeSeatIndex: 2, turnStartedAt: 5000, turnTimeout: 20000, seats: [{ seatIndex: 2 }], ...over });
  const here = gs('a', { activeSeatIndex: 1 });
  const tables = new Map([['a', { gameState: here }], ['b', { gameState: gs('b') }], ['c', { gameState: gs('c', { turnStartedAt: 3000 }) }]]);
  assert.deepEqual(L.turnToShow(here, tables), { mine: true, startedAt: 3000, timeoutMs: 20000, elsewhere: true }, 'the one that runs out first');
  assert.equal(L.turnToShow(gs('a'), tables).elsewhere, undefined);
  assert.equal(L.turnToShow(here, new Map([['a', { gameState: gs('a') }]])).mine, false, 'the cached copy of the table on screen is not another table');
  assert.equal(L.turnToShow(here, null).mine, false);
  assert.equal(L.turnToShow(here, new Map([['b', null], ['c', {}], ['d', { gameState: gs('d', { isSpectator: true }) }]])).mine, false);
  assert.match(bare(read('components/replay/useLastHands.js')), /mine: mine && !\(elsewhere && !\(seconds > 0\)\)/, 'a table he no longer hears from never holds the screen');
});

test('the screen is drawn on <body>, over the table tabs and the app banner', () => {
  const view = bare(read('components/replay/HandReplayViewer.jsx'));
  assert.equal([...view.matchAll(/return createPortal\(\s*<div className="lasth-root"/g)].length, 3, 'the result, the replay and the empty hand');
  const z = Number(/\.lasth \{[^}]*?z-index: (\d+)/.exec(bare(read('components/replay/LastHands.css')))[1]);
  assert.ok(z > Number(/zIndex: (\d+)/.exec(read('components/PlayerAppPushBanner.jsx'))[1]), 'over the app banner');
  assert.ok(z < Number(/zIndex: (\d+)/.exec(read('components/game/TableReconnectBanner.jsx'))[1]), 'under "Reconnecting"');
});

test('the replay: a hand name only for cards that were shown, no board for Stud, one order of the players', () => {
  const steps = bare(read('components/replay/HandReplaySteps.jsx'));
  assert.match(steps, /const winners = useMemo\(\(\) => winnersOf\(history\), \[history\]\)/);
  assert.doesNotMatch(steps, /winnerHandText|step\.winners\.map/);
  assert.match(steps, /\{boardGame && <div className="replay-community-cards">/);
  // an old record named the winner's hand although everyone folded
  const r = hand(17); r.players[0] = { ...r.players[0], holeCards: null, handName: 'Two Pair' }; r.players[1] = { ...r.players[1], holeCards: null, folded: true };
  r.winners[0].handName = 'Two Pair';
  assert.equal(L.winnersOf(r)[0].handName, '');
  assert.equal(L.streetTitle('ThirdStreet'), 'Third street');
});

test("a '~' in a table's name does not break the link", async () => {
  const { replayShareParam, parseSharedReplayParam } = await import(new URL('utils/replayPayload.js', SRC).href);
  for (const pad of ['', 'x', 'xx']) {
    const link = `https://example.test/?replay=${replayShareParam({ ...hand(19), tableName: `${pad}~~~ Pub ~~~` })}`;
    const back = parseSharedReplayParam(new URL(link).searchParams.get('replay'));
    assert.ok(back, pad);
    assert.equal(back.handNumber, 19);
  }
});

test('a hand name with a hyphen in it never breaks there on a phone', () => {
  for (const f of ['HandReplaySteps.jsx', 'LastHandParts.jsx']) assert.match(bare(read(`components/replay/${f}`)), /<HandWords text=\{/, f);
  assert.match(bare(read('components/replay/PlayCard.jsx')), /w\.includes\('-'\) \? <span className="lasth-nobreak">/);
  assert.match(bare(read('components/replay/LastHands.css')), /\.lasth-nobreak \{ white-space: nowrap; \}/);
});

test('the result line breaks between its sentences', () => {
  const p = L.resultParts(entries([hand(18)])[0]);
  assert.deepEqual(p.parts, ['The pot was 800', 'You put in 400']);
  assert.equal(L.resultLine(entries([hand(18)])[0]).detail, 'The pot was 800. You put in 400');
});

// ── Links, Back, screen reader, iPhone text ────────────────────────────────

test('Share Hand in the Options menu: the same cleaned link, never his folded cards or an account id', async () => {
  const src = bare(read('components/ui/ShareReplay.jsx'));
  assert.match(src, /export function encodeReplay\(history\) \{\s*try \{ return replayShareParam\(history\); \}/);
  const P = await import(new URL('utils/replayPayload.js', SRC).href);
  const r = hand(30, { viewerHoleCards: cards('7d 2c'), accountId: 'acc-1' });
  r.players[0] = { ...r.players[0], holeCards: undefined, handName: undefined, folded: true, publicId: 'pub-1' };
  const link = decodeURIComponent(atob(P.replayShareParam(r)));
  assert.doesNotMatch(link, /viewer|publicId|pub-1|acc-1/);
});

test('Back closes the Last Hand screen, not the table or the app', () => {
  const hud = bare(read('components/game/GameHUD.jsx'));
  assert.match(hud, /setTableBackHandler\(\(\) => \{\s*if \(!closeReplayRef\.current\) return backToLobbyRef\.current\(\);\s*closeReplayRef\.current\(\);\s*return 'stayed';/);
  assert.match(bare(read('components/ui/Lobby.jsx')), /useBackButtonClose\(!!replayHand, \(\) => setReplayHand\(null\)\)/);
});

test('a screen reader hears "Your turn" once and each hand\'s result, not a number every second', () => {
  const view = bare(read('components/replay/HandReplayViewer.jsx'));
  assert.match(view, /<span role="alert">\{elsewhere \? 'Your turn at another table' : 'Your turn'\}<\/span>/);
  assert.match(view, /lasth-turn__secs" aria-hidden="true"/);
  assert.match(view, /className="lasth-sr" aria-live="polite"/);
  const lost = hand(31); lost.players[0].endChips = 600; lost.winners = [{ seatIndex: 1, name: 'Riley K.', chipsWon: 800 }]; lost.pots[0].winners = [1];
  assert.deepEqual(entries([hand(30), lost]).map(L.stripWords), ['Hand 1, won 400', 'Hand 2, lost 400']);
});

test('an iPhone held sideways does not blow up the small print', () => {
  assert.match(read('components/replay/LastHands.css'), /\.lasth-root \{[^}]*-webkit-text-size-adjust: 100%/);
});
