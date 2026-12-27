// 2026-12-06 (owner: "Late entry shouldn't close until atleast 1pm and after
// that when it reach 10 players") - the .online client half. poker-server adds
// to every qualifier list item / update that closes late entry early:
//   lateRegCloseNotBefore      ISO (the scheduled start + 2 hours) or null
//   lateRegCloseAtPlayersLeft  integer (the last seat place) or null
//   playersLeft                the live alive count while it runs, else null
// The client words the rule from them: the rules page, the card's late-entry
// window and players-left line, the late-closed note and the detail window.
// Without the fields (an older server, a league night) every line reads as
// before. node:test, no dependency; loads the REAL pure modules (+ static
// guards on the JSX and the canonical-features manifest).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const SRC_DIR = new URL('../../src/', import.meta.url);
const L = await import(new URL('utils/qualifierList.js', SRC_DIR).href);
const R = await import(new URL('content/qualifierRules.js', SRC_DIR).href);
const readSrc = (rel) => fs.readFileSync(new URL(rel, SRC_DIR), 'utf8');
const CANON = fs.readFileSync(new URL('../../canonical-features.txt', import.meta.url), 'utf8');
const ASCII = /^[\x20-\x7e]*$/;

// Sunday Dec 6, 2026: 11:00 AM MST start = 18:00Z; 1:00 PM MST = 20:00Z; 2:00 PM MST = 21:00Z.
const START = '2026-12-06T18:00:00.000Z';
const NOT_BEFORE = '2026-12-06T20:00:00.000Z';
const UNTIL = '2026-12-06T21:00:00.000Z';
const AT_1230 = Date.parse('2026-12-06T19:30:00.000Z');
const AT_1300 = Date.parse(NOT_BEFORE);
const AT_1330 = Date.parse('2026-12-06T20:30:00.000Z');
const SUNDAY_PACKAGE = { 1: 3, 2: 2, 3: 2, 4: 2, 5: 1, 6: 1, 7: 1, 8: 1, 9: 1, 10: 1 };

/** An older server's weekly item (2026-10-24 seat-bubble close, none of the new fields). */
const olderRaw = (over = {}) => ({
  qualifierId: 'w-1206', type: 'weekly', name: 'Weekly Qualifier - Dec 6', status: 'running',
  scheduledAt: START, signupOpensAt: '2026-12-06T15:00:00.000Z', signupClosesAt: UNTIL, lateRegUntil: UNTIL,
  players: 12, seatsForTop: 10, seatPackage: SUNDAY_PACKAGE, lateRegClosesAtBubble: true, seedsHeldUntilEnd: true,
  lateRegOpen: true, lateRegClosedAt: null, lateRegClosedReason: null, tournamentId: 't-1206', ...over,
});
/** The newer server's weekly item. */
const newerRaw = (over = {}) => olderRaw({
  lateRegCloseNotBefore: NOT_BEFORE, lateRegCloseAtPlayersLeft: 10, playersLeft: 11, ...over,
});
const leagueRaw = (over = {}) => ({
  qualifierId: 'ol-1205', type: 'online_league', kind: 'league', name: 'Online League - Sat, Dec 5', status: 'running',
  scheduledAt: '2026-12-06T01:00:00.000Z', lateRegUntil: '2026-12-06T02:00:00.000Z', requiresCredit: false, players: 9,
  lateRegClosesAtBubble: false, lateRegOpen: true, lateRegCloseNotBefore: null, lateRegCloseAtPlayersLeft: null, playersLeft: 8, ...over,
});
const norm = (raw) => L.normalizeQualifierItem(raw);
const lines = (q) => R.qualifierRulesFor(q).flatMap((s) => s.rules);
const section = (q, heading) => (R.qualifierRulesFor(q).find((s) => s.heading === heading) || { rules: [] }).rules;

// The new rules lines for the Sunday package (top 10, 1:00 PM / 2:00 PM MT), word for word.
const NEW_OPEN = 'Late entry and re-entry stay open until at least 1:00 PM MT. They close at 2:00 PM MT at the latest.';
// 2026-12-06 (late-entry switch round) - "the seat-winning places", never "every player left
// wins a seat" (the 10-seat yearly cap and the seat pass-down; poker-server b0aacab's wording).
const NEW_CLOSE = 'From 1:00 PM MT, they close as soon as the field is down to the seat-winning places (10 players). If the field is already down to 10 or fewer at 1:00 PM MT, they close then.';
const NEW_SMALL = 'If the field never has more than 10 players, late entry and re-entry stay open until 2:00 PM MT.';
const NEW_WAIT = 'If the start has to wait for players, level 1 and every break start later. The late entry times (1:00 PM MT and 2:00 PM MT) do not move.';
const NEW_HFH = 'From 1:00 PM MT, or once late entry has closed, when the seat bubble is reached and two or more tables are still playing, play goes hand-for-hand. Each table plays one hand, then waits until every other table has finished its hand. You see a message when it starts and when it ends.';
const NEW_HFH_END = 'If a late entry or re-entry brings the field back above the bubble, hand-for-hand ends until the bubble is reached again.';
// The lines an older server keeps (2026-10-24 seat-bubble close / the 2:00 PM-only server).
const OLD_BUBBLE_CLOSE = 'Late entry and re-entry close at 2:00 PM MT, or as soon as the seat bubble is reached, whichever comes first.';
const OLD_BUBBLE_AT = 'For this qualifier, the seat bubble is reached when 11 players are left.';
const OLD_TWO_PM = 'Late entry and re-entry close at 2:00 PM MT. They stay open until then, even if only a few players are left.';
const OLD_WAIT = 'If the start has to wait for players, level 1 and every break start later. Late entry still closes by 2:00 PM MT.';
const OLD_HFH_BUBBLE = 'Once late entry has closed, when the seat bubble is reached and two or more tables are still playing, play goes hand-for-hand. Each table plays one hand, then waits until every other table has finished its hand. You see a message when it starts and when it ends.';
const OLD_HFH_TWO_PM = 'After late entry closes at 2:00 PM MT, when the field is at the seat bubble and two or more tables are still playing, play goes hand-for-hand. Each table plays one hand, then waits until every other table has finished its hand. You see a message when it starts and when it ends.';
const OLD_NO_HFH = 'There is no hand-for-hand if fewer players than the bubble are left at 2:00 PM MT, or if two players bust in the same hand and the count skips past the bubble.';

// ── The list item and the update frame ──────────────────────────────────────

test('normalizeQualifierItem: the three new fields pass through; null when absent, null, or junk', () => {
  const q = norm(newerRaw());
  assert.equal(q.lateRegCloseNotBefore, Date.parse(NOT_BEFORE));
  assert.equal(q.lateRegCloseAtPlayersLeft, 10);
  assert.equal(q.playersLeft, 11);
  const old = norm(olderRaw());
  assert.equal(old.lateRegCloseNotBefore, null);
  assert.equal(old.lateRegCloseAtPlayersLeft, null);
  assert.equal(old.playersLeft, null);
  const junk = norm(newerRaw({ lateRegCloseNotBefore: 'soon', lateRegCloseAtPlayersLeft: -3, playersLeft: '11' }));
  assert.equal(junk.lateRegCloseNotBefore, null);
  assert.equal(junk.lateRegCloseAtPlayersLeft, null);
  assert.equal(junk.playersLeft, null);
  const lg = norm(leagueRaw());
  assert.equal(lg.lateRegCloseNotBefore, null);
  assert.equal(lg.lateRegCloseAtPlayersLeft, null);
  assert.equal(lg.playersLeft, 8);
  // The existing fields are kept as they are.
  assert.equal(q.lateRegClosesAtBubble, true);
  assert.equal(q.lateRegOpen, true);
  assert.equal(q.lateRegUntil, Date.parse(UNTIL));
});

test('qualifierUpdateExtras: merges the new fields ONLY when the frame carries them', () => {
  assert.deepEqual(L.qualifierUpdateExtras({ qualifierId: 'w', status: 'running', players: 12 }), {});
  assert.deepEqual(L.qualifierUpdateExtras({ playersLeft: 10 }), { playersLeft: 10 });
  assert.deepEqual(L.qualifierUpdateExtras({ playersLeft: null }), { playersLeft: null });
  assert.deepEqual(
    L.qualifierUpdateExtras({ lateRegOpen: false, lateRegClosedAt: NOT_BEFORE, lateRegClosedReason: 'seat_bubble', lateRegCloseNotBefore: NOT_BEFORE, lateRegCloseAtPlayersLeft: 10, playersLeft: 10 }),
    { lateRegOpen: false, lateRegClosedAt: AT_1300, lateRegClosedReason: 'seat_bubble', lateRegCloseNotBefore: AT_1300, lateRegCloseAtPlayersLeft: 10, playersLeft: 10 },
  );
  assert.deepEqual(L.qualifierUpdateExtras({ lateRegCloseNotBefore: null, lateRegCloseAtPlayersLeft: null }), { lateRegCloseNotBefore: null, lateRegCloseAtPlayersLeft: null });
});

test('qualifierLateCloseRule: from the new fields only; early false when not before 2:00 PM; allWin against the last seat place', () => {
  assert.equal(L.qualifierLateCloseRule(norm(olderRaw())), null);
  assert.equal(L.qualifierLateCloseRule(norm(leagueRaw())), null);
  assert.equal(L.qualifierLateCloseRule(null), null);
  // Both fields are needed (the contract sends both or neither).
  assert.equal(L.qualifierLateCloseRule(norm(newerRaw({ lateRegCloseNotBefore: null }))), null);
  assert.equal(L.qualifierLateCloseRule(norm(newerRaw({ lateRegCloseAtPlayersLeft: null }))), null);
  assert.deepEqual(L.qualifierLateCloseRule(norm(newerRaw())), { closeAt: 10, notBefore: AT_1300, until: Date.parse(UNTIL), early: true, allWin: true });
  // The raw server item reads the same.
  assert.deepEqual(L.qualifierLateCloseRule(newerRaw()), { closeAt: 10, notBefore: AT_1300, until: Date.parse(UNTIL), early: true, allWin: true });
  assert.equal(L.qualifierLateCloseRule(norm(newerRaw({ lateRegCloseNotBefore: UNTIL }))).early, false);
  assert.equal(L.qualifierLateCloseRule(norm(newerRaw({ lateRegCloseAtPlayersLeft: 11 }))).allWin, false);
  // No seat package: seatsForTop is the last seat place.
  assert.equal(L.qualifierLateCloseRule(norm(newerRaw({ seatPackage: null, seatsForTop: 3, lateRegCloseAtPlayersLeft: 3 }))).allWin, true);
});

// ── The card ────────────────────────────────────────────────────────────────

test('late-entry window: "open until at least 1:00 PM MT", then "until 2:00 PM MT or 10 players left"; older server unchanged', () => {
  const q = norm(newerRaw());
  assert.equal(L.qualifierLateWindowTail(q, AT_1230), ' open until at least 1:00 PM MT');
  assert.equal(L.qualifierLateWindowTail(q, AT_1300), ' until 2:00 PM MT or 10 players left');
  assert.equal(L.qualifierLateWindowTail(q, AT_1330), ' until 2:00 PM MT or 10 players left');
  // Still open with 10 or fewer left after 1:00 PM (a field that never had more): only the 2:00 PM time.
  assert.equal(L.qualifierLateWindowTail(norm(newerRaw({ playersLeft: 8 })), AT_1330), ' until 2:00 PM MT');
  assert.equal(L.qualifierLateWindowTail(norm(olderRaw()), AT_1230), null);
  assert.equal(L.qualifierLateWindowTail(norm(leagueRaw()), AT_1230), null);
  assert.equal(L.qualifierLateWindowTail(norm(newerRaw({ lateRegCloseNotBefore: UNTIL })), AT_1230), null);

  assert.deepEqual(L.qualifierHomeStatus(q, AT_1230), { state: 'late', text: 'Running · late entry open until at least 1:00 PM MT' });
  assert.deepEqual(L.qualifierHomeStatus(q, AT_1330), { state: 'late', text: 'Running · late entry until 2:00 PM MT or 10 players left' });
  assert.deepEqual(L.qualifierHomeStatus(norm(olderRaw()), AT_1230), { state: 'late', text: 'Running · late entry until 2:00 PM MT' });
  assert.deepEqual(L.qualifierHomeStatus(norm(newerRaw({ lateRegCloseNotBefore: UNTIL })), AT_1230), { state: 'late', text: 'Running · late entry until 2:00 PM MT' });
});

test('late-closed note (seat_bubble): "N players are left, all in the seat-winning places"; generic and older-server fallbacks', () => {
  const closed = { lateRegOpen: false, lateRegClosedAt: '2026-12-06T20:05:00.000Z', lateRegClosedReason: 'seat_bubble' };
  assert.equal(L.qualifierLateRegClosedText(norm(newerRaw({ ...closed, playersLeft: 10 }))),
    'Late entry and re-entry closed: 10 players are left, all in the seat-winning places.');
  assert.equal(L.qualifierLateRegClosedText(norm(newerRaw({ ...closed, playersLeft: 7 }))),
    'Late entry and re-entry closed: 7 players are left, all in the seat-winning places.');
  // No live count (or not a usable one): the generic sentence (poker-server b0aacab's words).
  for (const playersLeft of [null, undefined, 1, 0, 12]) {
    assert.equal(L.qualifierLateRegClosedText(norm(newerRaw({ ...closed, playersLeft }))),
      'Late entry and re-entry closed: the field is down to the seat-winning places.', String(playersLeft));
  }
  // An older server (no close count) keeps its sentence.
  assert.equal(L.qualifierLateRegClosedText(norm(olderRaw(closed))), 'Late entry and re-entry closed: the seat bubble was reached.');
  // A close count above the last seat place: never "the seat-winning places".
  assert.equal(L.qualifierLateRegClosedText(norm(newerRaw({ ...closed, lateRegCloseAtPlayersLeft: 11, playersLeft: 11 }))),
    'Late entry and re-entry closed: the seat bubble was reached.');
  // Not closed early: no note.
  assert.equal(L.qualifierLateRegClosedText(norm(newerRaw())), null);
  assert.equal(L.qualifierLateRegClosedText(norm(newerRaw({ lateRegOpen: false, lateRegClosedReason: 'time' }))), null);

  assert.deepEqual(L.qualifierHomeStatus(norm(newerRaw({ ...closed, playersLeft: 10 })), AT_1330),
    { state: 'running', text: 'Running · late entry closed · the field is down to the seat-winning places' });
  assert.deepEqual(L.qualifierHomeStatus(norm(olderRaw(closed)), AT_1330),
    { state: 'running', text: 'Running · late entry closed at the seat bubble' });
  assert.deepEqual(L.qualifierHomeStatus(norm(newerRaw({ lateRegOpen: false, lateRegClosedReason: 'time' })), Date.parse(UNTIL) + 60000),
    { state: 'running', text: 'Running · late entry closed' });
});

test('players line: "11 left of 12 players" while it runs with a live count; "N registered" otherwise', () => {
  assert.deepEqual(L.qualifierPlayersLine(norm(newerRaw()), AT_1230), { left: true, count: '11', text: ' left of 12 players' });
  // The league night too (its playersLeft), and a count above the registrations (stale): no "of".
  assert.deepEqual(L.qualifierPlayersLine(norm(leagueRaw()), AT_1230), { left: true, count: '8', text: ' left of 9 players' });
  assert.deepEqual(L.qualifierPlayersLine(norm(newerRaw({ players: 9 })), AT_1230), { left: true, count: '11', text: ' left' });
  // No live count (an older server), not running, or the early tables still holding the cards.
  assert.deepEqual(L.qualifierPlayersLine(norm(olderRaw()), AT_1230), { left: false, count: '12', text: ' registered' });
  assert.deepEqual(L.qualifierPlayersLine(norm(newerRaw({ status: 'registering', playersLeft: null, maxPlayers: 100 })), AT_1230), { left: false, count: '12/100', text: ' registered' });
  assert.deepEqual(L.qualifierPlayersLine(norm(newerRaw({ status: 'finished', playersLeft: 1 })), AT_1230), { left: false, count: '12', text: ' registered' });
  const held = norm(newerRaw({ tablesOpen: true, dealsAt: START, playersLeft: 12 }));
  assert.deepEqual(L.qualifierPlayersLine(held, Date.parse(START) - 60000), { left: false, count: '12', text: ' registered' });
  assert.deepEqual(L.qualifierPlayersLine(norm(newerRaw({ playersLeft: 0 })), AT_1230), { left: false, count: '12', text: ' registered' });
  assert.deepEqual(L.qualifierPlayersLine(null), { left: false, count: '0', text: ' registered' });
});

test('detail window sentence: the 1:00 PM floor, the seat-place close, the 2:00 PM latest and the never-above exception; null without the rule', () => {
  // Review fix (C1): the rules page's "never has more than N" exception is in the sentence too
  // (poker-server closes early only for a field that played above the count).
  assert.equal(L.qualifierLateCloseRuleText(norm(newerRaw())),
    'Late entry and re-entry stay open until at least 1:00 PM MT. From then, they close as soon as the field is down to the seat-winning places (10 players). They close at 2:00 PM MT at the latest. If the field never has more than 10 players, they stay open until then.');
  assert.equal(L.qualifierLateCloseRuleText(norm(olderRaw())), null);
  assert.equal(L.qualifierLateCloseRuleText(norm(leagueRaw())), null);
  assert.equal(L.qualifierLateCloseRuleText(norm(newerRaw({ lateRegCloseNotBefore: UNTIL }))), null);
  assert.equal(L.qualifierLateCloseRuleText(norm(newerRaw({ lateRegCloseAtPlayersLeft: 11 }))),
    'Late entry and re-entry stay open until at least 1:00 PM MT. From then, they close as soon as the field is down to 11 players. They close at 2:00 PM MT at the latest. If the field never has more than 11 players, they stay open until then.');
  // No 2:00 PM time known: neither the latest time nor the exception that names it.
  assert.equal(L.qualifierLateCloseRuleText(norm(newerRaw({ lateRegUntil: null }))),
    'Late entry and re-entry stay open until at least 1:00 PM MT. From then, they close as soon as the field is down to the seat-winning places (10 players).');
  // The detail window says the same as the rules page's exception line.
  assert.ok(lines(norm(newerRaw())).includes(NEW_SMALL));
  assert.ok(ASCII.test(L.qualifierLateCloseRuleText(norm(newerRaw()))));
});

// ── The rules page ──────────────────────────────────────────────────────────

test('rules (newer server): the Schedule close lines, the start-wait line, hand-for-hand from 1:00 PM; no seat-bubble close line', () => {
  for (const q of [norm(newerRaw()), newerRaw()]) {
    const sched = section(q, 'Schedule');
    const i = sched.indexOf(NEW_OPEN);
    assert.ok(i > 0, 'the open line is in Schedule');
    assert.deepEqual(sched.slice(i, i + 4), [NEW_OPEN, NEW_CLOSE, NEW_SMALL, NEW_WAIT]);
    for (const old of [OLD_BUBBLE_CLOSE, OLD_BUBBLE_AT, OLD_TWO_PM, OLD_WAIT]) assert.equal(sched.includes(old), false, old);
    const bubble = section(q, 'Bubble and ties');
    assert.ok(bubble.includes('For this qualifier, seats go to the top 10, so the bubble is at 11 players.'));
    assert.ok(bubble.includes(NEW_HFH));
    assert.ok(bubble.includes(NEW_HFH_END));
    assert.equal(bubble.indexOf(NEW_HFH_END), bubble.indexOf('Hand-for-hand ends when the bubble player busts or only one table is left. If a table stalls for too long, the game stops waiting and normal play resumes for the rest of the qualifier. The blind clock keeps running during hand-for-hand.') + 1);
    for (const old of [OLD_HFH_BUBBLE, OLD_HFH_TWO_PM, OLD_NO_HFH]) assert.equal(bubble.includes(old), false, old);
  }
  const all = lines(norm(newerRaw()));
  for (const l of all) assert.ok(ASCII.test(l), l);
  assert.equal(all.some((l) => /\{\w+\}/.test(l)), false, 'no unfilled placeholder');
});

test('rules (older servers): word for word as before', () => {
  // 2026-10-24 seat-bubble server.
  const bub = norm(olderRaw());
  const sched = section(bub, 'Schedule');
  assert.ok(sched.includes(OLD_BUBBLE_CLOSE));
  assert.ok(sched.includes(OLD_BUBBLE_AT));
  assert.ok(sched.includes(OLD_WAIT));
  assert.equal(sched.indexOf(OLD_BUBBLE_AT), sched.indexOf(OLD_BUBBLE_CLOSE) + 1);
  assert.equal(sched.indexOf(OLD_WAIT), sched.indexOf(OLD_BUBBLE_AT) + 1);
  const bubble = section(bub, 'Bubble and ties');
  assert.ok(bubble.includes(OLD_HFH_BUBBLE));
  assert.equal(bubble.includes(OLD_NO_HFH), false);
  for (const n of [NEW_OPEN, NEW_CLOSE, NEW_SMALL, NEW_WAIT, NEW_HFH, NEW_HFH_END]) assert.equal(lines(bub).includes(n), false, n);
  // The 2:00 PM-only server (no flags at all) and no qualifier.
  for (const q of [norm(olderRaw({ lateRegClosesAtBubble: false })), null]) {
    const s = section(q, 'Schedule');
    assert.ok(s.includes(OLD_TWO_PM));
    assert.ok(s.includes(OLD_WAIT));
    assert.equal(s.includes(OLD_BUBBLE_AT), false);
    const b = section(q, 'Bubble and ties');
    assert.ok(b.includes(OLD_HFH_TWO_PM));
    assert.ok(b.includes(OLD_NO_HFH));
    for (const n of [NEW_OPEN, NEW_CLOSE, NEW_HFH, NEW_HFH_END]) assert.equal(lines(q).includes(n), false, n);
  }
});

test('rules (newer server, not-before at or after 2:00 PM): the 2:00 PM clock only, never the seat-bubble close', () => {
  const q = norm(newerRaw({ lateRegCloseNotBefore: UNTIL }));
  const sched = section(q, 'Schedule');
  assert.ok(sched.includes(OLD_TWO_PM));
  assert.ok(sched.includes(OLD_WAIT));
  for (const n of [OLD_BUBBLE_CLOSE, OLD_BUBBLE_AT, NEW_OPEN, NEW_CLOSE, NEW_SMALL, NEW_WAIT]) assert.equal(sched.includes(n), false, n);
  const bubble = section(q, 'Bubble and ties');
  assert.ok(bubble.includes(OLD_HFH_TWO_PM));
  assert.equal(bubble.includes(NEW_HFH), false);
  assert.equal(bubble.includes(NEW_HFH_END), false);
});

test('rules (newer server, the two keys sent as null: no early close for this event): the 2:00 PM clock only', () => {
  // poker-server sends null for an event with no early close (e.g. a 1-seat package) and keeps
  // lateRegClosesAtBubble true on every qualifier: the old seat-bubble lines must not show.
  for (const q of [norm(newerRaw({ lateRegCloseNotBefore: null, lateRegCloseAtPlayersLeft: null })),
    newerRaw({ lateRegCloseNotBefore: null, lateRegCloseAtPlayersLeft: null })]) {
    if (q.lateRegCloseRuleSent !== undefined) assert.equal(q.lateRegCloseRuleSent, true);
    const sched = section(q, 'Schedule');
    assert.ok(sched.includes(OLD_TWO_PM));
    assert.ok(sched.includes(OLD_WAIT));
    for (const n of [OLD_BUBBLE_CLOSE, OLD_BUBBLE_AT, NEW_OPEN, NEW_CLOSE]) assert.equal(sched.includes(n), false, n);
    const bubble = section(q, 'Bubble and ties');
    assert.ok(bubble.includes(OLD_HFH_TWO_PM));
    assert.equal(bubble.includes(OLD_HFH_BUBBLE), false);
  }
  assert.equal(norm(olderRaw()).lateRegCloseRuleSent, false);
  // The card: no early close, so the 2:00 PM words.
  const q = norm(newerRaw({ lateRegCloseNotBefore: null, lateRegCloseAtPlayersLeft: null }));
  assert.equal(L.qualifierLateWindowTail(q, AT_1230), null);
  assert.deepEqual(L.qualifierHomeStatus(q, AT_1230), { state: 'late', text: 'Running · late entry until 2:00 PM MT' });
  assert.equal(L.qualifierLateCloseRuleText(q), null);
});

test('rules: the close count follows the item (a 3-seat week), and a count above the last seat place promises no seat', () => {
  const three = section(norm(newerRaw({ seatPackage: null, seatsForTop: 3, lateRegCloseAtPlayersLeft: 3 })), 'Schedule');
  assert.ok(three.includes(NEW_CLOSE.replaceAll('10', '3')));
  const over = section(norm(newerRaw({ lateRegCloseAtPlayersLeft: 11 })), 'Schedule');
  assert.ok(over.includes('From 1:00 PM MT, they close as soon as the field is down to 11 players. If the field is already down to 11 or fewer at 1:00 PM MT, they close then.'));
  assert.equal(over.some((l) => /wins a seat|seat-winning/.test(l)), false);
});

test('rules: the league page is unchanged by the new fields (it has its own rules)', () => {
  const a = R.rulesPageFor(norm(leagueRaw()));
  const b = R.rulesPageFor(norm(leagueRaw({ lateRegCloseNotBefore: NOT_BEFORE, lateRegCloseAtPlayersLeft: 10 })));
  assert.deepEqual(a, b);
  assert.equal(a.sections.flatMap((s) => s.rules).some((l) => /1:00 PM|down to/.test(l)), false);
});

test('resolveRule: an `otherwise` may be a rule object; text stays a plain string; depth is bounded', () => {
  const rule = { needs: ['a'], text: 'A', otherwise: { needs: ['b'], text: 'B {b}', otherwise: 'C' } };
  assert.equal(R.resolveRule(rule, { a: true }), 'A');
  assert.equal(R.resolveRule(rule, { b: 'x' }), 'B x');
  assert.equal(R.resolveRule(rule, {}), 'C');
  assert.equal(R.resolveRule({ needs: ['a'], otherwise: { needs: ['b'], text: 'B' } }, {}), null);
  let deep = 'end';
  for (let i = 0; i < 20; i++) deep = { needs: ['never'], otherwise: deep };
  assert.equal(R.resolveRule(deep, {}), null);
  // 2026-12-08 (owner) - bumped again: the director's late-entry switch line (tests/broadcast/lateRegSwitch.test.mjs).
  // 2026-12-27 (owner) - bumped again: 20 seconds to act, the away line corrected (tests/broadcast/turnClock.test.mjs).
  assert.equal(R.QUALIFIER_RULES_UPDATED, '2026-12-27');
  assert.ok(ASCII.test(JSON.stringify(R.QUALIFIER_RULES)), 'plain ASCII (AGENT.md rule 20)');
});

// ── Static guards (JSX wiring, the notice, the manifest) ────────────────────

test('wiring: the lobby + detail window use the helpers; blue only; the no-show notice says "at the latest" for a qualifier', () => {
  const lobby = readSrc('components/ui/QualifierLobby.jsx');
  assert.equal((lobby.match(/qualifierPlayersLine\(q, now\)/g) || []).length, 2, 'home card + Play tab card');
  assert.equal((lobby.match(/className=\{playersLine\.left \? 'qualifier-players-left' : undefined\}/g) || []).length, 2);
  assert.match(lobby, /className="qualifier-late-window" style=\{\{ color: '#6abaff' \}\}>⏱ Late registration\{lateTail\}/);
  // The late-closed note keeps its class and blue note.
  assert.match(lobby, /className="qualifier-late-closed-bubble" style=\{noteStyle\('blue'\)\}/);
  const dash = readSrc('components/ui/QualifierDashboard.jsx');
  assert.match(dash, /const lateRuleText = qualifierLateCloseRuleText\(q\);/);
  assert.match(dash, /label: 'Players Left'/);
  const app = readSrc('App.jsx');
  assert.match(app, /\$\{league \? '' : ' at the latest'\} — enter again from Qualifiers/);
  // Review fix (C3): the notice's time is on the Denver clock with "MT" (formatDenverTime), never
  // the device's own zone (toLocaleTimeString without a timeZone).
  assert.match(app, /Late registration is open until \$\{formatDenverTime\(until\.getTime\(\)\)\}\$\{league/);
  assert.match(app, /^import \{ formatDenverTime \} from '\.\/utils\/qualifierList';$/m);
  assert.equal(/Late registration is open until \$\{until\.toLocaleTimeString/.test(app), false);
  assert.equal(L.formatDenverTime(Date.parse(UNTIL)), '2:00 PM MT');
});

test('canonical-features: the new tokens are locked', () => {
  // 2026-12-06 (late-entry switch round): 'players are left and all of them win seats' and
  // 'every player left wins a seat' were REPLACED by the seat-winning-places wording.
  for (const t of ['qualifier-players-left', 'qualifier-late-window', 'lateRegCloseNotBefore', 'lateRegCloseAtPlayersLeft',
    'all in the seat-winning places', 'the field is down to the seat-winning places', 'open until at least',
    'Late entry and re-entry stay open until at least {lateCloseFrom}.',
    'hand-for-hand ends until the bubble is reached again', 'players, they stay open until then.']) {
    assert.ok(CANON.split(/\r?\n/).includes(t), t);
  }
  // The older tokens stay (their lines are still shown to an older server).
  for (const t of ['qualifier-late-closed-bubble', 'so the bubble is at {bubble} players', 'They stay open until then, even if only a few players are left.', 'late entry until']) {
    assert.ok(CANON.split(/\r?\n/).includes(t), t);
  }
  // The retired wording is gone from the manifest (tests/broadcast/lateRegSwitch.test.mjs sweeps
  // every line the client shows for it).
  for (const t of ['players are left and all of them win seats', 'every player left wins a seat']) {
    assert.equal(CANON.split(/\r?\n/).includes(t), false, t);
  }
});
