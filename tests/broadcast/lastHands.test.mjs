// 2026-12-27 - the Last Hand screen (owner: "the last hand feature needs to
// back atleast 5 hands and needs improved majorly"). The pure rules behind it
// (src/utils/lastHands.js) and the wiring that must not come loose: which
// hands are his, which one is open, what the result says, each street in plain
// lines, his turn, and no table hotkey behind the screen.
// node:test, no dependency; loads the REAL modules + static guards. Made-up names.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const SRC = new URL('../../src/', import.meta.url);
const L = await import(new URL('utils/lastHands.js', SRC).href);
const H = await import(new URL('utils/handLog.js', SRC).href);
const P = await import(new URL('utils/replayPayload.js', SRC).href);
const read = (rel) => fs.readFileSync(new URL(rel, SRC), 'utf8');
const bare = (src) => src.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|[^:'"`\\])\/\/[^\n]*/g, '$1');

const ME = 'Casey R.';
const c = (t) => ({ rank: { T: 10, J: 11, Q: 12, K: 13, A: 14 }[t[0]] || Number(t[0]), suit: 'hdcs'.indexOf(t[1]) });
const cards = (s) => s.split(' ').map(c);

/** Casey R. (seat 0) wins 1,150 with a set; Morgan T. mucks; Riley K. folded before the flop. Blinds 50 / 100. */
const won = (over = {}) => ({
  tableId: 't-1', handNumber: 12, variant: 'texas-holdem', yourSeat: 0, viewerSeat: 0, viewerHoleCards: cards('9s 9d'),
  communityCards: cards('9h 5c 2d Kd 4s'),
  players: [
    { seatIndex: 0, name: ME, startChips: 5000, endChips: 6150, folded: false, holeCards: cards('9s 9d'), handName: 'Three of a Kind' },
    { seatIndex: 1, name: 'Riley K.', startChips: 4000, endChips: 3950, folded: true },
    { seatIndex: 2, name: 'Morgan T.', startChips: 7000, endChips: 5900, folded: false, mucked: true, handName: 'Two Pair' },
  ],
  actionLog: [
    { seatIndex: 1, playerName: 'Riley K.', action: 'posted SB 50' },
    { seatIndex: 2, playerName: 'Morgan T.', action: 'posted BB 100' },
    { seatIndex: 0, playerName: ME, action: 'raised to 300', street: 'PreFlop' },
    { seatIndex: 1, playerName: 'Riley K.', action: 'folded', street: 'PreFlop' },
    { seatIndex: 2, playerName: 'Morgan T.', action: 'called 200', street: 'PreFlop' },
    { seatIndex: 2, playerName: 'Morgan T.', action: 'checked', street: 'Flop' },
    { seatIndex: 0, playerName: ME, action: 'bet 300', street: 'Flop' },
    { seatIndex: 2, playerName: 'Morgan T.', action: 'called 300', street: 'Flop' },
    { seatIndex: 2, playerName: 'Morgan T.', action: 'checked', street: 'Turn' },
    { seatIndex: 0, playerName: ME, action: 'checked', street: 'Turn' },
    { seatIndex: 2, playerName: 'Morgan T.', action: 'checked', street: 'River' },
    { seatIndex: 0, playerName: ME, action: 'bet 500', street: 'River' },
    { seatIndex: 2, playerName: 'Morgan T.', action: 'called 500', street: 'River' },
  ],
  pots: [{ amount: 2250, winners: [0] }],
  winners: [{ seatIndex: 0, name: ME, chipsWon: 2250, handName: 'Three of a Kind' }],
  ...over,
});
/** Seat 0 folded before the flop; seat 2 won without a showdown. */
const folded = (over = {}) => ({
  tableId: 't-1', handNumber: 13, variant: 'texas-holdem', yourSeat: 0, viewerSeat: 0, viewerHoleCards: cards('7d 2c'), communityCards: [],
  players: [
    { seatIndex: 0, name: ME, startChips: 6150, endChips: 6100, folded: true },
    { seatIndex: 1, name: 'Riley K.', startChips: 3950, endChips: 3850, folded: true },
    { seatIndex: 2, name: 'Morgan T.', startChips: 5900, endChips: 6050, folded: false },
  ],
  actionLog: [
    { seatIndex: 0, action: 'posted SB 50' }, { seatIndex: 1, action: 'posted BB 100' },
    { seatIndex: 2, action: 'raised to 300', street: 'PreFlop' },
    { seatIndex: 0, action: 'folded', street: 'PreFlop' }, { seatIndex: 1, action: 'folded', street: 'PreFlop' },
    { seatIndex: 2, action: 'uncalled bet (200) returned' },
  ],
  pots: [{ amount: 250, winners: [2] }],
  winners: [{ seatIndex: 2, name: 'Morgan T.', chipsWon: 250, handName: 'Won by fold' }],
  ...over,
});
/** Riley K. is all-in for the main pot and wins it with a flush; Morgan T. takes the side pot; Casey R. loses with a pair. */
const sidePots = (over = {}) => ({
  tableId: 't-1', handNumber: 14, variant: 'texas-holdem', yourSeat: 0, viewerSeat: 0, viewerHoleCards: cards('As 8c'),
  communityCards: cards('7d Ad Ts 4s Jd'),
  players: [
    { seatIndex: 0, name: ME, startChips: 6000, endChips: 4000, folded: false, holeCards: cards('As 8c'), handName: 'One Pair' },
    { seatIndex: 1, name: 'Riley K.', startChips: 1000, endChips: 3000, folded: false, holeCards: cards('Kd Qd'), handName: 'Flush' },
    { seatIndex: 2, name: 'Morgan T.', startChips: 6000, endChips: 6000, folded: false, holeCards: cards('Ah Jc'), handName: 'Two Pair' },
  ],
  actionLog: [
    { seatIndex: 1, action: 'posted SB 50' }, { seatIndex: 2, action: 'posted BB 100' },
    { seatIndex: 0, action: 'called 100', street: 'PreFlop' }, { seatIndex: 1, action: 'went all-in for 1000', street: 'PreFlop' },
    { seatIndex: 2, action: 'called 900', street: 'PreFlop' }, { seatIndex: 0, action: 'called 900', street: 'PreFlop' },
    ...['Flop', 'Turn'].flatMap((street) => [{ seatIndex: 2, action: 'checked', street }, { seatIndex: 0, action: 'checked', street }]),
    { seatIndex: 2, action: 'bet 1000', street: 'River' }, { seatIndex: 0, action: 'called 1000', street: 'River' },
  ],
  pots: [{ amount: 3000, winners: [1] }, { amount: 2000, winners: [2] }],
  winners: [{ seatIndex: 1, name: 'Riley K.', chipsWon: 3000, handName: 'Flush' }, { seatIndex: 2, name: 'Morgan T.', chipsWon: 2000, handName: 'Two Pair' }],
  ...over,
});
/** A hand he was not in (after a bust: no seat, no cards of his). */
const watched = (n, over = {}) => {
  const r = won({ handNumber: n, yourSeat: -1, viewerSeat: undefined, viewerHoleCards: undefined, ...over });
  return { ...r, players: r.players.map((p) => (p.seatIndex === 0 ? { ...p, name: 'Jamie V.' } : p)), winners: [{ ...r.winners[0], name: 'Jamie V.' }] };
};
const entryOf = (rec) => L.buildLastHands({ tableRecords: [rec], logRecords: [], myName: ME })[0];
const nums = (recs) => recs.map((r) => r.handNumber);

// ── Which hands ────────────────────────────────────────────────────────────

test('list: the table list and the lobby log are one list, each hand once, oldest first', () => {
  const log = [won({ handNumber: 1 }), won({ handNumber: 2 }), won({ handNumber: 3 })];
  const table = [won({ handNumber: 3 }), won({ handNumber: 4 }), won({ handNumber: 5 })];
  assert.deepEqual(nums(L.mergeHandLists(log, table)), [1, 2, 3, 4, 5]);
  assert.deepEqual(nums(L.mergeHandLists([], table)), [3, 4, 5]);
  assert.deepEqual(nums(L.mergeHandLists(log, [])), [1, 2, 3], 'Back to Lobby cleared the table list: the log still has them');
  // a hand only the table's list has goes beside its neighbour, not to the end
  assert.deepEqual(nums(L.mergeHandLists([log[0], log[2]], [won({ handNumber: 1 }), won({ handNumber: 2 }), won({ handNumber: 3 })])), [1, 2, 3]);
});

test('list: the same hand number at two tables is two hands (a table move)', () => {
  const recs = [won({ tableId: 'a', handNumber: 7 }), won({ tableId: 'b', handNumber: 7 }), won({ tableId: 'b', handNumber: 8 })];
  const all = L.buildLastHands({ logRecords: recs, tableRecords: recs.slice(1), myName: ME });
  assert.deepEqual(all.map((e) => e.key), ['a:7', 'b:7', 'b:8']);
  assert.deepEqual(all.map((e) => L.positionOf(e)), ['Hand 1 of 3', 'Hand 2 of 3', 'Hand 3 of 3']);
});

test('list: a copy that lacks a field gets it from the other copy', () => {
  const [m] = L.mergeHandLists([won({ endedAt: 1766000000000, tableName: 'Table 2' })], [won()]);
  assert.equal(m.endedAt, 1766000000000);
  assert.equal(m.tableName, 'Table 2');
});

test('list: at least 20 hands back, numbered; junk records are left out', () => {
  const recs = Array.from({ length: 24 }, (_, i) => won({ handNumber: i + 1 }));
  const all = L.buildLastHands({ logRecords: [null, 7, { players: [] }, ...recs], tableRecords: recs.slice(-20), myName: ME });
  assert.equal(all.length, 24);
  assert.equal(L.positionOf(all[23]), 'Hand 24 of 24');
  assert.equal(L.titleOf(all[23]), 'Last hand');
  assert.equal(L.titleOf(all[22]), '1 hand ago');
  assert.equal(L.titleOf(all[19]), '4 hands ago');
  assert.ok(L.LAST_HANDS_MAX >= 20);
});

test('list: hands he only watched never push his own out, are not numbered, and his own newest opens first', () => {
  const own = Array.from({ length: 6 }, (_, i) => won({ handNumber: i + 1 }));
  const seen = Array.from({ length: 60 }, (_, i) => watched(100 + i));
  const all = L.buildLastHands({ logRecords: [...own, ...seen], tableRecords: seen.slice(-20), myName: ME });
  assert.equal(all.filter((e) => e.own).length, 6);
  assert.equal(all.filter((e) => !e.own).length, L.WATCHED_HANDS_MAX);
  assert.equal(L.handToOpen(all).rec.handNumber, 6);
  const last = all[all.length - 1];
  assert.equal(L.titleOf(last), 'Hand you watched');
  assert.equal(L.positionOf(last), '');
  assert.deepEqual(L.stripAmount(last), { text: 'Watched', tone: 'watched' });
  // nobody's own hands at all (a plain spectator): the newest watched one
  assert.equal(L.handToOpen(L.buildLastHands({ tableRecords: seen, myName: ME })).rec.handNumber, 159);
  assert.equal(L.handToOpen([]), null);
});

test('list: watched hands of another table are not his business', () => {
  const all = L.buildLastHands({ logRecords: [watched(5, { tableId: 'old' }), won()], tableRecords: [], myName: ME });
  assert.deepEqual(all.map((e) => e.rec.handNumber), [12]);
});

test('list: a hand he sat out is not his hand', () => {
  const sat = won({ viewerHoleCards: undefined });
  sat.players[0] = { seatIndex: 0, name: ME, startChips: 5000, endChips: 5000, folded: true };
  sat.actionLog = sat.actionLog.filter((a) => a.seatIndex !== 0);
  assert.equal(L.dealtInResult(sat, ME), null);
});

test('log trimming: watched hands make room before his own', () => {
  const recs = [won({ handNumber: 1 }), watched(2), won({ handNumber: 3 }), watched(4), won({ handNumber: 5 })];
  assert.deepEqual(nums(L.trimKeepingOwn(recs, 4, ME)), [1, 3, 4, 5]);
  assert.deepEqual(nums(L.trimKeepingOwn(recs, 3, ME)), [1, 3, 5]);
  assert.deepEqual(nums(L.trimKeepingOwn(recs, 2, ME)), [3, 5]);
  assert.equal(L.trimKeepingOwn(recs, 9, ME).length, 5);
});

// ── Which one is open ──────────────────────────────────────────────────────

test('pinned: a new hand never changes the open one; it appears as a newer neighbour', () => {
  const before = L.buildLastHands({ tableRecords: [won({ handNumber: 1 }), won({ handNumber: 2 })], myName: ME });
  const open = before[1];
  const after = L.buildLastHands({ tableRecords: [won({ handNumber: 1 }), won({ handNumber: 2 }), won({ handNumber: 3 })], myName: ME });
  const v = L.openView(after, open);
  assert.equal(v.entry.key, 't-1:2');
  assert.equal(L.positionOf(v.entry), 'Hand 2 of 3');
  assert.equal(v.older.key, 't-1:1');
  assert.equal(v.newer.key, 't-1:3');
  assert.equal(L.openView(after, after[0]).older, null);
  assert.equal(L.openView(after, after[2]).newer, null);
});

test('pinned: the open hand stays even when it drops off the far end of the list', () => {
  const open = entryOf(won({ handNumber: 1 }));
  const v = L.openView(L.buildLastHands({ tableRecords: [won({ handNumber: 8 }), won({ handNumber: 9 })], myName: ME }), open);
  assert.equal(v.entry, open);
  assert.equal(v.newer.key, 't-1:8');
  assert.equal(L.openView([], open).entry, open);
});

test('a shared link: one hand, nobody is "You"', () => {
  const e = L.soloEntry(won(), ME, { shared: true });
  assert.equal(L.titleOf(e), 'Hand 12');
  assert.equal(L.positionOf(e), '');
  assert.equal(L.resultLine(e).headline, 'Casey R. won 1,150');
  assert.ok(!L.playersOf(e).rows.some((r) => r.me));
});

// ── The result ─────────────────────────────────────────────────────────────

test('he won: the number is what his stack won, the pot and his own chips are said', () => {
  const e = entryOf(won());
  assert.deepEqual(L.resultLine(e), { tone: 'win', headline: 'You won 1,150', detail: 'The pot was 2,250. You put in 1,100' });
  assert.deepEqual(L.stripAmount(e), { text: '+1,150', tone: 'win' });
});

test('he folded: what it cost him and who took it', () => {
  const e = entryOf(folded());
  assert.deepEqual(L.resultLine(e), { tone: 'fold', headline: 'You folded', detail: 'It cost you 50. Morgan T. took the pot of 250' });
  assert.equal(L.stripAmount(e).tone, 'fold');
  const free = folded();
  free.players[0].endChips = free.players[0].startChips;
  assert.match(L.resultLine(entryOf(free)).detail, /^It cost you nothing/);
  assert.deepEqual(L.stripAmount(entryOf(free)), { text: 'Fold', tone: 'fold' });
});

test('he lost a showdown with side pots', () => {
  const e = entryOf(sidePots());
  assert.deepEqual(L.resultLine(e), { tone: 'loss', headline: 'You lost 2,000', detail: 'Riley K. won with a Flush' });
  assert.deepEqual(L.sidePotsOf(e.rec, 0).map((p) => [p.label, p.amount, p.winners.map((w) => w.name).join()]), [['Main pot', 3000, 'Riley K.'], ['Side pot', 2000, 'Morgan T.']]);
  assert.deepEqual(L.playersOf(e).rows.map((r) => [r.name, r.note, r.net]), [['Riley K.', 'Flush', 2000], ['Morgan T.', 'Two Pair', 0], [ME, 'One Pair', -2000]]);
  assert.deepEqual(L.sidePotsOf(won()), [], 'one pot: no pot list');
});

test('he lost everything', () => {
  const r = sidePots();
  r.players[0].startChips = 2000; r.players[0].endChips = 0;
  assert.match(L.resultLine(entryOf(r)).detail, /That was all your chips$/);
});

test('a split pot, insurance, and a record without stacks', () => {
  const split = won({ pots: [{ amount: 2250, winners: [0, 2] }], winners: [{ seatIndex: 0, chipsWon: 1125, handName: 'Straight' }, { seatIndex: 2, chipsWon: 1125, handName: 'Straight' }] });
  split.players[0].endChips = 5025;
  assert.deepEqual(L.resultLine(entryOf(split)), { tone: 'win', headline: 'You won 25', detail: 'You split a pot of 2,250. You put in 1,100' });
  assert.equal(L.winningCards(split).size, 0, 'nobody alone has the winning five');
  const ins = sidePots();
  ins.players[0].insuranceDelta = 500;
  assert.equal(L.resultLine(entryOf(ins)).headline, 'You lost 1,500');
  assert.match(L.resultLine(entryOf(ins)).detail, /Insurance paid you 500/);
  const old = won();
  old.players.forEach((p) => { delete p.startChips; delete p.endChips; });
  assert.equal(L.resultLine(entryOf(old)).headline, 'You won 2,250');
});

test('players: winner, then he, shown hands, mucked; who only folded is one quiet list', () => {
  const e = entryOf(won());
  const { rows, folded: out } = L.playersOf(e);
  assert.deepEqual(rows.map((r) => r.name), [ME, 'Morgan T.']);
  assert.deepEqual(out.map((r) => r.name), ['Riley K.']);
  const mine = L.playersOf(entryOf(folded())).rows.find((r) => r.me);
  assert.equal(mine.note, 'Folded before the flop');
  assert.deepEqual(mine.cards, cards('7d 2c'), 'his own folded cards, seen by him');
  assert.equal(mine.onlyHeSees, true);
  assert.equal(L.playersOf(entryOf(folded())).rows[0].note, 'Everyone else folded');
});

test('rule 18: a hand name only next to shown cards; a mucked hand reads Mucked', () => {
  const morgan = L.playersOf(entryOf(won())).rows.find((r) => r.name === 'Morgan T.');
  assert.equal(morgan.note, 'Mucked');
  assert.equal(morgan.handName, '');
  assert.equal(morgan.cards, null);
  assert.ok(!JSON.stringify(L.endingLines(entryOf(won()))).includes('Two Pair'));
  // a winner whose cards nobody saw: no name either, wherever it comes from
  const dark = won({ winners: [{ seatIndex: 2, chipsWon: 2250, handName: 'Two Pair' }], pots: [{ amount: 2250, winners: [2] }] });
  assert.equal(L.winnersOf(dark)[0].handName, '');
  assert.doesNotMatch(L.resultLine(entryOf(dark)).detail, /Two Pair/);
});

test('the dealer button only when the record has it; blinds from the hand itself', () => {
  assert.deepEqual(L.seatTags(won()), { 1: ['Small blind'], 2: ['Big blind'] });
  assert.deepEqual(L.seatTags(won({ buttonSeat: 0 }))[0], ['Dealer']);
  assert.equal(L.stakesText(won()), 'Blinds 50 / 100');
  assert.equal(L.stakesText(won({ smallBlind: 200, bigBlind: 400, ante: 50 })), 'Blinds 200 / 400, ante 50');
});

test('the winning five: the server\'s when sent, else from shown cards; an old record looks right', () => {
  const ids = [...L.winningCards(won())].sort();
  assert.deepEqual(ids, ['13-1', '5-2', '9-0', '9-1', '9-3'].sort());
  const sent = won();
  sent.winners[0].bestFive = cards('9s 9d 9h Kd 5c');
  assert.deepEqual([...L.winningCards(sent)].sort(), ids);
  assert.equal(L.isBest(L.winningCards(sent), c('Kd')), true);
  assert.equal(L.isBest(L.winningCards(sent), c('4s')), false);
  const hidden = won();
  delete hidden.players[0].holeCards;
  hidden.winners[0].bestFive = cards('9s 9d 9h Kd 5c');
  assert.equal(L.winningCards(hidden).size, 0, 'never from cards nobody saw');
});

test('where and when: optional fields, plain text', () => {
  assert.deepEqual(L.whereAndWhen(won()), ['Hand number 12']);
  const t = new Date(2026, 11, 27, 21, 42).getTime();
  const rec = won({ endedAt: t, tableName: 'Online League - Table 2', tournamentName: 'Online League' });
  assert.deepEqual(L.whereAndWhen(rec, t + 60000), ['Online League - Table 2', '9:42 PM', 'Hand number 12']);
  assert.deepEqual(L.whereAndWhen(rec, t + 86400000), ['Online League - Table 2', 'Dec 27, 9:42 PM', 'Hand number 12']);
});

// ── What happened ──────────────────────────────────────────────────────────

test('streets: each street with its new cards, the pot when it began, and plain lines', () => {
  const s = L.streetsOf(entryOf(won()));
  assert.deepEqual(s.map((x) => [x.title, x.cards.length, x.pot]), [['Preflop', 0, 150], ['Flop', 3, 650], ['Turn', 1, 1250], ['River', 1, 1250]]);
  assert.deepEqual(s[0].lines.map((l) => `${l.who}: ${l.text}`), ['Riley K.: Small blind 50', 'Morgan T.: Big blind 100', 'You: Raise to 300', 'Riley K.: Fold', 'Morgan T.: Call 200']);
  assert.deepEqual(s[2].lines.map((l) => l.who), ['Morgan T.', 'You'], 'his own check is never folded into a shared line');
  assert.deepEqual(s[3].cards, cards('4s'));
});

test('streets: players who fold one after the other share a line; a run-out says so', () => {
  const r = folded();
  r.players.push({ seatIndex: 3, name: 'Drew L.', startChips: 900, endChips: 900, folded: true });
  r.actionLog.splice(5, 0, { seatIndex: 3, action: 'folded', street: 'PreFlop' });
  const lines = L.streetsOf(entryOf(r))[0].lines.map((l) => `${l.who}: ${l.text}`);
  assert.ok(lines.includes('Riley K. and Drew L.: Fold'), lines.join(' | '));
  assert.ok(lines.includes('You: Fold'));
  assert.ok(lines.includes('Morgan T.: Got 200 back'));
  const r2 = sidePots();
  r2.actionLog = r2.actionLog.slice(0, 6); // everyone in before the flop
  const run = L.streetsOf(entryOf(r2));
  assert.deepEqual(run.map((x) => [x.key, x.cards.length, x.quiet]), [['PreFlop', 0, ''], ['Flop', 3, 'No more betting'], ['Turn', 1, 'No more betting'], ['River', 1, 'No more betting']]);
  assert.ok(run[0].lines.some((l) => l.text === 'All-in for 1,000'));
});

test('streets: the ending says who took what', () => {
  assert.deepEqual(L.endingLines(entryOf(won())), [{ seat: 0, who: 'You', me: true, text: 'took 2,250 with Three of a Kind' }]);
  assert.deepEqual(L.endingLines(entryOf(sidePots())).map((l) => `${l.who} ${l.text}`), ['Riley K. took 3,000 with a Flush', 'Morgan T. took 2,000 with Two Pair']);
});

test('action words (utils/handLog plainActionText)', () => {
  const words = { folded: 'Fold', checked: 'Check', 'called 400': 'Call 400', 'bet 500': 'Bet 500', 'raised to 1200': 'Raise to 1,200', 'went all-in for 900': 'All-in for 900', 'uncalled bet (300) returned': 'Got 300 back', 'posted SB 50': 'Small blind 50', 'posted BB 100': 'Big blind 100', 'posted dead blind 100': 'Missed blind 100', 'posted ante 25': 'Ante 25' };
  for (const [raw, say] of Object.entries(words)) assert.equal(H.plainActionText(raw), say);
  assert.equal(H.plainActionText('called 400', true), 'Call 400, all-in');
  assert.equal(H.plainActionText('something new 7'), 'Something new 7', 'never dropped');
  assert.equal(H.plainActionText(undefined), '');
});

// ── His turn, keys, swipes ─────────────────────────────────────────────────

const live = (over = {}) => ({ phase: 'Flop', yourSeat: 0, yourCards: cards('As Kd'), activeSeatIndex: 0, turnStartedAt: 1000, turnTimeout: 20000, seats: [{ seatIndex: 0 }, { seatIndex: 1 }], ...over });

test('his turn: only a live turn of his own at the table', () => {
  assert.deepEqual(L.ownTurnOf(live()), { mine: true, startedAt: 1000, timeoutMs: 20000 });
  for (const over of [{ activeSeatIndex: 1 }, { phase: 'HandComplete' }, { phase: 'Showdown' }, { yourSeat: -1 }, { yourCards: [] }, { isSpectator: true }, { seats: [{ seatIndex: 0, folded: true }] }]) {
    assert.equal(L.ownTurnOf(live(over)).mine, false, JSON.stringify(over));
  }
  assert.equal(L.ownTurnOf(null).mine, false);
  assert.equal(L.turnSecondsLeft(L.ownTurnOf(live()), 6001), 15);
  assert.equal(L.turnSecondsLeft(L.ownTurnOf(live()), 99999), 0);
  assert.equal(L.turnSecondsLeft(L.ownTurnOf(live({ turnStartedAt: 0 })), 5000), null);
});

test('opened between hands: his turn closes it', () => {
  let s = L.turnStart({ mine: false });
  s = L.turnStep(s, { mine: false });
  assert.equal(s.action, 'none');
  assert.equal(L.turnStep(s, { mine: true, startedAt: 5000 }).action, 'close');
});

test('opened during his turn: it stays and warns; his next turn closes it', () => {
  let s = L.turnStart({ mine: true, startedAt: 5000 });
  s = L.turnStep(s, { mine: true, startedAt: 5000 });
  assert.equal(s.action, 'warn');
  s = L.turnStep(s, { mine: true, startedAt: 5000 });
  assert.equal(s.action, 'warn', 'a table update in the same turn');
  assert.equal(L.turnStep(s, { mine: true, startedAt: 9000 }).action, 'close', 'a new turn with nothing seen between');
  s = L.turnStep(s, { mine: false });
  assert.equal(L.turnStep(s, { mine: true, startedAt: 30000 }).action, 'close');
});

test('a report being written is not thrown away: it warns, and closes when he is done', () => {
  let s = L.turnStep(L.turnStart({ mine: false }), { mine: true, startedAt: 5000 }, true);
  assert.equal(s.action, 'warn');
  s = L.turnStep(s, { mine: true, startedAt: 5000 }, false);
  assert.equal(s.action, 'close');
});

test('keys: arrows move, Escape closes, every fold / call / raise key does nothing', () => {
  assert.equal(L.keyAction({ key: 'ArrowLeft' }), 'older');
  assert.equal(L.keyAction({ key: 'ArrowRight' }), 'newer');
  assert.equal(L.keyAction({ key: 'ArrowLeft' }, { replaying: true }), 'back');
  assert.equal(L.keyAction({ key: 'Escape' }), 'escape');
  assert.equal(L.keyAction({ key: 'Tab' }), 'tab');
  assert.equal(L.keyAction({ key: 'c', ctrlKey: true }), 'pass');
  for (const key of ['f', 'c', 'r', 'a', 'F', '1', 'ArrowUp', 'ArrowDown']) assert.equal(L.keyAction({ key }), 'hold', key);
});

test('swipe: to the right is the older hand, to the left the newer one, a scroll is neither', () => {
  assert.equal(L.swipeOf(90, 10), 'older');
  assert.equal(L.swipeOf(-90, -20), 'newer');
  assert.equal(L.swipeOf(30, 0), null);
  assert.equal(L.swipeOf(70, 60), null);
  assert.equal(L.swipeOf(5, 200), null);
  // every part that scrolls leaves the sideways finger to the screen (held sideways the two columns scroll themselves)
  const css = bare(read('components/replay/LastHands.css'));
  assert.match(css, /\.lasth-body \{[^}]*touch-action: pan-y;/);
  assert.match(css, /\.lasth-result, \.lasth-story \{ touch-action: pan-y; \}/);
});

// ── Cards shown afterwards, shared links ───────────────────────────────────

test('a hand shown after the pot was over joins its record, without a hand name', () => {
  let map = L.noteShown({}, { tableId: 't-1', handNumber: 12, seatIndex: 2, cards: cards('Kc 5h') });
  const [e] = L.buildLastHands({ tableRecords: [won()], myName: ME, shownCards: map });
  const r = L.playersOf(e).rows.find((x) => x.name === 'Morgan T.');
  assert.deepEqual(r.cards, cards('Kc 5h'));
  assert.equal(r.showedAfter, true);
  assert.equal(r.handName, '');
  assert.equal(L.noteShown(map, { tableId: 't-1', handNumber: 12, seatIndex: 2, cards: [] }), map);
  for (let i = 0; i < 60; i++) map = L.noteShown(map, { tableId: 't-1', handNumber: 100 + i, seatIndex: 1, cards: cards('2c 3c') });
  assert.equal(Object.keys(map).length, 40);
  assert.ok(map['t-1:159']);
});

test('Share Hand: the link opens the same hand and never carries his folded cards or account ids', () => {
  const decode = (p) => P.sanitizeReplayHistory(JSON.parse(decodeURIComponent(atob(p))));
  const rec = won({ smallBlind: 50, bigBlind: 100, buttonSeat: 0, endedAt: 1766000000000 });
  const back = decode(P.replayShareParam(rec));
  const e = L.soloEntry(back, '', { shared: true });
  assert.equal(L.resultLine(e).headline, 'Casey R. won 1,150');
  assert.deepEqual(L.streetsOf(e).map((s) => s.pot), [150, 650, 1250, 1250]);
  assert.equal(back.buttonSeat, 0);
  const mine = folded();
  mine.players = mine.players.map((p) => ({ ...p, publicId: `p${String(p.seatIndex).repeat(15)}`, userId: 77 }));
  const text = decodeURIComponent(atob(P.replayShareParam(mine)));
  assert.doesNotMatch(text, /viewerHoleCards|publicId|userId/);
  assert.equal(P.sanitizeReplayHistory({ ...won(), buttonSeat: 44, endedAt: 'x', ante: -5 }).buttonSeat, undefined);
  assert.throws(() => P.replayShareParam({}));
});

test('bestFive in a link: only for a winner who showed', () => {
  const r = won();
  r.winners[0].bestFive = cards('9s 9d 9h Kd 5c');
  assert.equal(P.sanitizeReplayHistory(r).winners[0].bestFive.length, 5);
  delete r.players[0].holeCards;
  assert.equal(P.sanitizeReplayHistory(r).winners[0].bestFive, undefined);
});

test('a record of today (none of the new fields) reads without a gap, whatever is missing', () => {
  for (const rec of [won(), folded(), sidePots(), won({ actionLog: undefined }), won({ pots: undefined }), won({ winners: undefined }), won({ communityCards: undefined }), won({ variant: undefined })]) {
    const e = entryOf(rec);
    const said = JSON.stringify([L.resultLine(e), L.playersOf(e), L.streetsOf(e), L.endingLines(e), L.sidePotsOf(rec), L.stakesText(rec), L.whereAndWhen(rec), L.stripAmount(e)]);
    assert.doesNotMatch(said, /undefined|NaN|\[object/, said.slice(0, 300));
  }
});

test('screen words are plain ASCII', () => {
  for (const rec of [won(), folded(), sidePots()]) {
    const e = entryOf(rec);
    assert.match(JSON.stringify([L.resultLine(e), L.playersOf(e), L.streetsOf(e), L.endingLines(e)]), /^[\x20-\x7e]*$/);
  }
});

// ── Wiring ─────────────────────────────────────────────────────────────────

test('GameHUD: the button on the table, the menu row, the rail and the spectator button all open the same hand', () => {
  const src = bare(read('components/game/GameHUD.jsx'));
  assert.match(src, /\{lastHandToOpen && <LastHandButton onOpen=\{openLastHand\} \/>\}/);
  assert.match(src, /options-last-hand" onClick=\{\(\) => \{ openLastHand\(\); setShowOptions\(false\); \}\}/);
  assert.match(src, /className="rail-btn" onClick=\{openLastHand\}/);
  assert.match(src, /className="spectator-last-hand-btn"\s*\n?\s*onClick=\{openLastHand\}/);
  assert.match(src, /setReplayRecord\(lastHandToOpen\.rec\)/, 'pinned to that record, never "the latest"');
  assert.match(src, /<HandReplayViewer history=\{replayRecord\}/);
});

test('GameHUD: no hotkey while the screen is open', () => {
  const src = bare(read('components/game/GameHUD.jsx'));
  const at = src.indexOf('const handleKeyDown = useCallback((e) => {');
  assert.ok(at > 0);
  assert.match(src.slice(at, at + 260).replace(/\s+/g, ' '), /useCallback\(\(e\) => \{ if \(showReplay\) return;/);
  assert.match(src, /\}, \[showReplay, isMyTurn, handleAction,/);
  const view = bare(read('components/replay/HandReplayViewer.jsx'));
  assert.match(view, /window\.addEventListener\('keydown', onKey, true\)/, 'caught before the table');
  assert.match(view, /e\.stopPropagation\(\)/);
  assert.doesNotMatch(view + bare(read('components/replay/HandReplaySteps.jsx')) + bare(read('components/replay/LastHandParts.jsx')), /emitPlayerAction|socket\.emit/);
});

test('the phone button: touch screens only, 44 px, and the skin makes the room', () => {
  const css = bare(read('components/replay/LastHandButton.css'));
  assert.match(css, /^\s*\.last-hand-btn \{ display: none; \}/);
  assert.match(css, /@media \(hover: none\) \{\s*\.last-hand-btn \{[^}]*width: 44px;\s*height: 44px;/);
  assert.match(read('components/scene/appHudFlags.js'), /\['app-h-lh', '\.last-hand-btn'\]/);
  assert.match(css, /html\.app-h-lh/);
});

test('the look: no blur, no red or orange, no hand-strength help in the new screen', async () => {
  const { isRedHue } = await import(new URL('utils/noRedHue.js', SRC).href);
  const files = ['LastHands.css', 'LastHandButton.css', 'LastHandParts.jsx', 'LastHandButton.jsx', 'PlayCard.jsx', 'HandReplaySteps.jsx', 'HandReplayViewer.jsx'];
  for (const f of files) {
    const src = bare(read(`components/replay/${f}`));
    assert.doesNotMatch(src, /backdrop-filter|filter:\s*blur/, f);
    for (const m of src.matchAll(/#([0-9a-fA-F]{6})\b/g)) {
      const [r, g, b] = [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16) / 255);
      const max = Math.max(r, g, b); const d = max - Math.min(r, g, b);
      if (d < 0.15) continue;
      const h = 60 * (max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4);
      assert.equal(isRedHue(h), false, `${f} ${m[0]}`);
      assert.ok(h >= 38, `${f} ${m[0]} is orange`);
    }
  }
  assert.doesNotMatch(bare(read('components/replay/LastHandParts.jsx')), /strength|equity/i);
  assert.match(bare(read('components/replay/HandReplaySteps.jsx')), /if \(hideStrength\) \{\s*return \(\s*<span className="replay-player-equity replay-player-equity--plain">/);
});

test('his hands stay: the log trims watched hands first, and a shown hand is kept with its record', () => {
  const store = bare(read('store/progressStore.js'));
  assert.match(store, /trimKeepingOwn\(\[\.\.\.log, rec\], HAND_LOG_MAX, myName\)/);
  assert.match(read('App.jsx'), /socket\.on\('muckedHandRevealed', onShownHand\)/);
  assert.match(read('App.jsx'), /socket\.off\('muckedHandRevealed', onShownHand\)/);
  assert.match(read('../canonical-features.txt'), /^last-hands-v2$/m);
  assert.match(read('components/replay/HandReplayViewer.jsx'), /data-feature="last-hands-v2"/);
});
