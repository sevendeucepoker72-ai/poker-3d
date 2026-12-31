// 2026-11-26 (owner orders 2026-11-25, every tournament) - the .online client
// half of FIX 1 (a table under 4 players waits for balancing while 2+ tables
// play: gameState.tableHold 'short_table') and FIX 2 (nobody sits out more
// than a set number of hands in a row: the 3-hand warning
// 'tournamentSitOutWarning', the per-socket count gameState.mySitOutLimit, the
// removal reason 'sat_out_limit' on the elimination payloads, the list item's
// sitOutLimitHands / minTablePlayers for the rules). Every field is optional:
// an older server sends none, and the client then says exactly what it says
// today.
// 2026-12-31 (owner: "they have to be gone from start time all the way to 1
// hour past start - never playing 1 hand or they have to be gone for 20 straight
// hands", the Online League only) - the number is the SERVER's (handsLimit /
// sitOutLimitHands: 20 on a league night, 30 in every other tournament), and a
// league no-show is one who was away from the start until late entry closed.
// node:test, no dependency; loads the REAL pure modules (+ static guards on JSX).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { isRedHue } from '../../src/utils/noRedHue.js';

const SRC_DIR = new URL('../../src/', import.meta.url);
const S = await import(new URL('utils/tournamentSitOut.js', SRC_DIR).href);
const L = await import(new URL('utils/qualifierList.js', SRC_DIR).href);
const R = await import(new URL('content/qualifierRules.js', SRC_DIR).href);
const readSrc = (rel) => fs.readFileSync(new URL(rel, SRC_DIR), 'utf8');
const CANON = fs.readFileSync(new URL('../../canonical-features.txt', import.meta.url), 'utf8');

const NOW = Date.parse('2026-11-28T23:30:00.000Z'); // 4:30 PM MST, before a league night's late entry closes
const LATER = Date.parse('2026-11-29T02:00:00.000Z'); // 7:00 PM MST (lateRegUntil)
const ASCII = /^[\x20-\x7e]*$/;
const NEVER = /chips went back|your balance|released|refund/i;

// ── Pure builders ───────────────────────────────────────────────────────────

test('warning toast: exact copy for N hands left, 1 hand left, protected, and an unknown count', () => {
  const base = { tournamentId: 't1', tableId: 'tb1', handsSatOut: 3, handsLimit: 30, handsLeft: 27, protectedUntil: null, message: 'server copy' };
  assert.equal(S.sitOutWarningText(base, NOW),
    'You have sat out 3 hands in a row. Come back within 27 hands or you will be removed from the tournament.');
  // handsLeft not sent: limit - sat out.
  assert.equal(S.sitOutWarningText({ ...base, handsLeft: undefined }, NOW),
    'You have sat out 3 hands in a row. Come back within 27 hands or you will be removed from the tournament.');
  assert.equal(S.sitOutWarningText({ ...base, handsSatOut: 29, handsLeft: 1 }, NOW),
    'You have sat out 29 hands in a row. Come back this hand or you will be removed from the tournament.');
  assert.equal(S.sitOutWarningText({ ...base, handsSatOut: 30, handsLeft: 0 }, NOW),
    'You have sat out 30 hands in a row. Come back this hand or you will be removed from the tournament.');
  // An Online League no-show before late entry closes (protectedUntil in the future).
  assert.equal(S.sitOutWarningText({ ...base, protectedUntil: LATER }, NOW),
    'You have sat out 3 hands in a row. If you are still away when late entry closes, you will be removed from the tournament.');
  // Protection over: the hands copy.
  assert.equal(S.sitOutWarningText({ ...base, protectedUntil: LATER }, LATER + 1), S.sitOutWarningText(base, NOW));
  // Unknown count: the rule, never a made-up number.
  assert.equal(S.sitOutWarningText({ tournamentId: 't1' }, NOW), "You are sitting out. You can't sit out more than 30 hands in a row.");
  assert.equal(S.sitOutWarningText({ handsSatOut: 3 }, NOW), "You have sat out 3 hands in a row. You can't sit out more than 30 hands in a row.");
  assert.equal(S.sitOutWarningText({ handsSatOut: 1, handsLimit: 30 }, NOW), 'You have sat out 1 hand in a row. Come back within 29 hands or you will be removed from the tournament.');
  for (const bad of [null, undefined, 'x', 3, []]) assert.equal(S.sitOutWarningText(bad, NOW), '');
});

test('mySitOutLimit sentence (the sit-out note / away banner): N, 1, protected; null / absent / 0 = no sentence', () => {
  const lim = (o) => ({ handsSatOut: 3, handsLimit: 30, handsLeft: 27, protectedUntil: null, ...o });
  assert.equal(S.sitOutLimitSentence(lim(), NOW), 'Come back within 27 hands or you will be removed.');
  assert.equal(S.sitOutLimitSentence(lim({ handsSatOut: 12, handsLeft: 18 }), NOW), 'Come back within 18 hands or you will be removed.');
  assert.equal(S.sitOutLimitSentence(lim({ handsSatOut: 29, handsLeft: 1 }), NOW), 'Come back this hand or you will be removed.');
  assert.equal(S.sitOutLimitSentence(lim({ handsLeft: undefined, handsSatOut: 28 }), NOW), 'Come back within 2 hands or you will be removed.');
  assert.equal(S.sitOutLimitSentence(lim({ protectedUntil: LATER }), NOW), 'If you are still away when late entry closes, you will be removed.');
  assert.equal(S.sitOutLimitSentence(lim({ protectedUntil: LATER }), LATER), 'Come back within 27 hands or you will be removed.');
  for (const none of [null, undefined, {}, lim({ handsSatOut: 0 }), lim({ handsSatOut: -1 }), lim({ handsSatOut: 'x' }), [], 'x']) {
    assert.equal(S.sitOutLimitSentence(none, NOW), '', JSON.stringify(none));
  }
  assert.deepEqual(S.readSitOutLimit(lim()), { handsSatOut: 3, handsLimit: 30, handsLeft: 27, protectedUntil: null });
  assert.equal(S.readSitOutLimit(null), null);
});

test('timeout toast: today\'s text word for word unless the table\'s server enforces the limit', () => {
  assert.equal(S.timeoutSitOutText(false), "Your time ran out, so you're sitting out. Tap I'm back to play again.");
  assert.equal(S.timeoutSitOutText(true),
    "Your time ran out, so you're sitting out. Tap I'm back to play again. You can't sit out more than 30 hands in a row.");
  assert.ok(S.timeoutSitOutText(true).startsWith("Your time ran out, so you're sitting out."), 'the 98397e0 lock token leads');
  assert.equal(S.sitOutLimitEnforcedAt({ tableId: 't', mySitOutLimit: null }), true, 'a FIX 2 server always sends the key');
  assert.equal(S.sitOutLimitEnforcedAt({ tableId: 't', mySitOutLimit: { handsSatOut: 1 } }), true);
  assert.equal(S.sitOutLimitEnforcedAt({ tableId: 't' }), false, 'an older server never does');
  assert.equal(S.sitOutLimitEnforcedAt(null), false);
});

test('timeout toast (review fix 2026-11-26): a league entrant about whom 7:00 PM MT decides is told the first-hour / no-show rule, never a number of hands', () => {
  const TODAY = "Your time ran out, so you're sitting out. Tap I'm back to play again.";
  const LIMIT = "Your time ran out, so you're sitting out. Tap I'm back to play again. You can't sit out more than 30 hands in a row.";
  const PROTECTED = "Your time ran out, so you're sitting out. Tap I'm back to play again. If you are still away when late entry closes, you will be removed.";
  const NO_SHOW = "Your time ran out, so you're sitting out. Tap I'm back to play again. Come back this hand or you will be removed.";
  const toggled = (o) => ({ sittingOut: true, reason: 'timeout', tableId: 'tb1', ...o });
  // CONTROL: no fields (today's server) and no table count = today's text word for word, with / without the limit.
  assert.equal(S.timeoutSitOutText(false, toggled(), null, NOW), TODAY);
  assert.equal(S.timeoutSitOutText(true, toggled(), null, NOW), LIMIT);
  assert.equal(S.timeoutSitOutText(true, toggled(), { handsSatOut: 4, handsLimit: 30, handsLeft: 26, protectedUntil: null }, NOW), LIMIT,
    'CONTROL: a table count with no protection keeps the 30-hand sentence');
  // The server's fields.
  assert.equal(S.timeoutSitOutText(true, toggled({ protectedUntil: LATER, noShowDue: false }), null, NOW), PROTECTED);
  assert.equal(S.timeoutSitOutText(true, toggled({ protectedUntil: null, noShowDue: true }), null, LATER + 1), NO_SHOW);
  assert.equal(S.timeoutSitOutText(true, toggled({ protectedUntil: null, noShowDue: false }), null, NOW), LIMIT, 'neither: the 30 hands');
  assert.equal(S.timeoutSitOutText(false, toggled({ protectedUntil: null, noShowDue: false }), null, NOW), LIMIT,
    'only a FIX 2 server sends the fields: the limit is on even when the gameState key was not seen');
  assert.equal(S.timeoutSitOutText(true, toggled({ protectedUntil: LATER, noShowDue: false }), null, LATER + 1), LIMIT,
    'protectedUntil already passed: the 30 hands');
  assert.equal(S.timeoutSitOutText(true, toggled({ protectedUntil: LATER, noShowDue: true }), null, NOW), NO_SHOW,
    'noShowDue (the server\'s own decision) wins over a clock compare');
  for (const junk of [0, -5, 'x', true, NaN]) {
    assert.equal(S.timeoutSitOutText(true, toggled({ protectedUntil: junk, noShowDue: false }), null, NOW), LIMIT, `junk protectedUntil ${String(junk)}`);
  }
  assert.equal(S.timeoutSitOutText(true, toggled({ noShowDue: 'yes' }), null, NOW), LIMIT, 'noShowDue must be true itself');
  // A server from before the fields: the table's own gameState.mySitOutLimit.protectedUntil.
  const protectedCount = { handsSatOut: 2, handsLimit: 30, handsLeft: 28, protectedUntil: LATER };
  assert.equal(S.timeoutSitOutText(true, toggled(), protectedCount, NOW), PROTECTED);
  assert.equal(S.timeoutSitOutText(true, toggled(), protectedCount, LATER + 1), LIMIT, 'its first hour is over: the 30 hands');
  assert.equal(S.timeoutSitOutText(true, toggled(), { ...protectedCount, handsSatOut: 0 }, NOW), LIMIT, 'no count (null view): no fallback');
  // Once the server sends the fields, they decide: a stale table count never overrides them.
  assert.equal(S.timeoutSitOutText(true, toggled({ protectedUntil: null, noShowDue: false }), protectedCount, NOW), LIMIT);
  assert.equal(S.timeoutSitOutText(true, toggled({ protectedUntil: null, noShowDue: true }), protectedCount, NOW), NO_SHOW);
  // A bad payload is the CONTROL text, never a throw.
  for (const bad of [null, undefined, 'x', 3, []]) {
    assert.equal(S.timeoutSitOutText(false, bad, null, NOW), TODAY, `bad payload ${JSON.stringify(bad)}`);
    assert.equal(S.timeoutSitOutText(true, bad, 'x', NOW), LIMIT);
  }
  // The exported literals are the exact copy, lead with the 98397e0 lock token and are plain ASCII.
  assert.equal(S.TIMEOUT_SIT_OUT_PROTECTED_TEXT, PROTECTED);
  assert.equal(S.TIMEOUT_SIT_OUT_NO_SHOW_TEXT, NO_SHOW);
  for (const s of [PROTECTED, NO_SHOW]) {
    assert.ok(s.startsWith("Your time ran out, so you're sitting out."), s);
    assert.ok(ASCII.test(s), s);
    assert.doesNotMatch(s, NEVER, s);
    assert.doesNotMatch(s, /\d+ hands/, 'never a number of hands');
  }
});

// Owner 2026-12-31 ("gone for 20 straight hands"): 20 on an Online League night,
// 30 in every other tournament, and the number in the toast is the SERVER's:
// sitOutToggled's handsLimit, else THAT table's mySitOutLimit.handsLimit, else 30
// (an older server: its words stay exactly as they are).
test('timeout toast (owner 2026-12-31): N = the payload\'s handsLimit, else that table\'s, else 30; a malformed number falls back', () => {
  const TODAY = "Your time ran out, so you're sitting out. Tap I'm back to play again.";
  const SAYS_20 = "Your time ran out, so you're sitting out. Tap I'm back to play again. You can't sit out more than 20 hands in a row.";
  const SAYS_30 = "Your time ran out, so you're sitting out. Tap I'm back to play again. You can't sit out more than 30 hands in a row.";
  const bare = { sittingOut: true, reason: 'timeout', tableId: 'tb1' };
  const toggled = (o) => ({ ...bare, protectedUntil: null, noShowDue: false, ...o });
  const table = (handsLimit) => ({ handsSatOut: 2, handsLimit, handsLeft: 18, protectedUntil: null });
  // The payload says it, and it is the first to be asked.
  assert.equal(S.timeoutSitOutText(true, toggled({ handsLimit: 20 }), null, NOW), SAYS_20, 'a league night');
  assert.equal(S.timeoutSitOutText(true, toggled({ handsLimit: 30 }), null, NOW), SAYS_30, 'every other tournament');
  assert.equal(S.timeoutSitOutText(true, toggled({ handsLimit: 20 }), table(30), NOW), SAYS_20, 'the payload before the table');
  assert.equal(S.timeoutSitOutText(true, toggled({ handsLimit: 30 }), table(20), NOW), SAYS_30, 'the payload before the table');
  // Only the table says it (25: a number no fallback could give).
  assert.equal(S.timeoutSitOutText(true, toggled(), table(30), NOW), SAYS_30, 'only the table says 30');
  assert.equal(S.timeoutSitOutText(true, toggled(), table(20), NOW), SAYS_20, 'only the table says 20');
  assert.equal(S.timeoutSitOutText(true, toggled(), table(25), NOW), SAYS_20.replace('20 hands', '25 hands'), 'only the table says 25');
  assert.equal(S.timeoutSitOutText(true, bare, table(20), NOW), SAYS_20, 'a payload with none of the fields');
  // CONTROL: an older server - today's words. Nobody says a number: 30; no limit at all: no number.
  assert.equal(S.timeoutSitOutText(true, toggled(), null, NOW), SAYS_30, 'today\'s server: the fields, no handsLimit, count 0');
  assert.equal(S.timeoutSitOutText(true, bare, null, NOW), SAYS_30);
  assert.equal(S.timeoutSitOutText(false, bare, null, NOW), TODAY);
  assert.equal(S.timeoutSitOutText(false, bare, undefined, NOW), TODAY);
  // Only a server that enforces the limit sends handsLimit: it is said even when the gameState key was not seen.
  assert.equal(S.timeoutSitOutText(false, { ...bare, handsLimit: 20 }, null, NOW), SAYS_20);
  // A malformed number counts as not sent: the table's, else 30 - never "0 hands", "NaN hands" or a throw.
  for (const bad of [0, -1, 'x', true, false, null, undefined, '', 2.5, NaN, Infinity, {}, []]) {
    const label = `handsLimit ${typeof bad} ${String(bad)}`;
    assert.equal(S.timeoutSitOutText(true, toggled({ handsLimit: bad }), table(20), NOW), SAYS_20, `${label}: the table's 20`);
    assert.equal(S.timeoutSitOutText(true, toggled({ handsLimit: bad }), table(30), NOW), SAYS_30, `${label}: the table's 30`);
    assert.equal(S.timeoutSitOutText(true, toggled({ handsLimit: bad }), null, NOW), SAYS_30, `${label}: no table number`);
    assert.equal(S.timeoutSitOutText(true, toggled({ handsLimit: bad }), table(bad), NOW), SAYS_30, `${label}: the table's is malformed too`);
    assert.equal(S.timeoutSitOutText(false, { ...bare, handsLimit: bad }, null, NOW), TODAY, `${label}: not a sign of the limit`);
  }
  // While 7:00 PM MT decides, no number is told, whoever sends one ...
  assert.equal(S.timeoutSitOutText(true, toggled({ handsLimit: 20, protectedUntil: LATER }), table(20), NOW), S.TIMEOUT_SIT_OUT_PROTECTED_TEXT);
  assert.equal(S.timeoutSitOutText(true, toggled({ handsLimit: 20, noShowDue: true }), table(20), LATER + 1), S.TIMEOUT_SIT_OUT_NO_SHOW_TEXT);
  // 2026-12-31: noShowDue is also sent on his LAST hand before the limit, in every tournament (20 / 30): the words say
  // what happens at this hand's end and name no late entry and no first hour. CONTROL: the hand before, the number.
  for (const n of [20, 30]) {
    assert.equal(S.timeoutSitOutText(true, toggled({ protectedUntil: null, noShowDue: true, handsLimit: n }), table(n), NOW), S.TIMEOUT_SIT_OUT_NO_SHOW_TEXT);
    assert.match(S.timeoutSitOutText(true, toggled({ protectedUntil: null, noShowDue: false, handsLimit: n }), table(n), NOW), new RegExp(`more than ${n} hands in a row`));
  }
  assert.match(S.TIMEOUT_SIT_OUT_NO_SHOW_TEXT, /Come back this hand or you will be removed\.$/);
  assert.doesNotMatch(S.TIMEOUT_SIT_OUT_NO_SHOW_TEXT, /late entry|first hour|7:00/);
  // ... and the server's number is, once it no longer does.
  assert.equal(S.timeoutSitOutText(true, toggled({ handsLimit: 20, protectedUntil: LATER }), null, LATER + 1), SAYS_20);
  for (const s of [SAYS_20, SAYS_30]) {
    assert.ok(s.startsWith("Your time ran out, so you're sitting out."), 'the 98397e0 lock token leads');
    assert.ok(ASCII.test(s), s);
  }
  // One whole literal (the lock test below looks for it), and only {hands} is filled in.
  assert.equal(S.TIMEOUT_SIT_OUT_LIMIT_TEXT, SAYS_20.replace('20 hands', '{hands}'));
  assert.equal(S.timeoutSitOutText(true, toggled({ handsLimit: 1 }), null, NOW), SAYS_20.replace('20 hands', '1 hand'));
});

test('the league\'s 20 (owner 2026-12-31): the count, the warning and the away line follow the server\'s handsLimit / handsLeft; CONTROL: 30 elsewhere', () => {
  const league = { handsSatOut: 3, handsLimit: 20, handsLeft: 17, protectedUntil: null };
  assert.equal(S.sitOutLimitSentence(league, NOW), 'Come back within 17 hands or you will be removed.');
  assert.equal(S.sitOutLimitSentence({ ...league, handsLeft: undefined }, NOW), 'Come back within 17 hands or you will be removed.', 'handsLeft not sent: 20 - 3');
  assert.equal(S.sitOutLimitSentence({ ...league, handsSatOut: 19, handsLeft: 1 }, NOW), 'Come back this hand or you will be removed.');
  assert.deepEqual(S.readSitOutLimit(league), league);
  assert.equal(S.sitOutWarningText({ tournamentId: 'ol1', tableId: 'tb1', message: 'server copy', ...league }, NOW),
    'You have sat out 3 hands in a row. Come back within 17 hands or you will be removed from the tournament.');
  assert.equal(S.sitOutWarningText({ handsLimit: 20 }, NOW), "You are sitting out. You can't sit out more than 20 hands in a row.");
  assert.equal(S.awaySeatSitOutWarningLine(league, NOW), 'If you are away for 20 hands in a row, you will be removed from the tournament.');
  // Already at the limit inside the first hour: 7:00 PM MT is what decides, so that is what he is told.
  const atLimit = { handsSatOut: 24, handsLimit: 20, handsLeft: 0, protectedUntil: LATER };
  assert.equal(S.sitOutLimitSentence(atLimit, NOW), 'If you are still away when late entry closes, you will be removed.');
  assert.equal(S.sitOutLimitSentence(atLimit, LATER + 1), 'Come back this hand or you will be removed.');
  // There, but no hand played yet, and his hands left run out before 7:00 PM: the server sends the time, and it
  // wins over the hands left. One hand left at 6:40 PM is not "this hand": he is not removed before 7:00 PM.
  for (const [handsSatOut, handsLeft] of [[19, 1], [18, 2], [3, 17]]) {
    const n = { handsSatOut, handsLimit: 20, handsLeft, protectedUntil: LATER };
    assert.equal(S.sitOutLimitSentence(n, NOW), 'If you are still away when late entry closes, you will be removed.', `${handsLeft} left`);
    assert.equal(S.sitOutWarningText(n, NOW),
      `You have sat out ${handsSatOut} hands in a row. If you are still away when late entry closes, you will be removed from the tournament.`);
    assert.equal(S.timeoutSitOutText(true, { ...n, noShowDue: false }, null, NOW), S.TIMEOUT_SIT_OUT_PROTECTED_TEXT);
  }
  // CONTROL: every other tournament, the same calls with its own 30.
  const other = { handsSatOut: 3, handsLimit: 30, handsLeft: 27, protectedUntil: null };
  assert.equal(S.sitOutLimitSentence(other, NOW), 'Come back within 27 hands or you will be removed.');
  assert.equal(S.awaySeatSitOutWarningLine(other, NOW), 'If you are away for 30 hands in a row, you will be removed from the tournament.');
});

test('removal: only reason sat_out_limit (never the cash sit_out_limit); bust banner, own, elsewhere, room and lobby lines', () => {
  const rm = { tournamentId: 't1', position: 7, totalPlayers: 40, reason: 'sat_out_limit', handsSatOut: 30 };
  assert.equal(S.satOutRemovedHands(rm), 30);
  assert.equal(S.satOutRemovedHands({ ...rm, handsSatOut: undefined }), 30);
  assert.equal(S.satOutRemovedHands({ ...rm, reason: 'sit_out_limit' }), null, 'the cash reason is not a tournament removal');
  assert.equal(S.satOutRemovedHands({ position: 7 }), null, 'a bust');
  assert.equal(S.satOutRemovedHands(null), null);
  assert.equal(S.bustBannerRemovalLine(rm), 'Removed for sitting out 30 hands in a row.');
  assert.equal(S.bustBannerRemovalLine({ position: 7, totalPlayers: 40 }), null, 'a bust: no reason line');
  assert.equal(S.satOutRemovedOwnLine('Weekly Qualifier', 7, 30),
    'Weekly Qualifier: you were removed for sitting out 30 hands in a row and finished in position 7.');
  assert.equal(S.satOutRemovedOwnLine(null, 7, 30),
    'Your tournament: you were removed for sitting out 30 hands in a row and finished in position 7.');
  assert.equal(S.satOutRemovedOwnLine(null, null, 30), 'Your tournament: you were removed for sitting out 30 hands in a row.');
  // The lobby banner's line (store/tournamentSeatStore passes its own default name).
  assert.equal(S.satOutRemovedOwnLine('', 12, 30, 'your tournament'),
    'your tournament: you were removed for sitting out 30 hands in a row and finished in position 12.');
  assert.equal(S.satOutRemovedElsewhereText(7, 30),
    'Your tournament has ended: you were removed for sitting out 30 hands in a row and finished in position 7.');
  assert.equal(S.satOutRemovedElsewhereText(undefined, 30), 'Your tournament has ended: you were removed for sitting out 30 hands in a row.');
  assert.equal(S.satOutRemovedRoomText('Bo', 7), 'Bo removed for sitting out (7th)');
  assert.equal(S.satOutRemovedRoomText('Bo', 21), 'Bo removed for sitting out (21st)');
  assert.equal(S.satOutRemovedRoomText('Bo', 12), 'Bo removed for sitting out (12th)');
  assert.equal(S.satOutRemovedRoomText(null, 3, true), 'You were removed for sitting out (3rd)');
  assert.equal(S.satOutRemovedRoomText('Bo', null), 'Bo removed for sitting out');
  assert.equal(S.satOutRemovedRoomText(null, null, true), 'You were removed for sitting out');
});

// Owner 2026-12-31: 20 hands in a row on an Online League night. The lines say
// his own count (the payload's handsSatOut), so a removal there says 20.
test('removal at the league\'s limit says 20 hands in a row, with and without a place; CONTROL: the same payload with 30 says 30', () => {
  const rm = { tournamentId: 'ol1', position: 6, totalPlayers: 17, reason: 'sat_out_limit', handsSatOut: 20 };
  assert.equal(S.satOutRemovedNoShow(rm), false);
  assert.equal(S.satOutRemovedHands(rm), 20);
  assert.equal(S.bustBannerRemovalLine(rm), 'Removed for sitting out 20 hands in a row.');
  const own = (pos, d = rm) => S.satOutRemovedOwnLine('Online League - Thu, Dec 31', pos, S.satOutRemovedHands(d), undefined, S.satOutRemovedNoShow(d));
  assert.equal(own(6), 'Online League - Thu, Dec 31: you were removed for sitting out 20 hands in a row and finished in position 6.');
  assert.equal(own(null), 'Online League - Thu, Dec 31: you were removed for sitting out 20 hands in a row.');
  const elsewhere = (pos, d = rm) => S.satOutRemovedElsewhereText(pos, S.satOutRemovedHands(d), S.satOutRemovedNoShow(d));
  assert.equal(elsewhere(6), 'Your tournament has ended: you were removed for sitting out 20 hands in a row and finished in position 6.');
  assert.equal(elsewhere(undefined), 'Your tournament has ended: you were removed for sitting out 20 hands in a row.');
  assert.equal(S.finishedForEntrantRemovalLine({ ...rm, atSignIn: true }, 'Online League - Thu, Dec 31'), own(6), 'told at his next sign-in: the same words');
  // CONTROL: 30 in every other tournament, the same calls.
  const thirty = { ...rm, handsSatOut: 30 };
  assert.equal(S.bustBannerRemovalLine(thirty), 'Removed for sitting out 30 hands in a row.');
  assert.equal(own(6, thirty), 'Online League - Thu, Dec 31: you were removed for sitting out 30 hands in a row and finished in position 6.');
  assert.equal(elsewhere(6, thirty), 'Your tournament has ended: you were removed for sitting out 30 hands in a row and finished in position 6.');
});

// Owner 2026-12-31 ("gone from start time all the way to 1 hour past start -
// never playing 1 hand"): an Online League entrant who was never there from the
// start until late entry closed goes at the first hand end after it, WHATEVER his
// count. That removal carries noShow: true and says why; a hand count (his real
// 14) would not. (Before: "still away when late entry closed", which was said to
// somebody who had been there too.)
test('removal of a league no-show (noShow): away from the start until late entry closed, never a hand count; control: the hand-count wording', () => {
  const ns = { tournamentId: 'ol1', position: 9, totalPlayers: 20, reason: 'sat_out_limit', handsSatOut: 22, noShow: true };
  assert.equal(S.satOutRemovedNoShow(ns), true);
  assert.equal(S.NO_SHOW_REMOVED_TEXT, 'Removed because you were away the whole first hour.');
  assert.equal(S.bustBannerRemovalLine(ns), 'Removed because you were away the whole first hour.');
  assert.equal(S.satOutRemovedOwnLine('Online League - Sat, Nov 28', 9, S.satOutRemovedHands(ns), undefined, S.satOutRemovedNoShow(ns)),
    'Online League - Sat, Nov 28: you were removed because you were away the whole first hour, and finished in position 9.');
  assert.equal(S.satOutRemovedOwnLine(null, null, 22, undefined, true),
    'Your tournament: you were removed because you were away the whole first hour.');
  assert.equal(S.satOutRemovedOwnLine('', 9, 22, 'your tournament', true),
    'your tournament: you were removed because you were away the whole first hour, and finished in position 9.');
  assert.equal(S.satOutRemovedElsewhereText(9, 22, true),
    'Your tournament has ended: you were removed because you were away the whole first hour, and finished in position 9.');
  assert.equal(S.satOutRemovedElsewhereText(undefined, 22, true),
    'Your tournament has ended: you were removed because you were away the whole first hour.');
  for (const s of [S.bustBannerRemovalLine(ns), S.satOutRemovedOwnLine('Q', 9, 22, undefined, true), S.satOutRemovedOwnLine('Q', null, 22, undefined, true),
    S.satOutRemovedElsewhereText(9, 22, true), S.satOutRemovedElsewhereText(null, 22, true)]) {
    assert.doesNotMatch(s, /\d+ hands? in a row/, `no hand count: ${s}`);
    assert.doesNotMatch(s, /still away/, `never "still away": ${s}`);
    assert.ok(ASCII.test(s), `ASCII: ${s}`);
    assert.doesNotMatch(s, NEVER, s);
  }
  // The replaced words are said nowhere in the module any more.
  assert.doesNotMatch(readSrc('utils/tournamentSitOut.js'), /still away when late entry closed/);
  // CONTROL: the same payload without noShow (or noShow not exactly true) is the hand-count removal, word for word as before.
  for (const not of [{ ...ns, noShow: undefined, handsSatOut: 30 }, { ...ns, noShow: 'true', handsSatOut: 30 }, { ...ns, noShow: 1, handsSatOut: 30 }]) {
    assert.equal(S.satOutRemovedNoShow(not), false, JSON.stringify(not));
    assert.equal(S.bustBannerRemovalLine(not), 'Removed for sitting out 30 hands in a row.');
  }
  assert.equal(S.satOutRemovedOwnLine('Weekly Qualifier', 7, 30), 'Weekly Qualifier: you were removed for sitting out 30 hands in a row and finished in position 7.');
  assert.equal(S.satOutRemovedOwnLine('Weekly Qualifier', 7, 30, undefined, false), 'Weekly Qualifier: you were removed for sitting out 30 hands in a row and finished in position 7.');
  assert.equal(S.satOutRemovedElsewhereText(7, 30, false), 'Your tournament has ended: you were removed for sitting out 30 hands in a row and finished in position 7.');
  // noShow never turns a BUST (or the cash reason) into a removal.
  assert.equal(S.satOutRemovedNoShow({ position: 9, noShow: true }), false);
  assert.equal(S.bustBannerRemovalLine({ position: 9, noShow: true }), null);
  assert.equal(S.satOutRemovedNoShow({ reason: 'sit_out_limit', noShow: true }), false);
  assert.equal(S.satOutRemovedNoShow(null), false);
});

// Review fix (2026-11-26): a player removed while AWAY whose tournament then
// finished is told at his next sign-in by 'tournamentFinishedForEntrant'
// {tournamentId, position, prize?, tournamentName, atSignIn: true, reason:
// 'sat_out_limit', handsSatOut, noShow?} (poker-server tellRemovalSignInNotices
// / tellUnseenTournamentResults). The toast said only "<name> has finished: you
// placed 31st." - never why. It now says removed, in the playerEliminated words.
test('finished-for-entrant at sign-in: a removal says why (the hands / no-show); CONTROL: no reason = null, today\'s finished text', () => {
  const fin = { tournamentId: 'wq1', position: 31, tournamentName: 'Weekly Qualifier - Nov 29', atSignIn: true, reason: 'sat_out_limit', handsSatOut: 30 };
  assert.equal(S.finishedForEntrantRemovalLine(fin, fin.tournamentName),
    'Weekly Qualifier - Nov 29: you were removed for sitting out 30 hands in a row and finished in position 31.');
  // The same words as the playerEliminated direct / sign-in notice (satOutRemovedOwnLine).
  assert.equal(S.finishedForEntrantRemovalLine(fin, 'Q'), S.satOutRemovedOwnLine('Q', 31, 30, undefined, false));
  assert.equal(S.finishedForEntrantRemovalLine({ ...fin, handsSatOut: undefined }, 'Q'),
    'Q: you were removed for sitting out 30 hands in a row and finished in position 31.', 'count not sent: the limit');
  assert.equal(S.finishedForEntrantRemovalLine(fin, null),
    'Your tournament: you were removed for sitting out 30 hands in a row and finished in position 31.', 'no name');
  assert.equal(S.finishedForEntrantRemovalLine(fin, '  '),
    'Your tournament: you were removed for sitting out 30 hands in a row and finished in position 31.', 'blank name');
  assert.equal(S.finishedForEntrantRemovalLine({ ...fin, position: null }, 'Q'),
    'Q: you were removed for sitting out 30 hands in a row.', 'place unknown');
  assert.equal(S.finishedForEntrantRemovalLine({ ...fin, position: 0 }, 'Q'),
    'Q: you were removed for sitting out 30 hands in a row.', 'place 0 is not a place');
  // An Online League no-show (away from the start until late entry closed): why, never a hand count.
  const ns = { ...fin, tournamentId: 'ol1', tournamentName: 'Online League - Sat, Nov 28', position: 9, handsSatOut: 22, noShow: true };
  assert.equal(S.finishedForEntrantRemovalLine(ns, ns.tournamentName),
    'Online League - Sat, Nov 28: you were removed because you were away the whole first hour, and finished in position 9.');
  assert.equal(S.finishedForEntrantRemovalLine({ ...ns, position: null }, 'Q'),
    'Q: you were removed because you were away the whole first hour.', 'place unknown');
  assert.doesNotMatch(S.finishedForEntrantRemovalLine(ns, 'Q'), /\d+ hands? in a row/);
  // noShow not exactly true: the hand-count wording.
  assert.equal(S.finishedForEntrantRemovalLine({ ...ns, noShow: 'true' }, 'Q'),
    'Q: you were removed for sitting out 22 hands in a row and finished in position 9.');
  for (const s of [S.finishedForEntrantRemovalLine(fin, 'Q'), S.finishedForEntrantRemovalLine(ns, 'Q')]) {
    assert.ok(ASCII.test(s), `ASCII: ${s}`);
    assert.doesNotMatch(s, NEVER, s);
  }
  // CONTROL: a plain finish (today's payload: no reason), the cash reason, a
  // noShow without the reason, an older server - null, so the caller keeps
  // tournamentFinishedText ("<name> has finished: you placed 31st.").
  const plain = { tournamentId: 'wq1', position: 31, prize: 270, tournamentName: 'Weekly Qualifier - Nov 29' };
  for (const not of [plain, { ...plain, atSignIn: true }, { ...fin, reason: undefined }, { ...fin, reason: 'sit_out_limit' },
    { ...plain, noShow: true }, { ...plain, handsSatOut: 30 }, null, undefined, 'sat_out_limit']) {
    assert.equal(S.finishedForEntrantRemovalLine(not, 'Weekly Qualifier - Nov 29'), null, JSON.stringify(not));
  }
});

test('away seat line (lobby Return banner): the rule, never a stale count', () => {
  assert.equal(S.awaySeatSitOutWarningLine({ tournamentId: 't1', handsSatOut: 3, handsLimit: 30, handsLeft: 27 }, NOW),
    'If you are away for 30 hands in a row, you will be removed from the tournament.');
  assert.equal(S.awaySeatSitOutWarningLine({ tournamentId: 't1', protectedUntil: LATER }, NOW),
    'If you are still away when late entry closes, you will be removed from the tournament.');
  assert.equal(S.awaySeatSitOutWarningLine(null, NOW), '');
});

test('FIX 1 short table: only tableHold short_table on a table not marked cash', () => {
  assert.equal(S.shortTableHeldOf({ isTournament: true, tableHold: 'short_table' }), true);
  assert.equal(S.shortTableHeldOf({ tableHold: 'short_table' }), true, 'unmarked (no isTournament) still says it');
  assert.equal(S.shortTableHeldOf({ isTournament: false, tableHold: 'short_table' }), false, 'a merged key never holds a cash table');
  assert.equal(S.shortTableHeldOf({ isTournament: true, tableHold: null }), false);
  assert.equal(S.shortTableHeldOf({ isTournament: true }), false, 'an older server: today\'s waiting line');
  assert.equal(S.shortTableHeldOf({ isTournament: true, tableHold: 'other' }), false);
  assert.equal(S.shortTableHeldOf(null), false);
  assert.equal(S.SHORT_TABLE_WAITING_TEXT, 'Waiting for players to be moved to this table.');
});

test('every new sentence is plain ASCII and never the cash "chips went back to your balance" / "released"', () => {
  const out = [
    S.sitOutWarningText({ handsSatOut: 3, handsLimit: 30, handsLeft: 27 }, NOW),
    S.sitOutWarningText({ handsSatOut: 29, handsLeft: 1 }, NOW),
    S.sitOutWarningText({ handsSatOut: 3, protectedUntil: LATER }, NOW),
    S.sitOutWarningText({}, NOW),
    S.sitOutLimitSentence({ handsSatOut: 3, handsLeft: 27 }, NOW),
    S.sitOutLimitSentence({ handsSatOut: 29, handsLeft: 1 }, NOW),
    S.sitOutLimitSentence({ handsSatOut: 3, protectedUntil: LATER }, NOW),
    S.timeoutSitOutText(true), S.timeoutSitOutText(false),
    S.bustBannerRemovalLine({ reason: 'sat_out_limit' }),
    S.satOutRemovedOwnLine('Q', 7, 30), S.satOutRemovedElsewhereText(7, 30),
    S.satOutRemovedRoomText('Bo', 7), S.satOutRemovedRoomText(null, 7, true),
    S.awaySeatSitOutWarningLine({}, NOW), S.awaySeatSitOutWarningLine({ protectedUntil: LATER }, NOW),
    S.SHORT_TABLE_WAITING_TEXT, S.SIT_OUT_WARNING_TITLE,
  ];
  for (const s of out) {
    assert.ok(typeof s === 'string' && s.length > 0, `empty: ${s}`);
    assert.ok(ASCII.test(s), `ASCII: ${s}`);
    assert.doesNotMatch(s, NEVER, s);
  }
  const mod = readSrc('utils/tournamentSitOut.js');
  assert.doesNotMatch(mod.replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\//g, ''), NEVER, 'no cash wording in the module\'s code');
  assert.doesNotMatch(mod, /^import /m, 'pure: no imports (AGENT.md rule 22)');
  assert.equal(S.TOURNAMENT_SIT_OUT_WARNING_EVENT, 'tournamentSitOutWarning');
  assert.equal(S.SAT_OUT_LIMIT_REASON, 'sat_out_limit');
});

// ── Rules copy: gated on the server's list flags (AGENT.md rule 20) ─────────

const weeklyRaw = (over = {}) => ({
  qualifierId: 'w-1129', type: 'weekly', name: 'Weekly Qualifier - Nov 29', status: 'scheduled',
  scheduledAt: '2026-11-29T18:00:00.000Z', seatsForTop: 3, lateRegClosesAtBubble: true, seedsHeldUntilEnd: true, ...over,
});
const leagueRaw = (over = {}) => ({
  qualifierId: 'ol-1128', type: 'online_league', kind: 'league', name: 'Online League - Sat, Nov 28', status: 'scheduled',
  scheduledAt: '2026-11-29T01:00:00.000Z', lateRegUntil: '2026-11-29T02:00:00.000Z', requiresCredit: false,
  leaguePoints: true, leaguePrize: 'chair_month', ...over,
});
const WEEKLY_SITOUT = "You can't sit out more than 30 hands in a row. On the 30th hand you are removed, the same as a bust: you finish in the next place.";
const WEEKLY_SHORT = 'While two or more tables are running, a table never plays with fewer than 4 players. It waits until players are moved to it.';
// Owner 2026-12-31 ("they have to be gone from start time all the way to 1 hour
// past start - never playing 1 hand or they have to be gone for 20 straight
// hands"): the league page says the two cases (lines 1 and 2), and his older
// order that stays (line 3; 2026-11-25 ~11:15 PM MT: one who has not played a
// hand yet gets the first hour). Word for word, in this order; the number is the
// league item's own sitOutLimitHands.
const LEAGUE_GONE_FIRST_HOUR = 'If you are away from the start until 7:00 PM MT and never play a hand, you are removed then and finish in the next place.';
const LEAGUE_GONE_HANDS = 'If you are away or sitting out for 20 hands in a row, you are removed and finish in the next place.';
const LEAGUE_NOT_BEFORE_7 = 'If you have not played a hand yet, you are never removed for being away before 7:00 PM MT.';
const LEAGUE_THREE = [LEAGUE_GONE_FIRST_HOUR, LEAGUE_GONE_HANDS, LEAGUE_NOT_BEFORE_7];
const LEAGUE_NOTE_REMOVED = 'Anyone who is away from the start until late entry closes is removed then.';
// What they replaced (2026-11-26), never said again.
const LEAGUE_REPLACED = /you have until late entry closes|Once you have played a hand|by the time late entry closes|if they are away then|still away then/;
// The two locked no-show Schedule lines (owner 2026-11-25), word for word.
const LEAGUE_LOCKED_NO_SHOW = [
  'If you registered but are not online when it starts, you are still seated and blinded out.',
  'You are dealt in and your blinds are posted until you sign in on americanpubpoker.online and take your seat.',
];
// The approved Seating line about a new table (owner 2026-10-23), word for word.
const WEEKLY_NEW_TABLE_OLD = 'If every seat is full when someone late-registers or re-enters, a new table opens. A player alone there is not dealt in and pays no blinds. If that player is at the table, one player moves over from the fullest table so play can start. There is no limit on extra tables.';
// ... and as it reads once poker-server holds short tables (FIX 1).
const WEEKLY_NEW_TABLE_FIX1 = 'If every seat is full when someone late-registers or re-enters, a new table opens. Players move over from the other tables until it has 4, then play starts there. There is no limit on extra tables.';

test('list item: sitOutLimitHands / minTablePlayers pass through normalizeQualifierItem (null when not sent)', () => {
  const on = L.normalizeQualifierItem(weeklyRaw({ sitOutLimitHands: 30, minTablePlayers: 4 }));
  assert.equal(on.sitOutLimitHands, 30);
  assert.equal(on.minTablePlayers, 4);
  const off = L.normalizeQualifierItem(weeklyRaw());
  assert.equal(off.sitOutLimitHands, null);
  assert.equal(off.minTablePlayers, null);
  assert.equal(L.normalizeQualifierItem(weeklyRaw({ sitOutLimitHands: 'x', minTablePlayers: -4 })).sitOutLimitHands, null);
});

test('weekly rules: the two new lines only with their flags, in place, plain ASCII; dates bumped', () => {
  // 2026-12-06 (owner) - bumped again by the late-entry close rule (tests/broadcast/lateEntryClose.test.mjs).
  // 2026-12-08 (owner) - bumped again: the director's late-entry switch line (tests/broadcast/lateRegSwitch.test.mjs).
  // 2026-12-27 (owner) - bumped again: 20 seconds to act, the away line corrected (tests/broadcast/turnClock.test.mjs).
  assert.equal(R.QUALIFIER_RULES_UPDATED, '2026-12-27');
  assert.equal(R.rulesUpdatedLine(), 'Updated Dec 27, 2026.');
  const plain = R.qualifierRulesFor(L.normalizeQualifierItem(weeklyRaw()));
  const plainLines = plain.flatMap((s) => s.rules);
  assert.equal(plainLines.includes(WEEKLY_SITOUT), false, 'no limit line from a server that does not enforce it');
  assert.equal(plainLines.includes(WEEKLY_SHORT), false, 'no short-table line from a server that does not hold');
  assert.equal(plainLines.some((l) => /in a row/.test(l)), false);
  const full = R.qualifierRulesFor(L.normalizeQualifierItem(weeklyRaw({ sitOutLimitHands: 30, minTablePlayers: 4 })));
  const disc = full.find((s) => s.heading === 'Disconnects and time to act').rules;
  assert.equal(disc[disc.length - 1], WEEKLY_SITOUT);
  const seating = full.find((s) => s.heading === 'Seating').rules;
  const newTable = seating.findIndex((l) => l.startsWith('If every seat is full'));
  assert.ok(newTable >= 0);
  assert.equal(seating[newTable + 1], WEEKLY_SHORT);
  // One flag at a time.
  const onlySit = R.qualifierRulesFor({ type: 'weekly', sitOutLimitHands: 30 }).flatMap((s) => s.rules);
  assert.ok(onlySit.includes(WEEKLY_SITOUT));
  assert.equal(onlySit.includes(WEEKLY_SHORT), false);
  const onlyShort = R.qualifierRulesFor({ type: 'weekly', minTablePlayers: 4 }).flatMap((s) => s.rules);
  assert.ok(onlyShort.includes(WEEKLY_SHORT));
  assert.equal(onlyShort.includes(WEEKLY_SITOUT), false);
  // The weekly suspension line keeps its own "removed ... no place or seat" meaning.
  assert.ok(plainLines.some((l) => /removed within a hand or two and get no place or seat/.test(l)));
  assert.ok(ASCII.test(JSON.stringify(R.QUALIFIER_RULES)), 'plain ASCII (AGENT.md rule 20)');
  // The rules page for a weekly item reads the same.
  assert.deepEqual(R.rulesPageFor(L.normalizeQualifierItem(weeklyRaw({ sitOutLimitHands: 30, minTablePlayers: 4 }))).sections, full);
});

// Review fix (2026-11-26): with FIX 1 a new (overflow) table is held until it
// has 4 alive and is filled to 4 from the other tables (poker-server: the
// overflow feed, then planShortTableFill from any table with 6+, present or
// not) - so "one player moves over from the fullest table so play can start"
// is no longer what the server does. The approved line stays word for word
// for an older server (AGENT.md rule 20: never a rule the code does not do).
test('weekly Seating: the new-table line follows FIX 1 only with minTablePlayers; control: the approved line verbatim without it', () => {
  const seatingOf = (q) => R.qualifierRulesFor(q).find((s) => s.heading === 'Seating').rules;
  // CONTROL: no flag (an older server), or only the sit-out flag -> today's approved line, word for word.
  for (const q of [L.normalizeQualifierItem(weeklyRaw()), { type: 'weekly', sitOutLimitHands: 30 }, null]) {
    const seating = seatingOf(q);
    assert.ok(seating.includes(WEEKLY_NEW_TABLE_OLD), `approved line kept: ${JSON.stringify(q)}`);
    assert.equal(seating.includes(WEEKLY_NEW_TABLE_FIX1), false);
    assert.equal(seating.includes(WEEKLY_SHORT), false);
  }
  // FIX 1 server: the new wording, then the short-table line; the old promise is gone.
  const on = seatingOf(L.normalizeQualifierItem(weeklyRaw({ sitOutLimitHands: 30, minTablePlayers: 4 })));
  const at = on.indexOf(WEEKLY_NEW_TABLE_FIX1);
  assert.ok(at >= 0, 'FIX 1 new-table line');
  assert.equal(on[at + 1], WEEKLY_SHORT);
  assert.equal(on.includes(WEEKLY_NEW_TABLE_OLD), false);
  assert.equal(on.some((l) => /one player moves over/.test(l)), false, 'no "one player moves over" with FIX 1');
  assert.equal(on.some((l) => /A player alone there is not dealt in/.test(l)), false);
  assert.equal(on.filter((l) => l.startsWith('If every seat is full')).length, 1, 'one new-table line, never both');
  // The other Seating lines are unchanged and in the same order.
  const off = seatingOf(L.normalizeQualifierItem(weeklyRaw()));
  assert.deepEqual(on.filter((l) => l !== WEEKLY_NEW_TABLE_FIX1 && l !== WEEKLY_SHORT), off.filter((l) => l !== WEEKLY_NEW_TABLE_OLD));
  assert.equal(on.length, off.length + 1);
  // The number follows the server's minTablePlayers.
  assert.ok(seatingOf({ type: 'weekly', minTablePlayers: 5 }).includes(WEEKLY_NEW_TABLE_FIX1.replace('until it has 4', 'until it has 5')));
  assert.ok(ASCII.test(WEEKLY_NEW_TABLE_FIX1));
});

test('league rules + registrant note: the removal lines / sentence only with sitOutLimitHands; never "released"', () => {
  const off = R.rulesPageFor(L.normalizeQualifierItem(leagueRaw()));
  assert.equal(off.updated, 'Updated Dec 31, 2026.');
  assert.equal(off.sections.flatMap((s) => s.rules).some((l) => /removed|in a row/i.test(l)), false);
  const on = R.rulesPageFor(L.normalizeQualifierItem(leagueRaw({ sitOutLimitHands: 20, minTablePlayers: 4 })));
  const lines = on.sections.flatMap((s) => s.rules);
  for (const l of LEAGUE_THREE) assert.equal(lines.filter((x) => x === l).length, 1, `said once: ${l}`);
  // An entrant who has not played a hand yet is never removed before 7:00 PM MT,
  // so the page never says that NOBODY can sit out more than so many in a row.
  assert.equal(lines.some((l) => /Nobody can sit out|can't sit out more than/.test(l)), false);
  assert.equal(lines.includes(WEEKLY_SHORT), false, 'the short-table line is the weekly page\'s');
  assert.doesNotMatch(JSON.stringify(on.sections), /released/i);
  const qOff = L.normalizeQualifierItem(leagueRaw());
  assert.equal(L.qualifierBeOnlineText(qOff), 'Be on americanpubpoker.online by 6:00 PM MT. Anyone not here when it starts is still seated and blinded out until they arrive.');
  const qOn = L.normalizeQualifierItem(leagueRaw({ sitOutLimitHands: 20 }));
  assert.equal(L.qualifierBeOnlineText(qOn),
    'Be on americanpubpoker.online by 6:00 PM MT. Anyone not here when it starts is still seated and blinded out until they arrive. Anyone who is away from the start until late entry closes is removed then.');
  assert.equal(L.qualifierBeOnlineText({ ...qOn, scheduledAt: null }),
    'Be on americanpubpoker.online at the start. Anyone not here when it starts is still seated and blinded out until they arrive. Anyone who is away from the start until late entry closes is removed then.');
  assert.doesNotMatch(L.qualifierBeOnlineText(qOn), /released|refund/);
  // The weekly note is unchanged by the flag.
  assert.equal(L.qualifierBeOnlineText(L.normalizeQualifierItem(weeklyRaw({ sitOutLimitHands: 30 }))),
    'Be on americanpubpoker.online by 11:00 AM MT — anyone not here when it starts is released and the credit refunded.');
});

// Owner 2026-12-31 ("they have to be gone from start time all the way to 1 hour
// past start - never playing 1 hand or they have to be gone for 20 straight
// hands"): two cases, and his older order that stays (2026-11-25 ~11:15 PM MT:
// "A player who is seated before 6 and then leaves before never played a hand so
// they should get the 1st hour to play a hand"). Before, one hand end after 7:00
// PM removed anybody who had not played a hand and was away then, also one who
// had been there (signed up at 6:59, or back with I'm back). The server decides
// who is told what (protectedUntil / noShow), so the warning words are unchanged.
// Weekly: no first hour, its own number (30), page unchanged.
test('league removal lines (owner 2026-12-31): the three lines, in order, with the server\'s 20; hidden without the number; CONTROL: locked lines, the weekly page and its own 30, the warning words', () => {
  const schedOf = (over) => R.rulesPageFor(L.normalizeQualifierItem(leagueRaw(over))).sections.find((s) => s.heading === 'Schedule').rules;
  const on = L.normalizeQualifierItem(leagueRaw({ sitOutLimitHands: 20 }));
  const sched = schedOf({ sitOutLimitHands: 20 });
  const lockAt = sched.indexOf(LEAGUE_LOCKED_NO_SHOW[0]);
  assert.ok(lockAt >= 0, 'locked line 1 word for word');
  assert.equal(sched[lockAt + 1], LEAGUE_LOCKED_NO_SHOW[1], 'locked line 2 word for word');
  assert.deepEqual(sched.slice(lockAt + 2, lockAt + 5), LEAGUE_THREE, 'the three lines, in this order, right after them');
  for (const l of [...LEAGUE_THREE, LEAGUE_NOTE_REMOVED]) {
    assert.doesNotMatch(l, /taken your seat|take your seat|arriv/i, l);
    assert.ok(ASCII.test(l), `ASCII: ${l}`);
    assert.doesNotMatch(l, NEVER, l);
  }
  // Each line stands on its own: the 7:00 PM removal names both halves (away from the start, no hand played).
  assert.match(LEAGUE_GONE_FIRST_HOUR, /away from the start until 7:00 PM MT and never play a hand/);
  assert.equal(L.ONLINE_LEAGUE_NO_SHOW_REMOVED_TEXT, LEAGUE_NOTE_REMOVED);
  const note = L.qualifierBeOnlineText(on);
  assert.ok(note.endsWith(` ${LEAGUE_NOTE_REMOVED}`), note);
  // What they replaced is said nowhere: not on the page, not on the card, not in the text the modules hold.
  const raw = JSON.stringify(R.rulesPageFor(on).sections);
  assert.doesNotMatch(raw, LEAGUE_REPLACED);
  assert.doesNotMatch(note, LEAGUE_REPLACED);
  assert.doesNotMatch(raw, /Once you have taken your seat/);
  assert.doesNotMatch(note, /Anyone still away when late entry closes is removed\./);
  // The number is the item's own, never one written here.
  const goneHands = (n) => LEAGUE_GONE_HANDS.replace('20 hands', `${n} hands`);
  for (const n of [30, 25]) {
    const s = schedOf({ sitOutLimitHands: n });
    assert.deepEqual(s.slice(lockAt + 2, lockAt + 5), [LEAGUE_GONE_FIRST_HOUR, goneHands(n), LEAGUE_NOT_BEFORE_7], `an item that says ${n}`);
    assert.equal(s.includes(LEAGUE_GONE_HANDS), false);
  }
  assert.equal(JSON.stringify(R.rulesPageFor(on).sections).includes('{sitOutLimit'), false, 'the placeholder is filled');
  // CONTROL: the locked registrant phrase stays word for word, before the appended sentence.
  assert.ok(note.includes(`${L.ONLINE_LEAGUE_NO_SHOW_TEXT} ${LEAGUE_NOTE_REMOVED}`));
  assert.equal(L.ONLINE_LEAGUE_NO_SHOW_TEXT, 'Anyone not here when it starts is still seated and blinded out until they arrive.');
  // CONTROL: no number (an older server), or one that is none - the locked lines only, on the page and on the card.
  const offSched = schedOf({});
  assert.deepEqual(offSched.filter((l) => LEAGUE_LOCKED_NO_SHOW.includes(l)), LEAGUE_LOCKED_NO_SHOW);
  assert.deepEqual(sched.filter((l) => !LEAGUE_THREE.includes(l)), offSched, 'the number adds exactly the three lines');
  assert.equal(sched.length, offSched.length + 3);
  for (const none of [undefined, null, 0, -1, 'x']) {
    const q = L.normalizeQualifierItem(leagueRaw({ sitOutLimitHands: none }));
    assert.deepEqual(schedOf({ sitOutLimitHands: none }), offSched, `sitOutLimitHands ${String(none)}: no line`);
    assert.doesNotMatch(JSON.stringify(R.rulesPageFor(q).sections), /played a hand|play a hand|hands in a row|are removed/, `sitOutLimitHands ${String(none)}`);
    assert.ok(L.qualifierBeOnlineText(q).endsWith(L.ONLINE_LEAGUE_NO_SHOW_TEXT), `sitOutLimitHands ${String(none)}: the card says no more than the locked phrase`);
  }
  // CONTROL: weekly (every other tournament) - no first hour, and 30 from ITS OWN item, word for word as before.
  const weeklyItem = L.normalizeQualifierItem(weeklyRaw({ sitOutLimitHands: 30, minTablePlayers: 4 }));
  const weekly = R.rulesPageFor(weeklyItem).sections.flatMap((s) => s.rules);
  assert.ok(weekly.includes(WEEKLY_SITOUT));
  assert.equal(weekly.some((l) => LEAGUE_THREE.includes(l) || /played a hand|play a hand|7:00 PM|20 hands/.test(l)), false);
  assert.equal(sched.some((l) => l === WEEKLY_SITOUT || /the same as a bust/.test(l)), false, 'nor the weekly line on the league page');
  assert.equal(L.qualifierBeOnlineText(weeklyItem).includes(LEAGUE_NOTE_REMOVED), false);
  assert.doesNotMatch(L.qualifierBeOnlineText(weeklyItem), /away from the start|played a hand/);
  // CONTROL: the protected warning keeps its words (the server decides who gets it).
  assert.equal(S.sitOutWarningText({ handsSatOut: 3, handsLimit: 20, handsLeft: 17, protectedUntil: LATER }, NOW),
    'You have sat out 3 hands in a row. If you are still away when late entry closes, you will be removed from the tournament.');
  assert.equal(S.sitOutLimitSentence({ handsSatOut: 3, handsLimit: 20, handsLeft: 17, protectedUntil: LATER }, NOW),
    'If you are still away when late entry closes, you will be removed.');
  assert.equal(S.awaySeatSitOutWarningLine({ handsLimit: 20, protectedUntil: LATER }, NOW),
    'If you are still away when late entry closes, you will be removed from the tournament.');
  assert.equal(S.bustBannerRemovalLine({ reason: 'sat_out_limit', handsSatOut: 4, noShow: true }),
    'Removed because you were away the whole first hour.');
  // Never there yet (one hand sat out, protectedUntil sent): the protected words, never a count ...
  assert.equal(S.sitOutLimitSentence({ handsSatOut: 1, handsLimit: 20, handsLeft: 19, protectedUntil: LATER }, NOW),
    'If you are still away when late entry closes, you will be removed.');
  // ... and where 7:00 PM is not what decides about him (protectedUntil null): his hands left.
  assert.equal(S.sitOutLimitSentence({ handsSatOut: 1, handsLimit: 20, handsLeft: 19, protectedUntil: null }, NOW),
    'Come back within 19 hands or you will be removed.');
  // No source the player reads ties the removal to arriving, and the league's text holds no number of hands.
  const leagueSrc = readSrc('content/onlineLeagueRules.js').replace(/\/\/[^\n]*/g, '');
  assert.doesNotMatch(leagueSrc, /taken your seat/);
  assert.doesNotMatch(leagueSrc, /\d+ (?:straight )?hands/, 'the number is the server\'s, never written in the text');
  assert.doesNotMatch(leagueSrc, LEAGUE_REPLACED);
  const modCode = readSrc('utils/tournamentSitOut.js').replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\//g, '');
  assert.doesNotMatch(modCode, /taken your seat|arriv/i);
});

// ── Static guards on the JSX (no React renderer in node) ────────────────────

const APP = readSrc('App.jsx');
const HUD = readSrc('components/game/GameHUD.jsx');
const SEAT_STORE = readSrc('store/tournamentSeatStore.js');
const NOTICE = readSrc('components/ui/TournamentSeatNotice.jsx');

function between(src, from, to) {
  const a = src.indexOf(from);
  assert.ok(a >= 0, `marker: ${from}`);
  const b = src.indexOf(to, a + from.length);
  assert.ok(b > a, `marker: ${to}`);
  return src.slice(a, b);
}

function hexColors(src) {
  return [...src.matchAll(/#([0-9a-fA-F]{6}|[0-9a-fA-F]{3})\b/g)].map((m) => {
    const hex = m[1].length === 3 ? m[1].split('').map((c) => c + c).join('') : m[1];
    const n = parseInt(hex, 16);
    let r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
    r /= 255; g /= 255; b /= 255;
    const max = Math.max(r, g, b); const min = Math.min(r, g, b);
    const l = (max + min) / 2;
    if (max === min) return { text: m[0], h: 0, s: 0, l };
    const d = max - min;
    const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    let h;
    if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) * 60;
    else if (max === g) h = ((b - r) / d + 2) * 60;
    else h = ((r - g) / d + 4) * 60;
    return { text: m[0], h, s, l };
  });
}

// JSX / JS comments out (a comment saying "never red" is not a colour).
function stripComments(src) {
  return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/[^\n]*/g, '$1');
}

function assertNoRedOrAmber(seg, label) {
  const code = stripComments(seg);
  for (const c of hexColors(code)) {
    const coloured = c.s >= 0.3 && c.l >= 0.1 && c.l <= 0.95;
    assert.ok(!(coloured && isRedHue(c.h)), `${label}: no red ${c.text}`);
    assert.ok(!(coloured && c.h >= 20 && c.h < 42), `${label}: no orange / amber ${c.text}`);
  }
  assert.doesNotMatch(code, /rgba\(\s*245\s*,\s*158\s*,\s*11/, `${label}: no amber rgba`);
  assert.doesNotMatch(code, /\bred\b/i, `${label}: no red`);
  assert.doesNotMatch(code, /afk-warning-banner/, `${label}: never the amber warning banner`);
  assert.doesNotMatch(code, /type:\s*'warn'|'warn'\)/, `${label}: never a warn toast`);
}

test('App: the warning listener is registered and removed by its handler ref; system toast titled Sitting out', () => {
  const handler = between(APP, 'const handleTournamentSitOutWarning = (data) => {', 'socket.on(TOURNAMENT_SIT_OUT_WARNING_EVENT, handleTournamentSitOutWarning);');
  assert.match(handler, /sitOutWarningText\(data, now\)/);
  assert.match(handler, /noteAwaySeatSitOutWarning\(data, now\)/);
  assert.match(handler, /type: 'system', title: SIT_OUT_WARNING_TITLE/);
  assertNoRedOrAmber(handler, 'warning handler');
  const on = APP.indexOf('socket.on(TOURNAMENT_SIT_OUT_WARNING_EVENT, handleTournamentSitOutWarning);');
  const cleanup = APP.indexOf("socket.off('sitOutToggled');");
  const off = APP.indexOf('socket.off(TOURNAMENT_SIT_OUT_WARNING_EVENT, handleTournamentSitOutWarning);');
  assert.ok(on > 0 && cleanup > on && off > cleanup, 'off in the same effect\'s cleanup, after the on');
  assert.equal(APP.split('socket.on(TOURNAMENT_SIT_OUT_WARNING_EVENT').length - 1, 1, 'registered once');
  assert.doesNotMatch(APP, /socket\.on\('tournamentSitOutWarning'/, 'by the shared constant');
});

test('App: timeout toast gated on the table\'s mySitOutLimit key; elimination toasts carry the removal wording', () => {
  const sit = between(APP, "socket.on('sitOutToggled', (data) => {", '// 2026-11-26 (owner orders 2026-11-25, FIX 2) — poker-server warns ONCE');
  assert.match(sit, /type: 'system', title: 'Sitting out'/);
  assert.match(sit, /message: timeoutSitOutText\(limitOn, data, tableSitOutLimit, now\)/, 'the payload\'s fields + that table\'s count reach the builder');
  assert.match(sit, /sitOutLimitEnforcedAt\(entry && entry\.gameState\) \|\| sitOutLimitEnforcedAt\(tsT\.gameState\)/);
  // The fallback count is THAT table's (its entry, else the table on screen only when it is that table).
  assert.match(sit, /String\(tsT\.gameState\.tableId\) === String\(data\.tableId\)\) \? tsT\.gameState : null;/);
  assert.match(sit, /const own = \(entry && entry\.gameState\) \|\| onScreen;\s*tableSitOutLimit = own \? own\.mySitOutLimit : null;/);
  assert.match(sit, /try \{ now = serverNow\(\); \} catch/, 'the server-corrected clock, as the warning handler');
  assertNoRedOrAmber(sit, 'sitOutToggled');
  const elsewhere = between(APP, 'const handleEliminatedToSpectator = (data) => {', "socket.on('eliminatedToSpectator', handleEliminatedToSpectator);");
  assert.match(elsewhere, /reason: data\?\.reason, handsSatOut: data\?\.handsSatOut, noShow: data\?\.noShow/, 'the lobby line gets the reason (+ noShow)');
  assert.match(elsewhere, /removedHands \? satOutRemovedElsewhereText\(data\?\.position, removedHands, satOutRemovedNoShow\(data\)\)/);
  assert.match(elsewhere, /`Your tournament has ended: you finished in position \$\{pos\}\.`/, 'a bust reads as today');
  const elim = between(APP, "socket.on('playerEliminated', (data) => {", "Round 6 (P-h') — the finished notice");
  assert.match(elim, /const removedHands = satOutRemovedHands\(data\);/);
  assert.match(elim, /satOutRemovedOwnLine\(name, data\?\.position, removedHands, undefined, satOutRemovedNoShow\(data\)\)\}\$\{prizeSuffix\(data\?\.prize\)\}/, 'direct / sign-in: + the prize');
  assert.match(elim, /reason: data\.reason, handsSatOut: data\.handsSatOut, noShow: data\.noShow/, 'the away seat\'s lobby line gets the reason (+ noShow)');
  assert.match(elim, /satOutRemovedRoomText\(null, data\?\.position, true\)/, 'his own room copy');
  assert.match(elim, /satOutRemovedRoomText\(data\.playerName, data\.position\)/, 'the room copy');
  assert.match(elim, /`You were eliminated \(\$\{pos\}\$\{getOrdinal\(pos\)\}\)`/, 'a bust reads as today');
  assert.match(elim, /`\$\{data\.playerName\} eliminated \(\$\{data\.position\}\$\{getOrdinal\(data\.position\)\}\)`/);
  for (const [seg, label] of [[elsewhere, 'eliminatedToSpectator'], [elim, 'playerEliminated']]) assertNoRedOrAmber(seg, label);
});

test('tournamentSeatStore + Return banner: lobby end line says removed; an away seat shows the warning line', () => {
  assert.match(SEAT_STORE, /export function noteTournamentOver\(\{ tournamentId, tableId, position, finished, room = false, reason, handsSatOut, noShow \} = \{\}\)/);
  assert.match(SEAT_STORE, /satOutRemovedOwnLine\(name, pos, removedHands, DEFAULT_NAME, satOutRemovedNoShow\(\{ reason, noShow \}\)\)/);
  assert.match(SEAT_STORE, /`\$\{name\}: you finished in position \$\{pos\}\.`/, 'a bust reads as today');
  assert.match(SEAT_STORE, /export function noteAwaySeatSitOutWarning\(data, now = Date\.now\(\)\)/);
  assert.match(SEAT_STORE, /if \(a\.tournamentId !== t\) return a;/, 'Z8: matched by tournamentId only');
  assert.match(SEAT_STORE, /sitOutWarning: \(prev && prev\.sitOutWarning\) \|\| null/, 'kept through a rebalance / sign-in update');
  const line = between(NOTICE, '{a.sitOutWarning ? (', ') : null}');
  assert.match(line, /className="tournament-return-sitout-limit"/);
  assertNoRedOrAmber(line, 'Return banner line');
});

// Review fix (2026-11-26): the sign-in 'tournamentFinishedForEntrant' of a
// removed player carries the reason; App passes it, and the store's lobby line
// lets the reason win over `finished`.
test('App: tournamentFinishedForEntrant toasts the removal line and passes the reason to the lobby line; CONTROL: today\'s finished text', () => {
  const fin = between(APP, 'const handleTournamentFinishedForEntrant = (data) => {', "socket.on('tournamentFinishedForEntrant', handleTournamentFinishedForEntrant);");
  assert.match(fin, /noteTournamentOver\(\{ tournamentId: tid, finished: true, position: place, reason: data\?\.reason, handsSatOut: data\?\.handsSatOut, noShow: data\?\.noShow \}\)/);
  assert.match(fin, /const removedLine = finishedForEntrantRemovalLine\(data, name\);/);
  assert.match(fin, /message: \(removedLine \|\| tournamentFinishedText\(name, place\)\) \+ prizeSuffix\(prize\),/, 'removal line, else today\'s text; + the prize either way');
  assert.equal((stripComments(fin).match(/addNotification\(/g) || []).length, 1, 'still one toast');
  assertNoRedOrAmber(fin, 'tournamentFinishedForEntrant');
  assert.match(APP, /satOutRemovedRoomText, finishedForEntrantRemovalLine,\n\} from '\.\/utils\/tournamentSitOut';/);
  // The room's finish frame is untouched: no reason there.
  assert.match(APP, /noteTournamentOver\(\{ tournamentId: data\?\.tournamentId, finished: true, position: myPlace, room: true \}\)/);
  assert.match(SEAT_STORE, /const removedHands = satOutRemovedHands\(\{ reason, handsSatOut \}\);\n\s*if \(removedHands\) \{/, 'the reason is read whatever `finished` says');
});

test('lobby line (the REAL tournamentSeatStore): a finished notice with the removal reason says removed; CONTROL: a plain finish reads as today', async () => {
  const STORE = await import(new URL('store/tournamentSeatStore.js', SRC_DIR).href);
  const warn = console.warn;
  console.warn = () => {};
  const keep = (tid, name) => {
    STORE.resetTournamentSeat();
    STORE.noteTournamentSeatKept({ tournamentId: tid, tableId: `tb-${tid}`, seatIndex: 3, tournamentName: name });
    assert.equal(STORE.useTournamentSeatStore.getState().awaySeats.length, 1, 'away seat kept');
  };
  const notice = () => STORE.useTournamentSeatStore.getState().notice;
  try {
    // The fix: finished + reason 'sat_out_limit'.
    keep('wq1', 'Weekly Qualifier - Nov 29');
    assert.equal(STORE.noteTournamentOver({ tournamentId: 'wq1', finished: true, position: 31, reason: 'sat_out_limit', handsSatOut: 30 }), true);
    assert.equal(notice(), 'Weekly Qualifier - Nov 29: you were removed for sitting out 30 hands in a row and finished in position 31.');
    assert.equal(STORE.useTournamentSeatStore.getState().noticeKind, 'finished');
    assert.equal(STORE.useTournamentSeatStore.getState().awaySeats.length, 0, 'the seat ended');
    keep('ol1', 'Online League - Sat, Nov 28');
    STORE.noteTournamentOver({ tournamentId: 'ol1', finished: true, position: 9, reason: 'sat_out_limit', handsSatOut: 22, noShow: true });
    assert.equal(notice(), 'Online League - Sat, Nov 28: you were removed because you were away the whole first hour, and finished in position 9.');
    // The same words the toast uses (one place, one wording).
    assert.equal(notice(), S.finishedForEntrantRemovalLine({ position: 9, reason: 'sat_out_limit', handsSatOut: 22, noShow: true }, 'Online League - Sat, Nov 28'));
    // Owner 2026-12-31: removed at the league's 20 (the league still runs): his own count.
    keep('ol1', 'Online League - Thu, Dec 31');
    STORE.noteTournamentOver({ tournamentId: 'ol1', position: 6, reason: 'sat_out_limit', handsSatOut: 20 });
    assert.equal(notice(), 'Online League - Thu, Dec 31: you were removed for sitting out 20 hands in a row and finished in position 6.');
    keep('ol1', 'Online League - Thu, Dec 31');
    STORE.noteTournamentOver({ tournamentId: 'ol1', reason: 'sat_out_limit', handsSatOut: 14, noShow: true });
    assert.equal(notice(), 'Online League - Thu, Dec 31: you were removed because you were away the whole first hour.', 'a no-show, place unknown');
    // CONTROL: a plain finish (today's per-entrant notice, the room's frame) - today's words.
    keep('wq1', 'Weekly Qualifier - Nov 29');
    STORE.noteTournamentOver({ tournamentId: 'wq1', finished: true, position: 31 });
    assert.equal(notice(), 'Weekly Qualifier - Nov 29 has finished: you placed 31st.');
    keep('wq1', 'Weekly Qualifier - Nov 29');
    STORE.noteTournamentOver({ tournamentId: 'wq1', finished: true, position: 31, room: true });
    assert.equal(notice(), 'Weekly Qualifier - Nov 29 has finished: you placed 31st.');
    // CONTROL: the cash reason is never a tournament removal.
    keep('wq1', 'Weekly Qualifier - Nov 29');
    STORE.noteTournamentOver({ tournamentId: 'wq1', finished: true, position: 31, reason: 'sit_out_limit', handsSatOut: 30 });
    assert.equal(notice(), 'Weekly Qualifier - Nov 29 has finished: you placed 31st.');
    // Unchanged: a bust, and a removal while the tournament still runs.
    keep('wq1', 'Weekly Qualifier - Nov 29');
    STORE.noteTournamentOver({ tournamentId: 'wq1', position: 31 });
    assert.equal(notice(), 'Weekly Qualifier - Nov 29: you finished in position 31.');
    keep('wq1', 'Weekly Qualifier - Nov 29');
    STORE.noteTournamentOver({ tournamentId: 'wq1', position: 31, reason: 'sat_out_limit', handsSatOut: 30 });
    assert.equal(notice(), 'Weekly Qualifier - Nov 29: you were removed for sitting out 30 hands in a row and finished in position 31.');
    // Another tournament's notice never writes over this seat (Z8).
    keep('wq1', 'Weekly Qualifier - Nov 29');
    assert.equal(STORE.noteTournamentOver({ tournamentId: 'other', finished: true, position: 2, reason: 'sat_out_limit', handsSatOut: 30 }), false);
    assert.equal(notice(), null);
    assert.equal(STORE.useTournamentSeatStore.getState().awaySeats.length, 1);
  } finally {
    console.warn = warn;
    STORE.resetTournamentSeat();
  }
});

test('GameHUD: sit-out note + AFK banner add the sentence; classes kept for APP Precision placement', () => {
  assert.match(HUD, /const sitOutLimitLine = onTournamentSeat \? sitOutLimitSentence\(gameState\?\.mySitOutLimit, serverNow\(\)\) : '';/);
  const banners = between(HUD, '{/* AFK "You\'re Away" indicator.', '{/* Missed Blinds Button');
  const afk = between(banners, '{isAFK && (', '{onTournamentSeat && sittingOutHere && !isAFK && (');
  const note = between(banners, '{onTournamentSeat && sittingOutHere && !isAFK && (', "}}>I'm back</button>\n        </div>\n      )}");
  assert.match(afk, /className=\{`afk-away-banner\$\{onTournamentSeat \? ' afk-away-banner--tournament' : ''\}`\}/);
  assert.match(afk, /\{onTournamentSeat && sitOutLimitLine \? <> <span className="tournament-sitout-limit">\{sitOutLimitLine\}<\/span><\/> : null\}/);
  assert.match(note, /className="afk-away-banner afk-away-banner--tournament tournament-sitout-note" role="status"/);
  assert.match(note, /\{sitOutLimitLine \? <> <span className="tournament-sitout-limit">\{sitOutLimitLine\}<\/span><\/> : null\}/);
  // The sentence sits INSIDE the note's text span (the skin's direct-child span:nth-child(2) rule).
  const textSpan = between(note, '<span>🪑</span>', '<button className="afk-back-btn"');
  assert.match(textSpan, /^<span>🪑<\/span>\s*<span>\s*\{`Sitting out — you stay dealt in: your blinds are posted and \$\{TOURNAMENT_SEAT_AWAY_ACTS_TEXT\}\.`\}/);
  assert.equal((textSpan.match(/<\/span>\s*\n\s*\{\/\* Review \(round 7\)/g) || []).length, 1, 'one text span, then the button');
  assertNoRedOrAmber(banners, 'away / sit-out banners');
});

test('GameHUD: the bust banner says removed for sitting out; a bust banner is unchanged', () => {
  assert.match(HUD, /prize: data\.prize, reason: data\.reason, handsSatOut: data\.handsSatOut, noShow: data\.noShow \}\);/);
  const bust = between(HUD, '{/* Eliminated banner */}', '{/* Tournament spectator controls */}');
  assert.match(bust, /\{bustBannerRemovalLine\(eliminatedPosition\) \? \(\s*<span className="tournament-bust-reason" style=\{\{ display: 'block' \}\}>\s*\{bustBannerRemovalLine\(eliminatedPosition\)\}/);
  assert.match(bust, /out of \{eliminatedPosition\.totalPlayers\} players/);
  assertNoRedOrAmber(bust, 'bust banner');
});

test('GameHUD: a held short table says so and offers no Deal now; the tournament clock is not used for it', () => {
  assert.match(HUD, /const shortTableHeld = shortTableHeldOf\(gameState\);/);
  const wait = between(HUD, ') : isWaiting ? (', ') : hasDrawPhase && isDrawPhase ? (');
  // 2026-12-08 - hand-for-hand's waiting line comes first (tests/broadcast/handForHandBanner.test.mjs);
  // the short-table line and today's line are unchanged behind it.
  assert.match(wait, /\{handForHandWaiting \|\| \(shortTableHeld \? SHORT_TABLE_WAITING_TEXT : \(phase === 'HandComplete' \? 'Starting next hand…' : 'Waiting for players…'\)\)\}/);
  const deal = between(wait, '{!tournamentHeld && !shortTableHeld && !handForHandWaiting && (', 'Deal now');
  assert.match(deal, /onClick=\{startHand\}/);
  assert.equal((stripComments(wait).match(/Deal now/g) || []).length, 1, 'one Deal now button, behind both holds');
  assertNoRedOrAmber(wait, 'waiting area');
  assert.doesNotMatch(readSrc('utils/tournamentClock.js'), /short_table/, 'FIX 1 never routes through the tournament clock');
});

test('canonical-features: every new event / visible string is locked and is a literal in src', () => {
  const tokens = [
    'tournamentSitOutWarning',
    'sat_out_limit',
    "You can't sit out more than {sitOutLimitHands} hands in a row.",
    "Your time ran out, so you're sitting out. Tap I'm back to play again. You can't sit out more than {hands} in a row.",
    'You have sat out',
    'hands or you will be removed from the tournament.',
    'Come back this hand or you will be removed.',
    'If you are still away when late entry closes, you will be removed.',
    'Removed for sitting out',
    ': you were removed for sitting out',
    'You were removed for sitting out',
    'tournament-sitout-limit',
    'tournament-bust-reason',
    'tournament-return-sitout-limit',
    'Waiting for players to be moved to this table.',
    'hand you are removed, the same as a bust: you finish in the next place.',
    'a table never plays with fewer than {minTablePlayers} players. It waits until players are moved to it.',
    // Review fix 2026-11-26.
    'Players move over from the other tables until it has {minTablePlayers}, then play starts there.',
    // Owner 2026-12-31: the league's two cases, his older first-hour order, and why a no-show was removed.
    LEAGUE_GONE_FIRST_HOUR,
    'If you are away or sitting out for {sitOutLimitHands} hands in a row, you are removed and finish in the next place.',
    LEAGUE_NOT_BEFORE_7,
    LEAGUE_NOTE_REMOVED,
    'because you were away the whole first hour',
    // Review fix 2026-11-26: the timeout toast while 7:00 PM MT is what decides (first hour / no-show).
    "Your time ran out, so you're sitting out. Tap I'm back to play again. If you are still away when late entry closes, you will be removed.",
    "Your time ran out, so you're sitting out. Tap I'm back to play again. Come back this hand or you will be removed.",
  ];
  // The replaced phrases are no longer locked (nor said): the arrival-based ones,
  // and (owner 2026-12-31) those of the 7:00 PM rule that never asked whether he had been there.
  const replaced = [
    'because you were still away when late entry closed',
    'because you were away from the start until late entry closed',
    'If you have not played a hand yet, you are never removed before 7:00 PM MT.',
    'If you have not played a hand yet, you have until late entry closes at 7:00 PM MT. If you are still away then, you are removed and finish in the next place.',
    "Once you have played a hand, you can't sit out more than",
    'hand you are removed and finish in the next place.',
    'Anyone who has not played a hand by the time late entry closes is removed if they are away then.',
    'Anyone still away when late entry closes is removed.',
    'If you are still away when late entry closes at 7:00 PM MT, you are removed and finish in the next place.',
    "Once you have taken your seat, you can't sit out more than",
  ];
  const lines = new Set(CANON.split(/\r?\n/));
  const all = ['utils/tournamentSitOut.js', 'App.jsx', 'components/game/GameHUD.jsx', 'components/ui/TournamentSeatNotice.jsx',
    'utils/qualifierList.js', 'content/qualifierRules.js', 'content/onlineLeagueRules.js'].map(readSrc).join('\n');
  for (const t of tokens) {
    assert.ok(lines.has(t), `canonical-features.txt lacks: ${t}`);
    assert.ok(all.includes(t), `not a literal in src: ${t}`);
  }
  const code = stripComments(all);
  for (const gone of replaced) {
    assert.equal(lines.has(gone), false, `stale token: ${gone}`);
    assert.equal(code.includes(gone), false, `still said: ${gone}`);
  }
  // Review fix 2026-12-31: three places say "You can't sit out more than" (the
  // weekly rules line, the timeout toast, the warning's fallback), so a lock on
  // those words alone let the toast lose the server's number unseen. Each lock
  // line that holds them stands for ONE place.
  const sitOutLocks = [...lines].filter((l) => !l.startsWith('#') && l.includes("can't sit out more than"));
  assert.equal(sitOutLocks.length, 2, `the weekly line and the toast: ${sitOutLocks.join(' | ')}`);
  for (const l of sitOutLocks) assert.equal(code.split(l).length - 1, 1, `locks exactly one place: ${l}`);
  // The earlier locks stay.
  for (const keep of ["Your time ran out, so you're sitting out.", 'tournament-sitout-note', 'afk-away-banner--tournament',
    'is still seated and blinded out until they arrive', 'you are still seated and blinded out.']) {
    assert.ok(lines.has(keep), `lock kept: ${keep}`);
  }
});
