// 2026-12-11 (player discipline step 9, the .online local-ban clean-up;
// P9-SPEC.md section 6 + the OWNER DEFAULT of 2026-12-14: the main-record
// mirror is a NOTE only). The admin dashboard's Ban / IP Ban / Unban / Kick and
// the new "Add to main record" open a reason + confirm sheet and send ONE
// request; every server-dependent line waits for a field an older poker-server
// never sends (masterUserId, banKind, localBanMirrors, mirror, banSaved).
// node:test, no new dependency; loads the REAL pure module + static guards on
// the JSX / CSS. Invented ids only (no real account).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { isRedHue } from '../../src/utils/noRedHue.js';

const SRC_DIR = new URL('../../src/', import.meta.url);
const ROOT_DIR = new URL('../../', import.meta.url);
const readSrc = (rel) => fs.readFileSync(new URL(rel, SRC_DIR), 'utf8');
const count = (text, needle) => text.split(needle).length - 1;
const stripComments = (src) => src
  .replace(/\/\*[\s\S]*?\*\//g, ' ')
  .replace(/\{\/\*[\s\S]*?\*\/\}/g, ' ')
  .replace(/(^|[^:'"`\\])\/\/[^\n]*/g, '$1');

const T = await import(new URL('utils/localBanTools.js', SRC_DIR).href);

// An invented master id (no real account) and its URL.
const MID = '0f1e2d3c-4b5a-4968-8776-a5b4c3d2e1f0';
const MID_URL = `https://admin.americanpub.poker/users/${MID}`;

// ── constants ──────────────────────────────────────────────────────────────

test('constants: the limits, the modes, their events and their answers', () => {
  assert.equal(T.LOCAL_BAN_REASON_MAX, 500);
  assert.equal(T.ADMIN_PROFILE_BASE, 'https://admin.americanpub.poker/users/');
  assert.equal(T.LOCAL_BAN_TIMEOUT_MS, 8000);
  assert.equal(T.LOCAL_BAN_NO_ANSWER_TEXT, 'No answer from the game server. Check the list before trying again.');
  assert.deepEqual(T.SHEET_MODES, ['ban', 'ip_ban', 'unban', 'kick', 'mirror']);
  assert.deepEqual(T.EVENT_FOR, { ban: 'banUser', ip_ban: 'adminIPBan', unban: 'unbanUser', kick: 'adminKickPlayer', mirror: 'adminMirrorLocalBan' });
  assert.deepEqual(T.RESULT_EVENT_FOR, { ban: 'userBanned', ip_ban: 'adminIPBanResult', unban: 'userUnbanned', kick: 'adminKickResult', mirror: 'adminMirrorLocalBanResult' });
  assert.deepEqual(T.LOCAL_BAN_RESULT_EVENTS, ['userBanned', 'userUnbanned', 'adminIPBanResult', 'adminKickResult', 'adminMirrorLocalBanResult']);
  assert.equal(T.SAVING_TEXT, 'Saving...');
  assert.equal(T.CANCEL_TEXT, 'Cancel');
  assert.equal(T.SUSPEND_IN_ADMIN_TEXT, 'Suspend with notice in the admin app');
  assert.equal(T.ADD_TO_RECORD_TEXT, 'Add to main record');
  assert.equal(T.BANNED_ONLY_TEXT, 'Banned only');
});

// ── the sheet copy, byte for byte (P9-SPEC.md section 6 + OWNER DEFAULT) ────

const BAN_HEAD = "This blocks the account on americanpubpoker.online only: they can't sign in or play here. Bar games are not affected.";
const BAN_NOTE = 'It is added to their main record as a note, with no rule and no message to the player. The note blocks nothing outside americanpubpoker.online.';
const NOT_LINKED = 'This .online account is not linked to an American Pub Poker account, so it is not added to a main record.';
const IP_TAIL = "It also blocks the IP addresses they are connected from until the game server restarts. Everyone on the same network (a bar's Wi-Fi) is blocked too.";

test('sheetCopy: the five modes for a linked account, byte for byte (note-only mirror copy)', () => {
  const c = (mode) => T.sheetCopy(mode, { name: 'Stacy L.', linked: true });
  assert.deepEqual(c('ban'), {
    title: 'Ban Stacy L. from americanpubpoker.online',
    body: `${BAN_HEAD} ${BAN_NOTE}`,
    reasonLabel: 'Reason (required, staff only)', reasonRequired: true, confirm: 'Ban from .online',
  });
  assert.equal(c('ban').body, "This blocks the account on americanpubpoker.online only: they can't sign in or play here. Bar games are not affected. It is added to their main record as a note, with no rule and no message to the player. The note blocks nothing outside americanpubpoker.online.");
  assert.deepEqual(c('ip_ban'), {
    title: 'IP ban Stacy L.',
    body: `${BAN_HEAD} ${BAN_NOTE} ${IP_TAIL}`,
    reasonLabel: 'Reason (required, staff only)', reasonRequired: true, confirm: 'IP ban',
  });
  assert.deepEqual(c('unban'), {
    title: 'Unban Stacy L. on americanpubpoker.online',
    body: 'They can sign in and play on americanpubpoker.online again. The note this tool added to their main record is closed too. A suspension given in the admin app stays until it is lifted there.',
    reasonLabel: 'Reason (required, staff only)', reasonRequired: true, confirm: 'Unban',
  });
  assert.deepEqual(c('kick'), {
    title: 'Kick Stacy L.',
    body: 'This signs them out of americanpubpoker.online and takes them off their tables: cash chips go back to their bank, and a tournament seat they are playing is disqualified. They can sign in again.',
    reasonLabel: 'Reason (optional, staff only)', reasonRequired: false, confirm: 'Kick',
  });
  assert.deepEqual(c('mirror'), {
    title: "Add this .online ban to Stacy L.'s main record",
    body: 'It shows on their main record as a note, with no rule and no message to the player. Nothing changes on americanpubpoker.online.',
    reasonLabel: 'Reason (required, staff only)', reasonRequired: true, confirm: 'Add to main record',
  });
});

test('sheetCopy: not linked replaces the main-record sentences; an older server (no field) says nothing about a record', () => {
  const off = (mode) => T.sheetCopy(mode, { name: 'Stacy L.', linked: false });
  assert.equal(off('ban').body, `${BAN_HEAD} ${NOT_LINKED}`);
  assert.equal(off('ip_ban').body, `${BAN_HEAD} ${NOT_LINKED} ${IP_TAIL}`);
  // unban / kick / mirror do not depend on the link
  for (const m of ['unban', 'kick', 'mirror']) assert.deepEqual(off(m), T.sheetCopy(m, { name: 'Stacy L.', linked: true }));
  for (const linked of [null, undefined]) {
    assert.equal(T.sheetCopy('ban', { name: 'Stacy L.', linked }).body, BAN_HEAD);
    assert.equal(T.sheetCopy('ip_ban', { name: 'Stacy L.', linked }).body, `${BAN_HEAD} ${IP_TAIL}`);
  }
  // the old "suspension" wording never ships (OWNER DEFAULT: a note only)
  for (const m of T.SHEET_MODES) {
    for (const linked of [true, false, null]) {
      const s = T.sheetCopy(m, { name: 'X', linked });
      assert.ok(!/suspension with no rule|\.online-only suspension|is lifted too/.test(s.body), `${m}: ${s.body}`);
    }
  }
  assert.equal(T.sheetCopy('bogus', { name: 'X', linked: true }), null);
  assert.equal(T.sheetCopy('ban').title, 'Ban this player from americanpubpoker.online', 'no name');
  assert.equal(T.sheetCopy('kick', { name: '   ' }).title, 'Kick this player');
});

// ── adminProfileUrl (the 10-15 uuid lesson: every spelling, one URL) ────────

test('adminProfileUrl: every uuid spelling -> one lower-case hyphenated URL; anything else -> null', () => {
  const spellings = [
    MID,
    MID.toUpperCase(),
    MID.replace(/-/g, ''),
    MID.replace(/-/g, '').toUpperCase(),
    `{${MID}}`,
    `{${MID.toUpperCase()}}`,
    MID.replace(/-/g, '').replace(/(.{4})(?=.)/g, '$1-'),
    '0F1e2D3c-4B5a-4968-8776-A5b4C3d2E1f0',
  ];
  for (const s of spellings) assert.equal(T.adminProfileUrl(s), MID_URL, s);
  const refused = [
    null, undefined, 42, {}, [], '', ' ', `${MID} `, ` ${MID}`, MID.slice(0, -1), `${MID}0`, `-${MID}`, `${MID}-`,
    MID.replace('-', '--'), MID.replace('f', 'g'), `{${MID}`, `${MID}}`, `{{${MID}}}`, MID.replace(/-/g, ' '), 'not-a-uuid', '12',
  ];
  for (const s of refused) assert.equal(T.adminProfileUrl(s), null, String(s));
});

// ── the fields a newer server adds ─────────────────────────────────────────

test('banKindOf / nameOf / linkedOf', () => {
  assert.equal(T.banKindOf({ banned: true, banKind: 'merged' }), 'merged');
  assert.equal(T.banKindOf({ banned: true, banKind: 'retired' }), 'retired');
  assert.equal(T.banKindOf({ banned: true, banKind: 'ban' }), 'ban');
  assert.equal(T.banKindOf({ banned: false, banKind: null }), null);
  assert.equal(T.banKindOf({ banned: true }), 'ban', 'an older server: banned');
  assert.equal(T.banKindOf({ banned: false }), null);
  assert.equal(T.banKindOf({ banned: true, banKind: 'weird' }), 'ban', 'an unknown kind falls back to banned');
  assert.equal(T.banKindOf(null), null);

  assert.equal(T.nameOf({ username: 'm:0f1e', displayName: 'Stacy L.' }), 'Stacy L.');
  assert.equal(T.nameOf({ username: 'm:0f1e', displayName: '   ' }), 'm:0f1e');
  assert.equal(T.nameOf({ username: 'm:0f1e', displayName: null }), 'm:0f1e');
  assert.equal(T.nameOf({ username: 'm:0f1e' }), 'm:0f1e');
  assert.equal(T.nameOf({}), '');
  assert.equal(T.nameOf(null), '');

  assert.equal(T.linkedOf({ id: 3 }), null, 'an older server: no field');
  assert.equal(T.linkedOf(null), null);
  assert.equal(T.linkedOf({ masterUserId: null }), false);
  assert.equal(T.linkedOf({ masterUserId: '' }), false);
  assert.equal(T.linkedOf({ masterUserId: '  ' }), false);
  assert.equal(T.linkedOf({ masterUserId: MID }), true);
});

// ── the request ────────────────────────────────────────────────────────────

test('localBanPayload: one event per mode with the trimmed reason', () => {
  assert.deepEqual(T.localBanPayload('ban', 12, '  cheating in chat  '), { event: 'banUser', payload: { userId: 12, reason: 'cheating in chat' } });
  assert.deepEqual(T.localBanPayload('ip_ban', '12', 'x'), { event: 'adminIPBan', payload: { userId: 12, reason: 'x' } });
  assert.deepEqual(T.localBanPayload('unban', 12, 'appeal'), { event: 'unbanUser', payload: { userId: 12, reason: 'appeal' } });
  assert.deepEqual(T.localBanPayload('kick', 12, 'stuck seat'), { event: 'adminKickPlayer', payload: { userId: 12, reason: 'stuck seat' } });
  assert.deepEqual(T.localBanPayload('kick', 12, ''), { event: 'adminKickPlayer', payload: { userId: 12, reason: '' } }, 'Kick: optional');
  assert.deepEqual(T.localBanPayload('kick', 12, undefined), { event: 'adminKickPlayer', payload: { userId: 12, reason: '' } });
  assert.deepEqual(T.localBanPayload('mirror', 12, 'old ban'), { event: 'adminMirrorLocalBan', payload: { userId: 12, reason: 'old ban' } });
});

test('localBanPayload: a bad id, a missing reason and a long reason are refused in words', () => {
  for (const bad of [0, -1, 1.5, NaN, Infinity, 2 ** 60, 'abc', '', ' ', '1e3', '0x10', null, undefined, true, [5], {}]) {
    for (const m of T.SHEET_MODES) assert.deepEqual(T.localBanPayload(m, bad, 'why'), { error: 'Pick a player first.' }, `${m} ${String(bad)}`);
  }
  for (const m of ['ban', 'ip_ban', 'unban', 'mirror']) {
    for (const empty of ['', '   ', '\n\t', null, undefined, 7]) assert.deepEqual(T.localBanPayload(m, 12, empty), { error: 'Say why (staff only).' }, m);
  }
  const at = 'a'.repeat(500);
  assert.deepEqual(T.localBanPayload('ban', 12, at), { event: 'banUser', payload: { userId: 12, reason: at } });
  assert.deepEqual(T.localBanPayload('ban', 12, `  ${at}  `), { event: 'banUser', payload: { userId: 12, reason: at } }, 'trimmed first');
  for (const m of T.SHEET_MODES) assert.deepEqual(T.localBanPayload(m, 12, 'a'.repeat(501)), { error: 'The reason is longer than 500 characters.' }, m);
  assert.deepEqual(T.localBanPayload('bogus', 12, 'why'), { error: 'Action failed' });
});

test('optimisticBanPatch: the same optimistic banned update as before; banKind follows only when the server sends it', () => {
  const old = { id: 5, banned: false };
  assert.deepEqual(T.optimisticBanPatch(old, 'ban'), { id: 5, banned: true });
  assert.deepEqual(T.optimisticBanPatch(old, 'ip_ban'), { id: 5, banned: true });
  assert.deepEqual(T.optimisticBanPatch({ id: 5, banned: true }, 'unban'), { id: 5, banned: false });
  assert.equal(T.optimisticBanPatch(old, 'kick'), old, 'kick changes nothing');
  assert.equal(T.optimisticBanPatch(old, 'mirror'), old, 'mirror changes nothing');
  assert.deepEqual(T.optimisticBanPatch({ id: 5, banned: false, banKind: null }, 'ban'), { id: 5, banned: true, banKind: 'ban' });
  assert.deepEqual(T.optimisticBanPatch({ id: 5, banned: true, banKind: 'ban' }, 'unban'), { id: 5, banned: false, banKind: null });
  assert.deepEqual(T.optimisticBanPatch({ id: 5, banned: true, banKind: 'merged' }, 'unban'), { id: 5, banned: false, banKind: 'merged' }, 'a system kind stays');
});

// ── the answers ────────────────────────────────────────────────────────────

test('resultText: every answer, every mirror tail, and the older-server shapes', () => {
  // userBanned
  assert.equal(T.resultText('userBanned', { userId: 12 }), 'Banned on .online.', 'an older server: no success, no mirror');
  assert.equal(T.resultText('userBanned', { success: true, userId: 12, mirror: 'queued' }), 'Banned on .online. Adding it to their main record.');
  assert.equal(T.resultText('userBanned', { success: true, userId: 12, mirror: 'not_linked' }), 'Banned on .online. This account is not linked to a main record.');
  assert.equal(T.resultText('userBanned', { success: true, userId: 12, mirror: 'actor_not_linked' }), 'Banned on .online. Your admin session is not linked, so it was not added to their main record.');
  assert.equal(T.resultText('userBanned', { success: true, userId: 12, mirror: 'enqueue_failed' }), 'Banned on .online. It was not added to their main record: use Add to main record later.');
  assert.equal(T.resultText('userBanned', { success: true, userId: 12, mirror: 'something_new' }), 'Banned on .online.');
  assert.equal(T.resultText('userBanned', { success: false, code: 'ban_not_saved', error: 'The ban was not saved. Try again.' }), 'The ban was not saved. Try again.');
  // userUnbanned
  assert.equal(T.resultText('userUnbanned', { userId: 12 }), 'Unbanned on .online.');
  assert.equal(T.resultText('userUnbanned', { success: true, userId: 12, mirror: 'queued' }), 'Unbanned on .online. Lifting it on their main record.');
  assert.equal(T.resultText('userUnbanned', { success: true, userId: 12, mirror: 'not_needed' }), 'Unbanned on .online.');
  assert.equal(T.resultText('userUnbanned', { success: false, code: 'system_ban', error: 'This account was closed by an account merge or retired. It stays banned.' }),
    'This account was closed by an account merge or retired. It stays banned.');
  // adminIPBanResult
  assert.equal(T.resultText('adminIPBanResult', { success: true, userId: 12, ipsBanned: 2, awayTournamentEntriesDisqualified: 0 }), 'IP ban done: 2 IP address(es) blocked.', 'an older server');
  assert.equal(T.resultText('adminIPBanResult', { success: true, userId: 12, ipsBanned: 0, banSaved: true, mirror: 'queued' }), 'IP ban done: 0 IP address(es) blocked. Adding it to their main record.');
  assert.equal(T.resultText('adminIPBanResult', { success: true, userId: 12, ipsBanned: 1, banSaved: false }), 'IP ban done: 1 IP address(es) blocked. The account ban was not saved: press Ban to try again.');
  assert.equal(T.resultText('adminIPBanResult', { success: true, ipsBanned: 'x' }), 'IP ban done: 0 IP address(es) blocked.');
  assert.equal(T.resultText('adminIPBanResult', { success: true, ipsBanned: 3, banSaved: true, mirror: 'actor_not_linked' }),
    'IP ban done: 3 IP address(es) blocked. Your admin session is not linked, so it was not added to their main record.');
  // kick / mirror
  assert.equal(T.resultText('adminKickResult', { success: true, userId: 12, kicked: 1 }), 'Kicked.');
  assert.equal(T.resultText('adminMirrorLocalBanResult', { success: true, userId: 12, mirror: 'queued' }), 'Adding it to their main record.');
  assert.equal(T.resultText('adminMirrorLocalBanResult', { success: false, code: 'already_mirrored', error: 'It is already on their main record.' }), 'It is already on their main record.');
  // any refusal without a sentence
  for (const e of T.LOCAL_BAN_RESULT_EVENTS) {
    assert.equal(T.resultText(e, { success: false }), 'Action failed', e);
    assert.equal(T.resultText(e, { success: false, error: '   ' }), 'Action failed', e);
  }
  assert.equal(T.resultText('adminKickResult', { success: false, error: 'x'.repeat(400) }).length, 300, 'capped');
  assert.equal(T.resultText('userBanned', null), 'Banned on .online.');
});

test('sheetAfterResult: only the sheet that sent, same mode and player; success closes, a refusal keeps it open', () => {
  const sent = { mode: 'ban', userId: 12, sent: true, pendingId: 3, error: '' };
  assert.equal(T.sheetAfterResult(sent, 'userBanned', { success: true, userId: 12, mirror: 'queued' }), null);
  assert.equal(T.sheetAfterResult(sent, 'userBanned', { userId: 12 }), null, 'an older server success');
  assert.equal(T.sheetAfterResult(sent, 'userBanned', { userId: '12' }), null);
  assert.deepEqual(T.sheetAfterResult(sent, 'userBanned', { success: false, userId: 12, code: 'ban_not_saved', error: 'The ban was not saved. Try again.' }),
    { ...sent, pendingId: 0, error: 'The ban was not saved. Try again.' });
  assert.deepEqual(T.sheetAfterResult(sent, 'userBanned', { success: false, userId: null, code: 'invalid_user', error: 'Pick a player first.' }),
    { ...sent, pendingId: 0, error: 'Pick a player first.' }, 'a refusal with no id is still this sheet');
  assert.equal(T.sheetAfterResult(sent, 'userBanned', { success: true, userId: 99 }), sent, 'another player');
  assert.equal(T.sheetAfterResult(sent, 'adminIPBanResult', { success: true, userId: 12 }), sent, 'another mode');
  const fresh = { ...sent, sent: false, pendingId: 0 };
  assert.equal(T.sheetAfterResult(fresh, 'userBanned', { success: true, userId: 12 }), fresh, 'a sheet that sent nothing ignores a late answer');
  assert.equal(T.sheetAfterResult(null, 'userBanned', { success: true }), null);
  for (const mode of T.SHEET_MODES) {
    const s = { mode, userId: 7, sent: true, pendingId: 1, error: '' };
    assert.equal(T.sheetAfterResult(s, T.RESULT_EVENT_FOR[mode], { success: true, userId: 7 }), null, mode);
  }
});

// 2026-12-14 (step 9 review F17) - an unban whose mirror failed leaves any
// open main-record note open and nothing on the game server closes it later:
// the staff toast says so. 'queued' / 'not_needed' / an older server unchanged.
// Fix round 2 (G05): the server does not say whether a note IS open (a ban
// that was never added left none), so the tail is conditional, and an account
// with no main record ('not_linked') gets no tail at all.
test('F17 / G05: resultText userUnbanned - a failed unban mirror tells staff to close a note IF there is one', () => {
  const tail = ' If their main record has a .online ban note, close it in the admin app.';
  for (const mirror of ['enqueue_failed', 'actor_not_linked']) {
    assert.equal(T.resultText('userUnbanned', { success: true, userId: 12, mirror }), `Unbanned on .online.${tail}`, mirror);
  }
  // G05: never linked = no main record, no note: nothing claimed about one
  assert.equal(T.resultText('userUnbanned', { success: true, userId: 12, mirror: 'not_linked' }), 'Unbanned on .online.');
  for (const mirror of ['enqueue_failed', 'not_linked', 'actor_not_linked', 'queued', 'not_needed']) {
    assert.ok(!T.resultText('userUnbanned', { success: true, userId: 12, mirror }).includes('was not closed'), `no definite claim: ${mirror}`);
  }
  assert.equal(T.resultText('userUnbanned', { success: true, userId: 12, mirror: 'queued' }), 'Unbanned on .online. Lifting it on their main record.');
  assert.equal(T.resultText('userUnbanned', { success: true, userId: 12, mirror: 'not_needed' }), 'Unbanned on .online.');
  assert.equal(T.resultText('userUnbanned', { success: true, userId: 12, mirror: null }), 'Unbanned on .online.');
  assert.equal(T.resultText('userUnbanned', { userId: 12 }), 'Unbanned on .online.', 'the live server (55f11a8): no mirror field');
  assert.equal(T.resultText('userUnbanned', { success: false, code: 'unban_not_saved', error: 'The unban was not saved. Try again.' }), 'The unban was not saved. Try again.');
  // the ban tails are unchanged
  assert.equal(T.resultText('userBanned', { success: true, userId: 12, mirror: 'enqueue_failed' }), 'Banned on .online. It was not added to their main record: use Add to main record later.');
  assert.ok(T.resultText('userUnbanned', { success: true, mirror: 'enqueue_failed' }).length <= 300);
});

// 2026-12-14 (step 9 review F22) - an IP ban whose account ban was not saved
// is not a success: the blue toast, and the sheet stays open (reason kept)
// with the toast sentence. The live server (55f11a8) never sends banSaved.
test('F22: answerOk / sheetAfterResult - banSaved false is not a success and keeps the sheet open', () => {
  assert.equal(T.answerOk({ success: true, userId: 12, ipsBanned: 1, banSaved: false }), false);
  assert.equal(T.answerOk({ success: false, error: 'x' }), false);
  assert.equal(T.answerOk({ success: true, userId: 12, ipsBanned: 1, banSaved: true }), true);
  assert.equal(T.answerOk({ success: true, userId: 12, ipsBanned: 2, awayTournamentEntriesDisqualified: 0 }), true, 'the live server IP ban');
  assert.equal(T.answerOk({ userId: 12 }), true, 'the live server ban / unban');
  assert.equal(T.answerOk(null), true);
  assert.equal(T.answerOk(undefined), true);
  const ipSheet = { mode: 'ip_ban', userId: 12, sent: true, pendingId: 4, error: '' };
  const notSaved = { success: true, userId: 12, ipsBanned: 1, banSaved: false };
  // Fix round 2 (G07): the kept IP Ban sheet names ITS confirm (it runs the IP
  // ban again with the reason still typed, which saves the account ban too);
  // the toast keeps the spec's "press Ban" (the drawer's Ban, a new sheet).
  assert.deepEqual(T.sheetAfterResult(ipSheet, 'adminIPBanResult', notSaved),
    { ...ipSheet, pendingId: 0, error: 'IP ban done: 1 IP address(es) blocked. The account ban was not saved: press IP ban below to try again.' });
  assert.equal(T.resultText('adminIPBanResult', notSaved), 'IP ban done: 1 IP address(es) blocked. The account ban was not saved: press Ban to try again.', 'the toast: spec text, unchanged');
  assert.ok(!T.sheetAfterResult(ipSheet, 'adminIPBanResult', notSaved).error.includes('press Ban'), 'the sheet never sends staff to the drawer\'s Ban');
  assert.equal(T.sheetCopy('ip_ban', { name: 'X', linked: true }).confirm, 'IP ban', 'the sentence names the sheet\'s own confirm');
  assert.ok(T.sheetErrorText('adminIPBanResult', notSaved).includes(`press ${T.sheetCopy('ip_ban', {}).confirm} below`));
  // every other kept-open sentence is the toast's
  assert.equal(T.sheetErrorText('adminIPBanResult', { success: false, userId: 12, error: 'Pick a player first.' }), 'Pick a player first.');
  assert.equal(T.sheetErrorText('userBanned', { success: false, userId: 12, error: 'The ban was not saved. Try again.' }), 'The ban was not saved. Try again.');
  assert.equal(T.sheetErrorText('adminIPBanResult', { success: false, banSaved: false }), 'Action failed', 'a refusal is a refusal');
  assert.equal(T.sheetErrorText('adminIPBanResult', { success: true, ipsBanned: 2, banSaved: true }), T.resultText('adminIPBanResult', { success: true, ipsBanned: 2, banSaved: true }));
  assert.equal(T.sheetErrorText('adminIPBanResult', null), T.resultText('adminIPBanResult', null));
  assert.equal(T.sheetAfterResult(ipSheet, 'adminIPBanResult', { success: true, userId: 12, ipsBanned: 1, banSaved: true, mirror: 'queued' }), null);
  assert.equal(T.sheetAfterResult(ipSheet, 'adminIPBanResult', { success: true, userId: 12, ipsBanned: 2, awayTournamentEntriesDisqualified: 0 }), null, 'the live server');
  assert.equal(T.sheetAfterResult(ipSheet, 'adminIPBanResult', { ...notSaved, userId: 99 }), ipSheet, 'another player');
  // the dashboard's toast colour comes from answerOk
  const dash = stripComments(readSrc('components/ui/AdminDashboard.jsx'));
  const handler = dash.slice(dash.indexOf('const onLocalBanResult = (event, res) => {'), dash.indexOf('const localBanHandlers'));
  assert.ok(handler.includes('setActionMsg({ ok: answerOk(res), text: resultText(event, res) })'));
  assert.ok(!handler.includes('ok: !(res && res.success === false)'));
});

test('answersRequest: the mode\'s answer event and the same player (no id counts)', () => {
  const req = { mode: 'unban', userId: 12 };
  assert.equal(T.answersRequest(req, 'userUnbanned', { success: true, userId: 12 }), true);
  assert.equal(T.answersRequest(req, 'userUnbanned', { userId: '12' }), true);
  assert.equal(T.answersRequest(req, 'userUnbanned', { success: false, userId: null }), true);
  assert.equal(T.answersRequest(req, 'userUnbanned', {}), true);
  assert.equal(T.answersRequest(req, 'userUnbanned', { userId: 13 }), false);
  assert.equal(T.answersRequest(req, 'userBanned', { userId: 12 }), false);
  assert.equal(T.answersRequest(null, 'userUnbanned', { userId: 12 }), false);
  for (const mode of T.SHEET_MODES) assert.equal(T.answersRequest({ mode, userId: 7 }, T.RESULT_EVENT_FOR[mode], { userId: 7 }), true, mode);
});

// 2026-12-14 (step 9 review F21) - no answer in 8 s: the row goes back to what
// it was before the confirm (unless a fresh list came in), and the list is
// asked for again.
test('F21: banFieldsBefore / restoreBanFields / usersAfterNoAnswer put the guessed row back', () => {
  // live server rows (no banKind)
  assert.deepEqual(T.banFieldsBefore({ id: 5, banned: false, chips: 9 }, 'ban'), { banned: false });
  assert.deepEqual(T.banFieldsBefore({ id: 5, banned: false }, 'ip_ban'), { banned: false });
  assert.deepEqual(T.banFieldsBefore({ id: 6, banned: true }, 'unban'), { banned: true });
  // step-9 rows (banKind)
  assert.deepEqual(T.banFieldsBefore({ id: 6, banned: true, banKind: 'ban' }, 'unban'), { banned: true, banKind: 'ban' });
  assert.deepEqual(T.banFieldsBefore({ id: 5, banned: false, banKind: null }, 'ban'), { banned: false, banKind: null });
  // nothing to put back
  assert.equal(T.banFieldsBefore({ id: 5, banned: false }, 'kick'), null);
  assert.equal(T.banFieldsBefore({ id: 5, banned: true }, 'mirror'), null);
  assert.equal(T.banFieldsBefore(undefined, 'ban'), null);
  // round trip: patch then restore = the row as it was
  for (const [row, mode] of [
    [{ id: 5, banned: false, chips: 1 }, 'ban'],
    [{ id: 5, banned: false }, 'ip_ban'],
    [{ id: 6, banned: true, banKind: 'ban', masterUserId: MID }, 'unban'],
    [{ id: 5, banned: false, banKind: null }, 'ban'],
  ]) {
    const before = T.banFieldsBefore(row, mode);
    assert.deepEqual(T.restoreBanFields(T.optimisticBanPatch(row, mode), before), row, `${mode} round trip`);
  }
  assert.equal(T.restoreBanFields({ id: 5 }, null).id, 5);
  // the list
  const users = [{ id: 5, banned: true }, { id: 6, banned: true, banKind: 'ban' }];
  const req = { mode: 'ban', userId: 5, before: { banned: false }, statsSeq: 3 };
  assert.deepEqual(T.usersAfterNoAnswer(users, req, 3), [{ id: 5, banned: false }, users[1]], 'put back');
  assert.equal(T.usersAfterNoAnswer(users, req, 4), users, 'a fresh list came in: it already shows the server');
  assert.equal(T.usersAfterNoAnswer(users, { ...req, before: null }, 3), users, 'kick / mirror');
  assert.equal(T.usersAfterNoAnswer(users, null, 3), users);
  assert.equal(T.usersAfterNoAnswer(null, req, 3), null);
  // "Banned only": an Unban with no answer brings the row back into the filtered list
  const unbanReq = { mode: 'unban', userId: 6, before: { banned: true, banKind: 'ban' }, statsSeq: 1 };
  const guessed = [{ id: 5, banned: false, banKind: null }, T.optimisticBanPatch(users[1], 'unban')];
  assert.equal(guessed.filter(T.isBannedOnlyRow).length, 0);
  assert.equal(T.usersAfterNoAnswer(guessed, unbanReq, 1).filter(T.isBannedOnlyRow).length, 1);
});

test('F21 static: the no-answer timer puts the row back and asks for the list; an answer stops it', () => {
  const dash = stripComments(readSrc('components/ui/AdminDashboard.jsx'));
  const confirmFn = dash.slice(dash.indexOf('const confirmBanSheet = (reason) => {'), dash.indexOf('const handleToggleAdmin'));
  assert.ok(confirmFn.length > 200, 'the confirm handler was found');
  // `before` and the list count are read BEFORE the optimistic update
  const beforeAt = confirmFn.indexOf('banFieldsBefore(users.find((u) => u.id === sheet.userId), sheet.mode)');
  const patchAt = confirmFn.indexOf('optimisticBanPatch(u, sheet.mode)');
  assert.ok(beforeAt > 0 && beforeAt < patchAt, 'saved before the optimistic update');
  assert.ok(confirmFn.includes('const statsSeq = statsSeqRef.current;'));
  assert.ok(confirmFn.includes('pendingRequests.set(requestId, { mode: sheet.mode, userId: sheet.userId, before, statsSeq, timerId });'));
  // the timer: the sheet sentence, then (only for a request still waiting) the row put back + the list asked for
  const timerFn = confirmFn.slice(confirmFn.indexOf('const timerId = setTimeout(() => {'), confirmFn.indexOf('}, LOCAL_BAN_TIMEOUT_MS);'));
  assert.ok(timerFn.includes('s.pendingId === requestId ? { ...s, pendingId: 0, error: LOCAL_BAN_NO_ANSWER_TEXT }'));
  assert.ok(timerFn.includes('const request = pendingRequests.get(requestId);') && timerFn.includes('if (!request) return;'), 'same requestId only');
  assert.ok(timerFn.includes('setUsers((p) => usersAfterNoAnswer(p, request, statsSeqNow))'));
  assert.ok(timerFn.includes("getSocket()?.emit('getAdminStats')"), 'asks for the list again');
  assert.ok(!confirmFn.includes('clearTimeout('), 'a new request never drops an older request\'s clean-up');
  // an answer settles its request; unmount clears every timer
  const handler = dash.slice(dash.indexOf('const onLocalBanResult = (event, res) => {'), dash.indexOf('const localBanHandlers'));
  assert.ok(handler.includes('if (answersRequest(request, event, res)) { clearTimeout(request.timerId); banPending.delete(rid); break; }'));
  assert.ok(dash.includes('banPending.forEach((request) => clearTimeout(request.timerId));'));
  assert.ok(dash.includes('const closeBanSheet = () => setBanSheet(null);'));
  // the list count moves only when a real list replaces the rows
  assert.match(dash, /if \(data\.error\) \{ setIsAdmin\(false\); setLoading\(false\); return; \}\s*statsSeqRef\.current \+= 1;\s*setIsAdmin\(true\); setStats\(data\); setUsers\(data\.users \|\| \[\]\);/);
});

// Fix round 2 (G06): the F21 timer's re-ask meets the server's "admin check
// unavailable" refusal (live 55f11a8 and step 9: adminStats { error:
// 'Access denied', code: adminGate.reason }). That is not a "not an admin"
// answer: the list stays, with a blue note; only a definite answer shows
// Access denied.
test('G06: adminCheckUnavailable - only a definite "not an admin" answer shows Access denied', () => {
  assert.equal(T.adminCheckUnavailable({ error: 'Access denied', code: 'admin_check_unavailable' }), true);
  for (const code of ['not_site_admin', 'not_signed_in', undefined, null, '']) {
    assert.equal(T.adminCheckUnavailable({ error: 'Access denied', code }), false, `definite: ${code}`);
  }
  assert.equal(T.adminCheckUnavailable({ error: 'Access denied' }), false, 'an older server (no code): definite, as before');
  assert.equal(T.adminCheckUnavailable({ code: 'admin_check_unavailable' }), false, 'no error = a list');
  assert.equal(T.adminCheckUnavailable({ users: [] }), false);
  assert.equal(T.adminCheckUnavailable(null), false);
  assert.equal(T.adminCheckUnavailable(undefined), false);
  assert.equal(T.ADMIN_CHECK_UNAVAILABLE_TEXT, 'The game server could not check your admin access right now, so the list was not refreshed.');
  // the dashboard: the unavailable branch comes FIRST, never sets isAdmin, never counts a list
  const dash = stripComments(readSrc('components/ui/AdminDashboard.jsx'));
  const fn = dash.slice(dash.indexOf('const handleStats = (data) => {'), dash.indexOf("socket.on('adminStats', handleStats);"));
  assert.ok(fn.length > 100, 'handleStats was found');
  const unavailableAt = fn.indexOf('if (data.error && adminCheckUnavailable(data)) {');
  const deniedAt = fn.indexOf('if (data.error) { setIsAdmin(false); setLoading(false); return; }');
  assert.ok(unavailableAt > 0 && unavailableAt < deniedAt, 'checked before the Access-denied branch');
  const branch = fn.slice(unavailableAt, deniedAt);
  assert.ok(!branch.includes('setIsAdmin('), 'the list stays: isAdmin untouched');
  assert.ok(!branch.includes('statsSeqRef.current +='), 'not a fresh list');
  assert.ok(branch.includes('setLoading(false);') && branch.includes('return;'));
  assert.ok(branch.includes('if (statsSeqRef.current > 0) {'), 'the note only over a list already shown');
  assert.ok(branch.includes('const note = { ok: false, text: ADMIN_CHECK_UNAVAILABLE_TEXT };'), 'blue (ok false), never red');
  assert.ok(branch.includes('setActionMsg((m) => m || note);'), 'never hides a result toast');
  assert.ok(branch.includes('setActionMsg((m) => (m === note ? null : m))'), 'clears only its own note');
});

// ── the main-record line ───────────────────────────────────────────────────

test('mirrorStatusText / mirrorNeedsAdd: every status of the latest mirror row', () => {
  const at = '2026-12-11T20:00:00.000Z';
  const row = (op, status, code) => ({ op, status, code, at });
  assert.equal(T.mirrorStatusText(row('ban', 'sent', 'mirrored')), 'On their main record');
  assert.equal(T.mirrorStatusText(row('ban', 'pending', 'http_503')), 'Being added to their main record');
  assert.equal(T.mirrorStatusText(row('ban', 'not_linked', null)), 'Not linked to a main record');
  assert.equal(T.mirrorStatusText(row('ban', 'actor_not_linked', null)), 'Not on their main record: the admin who banned was not linked');
  assert.equal(T.mirrorStatusText(row('ban', 'refused', 'player_not_found')), 'The main record refused it (no such account)');
  assert.equal(T.mirrorStatusText(row('ban', 'refused', 'actor_not_site_admin')), 'The main record refused it (the admin is not a site admin there)');
  assert.equal(T.mirrorStatusText(row('ban', 'refused', 'invalid_mirror_key')), 'The main record refused it (invalid_mirror_key)');
  assert.equal(T.mirrorStatusText(row('ban', 'refused', null)), 'The main record refused it');
  assert.equal(T.mirrorStatusText(row('unban', 'sent', 'lifted')), 'Not on their main record');
  assert.equal(T.mirrorStatusText(row('unban', 'pending', null)), 'Not on their main record');
  assert.equal(T.mirrorStatusText(null), 'Not on their main record');
  assert.equal(T.mirrorStatusText(undefined), 'Not on their main record');

  assert.equal(T.mirrorNeedsAdd(null), true, 'no mirror yet');
  assert.equal(T.mirrorNeedsAdd(row('unban', 'sent')), true, 'the latest was an unban');
  assert.equal(T.mirrorNeedsAdd(row('ban', 'actor_not_linked')), true, 'a linked admin can add it later (Switches table)');
  for (const status of ['sent', 'pending', 'not_linked', 'refused']) assert.equal(T.mirrorNeedsAdd(row('ban', status)), false, status);

  assert.equal(T.mirrorEntryFor({ 12: row('ban', 'sent') }, 12).status, 'sent', 'keys are the local ids as JSON strings');
  assert.equal(T.mirrorEntryFor({ '12': row('ban', 'sent') }, '12').status, 'sent');
  assert.equal(T.mirrorEntryFor({ 12: row('ban', 'sent') }, 13), null);
  assert.equal(T.mirrorEntryFor({ 12: 'x' }, 12), null);
  assert.equal(T.mirrorEntryFor(undefined, 12), null);
  assert.equal(T.mirrorEntryFor([row('ban', 'sent')], 0), null);
});

test('localBanDrawerView: every server-dependent line waits for its field', () => {
  // an older server: id, username, banned, isAdmin only -> today's drawer
  const oldBanned = { id: 12, username: 'm:0f1e', banned: true, isAdmin: false };
  assert.deepEqual(T.localBanDrawerView(oldBanned, undefined), {
    kind: 'ban', hideBanButtons: false, systemNote: null, suspendUrl: null, mirrorLine: null, canAddToRecord: false,
  });
  assert.deepEqual(T.localBanDrawerView({ id: 13, banned: false }, undefined), {
    kind: null, hideBanButtons: false, systemNote: null, suspendUrl: null, mirrorLine: null, canAddToRecord: false,
  });
  // a newer server, linked, banned, mirror sent
  const mirrors = { 12: { op: 'ban', status: 'sent', code: 'mirrored', at: 'x' } };
  const linkedBanned = { id: 12, banned: true, banKind: 'ban', masterUserId: MID.toUpperCase() };
  assert.deepEqual(T.localBanDrawerView(linkedBanned, mirrors), {
    kind: 'ban', hideBanButtons: false, systemNote: null, suspendUrl: MID_URL, mirrorLine: 'On their main record', canAddToRecord: false,
  });
  // no row yet -> "Not on their main record" + Add (master id present)
  assert.deepEqual(T.localBanDrawerView(linkedBanned, {}), {
    kind: 'ban', hideBanButtons: false, systemNote: null, suspendUrl: MID_URL, mirrorLine: 'Not on their main record', canAddToRecord: true,
  });
  // no master id -> no link, no Add button
  const unlinked = { id: 14, banned: true, banKind: 'ban', masterUserId: null };
  assert.deepEqual(T.localBanDrawerView(unlinked, {}), {
    kind: 'ban', hideBanButtons: false, systemNote: null, suspendUrl: null, mirrorLine: 'Not on their main record', canAddToRecord: false,
  });
  // the line needs localBanMirrors (absent / not an object)
  for (const m of [undefined, null, [], 'x']) assert.equal(T.localBanDrawerView(linkedBanned, m).mirrorLine, null, String(m));
  // not banned: the link, no line
  assert.deepEqual(T.localBanDrawerView({ id: 15, banned: false, banKind: null, masterUserId: MID }, mirrors), {
    kind: null, hideBanButtons: false, systemNote: null, suspendUrl: MID_URL, mirrorLine: null, canAddToRecord: false,
  });
  // merge tombstone / retired seed: Ban, Unban, IP Ban hidden, the reason, no link, no line
  assert.deepEqual(T.localBanDrawerView({ id: 16, banned: true, banKind: 'merged', masterUserId: MID }, mirrors), {
    kind: 'merged', hideBanButtons: true, systemNote: 'Closed by an account merge. Its chips and history moved to the kept account.',
    suspendUrl: null, mirrorLine: null, canAddToRecord: false,
  });
  assert.deepEqual(T.localBanDrawerView({ id: 17, banned: true, banKind: 'retired', masterUserId: null }, mirrors), {
    kind: 'retired', hideBanButtons: true, systemNote: 'The old built-in admin login, retired. It stays banned.',
    suspendUrl: null, mirrorLine: null, canAddToRecord: false,
  });
});

test('row chip and the "Banned only" list', () => {
  assert.equal(T.banChipText({ banned: true }), 'Banned', 'an older server');
  assert.equal(T.banChipText({ banned: true, banKind: 'ban' }), 'Banned');
  assert.equal(T.banChipText({ banned: true, banKind: 'merged' }), 'Merged account');
  assert.equal(T.banChipText({ banned: true, banKind: 'retired' }), 'Retired admin login');
  assert.equal(T.banChipText({ banned: false }), null);
  assert.equal(T.banChipText({ banned: false, banKind: null }), null);

  const olderList = [{ id: 1, banned: true }, { id: 2, banned: false }];
  assert.equal(T.bannedFilterShown(olderList), false, 'an older server never sends banKind');
  assert.equal(T.bannedFilterShown([]), false);
  assert.equal(T.bannedFilterShown(undefined), false);
  const list = [
    { id: 1, banned: true, banKind: 'ban' }, { id: 2, banned: true, banKind: 'merged' }, { id: 3, banned: true, banKind: 'retired' },
    { id: 4, banned: false, banKind: null }, { id: 5, banned: true, banKind: 'ban' },
  ];
  assert.equal(T.bannedFilterShown(list), true);
  assert.deepEqual(list.filter(T.isBannedOnlyRow).map((u) => u.id), [1, 5]);
  assert.equal(T.bannedCountLine(list), 'Banned on .online: 2 (merged and retired accounts not counted)');
  assert.equal(T.bannedCountLine([]), 'Banned on .online: 0 (merged and retired accounts not counted)');
});

// ── static guards on the JSX ───────────────────────────────────────────────

const dashRaw = readSrc('components/ui/AdminDashboard.jsx');
const dash = stripComments(dashRaw);
const sheetRaw = readSrc('components/ui/LocalBanSheet.jsx');
const sheet = stripComments(sheetRaw);

test('static: no direct emit of a ban tool anywhere; ONE emit, in the sheet confirm', () => {
  for (const src of [dash, sheet]) {
    for (const ev of ['banUser', 'adminIPBan', 'unbanUser', 'adminKickPlayer', 'adminMirrorLocalBan']) {
      assert.ok(!new RegExp(`emit\\(\\s*['"\`]${ev}['"\`]`).test(src), `no direct emit('${ev}'`);
    }
  }
  assert.ok(!/emit\(/.test(sheet), 'the sheet sends nothing itself');
  assert.ok(!sheet.includes('getSocket') && !sheet.includes('createPortal'), 'no socket, not a portal');
  assert.equal(count(dash, 'socket.emit(r.event, r.payload)'), 1);
  const confirmFn = dash.slice(dash.indexOf('const confirmBanSheet = (reason) => {'), dash.indexOf('const showBannedFilter = '));
  assert.ok(confirmFn.length > 200, 'the confirm handler was found');
  assert.ok(confirmFn.includes('localBanPayload(sheet.mode, sheet.userId, reason)'));
  assert.ok(confirmFn.includes('socket.emit(r.event, r.payload)'));
  assert.ok(confirmFn.indexOf('socket.emit(r.event, r.payload)') < confirmFn.indexOf('optimisticBanPatch(u, sheet.mode)'), 'the optimistic update follows the emit');
  assert.ok(confirmFn.includes('LOCAL_BAN_TIMEOUT_MS') && confirmFn.includes('LOCAL_BAN_NO_ANSWER_TEXT'), 'the 8 s answer wait');
  assert.ok(confirmFn.includes('if (!sheet || sheet.pendingId) return;'), 'one request per confirm');
  for (const [fn, mode] of [['handleBan', 'ban'], ['handleUnban', 'unban'], ['handleKick', 'kick'], ['handleIPBan', 'ip_ban'], ['handleAddToRecord', 'mirror']]) {
    assert.ok(dash.includes(`const ${fn} = (id) => openBanSheet('${mode}', id);`), fn);
  }
  // the drawer buttons are unchanged and in their order
  const drawer = dash.slice(dash.indexOf('>Adjust Chips</button>'), dash.indexOf('className="admin-rename-btn"'));
  const order = ['>Adjust Chips<', '>Unban<', '>Ban<', '>IP Ban<', '>Kick<', "'Remove Admin' : 'Make Admin'"].map((n) => drawer.indexOf(n));
  assert.ok(order.every((i) => i >= 0) && order.every((i, k) => k === 0 || i > order[k - 1]), `button order ${order}`);
});

test('static: the answers have their own listener; RESULT_EVENTS keeps the rest (rename included)', () => {
  const literal = dash.match(/const RESULT_EVENTS = \[([\s\S]*?)\];/);
  assert.ok(literal, 'RESULT_EVENTS literal');
  for (const ev of ['adminKickResult', 'adminIPBanResult', 'userBanned', 'userUnbanned', 'adminMirrorLocalBanResult']) {
    assert.ok(!literal[1].includes(`'${ev}'`), `${ev} left the generic listener`);
  }
  for (const ev of ['adminAdjustChipsResult', 'adminToggleAdminResult', 'adminBroadcastResult', 'adminMaintenanceResult', 'adminForceCloseTableResult', 'adminSetDisplayNameResult']) {
    assert.ok(literal[1].includes(`'${ev}'`), `${ev} stays`);
  }
  assert.ok(dash.includes('const localBanHandlers = LOCAL_BAN_RESULT_EVENTS.map((e) => [e, (res) => onLocalBanResult(e, res)]);'));
  assert.ok(dash.includes('localBanHandlers.forEach(([e, h]) => socket.on(e, h));'));
  assert.ok(dash.includes('localBanHandlers.forEach(([e, h]) => socket.off(e, h));'), 'removed in the same cleanup');
  const handler = dash.slice(dash.indexOf('const onLocalBanResult = (event, res) => {'), dash.indexOf('const localBanHandlers'));
  assert.ok(handler.includes('setBanSheet((s) => sheetAfterResult(s, event, res))'));
  assert.ok(handler.includes('resultText(event, res)'));
  assert.ok(handler.includes("socket.emit('getAdminStats')"), 'pulls the list back');
});

test('static: the sheet sits inside the drawer, and every server-dependent line is behind its field', () => {
  const drawerStart = dash.indexOf('{selectedUser?.id === user.id && (');
  const renameForm = dash.indexOf('className="admin-rename-form"');
  const sheetAt = dash.indexOf('<LocalBanSheet');
  assert.ok(drawerStart > 0 && sheetAt > drawerStart && sheetAt < renameForm, 'inside the user drawer, before the rename form');
  assert.ok(dash.includes('{banSheet?.userId === user.id && ('));
  assert.ok(dash.includes('key={`${banSheet.mode}:${user.id}`}'), 'a fresh reason box per sheet');
  assert.ok(dash.includes('const banView = localBanDrawerView(user, localBanMirrors);'));
  assert.ok(dash.includes('const localBanMirrors = stats ? stats.localBanMirrors : undefined;'));
  // gated lines
  assert.match(dash, /\{banView\.suspendUrl && \(\s*<a className="admin-suspend-in-admin-link" href=\{banView\.suspendUrl\} target="_blank" rel="noopener noreferrer">\s*\{SUSPEND_IN_ADMIN_TEXT\}/);
  assert.match(dash, /\{banView\.mirrorLine && \(\s*<div className="admin-ban-mirror-status">/);
  assert.match(dash, /\{banView\.canAddToRecord && \(\s*<button type="button" className="admin-add-to-record-btn" onClick=\{\(\) => handleAddToRecord\(user\.id\)\}>/);
  assert.match(dash, /\{banView\.systemNote && <div className="admin-system-ban-note">/);
  assert.match(dash, /\{showBannedFilter && \(\s*<>\s*<label className="admin-banned-filter">/);
  assert.ok(dash.includes('const showBannedFilter = bannedFilterShown(users);'));
  assert.ok(dash.includes('const bannedFilterOn = bannedOnly && showBannedFilter;'));
  assert.ok(dash.includes('adminUserMatches(u, searchQuery) && (!bannedFilterOn || isBannedOnlyRow(u))'));
  assert.ok(dash.includes('!user.isAdmin && !banView.hideBanButtons && ('), 'Ban / Unban hidden for a system ban');
  assert.ok(dash.includes('{!banView.hideBanButtons && ('), 'IP Ban hidden for a system ban');
  assert.ok(dash.includes('{chip && <span className="admin-user-banned">{chip}</span>}'));
  // every link that opens a new tab carries rel="noopener noreferrer"
  for (const m of dashRaw.matchAll(/target="_blank"[^>]*/g)) assert.ok(m[0].includes('rel="noopener noreferrer"'), m[0]);
  // the sheet: 500 max, Esc / Cancel, Saving...
  assert.ok(sheet.includes('className="admin-local-ban-sheet"'));
  assert.ok(sheet.includes('maxLength={LOCAL_BAN_REASON_MAX}'));
  assert.ok(sheet.includes("if (e.key === 'Escape') { e.preventDefault(); cancel(); }"));
  assert.ok(sheet.includes('{busy ? SAVING_TEXT : copy.confirm}'));
  assert.ok(sheet.includes('disabled={!canConfirm}') && sheet.includes("copy.reasonRequired && reason.trim() === ''"), 'disabled until a required reason is typed');
});

// ── no red, no registered sign, no emojis ──────────────────────────────────

function rgbToHsl(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return { h: 0, s: 0, l };
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h;
  if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) * 60;
  else if (max === g) h = ((b - r) / d + 2) * 60;
  else h = ((r - g) / d + 4) * 60;
  return { h, s, l };
}
const NAMED_REDS = ['red', 'darkred', 'crimson', 'firebrick', 'indianred', 'maroon', 'tomato', 'orangered', 'salmon', 'darksalmon', 'lightsalmon', 'lightcoral', 'coral', 'hotpink', 'deeppink', 'palevioletred', 'mediumvioletred'];
// The noRed.test.mjs parser (a copy: importing that file would run its tests twice).
function colorsIn(src) {
  const out = [];
  for (const m of src.matchAll(/#([0-9a-fA-F]{3,8})\b/g)) {
    let hex = m[1];
    if (![3, 4, 6, 8].includes(hex.length)) continue;
    if (hex.length <= 4) hex = hex.slice(0, 3).split('').map((ch) => ch + ch).join('');
    const n = parseInt(hex.slice(0, 6), 16);
    out.push({ text: m[0], hsl: rgbToHsl((n >> 16) & 255, (n >> 8) & 255, n & 255) });
  }
  for (const m of src.matchAll(/rgba?\(\s*(\d+(?:\.\d+)?)[\s,]+(\d+(?:\.\d+)?)[\s,]+(\d+(?:\.\d+)?)/g)) {
    out.push({ text: m[0], hsl: rgbToHsl(+m[1], +m[2], +m[3]) });
  }
  for (const m of src.matchAll(/hsla?\(\s*(-?\d+(?:\.\d+)?)(?:deg)?[\s,]+(\d+(?:\.\d+)?)%[\s,]+(\d+(?:\.\d+)?)%/g)) {
    out.push({ text: m[0], hsl: { h: +m[1], s: +m[2] / 100, l: +m[3] / 100 } });
  }
  const named = new RegExp(`(?:[:\\s,(]|['"\`])(${NAMED_REDS.join('|')})(?=[\\s;,)}!'"\`]|$)`, 'gim');
  for (const m of src.matchAll(named)) {
    const before = src.slice(Math.max(0, m.index - 60), m.index + 1);
    if (/(color|background|border|fill|stroke|shadow|outline)[\w-]*\s*:[^;{}]*$/i.test(before) || /['"`]$/.test(m[0].charAt(0))) {
      out.push({ text: m[1], hsl: null });
    }
  }
  return out;
}
const isRedColor = ({ hsl }) => hsl === null || (isRedHue(hsl.h) && hsl.s >= 0.3 && hsl.l >= 0.1 && hsl.l <= 0.95);

const CSS_MARKER = '2026-12-11 player discipline step 9';
const cssRaw = readSrc('components/ui/AdminDashboard.css');
const p9Css = cssRaw.slice(cssRaw.indexOf(CSS_MARKER));

test('no red: every colour literal in localBanTools.js, LocalBanSheet.jsx and the step 9 AdminDashboard.css rules', () => {
  assert.ok(colorsIn('a{color:#E63946;border:1px solid red}').every(isRedColor), 'the parser still catches red');
  assert.ok(cssRaw.includes(CSS_MARKER));
  const cssBlock = stripComments(p9Css);
  const found = colorsIn(cssBlock);
  assert.ok(found.length >= 15, `the scan saw the new rules' colours (${found.length})`);
  const hits = [];
  for (const [name, text] of [['localBanTools.js', stripComments(readSrc('utils/localBanTools.js'))], ['LocalBanSheet.jsx', sheet], ['AdminDashboard.css (P9)', cssBlock]]) {
    for (const col of colorsIn(text)) if (isRedColor(col)) hits.push(`${name}: ${col.text}`);
  }
  assert.deepEqual(hits, []);
  // the spec's colours: navy panel, blue border, body text, gold confirm + link
  for (const sel of ['.admin-local-ban-sheet {', '.admin-local-ban-confirm {', '.admin-suspend-in-admin-link {']) assert.ok(p9Css.includes(sel), sel);
  const rule = (sel) => p9Css.slice(p9Css.indexOf(`${sel} {`), p9Css.indexOf('}', p9Css.indexOf(`${sel} {`)));
  assert.match(rule('.admin-local-ban-sheet'), /background: #0b1f3a;/);
  assert.match(rule('.admin-local-ban-sheet'), /border: 1px solid rgba\(147, 197, 253, 0\.25\);/);
  assert.match(rule('.admin-local-ban-sheet'), /color: #cfe0ff;/);
  assert.match(rule('.admin-local-ban-confirm'), /color: #ffd24a;/);
  assert.match(rule('.admin-local-ban-confirm'), /background: #0b1f3a;/);
  assert.match(rule('.admin-suspend-in-admin-link'), /color: #ffd24a;/);
  // the sheet styles live in the stylesheet (no inline colours in the sheet)
  assert.equal(colorsIn(sheet).length, 0);
});

test('copy: no registered sign, no emojis, no exclamation marks in the new staff copy', () => {
  const files = [readSrc('utils/localBanTools.js'), sheetRaw, p9Css];
  for (const text of files) {
    assert.ok(!text.includes('\u00ae'), 'never the registered sign');
    assert.ok(!/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(text), 'no emojis');
  }
  const copies = [];
  for (const m of T.SHEET_MODES) for (const linked of [true, false, null]) {
    const c = T.sheetCopy(m, { name: 'X', linked });
    copies.push(c.title, c.body, c.reasonLabel, c.confirm);
  }
  for (const e of T.LOCAL_BAN_RESULT_EVENTS) copies.push(T.resultText(e, { success: true, mirror: 'queued', ipsBanned: 1, banSaved: false }));
  for (const mirror of ['enqueue_failed', 'not_linked', 'actor_not_linked']) copies.push(T.resultText('userUnbanned', { success: true, mirror }));
  for (const s of ['sent', 'pending', 'not_linked', 'actor_not_linked', 'refused']) copies.push(T.mirrorStatusText({ op: 'ban', status: s, code: 'player_not_found' }));
  copies.push(T.LOCAL_BAN_NO_ANSWER_TEXT, T.SYSTEM_BAN_NOTE.merged, T.SYSTEM_BAN_NOTE.retired, T.bannedCountLine([]));
  // fix round 2: the kept IP Ban sheet's sentence (G07) and the admin-check note (G06)
  copies.push(T.sheetErrorText('adminIPBanResult', { success: true, ipsBanned: 1, banSaved: false }), T.ADMIN_CHECK_UNAVAILABLE_TEXT);
  for (const s of copies) assert.ok(!s.includes('!'), `no exclamation mark: ${s}`);
});

test('canonical-features: the step 9 tokens are locked, the older admin tokens stay', () => {
  const cf = fs.readFileSync(new URL('canonical-features.txt', ROOT_DIR), 'utf8').split(/\r?\n/);
  for (const tok of [
    'admin-local-ban-sheet', 'admin-suspend-in-admin-link', 'Suspend with notice in the admin app', 'adminMirrorLocalBan',
    'admin-banned-filter', 'admin-ban-mirror-status',
    // earlier admin dashboard tokens (names C-17) are kept
    'adminSetDisplayName', 'admin-rename-form',
  ]) {
    assert.ok(cf.includes(tok), `token ${tok}`);
  }
  // each token is in the source the bundle is built from
  const bundleSrc = `${dashRaw}\n${sheetRaw}\n${readSrc('utils/localBanTools.js')}\n${cssRaw}`;
  for (const tok of ['admin-local-ban-sheet', 'admin-suspend-in-admin-link', 'Suspend with notice in the admin app', 'adminMirrorLocalBan', 'admin-banned-filter', 'admin-ban-mirror-status']) {
    assert.ok(bundleSrc.includes(tok), `source has ${tok}`);
  }
});
