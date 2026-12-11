// 2026-12-11 (player discipline step 5, scopes; P5-SPEC.md item 11) - the .online
// client half: a refusal's whitelisted detailsUrl ("Details" link), chat refusals
// ('chat_restricted', ChatRefusalNotice next to every PlayRefusalNotice), the
// lobby account-notice card and the Code of Conduct sheet fed by the master's
// SELF /me `standing` (only five values kept), and the 'conduct_acceptance_required'
// refusal that opens that sheet. Every new line waits for a field an older
// poker-server / master never sends, or a switch that ships off: review fix
// B3-RP-1 - the DAILY sheet opens only on the step-5 master's
// standing.onlineConductSheet === true (ONLINE_CONDUCT_SHEET=1), never on the
// LIVE (step 2) conductAcceptRequired alone.
// node:test, no new dependency; loads the REAL pure modules + static guards.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const SRC_DIR = new URL('../../src/', import.meta.url);
const ROOT_DIR = new URL('../../', import.meta.url);
const readSrc = (rel) => fs.readFileSync(new URL(rel, SRC_DIR), 'utf8');
const existsSrc = (rel) => fs.existsSync(new URL(rel, SRC_DIR));
const count = (text, needle) => text.split(needle).length - 1;

const ME = await import(new URL('utils/meRefresh.js', SRC_DIR).href);
const CHAT = await import(new URL('services/chatRefusal.js', SRC_DIR).href);
const CHAT_STORE = await import(new URL('store/chatRefusalStore.js', SRC_DIR).href);
const ACC = await import(new URL('store/accountNoticeStore.js', SRC_DIR).href);

// Invented ids (no real account).
const UID_A = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa';
const UID_B = 'bbbbbbbb-2222-4222-8222-bbbbbbbbbbbb';
const STANDING_URL = 'https://americanpub.poker/standing';
// 2026-12-11 12:00 MT and the next Denver day.
const DAY1 = Date.UTC(2026, 11, 11, 19, 0, 0);
const DAY2 = DAY1 + 24 * 60 * 60 * 1000;

function fakeStorage() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { m.set(k, String(v)); },
    removeItem: (k) => { m.delete(k); },
    dump: () => Object.fromEntries(m),
  };
}

const store = () => ACC.useAccountNoticeStore.getState();
const reset = () => store().clear();

// ── standingFrom ──────────────────────────────────────────────────────────

test('standingFrom: keeps ONLY the five standing values (never PII, ids or other fields)', () => {
  const body = { success: true, data: {
    id: UID_A, email: 'x@example.invalid', phone: '5550000000', gamesSuspended: true,
    gamesSuspendedMessage: 'not read here', roles: ['player'],
    standing: {
      unreadNotices: { count: 2, latestTitle: '  You have a warning  ', latestNoticeId: 'n-123' },
      conductAcceptRequired: true, conductVersion: 3, dealerPaused: true, cardWanted: true,
      onlineConductSheet: true,
    },
  } };
  const s = ME.standingFrom(body);
  assert.deepEqual(s, { unreadCount: 2, latestTitle: 'You have a warning', conductAcceptRequired: true, conductVersion: 3, onlineConductSheet: true });
  assert.deepEqual(Object.keys(s).sort(), ['conductAcceptRequired', 'conductVersion', 'latestTitle', 'onlineConductSheet', 'unreadCount']);
  // the user object itself (no {data} wrapper) works too
  assert.deepEqual(ME.standingFrom(body.data), s);
});

test('standingFrom: onlineConductSheet is true ONLY when the master sends exactly true (missing = false)', () => {
  // the LIVE step-2 master's SELF standing: no onlineConductSheet field at all
  const live = ME.standingFrom({ data: { standing: { unreadNotices: { count: 0 }, conductAcceptRequired: true, conductVersion: 1 } } });
  assert.equal(live.onlineConductSheet, false);
  assert.equal(live.conductAcceptRequired, true);
  for (const v of [false, 'true', 1, 'yes', null, {}, [true]]) {
    assert.equal(ME.standingFrom({ standing: { onlineConductSheet: v } }).onlineConductSheet, false, String(v));
  }
  assert.equal(ME.standingFrom({ standing: { onlineConductSheet: true } }).onlineConductSheet, true);
});

test('standingFrom: wrong types fall back; no standing object = null', () => {
  assert.equal(ME.standingFrom(null), null);
  assert.equal(ME.standingFrom({ data: { roles: [] } }), null, 'an older master: no standing');
  assert.equal(ME.standingFrom({ standing: 'yes' }), null);
  assert.equal(ME.standingFrom({ standing: [1] }), null);
  assert.deepEqual(ME.standingFrom({ standing: {} }), { unreadCount: 0, latestTitle: null, conductAcceptRequired: false, conductVersion: null, onlineConductSheet: false });
  assert.deepEqual(
    ME.standingFrom({ standing: { unreadNotices: { count: '3', latestTitle: 7 }, conductAcceptRequired: 'true', conductVersion: 1.5 } }),
    { unreadCount: 0, latestTitle: null, conductAcceptRequired: false, conductVersion: null, onlineConductSheet: false },
  );
  assert.equal(ME.standingFrom({ standing: { unreadNotices: { count: -4 } } }).unreadCount, 0);
  assert.equal(ME.standingFrom({ standing: { unreadNotices: { count: Number.NaN } } }).unreadCount, 0);
  assert.equal(ME.standingFrom({ standing: { unreadNotices: { count: 2.7 } } }).unreadCount, 2);
  assert.equal(ME.standingFrom({ standing: { conductVersion: 0 } }).conductVersion, null);
  assert.equal(ME.standingFrom({ standing: { unreadNotices: { latestTitle: '   ' } } }).latestTitle, null);
  const long = 'T'.repeat(500);
  assert.equal(ME.standingFrom({ standing: { unreadNotices: { count: 1, latestTitle: long } } }).latestTitle.length, 120);
});

test('conduct accept request: channel online, this tab bearer, no cookies; nothing without a bearer or version', () => {
  const init = ME.conductAcceptRequestInit('a.b.c', 2);
  assert.deepEqual(init, {
    method: 'POST',
    credentials: 'omit',
    headers: { Authorization: 'Bearer a.b.c', 'Content-Type': 'application/json' },
    body: JSON.stringify({ version: 2, channel: 'online' }),
  });
  assert.equal(ME.CONDUCT_ACCEPT_CHANNEL, 'online');
  assert.equal(ME.conductAcceptRequestInit(null, 2), null);
  assert.equal(ME.conductAcceptRequestInit('', 2), null);
  assert.equal(ME.conductAcceptRequestInit('a.b.c', null), null);
  assert.equal(ME.conductAcceptRequestInit('a.b.c', '2'), null);
  // a 409 version_not_current names the published version: retried once with it
  assert.equal(ME.conductRetryVersion(409, { code: 'version_not_current', currentVersion: 3 }, 2), 3);
  assert.equal(ME.conductRetryVersion(409, { code: 'version_not_current', currentVersion: 2 }, 2), null, 'same version: no loop');
  assert.equal(ME.conductRetryVersion(409, { code: 'other', currentVersion: 3 }, 2), null);
  assert.equal(ME.conductRetryVersion(400, { code: 'version_not_current', currentVersion: 3 }, 2), null);
  assert.equal(ME.conductRetryVersion(409, null, 2), null);
  assert.equal(ME.publishedConductVersionOf({ success: true, data: { version: 4, title: 'x' } }), 4);
  assert.equal(ME.publishedConductVersionOf({ data: { version: 'x' } }), null);
  assert.equal(ME.publishedConductVersionOf(null), null);
});

// ── chat refusals + the detailsUrl whitelist ──────────────────────────────

test('isChatRefusal / chatRefusalText: the server sentence verbatim (trimmed, capped), else the fallback', () => {
  assert.equal(CHAT.CHAT_RESTRICTED, 'chat_restricted');
  assert.equal(CHAT.isChatRefusal({ code: 'chat_restricted', message: 'x' }), true);
  for (const f of [null, undefined, 'chat_restricted', {}, { code: 'player_suspended' }, { code: 'CHAT_RESTRICTED' }]) {
    assert.equal(CHAT.isChatRefusal(f), false);
    assert.equal(CHAT.chatRefusalText(f), null);
  }
  assert.equal(CHAT.chatRefusalText({ code: 'chat_restricted', message: '  Your chat is turned off until Thu, Dec 17 at 6 AM. You can still play.  ' }),
    'Your chat is turned off until Thu, Dec 17 at 6 AM. You can still play.');
  assert.equal(CHAT.chatRefusalText({ code: 'chat_restricted' }), CHAT.CHAT_RESTRICTED_FALLBACK_TEXT);
  assert.equal(CHAT.chatRefusalText({ code: 'chat_restricted', message: '   ' }), 'Your chat is turned off. You can still play.');
  assert.equal(CHAT.chatRefusalText({ code: 'chat_restricted', message: 'm'.repeat(400) }).length, 300);
  assert.deepEqual(CHAT.chatRefusalFrom({ code: 'chat_restricted', message: 'Off.', detailsUrl: STANDING_URL, event: 'sendClubMessage' }),
    { message: 'Off.', detailsUrl: STANDING_URL, event: 'sendClubMessage' });
  assert.deepEqual(CHAT.chatRefusalFrom({ code: 'chat_restricted', message: 'Off.' }), { message: 'Off.', detailsUrl: null, event: null });
});

test('refusalDetailsUrl: ONLY the exact standing page is ever kept', () => {
  assert.equal(CHAT.STANDING_DETAILS_URL, STANDING_URL);
  assert.equal(CHAT.refusalDetailsUrl({ detailsUrl: STANDING_URL }), STANDING_URL);
  for (const bad of [
    'http://americanpub.poker/standing', 'https://americanpub.poker/standing/', 'https://americanpub.poker/standing?x=1',
    'https://americanpub.poker/standingx', ' https://americanpub.poker/standing', 'https://evil.example/standing',
    'https://americanpub.poker.evil.example/standing', 'javascript:alert(1)', '', null, 7, { href: STANDING_URL },
  ]) {
    assert.equal(CHAT.refusalDetailsUrl({ detailsUrl: bad }), null, String(bad));
  }
  assert.equal(CHAT.refusalDetailsUrl(null), null);
  assert.equal(CHAT.refusalDetailsUrl({}), null);
});

test('reportChatRefusal: shows the shared notice once per frame; any other frame is not its business', () => {
  CHAT_STORE.useChatRefusalStore.getState().clear();
  assert.equal(CHAT.reportChatRefusal({ code: 'player_suspended', message: 'x' }), false);
  assert.equal(CHAT.reportChatRefusal(null), false);
  assert.equal(CHAT_STORE.useChatRefusalStore.getState().refusal, null);

  const frame = { code: 'chat_restricted', message: 'Your chat is turned off. You can still play.', detailsUrl: 'https://other.example/x', event: 'chatMessage' };
  assert.equal(CHAT.reportChatRefusal(frame), true);
  const shown = CHAT_STORE.useChatRefusalStore.getState().refusal;
  assert.equal(shown.message, 'Your chat is turned off. You can still play.');
  assert.equal(shown.detailsUrl, null, 'a link that is not the standing page is dropped');
  assert.equal(shown.event, 'chatMessage');
  assert.equal(typeof shown.at, 'number');
  // App's global listener and ClubsPanel's get the SAME frame object: handled once
  CHAT_STORE.useChatRefusalStore.getState().clear();
  assert.equal(CHAT.reportChatRefusal(frame), true);
  assert.equal(CHAT_STORE.useChatRefusalStore.getState().refusal, null, 'the same frame is not shown twice');

  const withLink = { code: 'chat_restricted', message: 'Off.', detailsUrl: STANDING_URL, event: 'sendClubMessage' };
  assert.equal(CHAT.reportChatRefusal(withLink), true);
  assert.equal(CHAT_STORE.useChatRefusalStore.getState().refusal.detailsUrl, STANDING_URL);
  CHAT_STORE.useChatRefusalStore.getState().clear();
});

// ── the account card + the Code of Conduct sheet ──────────────────────────

test('account card: shown while unread notices > 0, put away for the page load by Not now; nothing without standing', () => {
  reset();
  const storage = fakeStorage();
  store().setStanding(ME.standingFrom({ data: { roles: [] } }), UID_A, { storage, now: DAY1 });
  assert.equal(ACC.accountCardVisible(store()), false, 'an older master (no standing): nothing');
  store().setStanding({ unreadCount: 0, latestTitle: null, conductAcceptRequired: false, conductVersion: 1 }, UID_A, { storage, now: DAY1 });
  assert.equal(ACC.accountCardVisible(store()), false);
  store().setStanding({ unreadCount: 1, latestTitle: 'A message', conductAcceptRequired: false, conductVersion: 1 }, UID_A, { storage, now: DAY1 });
  assert.equal(ACC.accountCardVisible(store()), true);
  store().dismissCard({ storage, now: DAY1 });
  assert.equal(ACC.accountCardVisible(store()), false);
  // a tab resume (a fresh /me) on the same page load keeps it put away
  store().setStanding({ unreadCount: 2, latestTitle: 'Another', conductAcceptRequired: false, conductVersion: 1 }, UID_A, { storage, now: DAY1 });
  assert.equal(ACC.accountCardVisible(store()), false);
  // another account in this tab starts clean
  store().setStanding({ unreadCount: 1, latestTitle: 'B', conductAcceptRequired: false, conductVersion: 1 }, UID_B, { storage, now: DAY1 });
  assert.equal(ACC.accountCardVisible(store()), true);
  // no own bearer (no master id): nothing
  store().setStanding(null, null, { storage, now: DAY1 });
  assert.equal(store().standing, null);
  assert.equal(ACC.accountCardVisible(store()), false);
  reset();
});

test('B3-RP-1: the LIVE step-2 /me (conductAcceptRequired true, no onlineConductSheet) never opens the daily sheet', () => {
  reset();
  const storage = fakeStorage();
  // exactly what the live master (e11265dd) sends an account that has not accepted Code v1
  const liveBody = { success: true, data: { roles: ['player'], standing: {
    unreadNotices: { count: 0, latestTitle: null, latestNoticeId: null },
    conductAcceptRequired: true, conductVersion: 1, dealerPaused: false, cardWanted: false,
  } } };
  for (const now of [DAY1, DAY1 + 3600 * 1000, DAY2, DAY2 + 24 * 3600 * 1000]) {
    store().setStanding(ME.standingFrom(liveBody), UID_A, { storage, now });
    assert.equal(store().sheet, null, `no daily sheet at ${now}`);
  }
  assert.equal(ACC.conductStillRequired(store()), true, 'the Code is still required ...');
  assert.equal(ACC.dailyConductSheetWanted(store()), false, '... but the master did not ask for the .online sheet');
  assert.equal(storage.getItem(ACC.CONDUCT_SHEET_DAY_KEY), null, 'no day marker written');
  // putting a card away does not open it either
  store().setStanding({ ...ME.standingFrom(liveBody), unreadCount: 1, latestTitle: 'Msg' }, UID_A, { storage, now: DAY2 });
  store().dismissCard({ storage, now: DAY2 });
  assert.equal(store().sheet, null);
  // the switch off on a step-5 master: onlineConductSheet false
  store().setStanding({ unreadCount: 0, latestTitle: null, conductAcceptRequired: true, conductVersion: 1, onlineConductSheet: false }, UID_B, { storage, now: DAY2 });
  assert.equal(store().sheet, null);
  reset();
});

test('missed-spec-owner-a: a re-ask after a new Code (master onlineConductSheet false) opens no daily sheet; a refusal still does', () => {
  reset();
  const storage = fakeStorage();
  // a v1 accepter after v2 is published: required again, but not a first-time ask
  const reask = { unreadCount: 0, latestTitle: null, conductAcceptRequired: true, conductVersion: 2, onlineConductSheet: false };
  store().setStanding(reask, UID_A, { storage, now: DAY1 });
  assert.equal(store().sheet, null, 'the player app handles re-asks');
  store().setStanding(reask, UID_A, { storage, now: DAY2 });
  assert.equal(store().sheet, null);
  // the refusal path (poker-server ONLINE_CONDUCT_ENFORCE=1) is unchanged
  assert.equal(ACC.reportConductRefusal({ code: 'conduct_acceptance_required', error: 'Accept first.', conductVersion: 2 }), true);
  assert.equal(store().sheet && store().sheet.source, 'refusal');
  assert.equal(store().sheet.conductVersion, 2);
  reset();
});

test('daily Code sheet: once a Denver day per account, only while the master asks for it; the card goes first', () => {
  reset();
  const storage = fakeStorage();
  const required = { unreadCount: 0, latestTitle: null, conductAcceptRequired: true, conductVersion: 2, onlineConductSheet: true };
  store().setStanding({ ...required, conductAcceptRequired: false }, UID_A, { storage, now: DAY1 });
  assert.equal(store().sheet, null, 'accepted: no sheet');
  store().setStanding({ ...required, onlineConductSheet: false }, UID_A, { storage, now: DAY1 });
  assert.equal(store().sheet, null, 'switch off: no sheet');
  assert.equal(storage.getItem(ACC.CONDUCT_SHEET_DAY_KEY), null, 'and no day marker');

  store().setStanding(required, UID_A, { storage, now: DAY1 });
  assert.equal(store().sheet.source, 'daily');
  assert.equal(store().sheet.conductVersion, 2);
  const marker = JSON.parse(storage.getItem(ACC.CONDUCT_SHEET_DAY_KEY));
  assert.deepEqual(marker, { day: '2026-12-11', who: 'aaaaaaaa' }, 'only the 8-char prefix is stored');
  assert.equal(ACC.CONDUCT_SHEET_DAY_KEY, 'apk_conduct_sheet_day');

  store().closeSheet();
  store().setStanding(required, UID_A, { storage, now: DAY1 + 3600 * 1000 });
  assert.equal(store().sheet, null, 'not twice the same day');
  store().setStanding(required, UID_A, { storage, now: DAY2 });
  assert.equal(store().sheet && store().sheet.source, 'daily', 'again the next Denver day');
  store().closeSheet();

  // another account on this device the same day: its own reminder
  store().setStanding(required, UID_B, { storage, now: DAY2 });
  assert.equal(store().sheet && store().sheet.source, 'daily');
  store().closeSheet();

  // the card wins: the sheet waits until the card is put away
  reset();
  const s2 = fakeStorage();
  store().setStanding({ ...required, unreadCount: 1, latestTitle: 'Msg' }, UID_A, { storage: s2, now: DAY1 });
  assert.equal(ACC.accountCardVisible(store()), true);
  assert.equal(store().sheet, null);
  store().dismissCard({ storage: s2, now: DAY1 });
  assert.equal(store().sheet && store().sheet.source, 'daily');
  assert.equal(ACC.accountCardVisible(store()), false);
  reset();
});

test('dailyConductSheetDue / conductSheetDayValue: per day and per account, junk = due', () => {
  const v = ACC.conductSheetDayValue('2026-12-11', UID_A);
  assert.equal(ACC.dailyConductSheetDue(v, '2026-12-11', UID_A), false);
  assert.equal(ACC.dailyConductSheetDue(v, '2026-12-12', UID_A), true);
  assert.equal(ACC.dailyConductSheetDue(v, '2026-12-11', UID_B), true);
  assert.equal(ACC.dailyConductSheetDue(v, '2026-12-11', UID_A.toUpperCase().replace(/-/g, '')), false, 'any uuid spelling');
  for (const junk of [null, '', '2026-12-11', '{bad json', '[]', 'null']) assert.equal(ACC.dailyConductSheetDue(junk, '2026-12-11', UID_A), true);
  assert.ok(!v.includes(UID_A) && !v.includes(UID_A.replace(/-/g, '')), 'the full id is never stored');
});

test('a Code refusal opens the sheet at once with the server sentence; it counts as today reminder', () => {
  reset();
  const storage = fakeStorage();
  store().setStanding({ unreadCount: 1, latestTitle: 'Msg', conductAcceptRequired: true, conductVersion: 1, onlineConductSheet: true }, UID_A, { storage, now: DAY1 });
  assert.equal(ACC.accountCardVisible(store()), true);
  assert.equal(ACC.reportConductRefusal({ code: 'player_suspended', error: 'x' }), false);
  assert.equal(ACC.reportConductRefusal(null), false);
  const frame = {
    success: false, code: 'conduct_acceptance_required', qualifierId: 'q-1', conductVersion: 2,
    error: 'Please read and accept the American Pub Poker Code of Conduct first: americanpub.poker/conduct',
  };
  assert.equal(ACC.isConductRefusal(frame), true);
  assert.equal(ACC.reportConductRefusal(frame), true);
  assert.equal(store().sheet.source, 'refusal');
  assert.equal(store().sheet.message, 'Please read and accept the American Pub Poker Code of Conduct first: americanpub.poker/conduct');
  assert.equal(store().sheet.conductVersion, 2);
  assert.equal(ACC.accountCardVisible(store()), false, 'the card waits while the sheet is open');
  // the refusal sheet counted as today's reminder: no daily sheet after it today
  // (the marker is written to the device's storage, absent in Node: use the store's own path)
  store().closeSheet();
  assert.equal(ACC.accountCardVisible(store()), true, 'the card comes back once the sheet closes');
  store().dismissCard({ storage, now: DAY1 });
  assert.equal(store().sheet && store().sheet.source, 'daily', 'Node has no localStorage: the refusal could not mark the day');
  store().closeSheet();
  reset();
  const marked = fakeStorage();
  store().setStanding({ unreadCount: 0, latestTitle: null, conductAcceptRequired: false, conductVersion: 1 }, UID_A, { storage: marked, now: DAY1 });
  store().openConductSheetForRefusal({ message: 'Accept first.', conductVersion: 1 }, { storage: marked, now: DAY1 });
  assert.deepEqual(JSON.parse(marked.getItem(ACC.CONDUCT_SHEET_DAY_KEY)), { day: '2026-12-11', who: 'aaaaaaaa' });
  store().closeSheet();
  store().setStanding({ unreadCount: 0, latestTitle: null, conductAcceptRequired: true, conductVersion: 1, onlineConductSheet: true }, UID_A, { storage: marked, now: DAY1 });
  assert.equal(store().sheet, null, 'no second (daily) sheet the same day');
  assert.deepEqual(ACC.conductRefusalSheet({ code: 'conduct_acceptance_required' }),
    { message: ACC.CONDUCT_REFUSAL_FALLBACK_TEXT, conductVersion: null });
  assert.equal(ACC.conductRefusalSheet({ code: 'conduct_acceptance_required', message: ' On error. ', conductVersion: 'x' }).message, 'On error.');
  reset();
});

test('accepting: the standing stops asking at once, and an older /me answer never re-asks', () => {
  reset();
  const storage = fakeStorage();
  const required = { unreadCount: 0, latestTitle: null, conductAcceptRequired: true, conductVersion: 2, onlineConductSheet: true };
  store().setStanding(required, UID_A, { storage, now: DAY1 });
  assert.equal(store().sheet.source, 'daily');
  store().markConductAccepted(2);
  assert.equal(store().standing.conductAcceptRequired, false);
  assert.equal(ACC.conductStillRequired(store()), false);
  store().closeSheet();
  // a /me answer that left before the accept landed, the next day
  store().setStanding(required, UID_A, { storage, now: DAY2 });
  assert.equal(store().sheet, null);
  // a NEWER version after an accept on this page is a re-ask: no DAILY .online
  // sheet, even if a stale answer still says onlineConductSheet (the player app
  // handles re-asks; missed-spec-owner-a). A refusal would still open it.
  store().setStanding({ ...required, conductVersion: 3 }, UID_A, { storage, now: DAY2 + 24 * 3600 * 1000 });
  assert.equal(ACC.conductStillRequired(store()), true);
  assert.equal(ACC.dailyConductSheetWanted(store()), false);
  assert.equal(store().sheet, null);
  reset();
});

test('another account in the tab closes the previous account sheet; sign-out clears all', () => {
  reset();
  const storage = fakeStorage();
  store().setStanding({ unreadCount: 0, latestTitle: null, conductAcceptRequired: true, conductVersion: 1, onlineConductSheet: true }, UID_A, { storage, now: DAY1 });
  assert.ok(store().sheet);
  store().setStanding({ unreadCount: 0, latestTitle: null, conductAcceptRequired: false, conductVersion: 1 }, UID_B, { storage, now: DAY1 });
  assert.equal(store().sheet, null);
  store().clear();
  assert.deepEqual(
    { owner: store().owner, standing: store().standing, sheet: store().sheet, cardDismissed: store().cardDismissed },
    { owner: null, standing: null, sheet: null, cardDismissed: false },
  );
  // a refusal sheet opened before the first /me answer (no account known yet) stays
  ACC.reportConductRefusal({ code: 'conduct_acceptance_required', error: 'Accept first.' });
  store().setStanding({ unreadCount: 0, latestTitle: null, conductAcceptRequired: true, conductVersion: 1 }, UID_A, { storage: fakeStorage(), now: DAY1 });
  assert.equal(store().sheet && store().sheet.source, 'refusal');
  reset();
});

test('P3D-B3-4: losing the own bearer (setStanding(null, null)) keeps a refusal sheet, closes a daily one', () => {
  reset();
  const storage = fakeStorage();
  const required = { unreadCount: 0, latestTitle: null, conductAcceptRequired: true, conductVersion: 1, onlineConductSheet: true };
  // the tab's /me ran with its own bearer (owner set), then a refusal opened the sheet
  store().setStanding({ ...required, onlineConductSheet: false }, UID_A, { storage, now: DAY1 });
  assert.equal(store().sheet, null);
  ACC.reportConductRefusal({ code: 'conduct_acceptance_required', error: 'Accept first.', conductVersion: 1 });
  const refusal = store().sheet;
  assert.equal(refusal && refusal.source, 'refusal');
  // the next resume finds no bearer of its own (App.jsx: setStanding(null, null))
  store().setStanding(null, null, { storage, now: DAY1 });
  assert.equal(store().sheet, refusal, 'the refusal sheet stays (it says where to accept)');
  assert.equal(store().owner, null);
  assert.equal(store().standing, null);
  store().closeSheet();
  // a DAILY sheet goes with the bearer
  reset();
  store().setStanding(required, UID_A, { storage: fakeStorage(), now: DAY1 });
  assert.equal(store().sheet && store().sheet.source, 'daily');
  store().setStanding(null, null, { storage, now: DAY1 });
  assert.equal(store().sheet, null);
  // another ACCOUNT still closes a refusal sheet (unchanged)
  reset();
  store().setStanding({ ...required, onlineConductSheet: false }, UID_A, { storage: fakeStorage(), now: DAY1 });
  ACC.reportConductRefusal({ code: 'conduct_acceptance_required', error: 'Accept first.' });
  store().setStanding({ ...required, onlineConductSheet: false }, UID_B, { storage: fakeStorage(), now: DAY1 });
  assert.equal(store().sheet, null);
  reset();
});

// ── static guards ────────────────────────────────────────────────────────

test('static (B3-RP-1): the daily sheet opens only through dailyConductSheetWanted (onlineConductSheet === true)', () => {
  const acc = readSrc('store/accountNoticeStore.js');
  assert.ok(acc.includes("if (!s || s.onlineConductSheet !== true) return false;"));
  assert.ok(acc.includes('!dailyConductSheetWanted(state)) return;'));
  assert.ok(!acc.includes('!conductStillRequired(state)) return;'), 'never conductAcceptRequired alone');
  assert.ok(readSrc('utils/meRefresh.js').includes('onlineConductSheet: standing.onlineConductSheet === true,'));
  // no build flag: the master's switch (ONLINE_CONDUCT_SHEET) decides
  assert.ok(!acc.includes('import.meta.env'));
});

test('static: the new modules exist and use the canonical class names', () => {
  for (const rel of [
    'components/ui/ChatRefusalNotice.jsx', 'components/ui/AccountNoticeCard.jsx', 'components/ui/OnlineConductSheet.jsx',
    'services/chatRefusal.js', 'services/conductApi.js', 'store/accountNoticeStore.js', 'store/chatRefusalStore.js',
  ]) assert.ok(existsSrc(rel), rel);
  assert.ok(readSrc('components/ui/ChatRefusalNotice.jsx').includes('className="chat-refusal-notice"'));
  assert.ok(readSrc('components/ui/AccountNoticeCard.jsx').includes('className="account-notice-card"'));
  assert.ok(readSrc('components/ui/OnlineConductSheet.jsx').includes('className="conduct-accept-sheet-online"'));
  const notice = readSrc('components/ui/PlayRefusalNotice.jsx');
  assert.ok(notice.includes('className="play-refusal-details"'));
  assert.ok(/className="play-refusal-details"[\s\S]{0,120}target="_blank"[\s\S]{0,60}rel="noopener/.test(notice), 'Details opens a new tab, noopener');
  assert.ok(notice.includes('refusal.detailsUrl &&'), 'only when the refusal carries one');
  // memory only: neither store persists
  for (const rel of ['store/accountNoticeStore.js', 'store/chatRefusalStore.js']) {
    assert.ok(!/\bpersist\b\s*\(/.test(readSrc(rel)) && !readSrc(rel).includes("'zustand/middleware'"), rel);
  }
});

test('static: App mounts ChatRefusalNotice next to EVERY PlayRefusalNotice; card + sheet on the lobby only', () => {
  const app = readSrc('App.jsx');
  const play = count(app, '<PlayRefusalNotice />');
  assert.equal(play, 4, 'customizer, career, table, lobby');
  assert.equal(count(app, '<ChatRefusalNotice />'), play);
  // each screen's PlayRefusalNotice has its ChatRefusalNotice right after it
  assert.equal(count(app.replace(/\{\/\*[\s\S]*?\*\/\}/g, '').replace(/\s+/g, ' '), '<PlayRefusalNotice /> <ChatRefusalNotice />'), 4);
  assert.equal(count(app, '<AccountNoticeCard />'), 1);
  assert.equal(count(app, '<OnlineConductSheet />'), 1);
  const lobbyAt = app.indexOf('<Lobby activeTab=');
  assert.ok(lobbyAt > 0);
  assert.ok(app.indexOf('<AccountNoticeCard />') > lobbyAt && app.indexOf('<OnlineConductSheet />') > lobbyAt, 'lobby screen only');
  assert.ok(app.indexOf('<AccountNoticeCard />') > app.lastIndexOf("displayedScreen === 'table'"), 'never on the table screen');
  // the global socket 'error' handler
  assert.ok(app.includes('if (reportChatRefusal(err)) return;'));
  assert.ok(app.indexOf('if (reportChatRefusal(err)) return;') < app.indexOf("console.error('Server error:', err);"));
  // /me: standing handed over before the roles early return, the old lines kept
  assert.ok(app.includes('const patch = mePatchFrom(body);'));
  assert.ok(app.includes('useAccountNoticeStore.getState().setStanding(standingFrom(body), masterId);'));
  assert.ok(app.indexOf('setStanding(standingFrom(body), masterId)') < app.indexOf('if (!Object.keys(patch).length) return;'));
  assert.ok(app.includes('[dealer-auto-heal] userRoles merged from /me'));
  assert.ok(app.includes('[vip-auto-heal] isVip merged from /me'));
});

test('static: ClubsPanel shows a chat refusal once; playRefusal routes chat / Code refusals and keeps detailsUrl', () => {
  const clubs = readSrc('components/ui/ClubsPanel.jsx');
  assert.ok(clubs.includes("if (reportChatRefusal(data)) { setError(''); return; }"));
  assert.ok(clubs.includes("if (reportPlayRefusal(data)) { setError(''); return; }"), 'the play refusal line is kept');
  const pr = readSrc('services/playRefusal.js');
  assert.ok(pr.includes('if (isChatRefusal(frame)) return reportChatRefusal(frame);'));
  assert.ok(pr.includes('if (isConductRefusal(frame)) {') && pr.includes('return reportConductRefusal(frame);'));
  assert.ok(pr.includes('const detailsUrl = refusalDetailsUrl(frame);'));
  assert.ok(pr.includes('showRefusal(code, message, detailsUrl);'));
  // the C5 code set is unchanged (chat / Code are not play refusals)
  assert.ok(pr.includes('const REFUSAL_CODES = new Set([PLAYER_SUSPENDED, LOGIN_REQUIRED, GUEST_DISABLED]);'));
  assert.ok(pr.includes("export const SUSPENDED_TEXT = 'You are suspended from playing any games with American Pub Poker.';"));
});

test('static: the Code accept goes through conductApi (POST /conduct/accept, own bearer); no fetch in the components', () => {
  const api = readSrc('services/conductApi.js');
  assert.ok(api.includes('`${API_BASE}/conduct/accept`'));
  assert.ok(api.includes('getHttpBearer()'));
  assert.ok(api.includes('conductAcceptRequestInit(bearer, ver)'));
  assert.ok(api.includes('fetchWithTimeout('));
  assert.ok(!/(^|[^.\w])fetch\(/.test(api.replace(/\/\*[\s\S]*?\*\//g, '')), 'no raw fetch');
  for (const rel of ['components/ui/OnlineConductSheet.jsx', 'components/ui/AccountNoticeCard.jsx', 'components/ui/ChatRefusalNotice.jsx']) {
    const src = readSrc(rel).replace(/\/\*[\s\S]*?\*\//g, '');
    assert.ok(!/\bfetch(WithTimeout)?\(/.test(src), `${rel}: no fetch in a component`);
  }
  assert.ok(readSrc('components/ui/OnlineConductSheet.jsx').includes('acceptConduct('));
});

test('static: the sheet / card / notice copy (TM sign, never the registered sign)', () => {
  const sheet = readSrc('components/ui/OnlineConductSheet.jsx');
  assert.ok(sheet.includes("'Our Code of Conduct'"));
  assert.ok(sheet.includes('American Pub Poker™ is a free league for everyone. Every player agrees to the Code of Conduct: respect for players, dealers and bar staff; fair play; one account per person. Breaking it can lead to a warning or a suspension. You only need to do this once.'));
  assert.ok(sheet.includes("\"Thanks. You're all set.\""));
  assert.ok(sheet.includes("\"That didn't go through. Try again, or accept it at americanpub.poker/conduct.\""));
  assert.ok(sheet.includes("'Accept it at americanpub.poker/conduct.'"));
  assert.ok(sheet.includes("'https://americanpub.poker/conduct'"));
  for (const label of ['Read it', 'I agree', 'Not now', 'OK']) assert.ok(new RegExp(`>\\s*${label}\\s*</`).test(sheet), label);
  assert.ok(/\{canAgree && \(/.test(sheet), 'I agree only with an own bearer');
  const card = readSrc('components/ui/AccountNoticeCard.jsx');
  assert.ok(card.includes("'You have a message about your American Pub Poker account'"));
  assert.ok(card.includes("'https://americanpub.poker/standing'"));
  assert.ok(card.includes('Read it') && card.includes('Not now'));
  assert.ok(card.includes('setTimeout(() => dismissCard(), 0)'), 'the link is followed before the card goes');
  const chat = readSrc('components/ui/ChatRefusalNotice.jsx');
  assert.ok(chat.includes('const HIDE_AFTER_MS = 8000;'));
  assert.ok(chat.includes('onClick={onDismiss}'), 'a tap hides it');
  for (const rel of [
    'components/ui/OnlineConductSheet.jsx', 'components/ui/AccountNoticeCard.jsx', 'components/ui/ChatRefusalNotice.jsx',
    'components/ui/PlayRefusalNotice.jsx', 'services/chatRefusal.js', 'services/conductApi.js', 'store/accountNoticeStore.js',
    'store/chatRefusalStore.js', 'utils/meRefresh.js', 'services/playRefusal.js',
  ]) {
    assert.ok(!readSrc(rel).includes('\u00ae'), `${rel}: never the registered sign`);
  }
});

test('canonical-features: the 7 step-5 string-literal tokens are locked and each is a quoted literal in the source (the 8th, onlineConductSheet, a property: the R2-P3D-TOKEN test below)', () => {
  const lines = fs.readFileSync(new URL('canonical-features.txt', ROOT_DIR), 'utf8').split('\n').map((l) => l.trim());
  const tokens = [
    'play-refusal-details', 'chat-refusal-notice', 'chat_restricted', 'account-notice-card',
    'You have a message about your American Pub Poker account', 'conduct-accept-sheet-online',
    'conduct_acceptance_required',
  ];
  for (const t of tokens) assert.ok(lines.includes(t), `manifest line: ${t}`);
  const src = [
    'components/ui/PlayRefusalNotice.jsx', 'components/ui/ChatRefusalNotice.jsx', 'services/chatRefusal.js',
    'components/ui/AccountNoticeCard.jsx', 'components/ui/OnlineConductSheet.jsx', 'store/accountNoticeStore.js',
  ].map(readSrc).join('\n');
  for (const t of tokens) assert.ok(src.includes(`'${t}'`) || src.includes(`"${t}"`), `string literal in source: ${t}`);
});

test('R2-P3D-TOKEN: onlineConductSheet (the daily-sheet gate) is a NON-comment manifest line and a property in code', () => {
  const raw = fs.readFileSync(new URL('canonical-features.txt', ROOT_DIR), 'utf8');
  // the deploy grep's own reader (deploy-online.mjs): trimmed, non-blank, not '#'
  const deployTokens = raw.split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
  assert.ok(deployTokens.includes('onlineConductSheet'), 'onlineConductSheet must be a token the deploy grep checks, not only a comment');
  assert.equal(count(raw, '\r'), 0, 'manifest stays LF');
  // a property access / object key in code (minification keeps property names), not only in comments
  const code = (rel) => readSrc(rel)
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split('\n').map((l) => l.replace(/^\s*\/\/.*$/, '')).join('\n');
  const me = code('utils/meRefresh.js');
  const acc = code('store/accountNoticeStore.js');
  assert.ok(me.includes('onlineConductSheet: standing.onlineConductSheet === true'), 'standingFrom keeps the field (property in code)');
  assert.ok(acc.includes('s.onlineConductSheet !== true'), 'dailyConductSheetWanted reads the field (property in code)');
  // both carriers are reachable from the app entry, so the property is in the built bundle
  const app = code('App.jsx');
  assert.ok(/import \{[^}]*\bstandingFrom\b[^}]*\} from '\.\/utils\/meRefresh'/.test(app), 'App.jsx imports standingFrom');
  assert.ok(app.includes('setStanding(standingFrom(body), masterId)'), 'App.jsx feeds standingFrom into the store');
  assert.ok(acc.includes('!dailyConductSheetWanted(state)'), 'the store gate calls dailyConductSheetWanted');
});
