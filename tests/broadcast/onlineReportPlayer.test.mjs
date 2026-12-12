// 2026-12-11 (player discipline step 7, reports; P7-SPEC.md section 7) - the
// .online client half of "Report a player". Every entry ("Report player" on a
// seat's PlayerNotes card, "Report a player in this hand" on the player's OWN
// replays) is hidden unless poker-server's getReportConfig ack says enabled
// (ONLINE_REPORTS_ENABLED=1 there; an older server never answers). The report
// goes out as one 'reportPlayer' emit with an ack (15 s timeout, never queued)
// and the sheet shows the server's sentence.
// node:test, no new dependency; loads the REAL pure modules + static guards.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { isRedHue } from '../../src/utils/noRedHue.js';

const SRC_DIR = new URL('../../src/', import.meta.url);
const ROOT_DIR = new URL('../../', import.meta.url);
const readSrc = (rel) => fs.readFileSync(new URL(rel, SRC_DIR), 'utf8');
const existsSrc = (rel) => fs.existsSync(new URL(rel, SRC_DIR));
const count = (text, needle) => text.split(needle).length - 1;
const stripComments = (src) => src
  .replace(/\/\*[\s\S]*?\*\//g, ' ')
  .replace(/(^|[^:'"`\\])\/\/[^\n]*/g, '$1');

const R = await import(new URL('utils/reportPlayer.js', SRC_DIR).href);
const C = await import(new URL('utils/reportPlayerClient.js', SRC_DIR).href);

// Invented public ids (no real account): "p" + 15 hex.
const PID_A = 'p0123456789abcde';
const PID_B = 'pfedcba987654321';
const PID_C = 'p00000000000000a';
const TABLE = 'tttttttt-1111-4111-8111-tttttttttttt'.replace(/t/g, 'a');
const SECTIONS = [
  { code: '1', heading: 'Accounts' }, { code: '2', heading: 'Respect' }, { code: '3', heading: 'Etiquette' },
  { code: '4', heading: 'Fair play' }, { code: '5', heading: 'Chat' },
];

// ── the sentences (P7-SPEC.md section 2 / OWNER-DECISIONS section 2, byte for byte) ──

test('the sentences are the spec sentences, byte for byte (TM sign, never the registered sign)', () => {
  assert.equal(R.REPORT_RETRY, 'Your report did not go through. Try again in a minute.');
  assert.equal(R.REPORT_THANKS, 'Thanks. Your report went to the American Pub Poker™ office. The player will not be told who reported them. We may not be able to tell you what we decide.');
  assert.equal(R.REPORT_FOOTNOTE, 'The player is never told who reported them. False reports break the Code of Conduct too.');
  assert.equal(R.REPORT_TEXT_MAX, 1000);
  for (const s of [R.REPORT_RETRY, R.REPORT_THANKS, R.REPORT_FOOTNOTE]) {
    assert.ok(!s.includes('\u00ae'), 'never the registered sign');
    assert.ok(!s.includes('!'), 'no exclamation marks');
  }
});

// ── normalizeReportConfig ──────────────────────────────────────────────────

test('normalizeReportConfig: an old server / malformed frame means hidden; a real yes keeps the sections', () => {
  const OFF = { enabled: false, sections: [] };
  for (const frame of [undefined, null, 'yes', 1, [], {}, { enabled: 'true', sections: SECTIONS }, { enabled: 1, sections: SECTIONS },
    { enabled: false, sections: SECTIONS }, { enabled: true }, { enabled: true, sections: 'Respect' }, { enabled: true, sections: [] },
    { enabled: true, sections: [null, 7, 'Respect', { code: 2, heading: 'Respect' }, { code: '2' }, { code: '', heading: 'X' }, { code: '2', heading: '   ' }] }]) {
    assert.deepEqual(R.normalizeReportConfig(frame), OFF, JSON.stringify(frame));
  }
  assert.deepEqual(R.normalizeReportConfig({ enabled: true, sections: SECTIONS, textMax: 1000, requestId: 'r1' }), { enabled: true, sections: SECTIONS });
  // junk entries dropped, duplicates once, headings trimmed
  assert.deepEqual(
    R.normalizeReportConfig({ enabled: true, sections: [{ code: '2', heading: '  Respect ' }, { code: '2', heading: 'Again' }, { bad: true }, { code: '5', heading: 'Chat' }] }),
    { enabled: true, sections: [{ code: '2', heading: 'Respect' }, { code: '5', heading: 'Chat' }] },
  );
});

// ── reportEntryVisible ─────────────────────────────────────────────────────

test('reportEntryVisible: report button hidden when off, for bots and for a null / malformed publicId', () => {
  const on = R.normalizeReportConfig({ enabled: true, sections: SECTIONS });
  const offCfg = R.normalizeReportConfig({ enabled: false, sections: SECTIONS });
  assert.equal(R.reportEntryVisible(on, { publicId: PID_A }), true);
  assert.equal(R.reportEntryVisible(offCfg, { publicId: PID_A }), false, 'switch off');
  assert.equal(R.reportEntryVisible(null, { publicId: PID_A }), false, 'no answer yet / old server');
  assert.equal(R.reportEntryVisible(undefined, { publicId: PID_A }), false);
  assert.equal(R.reportEntryVisible({ enabled: true, sections: [] }, { publicId: PID_A }), false, 'no sections');
  assert.equal(R.reportEntryVisible(on, { publicId: null }), false, 'a bot / account-less seat (seatPublicId null)');
  assert.equal(R.reportEntryVisible(on, {}), false);
  assert.equal(R.reportEntryVisible(on, null), false);
  for (const bad of ['Bot 3', 'p0123456789ABCDE', 'p0123456789abcd', 'p0123456789abcdef', 'x0123456789abcde', ` ${PID_A}`, 12345]) {
    assert.equal(R.reportEntryVisible(on, { publicId: bad }), false, String(bad));
  }
});

// ── replaySubjects ─────────────────────────────────────────────────────────

test('replaySubjects: the other real accounts of the hand, never the viewer seat, never a bot', () => {
  const history = {
    tableId: TABLE, handNumber: 41, viewerSeat: 2,
    players: [
      { seatIndex: 0, name: 'Avery K.', publicId: PID_A },
      { seatIndex: 1, name: 'Bot Benny' },                         // a bot: no public id
      { seatIndex: 2, name: 'Me Myself', publicId: PID_C },        // the viewer
      { seatIndex: 3, name: '  Blake   R. ', publicId: PID_B },
      { seatIndex: 4, name: 'Dup', publicId: PID_A },              // same account twice: once
      { seatIndex: 5, name: 'Odd', publicId: 'not-a-public-id' },
      null,
    ],
  };
  assert.deepEqual(R.replaySubjects(history), [
    { publicId: PID_A, name: 'Avery K.', seatIndex: 0, label: 'Avery K.' },
    { publicId: PID_B, name: 'Blake R.', seatIndex: 3, label: 'Blake R.' },
  ]);
  // no table named on the record: nothing can be reported from it
  assert.deepEqual(R.replaySubjects({ ...history, tableId: undefined }), []);
  assert.deepEqual(R.replaySubjects({ ...history, tableId: '' }), []);
  assert.deepEqual(R.replaySubjects(null), []);
  assert.deepEqual(R.replaySubjects({ tableId: TABLE }), []);
  // an older copy without viewerSeat: this client's own yourSeat stamp is the
  // viewer, and the viewer's account is left out whichever row carries it
  const older = { ...history, viewerSeat: undefined, yourSeat: 0 };
  assert.deepEqual(R.replaySubjects(older).map((s) => s.publicId), [PID_C, PID_B]);
  // a spectator copy (no seat named at all): every real account is offered
  // (poker-server decides "seen together" and refuses the rest)
  assert.deepEqual(R.replaySubjects({ ...history, viewerSeat: undefined }).map((s) => s.publicId), [PID_A, PID_C, PID_B]);
  // a nameless row reads 'Player'
  assert.deepEqual(R.replaySubjects({ tableId: TABLE, viewerSeat: 9, players: [{ seatIndex: 1, publicId: PID_B }] }), [{ publicId: PID_B, name: 'Player', seatIndex: 1, label: 'Player' }]);
});

// b5-fix F02: two accounts with one public name are told apart by their seat.
test('replaySubjects (b5-fix F02): a name shown twice reads "<name> - Seat N" (1-based, as the table shows seats)', () => {
  const PID_D = 'p00000000000000d';
  const history = {
    tableId: TABLE, handNumber: 7, viewerSeat: 0,
    players: [
      { seatIndex: 0, name: 'Me', publicId: PID_C },
      { seatIndex: 2, name: 'Mike S.', publicId: PID_A },
      { seatIndex: 5, name: 'mike  s.', publicId: PID_B },   // same name, other account (case / spaces differ)
      { seatIndex: 6, name: '', publicId: PID_D },           // no name: 'Player'
      { seatIndex: 7, name: 'Player', publicId: 'p00000000000000e' },
      { seatIndex: 8, name: 'Avery K.', publicId: 'p00000000000000f' },
    ],
  };
  const out = R.replaySubjects(history);
  assert.deepEqual(out.map((s) => s.label), ['Mike S. - Seat 3', 'mike s. - Seat 6', 'Player - Seat 7', 'Player - Seat 8', 'Avery K.']);
  assert.deepEqual(out.map((s) => s.name), ['Mike S.', 'mike s.', 'Player', 'Player', 'Avery K.'], 'the name itself is kept');
  assert.deepEqual(out.map((s) => s.seatIndex), [2, 5, 6, 7, 8]);
  assert.equal(new Set(out.map((s) => s.label)).size, out.length, 'no two choices read the same');
  // the viewer's own seat never counts as a repeat (it is not offered)
  const solo = R.replaySubjects({ ...history, players: [{ seatIndex: 0, name: 'Mike S.', publicId: PID_C }, { seatIndex: 2, name: 'Mike S.', publicId: PID_A }] });
  assert.deepEqual(solo, [{ publicId: PID_A, name: 'Mike S.', seatIndex: 2, label: 'Mike S.' }]);
  // a row with no usable seat keeps the plain name (nothing to add)
  const noSeat = R.replaySubjects({ tableId: TABLE, viewerSeat: 0, players: [{ name: 'Sam', publicId: PID_A }, { seatIndex: 4, name: 'Sam', publicId: PID_B }] });
  assert.deepEqual(noSeat.map((s) => s.label), ['Sam', 'Sam - Seat 5']);
});

// b5-fix F03: a record known to be 7 days old or more offers no report.
test('replayRecordAt / replayReportWindowOpen (b5-fix F03): hidden only when the age is KNOWN and 7 days or more', () => {
  const DAY = 24 * 60 * 60 * 1000;
  const NOW = Date.UTC(2026, 11, 11, 20, 0, 0);
  assert.equal(R.REPORT_REPLAY_MAX_AGE_MS, 7 * DAY);
  // receivedAt (this client's clock) first, else the stored copy's timestamp
  assert.equal(R.replayRecordAt({ receivedAt: NOW - DAY, timestamp: new Date(NOW - 9 * DAY).toISOString() }), NOW - DAY);
  assert.equal(R.replayRecordAt({ timestamp: new Date(NOW - 9 * DAY).toISOString() }), NOW - 9 * DAY);
  assert.equal(R.replayRecordAt({ receivedAt: 'junk', timestamp: NOW - 2 * DAY }), NOW - 2 * DAY);
  assert.equal(R.replayRecordAt({ timestamp: String(NOW - 2 * DAY) }), NOW - 2 * DAY, 'a numeric string');
  assert.equal(R.replayRecordAt({ timestamp: new Date(NOW - 2 * DAY) }), NOW - 2 * DAY, 'a Date');
  for (const rec of [null, undefined, {}, { receivedAt: null }, { timestamp: 'not a date' }, { receivedAt: 1733900000 }, { receivedAt: NaN }, { receivedAt: Infinity }]) {
    assert.equal(R.replayRecordAt(rec), null, JSON.stringify(rec));
  }
  // the window
  assert.equal(R.replayReportWindowOpen({ receivedAt: NOW - 10 * DAY }, NOW), false, '10 days: hidden');
  assert.equal(R.replayReportWindowOpen({ timestamp: new Date(NOW - 8 * DAY).toISOString() }, NOW), false, 'a stored copy 8 days old: hidden');
  assert.equal(R.replayReportWindowOpen({ receivedAt: NOW - 7 * DAY }, NOW), false, 'exactly 7 days: hidden (the server wants newer)');
  assert.equal(R.replayReportWindowOpen({ receivedAt: NOW - 7 * DAY + 60000 }, NOW), true);
  assert.equal(R.replayReportWindowOpen({ receivedAt: NOW - 3 * DAY }, NOW), true);
  assert.equal(R.replayReportWindowOpen({ receivedAt: NOW + 60000 }, NOW), true, 'a clock a little ahead');
  // unknown age or no clock: shown (the server decides)
  assert.equal(R.replayReportWindowOpen({}, NOW), true);
  assert.equal(R.replayReportWindowOpen({ timestamp: 'junk' }, NOW), true);
  assert.equal(R.replayReportWindowOpen(null, NOW), true);
  assert.equal(R.replayReportWindowOpen({ receivedAt: NOW - 30 * DAY }, null), true);
  assert.equal(R.replayReportWindowOpen({ receivedAt: NOW - 30 * DAY }, NaN), true);
});

// b5-fix F04: keys typed while focus is outside the open sheet never reach the table.
function fakeDialog(inside) {
  return { contains: (el) => inside.includes(el) };
}
function fakeKey(key, target, extra = {}) {
  const e = { key, target, stopped: 0, prevented: 0, ...extra };
  e.stopPropagation = () => { e.stopped += 1; };
  e.preventDefault = () => { e.prevented += 1; };
  return e;
}

test('guardKeyOutsideSheet (b5-fix F04): outside keys stopped; Escape closes; Tab comes back in; inside keys left alone', () => {
  const textarea = { tag: 'TEXTAREA' };
  const body = { tag: 'BODY' };
  const dialog = fakeDialog([textarea]);
  let closes = 0;
  const traps = [];
  const opts = { onEscape: () => { closes += 1; }, trapTab: (ev, d, a) => { traps.push([ev.key, d, a]); return true; }, active: body };

  // the table hotkeys (Space = check / call, f = fold, a = all-in, r = raise) with focus on the page body
  for (const k of [' ', 'f', 'a', 'r', 'Enter']) {
    const e = fakeKey(k, body);
    assert.equal(R.guardKeyOutsideSheet(e, dialog, opts), 'blocked', k);
    assert.equal(e.stopped, 1, `${JSON.stringify(k)} never reaches GameHUD`);
    assert.equal(e.prevented, 0, 'nothing else changes (no default stopped)');
  }
  assert.equal(closes, 0);
  // Escape closes the sheet
  const esc = fakeKey('Escape', body);
  assert.equal(R.guardKeyOutsideSheet(esc, dialog, opts), 'escape');
  assert.equal(esc.stopped, 1);
  assert.equal(esc.prevented, 1);
  assert.equal(closes, 1);
  // ... but not while an IME is composing
  assert.equal(R.guardKeyOutsideSheet(fakeKey('Escape', body, { isComposing: true }), dialog, opts), 'escape');
  assert.equal(closes, 1);
  // Tab: through the sheet's trap, with the outside element as active
  const tab = fakeKey('Tab', body, { shiftKey: true });
  assert.equal(R.guardKeyOutsideSheet(tab, dialog, opts), 'tab');
  assert.equal(tab.stopped, 1);
  assert.deepEqual(traps, [['Tab', dialog, body]]);
  // a key inside the sheet is left to its own onKeyDown (it stops it there)
  const inside = fakeKey('f', textarea);
  assert.equal(R.guardKeyOutsideSheet(inside, dialog, opts), 'inside');
  assert.equal(inside.stopped, 0);
  // no dialog yet / no event: nothing done
  const early = fakeKey('f', body);
  assert.equal(R.guardKeyOutsideSheet(early, null, opts), 'none');
  assert.equal(early.stopped, 0);
  assert.equal(R.guardKeyOutsideSheet(null, dialog, opts), 'none');
});

test('guardKeyOutsideSheet + dialogFocus.trapTabKey (b5-fix F04): Tab from the page body lands on the sheet\'s first stop, Shift+Tab on its last', async () => {
  const D = await import(new URL('utils/dialogFocus.js', SRC_DIR).href);
  const focused = [];
  const mk = (name) => ({ name, hidden: false, getAttribute: () => null, focus: () => { focused.push(name); } });
  const first = mk('first');
  const last = mk('last');
  const dialog = { contains: (el) => el === first || el === last, querySelectorAll: () => [first, last], querySelector: () => null };
  const body = { tag: 'BODY' };
  const tab = fakeKey('Tab', body);
  R.guardKeyOutsideSheet(tab, dialog, { trapTab: D.trapTabKey, active: body });
  const back = fakeKey('Tab', body, { shiftKey: true });
  R.guardKeyOutsideSheet(back, dialog, { trapTab: D.trapTabKey, active: body });
  assert.deepEqual(focused, ['first', 'last']);
  assert.equal(tab.prevented, 1);
  assert.equal(back.prevented, 1);
});

// ── payload ────────────────────────────────────────────────────────────────

test('reportContextOf / buildReportPayload: the reportPlayer body, or null when it cannot be sent', () => {
  assert.deepEqual(R.reportContextOf({ tableId: TABLE, tournamentId: 'tour-9', handNumber: 12 }), { tableId: TABLE, tournamentId: 'tour-9', handNumber: 12 });
  assert.deepEqual(R.reportContextOf({ tableId: TABLE, tournamentId: null, handNumber: -1 }), { tableId: TABLE, tournamentId: null, handNumber: null });
  assert.equal(R.reportContextOf({ tableId: null }), null);
  assert.equal(R.reportContextOf({ tableId: 'x'.repeat(65) }), null);
  assert.equal(R.reportContextOf(null), null);

  const base = { publicId: PID_A, tableId: TABLE, tournamentId: 'tour-9', handNumber: 12, ruleCode: '2', text: '  He kept \u0007insulting\r\nthe table.\u0000  ' };
  assert.deepEqual(R.buildReportPayload(base), {
    publicId: PID_A, tableId: TABLE, ruleCode: '2', text: 'He kept insulting\nthe table.', tournamentId: 'tour-9', handNumber: 12,
  });
  // hints left out when not usable
  assert.deepEqual(R.buildReportPayload({ ...base, tournamentId: null, handNumber: '12' }), { publicId: PID_A, tableId: TABLE, ruleCode: '2', text: 'He kept insulting\nthe table.' });
  assert.equal(R.buildReportPayload({ ...base, publicId: null }), null, 'a bot');
  assert.equal(R.buildReportPayload({ ...base, tableId: undefined }), null, 'no table');
  assert.equal(R.buildReportPayload({ ...base, ruleCode: '' }), null, 'nothing picked');
  assert.equal(R.buildReportPayload({ ...base, text: ' \u0001\n ' }), null, 'no words');
  assert.equal(R.buildReportPayload({ ...base, text: 'x'.repeat(1001) }), null, 'over 1000');
  assert.equal(R.buildReportPayload({ ...base, text: 'x'.repeat(1000) }).text.length, 1000);
  assert.equal(R.buildReportPayload(), null);
});

// ── result text ────────────────────────────────────────────────────────────

test('reportResultText / normalizeReportResult: the server sentence, else the retry sentence (a timeout is always retry)', () => {
  const dup = 'You already reported this player for this game. The office has your report.';
  const limit = 'You can send 5 reports a day. Try again tomorrow.';
  const notTogether = 'You can report only a player you were at a table with in the last 7 days.';
  assert.equal(R.reportResultText(null, new Error('operation has timed out')), R.REPORT_RETRY, 'timeout');
  assert.equal(R.reportResultText({ ok: true, message: R.REPORT_THANKS }, new Error('late')), R.REPORT_RETRY, 'an err wins');
  assert.equal(R.reportResultText({ ok: true, message: R.REPORT_THANKS }), R.REPORT_THANKS);
  assert.equal(R.reportResultText({ ok: false, code: 'report_limit', message: limit }), limit);
  assert.equal(R.reportResultText({ ok: false, code: 'relay_failed' }), R.REPORT_RETRY, 'no message');
  assert.equal(R.reportResultText({ ok: true }), R.REPORT_THANKS, 'an ok answer without words is the thanks');
  assert.equal(R.reportResultText(undefined), R.REPORT_RETRY);
  assert.equal(R.reportResultText('ok'), R.REPORT_RETRY);

  assert.deepEqual(R.normalizeReportResult(null, new Error('timeout')), { ok: false, code: null, message: R.REPORT_RETRY, duplicate: false, retryable: true });
  assert.deepEqual(R.normalizeReportResult({ ok: true, message: R.REPORT_THANKS }), { ok: true, code: null, message: R.REPORT_THANKS, duplicate: false, retryable: false });
  assert.deepEqual(R.normalizeReportResult({ ok: true, duplicate: true, message: dup }), { ok: true, code: null, message: dup, duplicate: true, retryable: false });
  assert.deepEqual(R.normalizeReportResult({ ok: false, code: 'report_limit', message: limit }), { ok: false, code: 'report_limit', message: limit, duplicate: false, retryable: false });
  assert.deepEqual(R.normalizeReportResult({ ok: false, code: 'not_together', message: notTogether }).retryable, false);
  for (const code of ['relay_failed', 'report_in_progress', 'too_fast', 'server_error']) {
    assert.equal(R.normalizeReportResult({ ok: false, code, message: 'x' }).retryable, true, code);
  }
});

// ── the service factory (fake sockets) ─────────────────────────────────────

function fakeSocket({ id = 'sock-1', connected = true, answer = () => {} } = {}) {
  const s = {
    id,
    connected,
    emits: [],
    timeout(ms) {
      return {
        emit(ev, payload, ack) {
          s.emits.push({ ev, payload, ms });
          answer(ev, payload, ack);
          return s;
        },
      };
    },
  };
  return s;
}

test('service factory: no socket / a throwing getter / a disconnected socket give {enabled:false} and REPORT_RETRY without throwing or emitting', async () => {
  const nullClient = C.createReportClient(() => null);
  assert.deepEqual(await nullClient.getReportConfig(), { enabled: false, sections: [] });
  const r1 = await nullClient.sendReport({ publicId: PID_A });
  assert.equal(r1.ok, false);
  assert.equal(r1.message, R.REPORT_RETRY);

  const throwing = C.createReportClient(() => { throw new Error('boom'); });
  assert.deepEqual(await throwing.getReportConfig(), { enabled: false, sections: [] });
  assert.equal((await throwing.sendReport({ publicId: PID_A })).message, R.REPORT_RETRY);

  const noGetter = C.createReportClient(undefined);
  assert.deepEqual(await noGetter.getReportConfig(), { enabled: false, sections: [] });

  const sock = fakeSocket({ connected: false, answer: (ev, p, ack) => ack(null, { enabled: true, sections: SECTIONS }) });
  const client = C.createReportClient(() => sock);
  assert.deepEqual(await client.getReportConfig(), { enabled: false, sections: [] });
  assert.equal((await client.sendReport({ publicId: PID_A })).message, R.REPORT_RETRY);
  assert.equal(sock.emits.length, 0, 'nothing emitted while disconnected');
  // not cached: once connected it asks
  sock.connected = true;
  assert.deepEqual(await client.getReportConfig(), { enabled: true, sections: SECTIONS });
  assert.equal(sock.emits.length, 1);
});

test('service factory: a timeout ack (err first) gives {enabled:false} / REPORT_RETRY', async () => {
  const sock = fakeSocket({ answer: (ev, p, ack) => ack(new Error('operation has timed out')) });
  const client = C.createReportClient(() => sock);
  assert.deepEqual(await client.getReportConfig(), { enabled: false, sections: [] });
  const r = await client.sendReport({ publicId: PID_A, tableId: TABLE, ruleCode: '2', text: 'x' });
  assert.deepEqual(r, { ok: false, code: null, message: R.REPORT_RETRY, duplicate: false, retryable: true });
  assert.deepEqual(sock.emits.map((e) => [e.ev, e.ms]), [['getReportConfig', 5000], ['reportPlayer', 15000]]);
  // an emit that throws is a retry too
  const bad = { id: 'b', connected: true, timeout() { return { emit() { throw new Error('x'); } }; } };
  const c2 = C.createReportClient(() => bad);
  assert.deepEqual(await c2.getReportConfig(), { enabled: false, sections: [] });
  assert.equal((await c2.sendReport({ publicId: PID_A })).message, R.REPORT_RETRY);
});

test('service factory: config cached per socket id for 5 minutes; one request in flight', async () => {
  let t = 1_000_000;
  let pending = [];
  const sock = fakeSocket({ answer: (ev, p, ack) => pending.push(ack) });
  const client = C.createReportClient(() => sock, { now: () => t });
  const a = client.getReportConfig();
  const b = client.getReportConfig();
  assert.equal(sock.emits.length, 1, 'one emit while the first is in flight');
  assert.deepEqual(sock.emits[0].payload, {});
  pending.shift()(null, { enabled: true, sections: SECTIONS });
  assert.deepEqual(await a, { enabled: true, sections: SECTIONS });
  assert.deepEqual(await b, { enabled: true, sections: SECTIONS });
  t += 4 * 60 * 1000;
  assert.deepEqual(await client.getReportConfig(), { enabled: true, sections: SECTIONS });
  assert.equal(sock.emits.length, 1, 'cached');
  t += 61 * 1000;
  const c = client.getReportConfig();
  assert.equal(sock.emits.length, 2, 'past 5 minutes: asks again');
  pending.shift()(null, { enabled: false });
  assert.deepEqual(await c, { enabled: false, sections: [] });
  // a new socket (reconnect) asks again at once
  sock.id = 'sock-2';
  const d = client.getReportConfig();
  assert.equal(sock.emits.length, 3);
  pending.shift()(null, { enabled: true, sections: SECTIONS });
  assert.deepEqual(await d, { enabled: true, sections: SECTIONS });
  pending = [];
});

test('service factory (b5-fix F24): a disabled answer is never cached (a not-signed-in-yet socket cannot hide Report)', async () => {
  let t = 2_000_000;
  const replies = [];
  const sock = fakeSocket({ answer: (ev, p, ack) => ack(null, replies.shift()) });
  const client = C.createReportClient(() => sock, { now: () => t });
  // the reconnect race: the socket is connected but oauthLogin has not finished
  replies.push({ enabled: false, sections: [], textMax: 1000 });
  assert.deepEqual(await client.getReportConfig(), { enabled: false, sections: [] });
  assert.equal(sock.emits.length, 1);
  // a moment later (signed in now), the next card asks again at once: not cached
  t += 1000;
  replies.push({ enabled: true, sections: SECTIONS });
  assert.deepEqual(await client.getReportConfig(), { enabled: true, sections: SECTIONS });
  assert.equal(sock.emits.length, 2, 'the off answer was not cached');
  // the yes IS cached (5 minutes, same socket)
  t += 60 * 1000;
  assert.deepEqual(await client.getReportConfig(), { enabled: true, sections: SECTIONS });
  assert.equal(sock.emits.length, 2);
  // a timeout (an older poker-server) is not cached either
  const quiet = fakeSocket({ id: 'q', answer: (ev, p, ack) => ack(new Error('operation has timed out')) });
  const c2 = C.createReportClient(() => quiet, { now: () => t });
  assert.deepEqual(await c2.getReportConfig(), { enabled: false, sections: [] });
  assert.deepEqual(await c2.getReportConfig(), { enabled: false, sections: [] });
  assert.equal(quiet.emits.length, 2);
  // a malformed yes (no usable sections) normalizes to off: not cached
  const odd = fakeSocket({ id: 'o', answer: (ev, p, ack) => ack(null, { enabled: true, sections: [] }) });
  const c3 = C.createReportClient(() => odd, { now: () => t });
  await c3.getReportConfig();
  await c3.getReportConfig();
  assert.equal(odd.emits.length, 2);
  // static: only an enabled answer is written to the cache
  const client$ = stripComments(readSrc('utils/reportPlayerClient.js'));
  assert.ok(client$.includes('if (config.enabled === true) cache = { socketId, at: now(), config };'));
  assert.equal(count(client$, 'cache = {'), 1, 'one cache write');
});

test('service factory: sendReport emits the payload once and reads the ack', async () => {
  const thanks = { ok: true, message: R.REPORT_THANKS, requestId: 'r1' };
  let reply = thanks;
  const sock = fakeSocket({ answer: (ev, p, ack) => ack(null, reply) });
  const client = C.createReportClient(() => sock);
  const payload = R.buildReportPayload({ publicId: PID_A, tableId: TABLE, ruleCode: '2', text: 'Said rude things.' });
  assert.deepEqual(await client.sendReport(payload), { ok: true, code: null, message: R.REPORT_THANKS, duplicate: false, retryable: false });
  assert.equal(sock.emits.length, 1);
  assert.equal(sock.emits[0].ev, 'reportPlayer');
  assert.equal(sock.emits[0].ms, 15000);
  assert.deepEqual(sock.emits[0].payload, payload);
  reply = { ok: false, code: 'report_limit', message: 'You can send 5 reports a day. Try again tomorrow.' };
  const lim = await client.sendReport(payload);
  assert.equal(lim.ok, false);
  assert.equal(lim.message, 'You can send 5 reports a day. Try again tomorrow.');
  assert.equal(lim.retryable, false);
  reply = undefined; // an ack with no body
  assert.equal((await client.sendReport(payload)).message, R.REPORT_RETRY);
  // nothing to send: no emit
  const before = sock.emits.length;
  assert.equal((await client.sendReport(null)).message, R.REPORT_RETRY);
  assert.equal(sock.emits.length, before);
});

// ── static guards ──────────────────────────────────────────────────────────

test('static: the new modules exist; the service only wires the pure client to getSocket', () => {
  for (const rel of ['utils/reportPlayer.js', 'utils/reportPlayerClient.js', 'services/reportPlayerService.js', 'components/ui/ReportPlayerSheet.jsx']) {
    assert.ok(existsSrc(rel), rel);
  }
  const svc = stripComments(readSrc('services/reportPlayerService.js'));
  assert.ok(svc.includes('export const { getReportConfig, sendReport } = createReportClient(getSocket);'));
  assert.ok(svc.includes("import { getSocket } from './socketService';"));
  const client = stripComments(readSrc('utils/reportPlayerClient.js'));
  assert.ok(!client.includes('socket.io-client') && !client.includes('socketService'), 'pure: no socket import');
  assert.ok(client.includes(".emit('getReportConfig', {}, (err, frame) =>"));
  assert.ok(client.includes(".emit('reportPlayer', payload, (err, res) =>"));
  const pure = stripComments(readSrc('utils/reportPlayer.js'));
  assert.ok(!/^\s*import\s/m.test(pure), 'reportPlayer.js imports nothing');
  // never a game action, never queued, never a raw fetch; the result events are not listened to
  const mine = ['utils/reportPlayer.js', 'utils/reportPlayerClient.js', 'services/reportPlayerService.js', 'components/ui/ReportPlayerSheet.jsx',
    'components/ui/PlayerNotes.jsx', 'components/replay/HandReplayViewer.jsx'].map((rel) => stripComments(readSrc(rel))).join('\n');
  assert.ok(!mine.includes('emitPlayerAction'), 'a report is not a game action (no queue, no nonce)');
  const all = `${mine}\n${stripComments(readSrc('App.jsx'))}`;
  for (const ev of ['reportConfigResult', 'reportPlayerResult']) assert.ok(!all.includes(`'${ev}'`), `${ev} is not listened to (acks only)`);
  for (const rel of ['utils/reportPlayerClient.js', 'services/reportPlayerService.js', 'components/ui/ReportPlayerSheet.jsx']) {
    assert.ok(!/\bfetch(WithTimeout)?\(/.test(stripComments(readSrc(rel))), `${rel}: no fetch`);
  }
});

test('static: ReportPlayerSheet is a portal modal with the spec copy, Send enabled only when complete', () => {
  const sheet = readSrc('components/ui/ReportPlayerSheet.jsx');
  const code = stripComments(sheet);
  assert.ok(code.includes('createPortal(sheet, document.body)'));
  assert.ok(code.includes('className="report-player-sheet"'));
  assert.ok(code.includes('className="report-player-backdrop"'));
  assert.ok(/role="dialog"[\s\S]{0,40}aria-modal="true"[\s\S]{0,40}aria-labelledby=\{titleId\}/.test(code));
  assert.ok(code.includes("const TITLE_TEXT = 'Report a player';"));
  assert.ok(code.includes("const WHAT_TEXT = 'What happened';"));
  assert.ok(code.includes("const MORE_TEXT = 'Tell us more';"));
  assert.ok(code.includes("const PLACEHOLDER_TEXT = 'Describe what happened. Stick to what you saw or heard.';"));
  assert.ok(code.includes('Who: {whoText}'));
  // b5-fix F02: the replay's "<name> - Seat N" label when it has one, else the name, else 'Player'
  assert.ok(code.includes("const whoText = (subject && typeof subject.label === 'string' && subject.label.trim())"));
  assert.ok(code.includes("|| (subject && subject.name) || 'Player';"));
  assert.ok(code.includes('{text.length} / {REPORT_TEXT_MAX}'), 'counter n / 1000');
  assert.ok(code.includes('maxLength={REPORT_TEXT_MAX}'));
  assert.ok(code.includes('{REPORT_FOOTNOTE}'));
  assert.ok(code.includes("{busy ? 'Sending…' : 'Send report'}"));
  assert.ok(/>\s*Cancel\s*</.test(code) && />\s*Close\s*</.test(code));
  assert.ok(code.includes('disabled={!canSend}'), 'Send only with a section and words');
  assert.ok(code.includes('const canSend = !!payload && !busy;'));
  assert.ok(code.includes('sendReport(payload)'));
  assert.ok(code.includes("const ERROR_BLUE = '#93C5FD';"));
  assert.ok(/className="report-player-error" role="alert"[^>]*color: ERROR_BLUE/.test(code), 'errors in #93C5FD');
  assert.ok(code.includes('type="radio"'), 'What happened: a radio list');
  assert.ok(code.includes('list.map((s) =>'), "the server's sections");
  assert.ok(code.includes('e.stopPropagation();'), 'keys never reach the table hotkeys; a tap never closes the card behind');
});

test('static (b5-fix F04 / F22 / F23): focus stays in the sheet, outside keys stopped in the capture phase, drag-out keeps the report, focus goes back', () => {
  const code = stripComments(readSrc('components/ui/ReportPlayerSheet.jsx'));
  // F04: a tap on the sheet's text keeps focus in the dialog
  assert.ok(/role="dialog"[\s\S]{0,120}tabIndex=\{-1\}/.test(code), 'the dialog is focusable by a tap (tabIndex -1)');
  assert.ok(code.includes("outline: 'none',"));
  // F04: the window keydown guard, CAPTURE phase, added on open and removed on close
  assert.ok(code.includes("window.addEventListener('keydown', onWindowKeyDown, true);"));
  assert.ok(code.includes("return () => window.removeEventListener('keydown', onWindowKeyDown, true);"));
  assert.ok(code.includes('guardKeyOutsideSheet(e, dialogEl.current, {'));
  assert.ok(code.includes('onEscape: () => closeRef.current(),'));
  assert.ok(code.includes('trapTab: trapTabKey,'));
  assert.ok(code.includes('useEffect(() => { closeRef.current = close; }, [close]);'), 'Escape uses the latest close (busy-aware)');
  // F04: Tab while the dialog itself has focus goes to its first / last stop
  assert.ok(code.includes('trapTabKey(e, e.currentTarget, active === e.currentTarget ? null : active);'));
  // F22: the backdrop closes only when the press started on it
  assert.ok(code.includes('onPointerDown={noteBackdropDown}'));
  assert.ok(code.includes('onMouseDown={noteBackdropDown}'));
  assert.ok(code.includes('const noteBackdropDown = (e) => { downOnBackdrop.current = e.target === e.currentTarget; };'));
  assert.ok(code.includes('if (startedHere && e.target === e.currentTarget) close();'));
  assert.ok(!code.includes('if (e.target === e.currentTarget) close(); }}'), 'the old click-only close is gone');
  // F23: the fallback focus target when the opener is gone
  assert.ok(code.includes('export default function ReportPlayerSheet({ subject, reportContext, sections, onClose, returnFocusRef = null })'));
  assert.ok(code.includes('if (restoreFocusTo(opener, doc)) return;'));
  assert.ok(code.includes('if (returnFocusRef && returnFocusRef.current) restoreFocusTo(returnFocusRef.current, doc);'));
});

test('static (b5-fix F23): the replay hands its report button to the sheet for focus on close', () => {
  const viewer = stripComments(readSrc('components/replay/HandReplayViewer.jsx'));
  assert.ok(viewer.includes('const reportBtnRef = useRef(null);'));
  assert.ok(/ref=\{reportBtnRef\}\s*type="button"\s*className="replay-btn replay-report-btn"/.test(viewer));
  assert.ok(viewer.includes('returnFocusRef={reportBtnRef}'));
});

test('static: PlayerNotes shows "Report player" only when the server says on, for a real account, at a known table', () => {
  const notes = stripComments(readSrc('components/ui/PlayerNotes.jsx'));
  assert.ok(notes.includes("export default function PlayerNotes({ playerName, publicId = null, onClose, reportContext = null })"));
  assert.ok(notes.includes('getReportConfig()'), 'asks on mount');
  assert.ok(/useEffect\(\(\) => \{\s*let live = true;\s*getReportConfig\(\)[\s\S]{0,160}\}, \[\]\);/.test(notes), 'on mount only');
  assert.ok(notes.includes('const showReport = !!reportCtx && reportEntryVisible(reportConfig, { publicId });'));
  assert.ok(notes.includes('className="report-player-button"'));
  assert.ok(/className="report-player-button"[\s\S]{0,400}>\s*Report player\s*</.test(notes));
  assert.ok(/border: '1px solid #93C5FD', background: 'transparent',\s*color: '#93C5FD'[\s\S]{0,200}Report player/.test(notes), 'blue outline like Clear');
  // in the action row, after Save / Clear
  assert.ok(notes.indexOf('className="report-player-button"') > notes.indexOf('onClick={handleDelete}'));
  assert.ok(notes.indexOf('className="report-player-button"') > notes.indexOf('onClick={handleSave}'));
  assert.ok(notes.includes('sections={reportConfig.sections}'));
  assert.ok(notes.includes('subject={{ publicId, name: playerName }}'));
  // the notes keep working exactly as before
  assert.ok(notes.includes('notes[noteKey] = '));
  assert.ok(/>\s*Save\s*</.test(notes) && />\s*Clear\s*</.test(notes));
});

test('static: App snapshots the table into notesPlayer.report and passes it; the shared replay link is NOT reportable', () => {
  const app = stripComments(readSrc('App.jsx'));
  assert.ok(app.includes('const gs = useTableStore.getState().gameState;'));
  assert.ok(app.includes('{ tableId: gs.tableId ?? null, tournamentId: gs.tournamentId ?? null, handNumber: gs.handNumber ?? null }'));
  assert.ok(app.includes('{ name: subject.name, publicId: subject.publicId || null, report }'));
  assert.ok(app.includes('{ name: subject, publicId: null, report }'));
  assert.ok(app.includes('reportContext={notesPlayer.report}'));
  assert.ok(app.includes('publicId={notesPlayer.publicId}'), 'the ON-10 key is kept');
  // the shared replay (no sign-in) mount is unchanged: no reportable
  const shared = app.slice(app.indexOf('if (sharedReplay) {'), app.indexOf('if (sharedReplay) {') + 600);
  assert.ok(shared.includes('<HandReplayViewer'));
  assert.ok(!shared.includes('reportable'));
  assert.equal(count(app, 'reportable'), 0);
});

test('static: only the player\'s OWN replays pass reportable (GameHUD, Lobby); the replay button sits before Share Hand', () => {
  const hud = stripComments(readSrc('components/game/GameHUD.jsx'));
  assert.ok(hud.includes('hideStrength={helpToolsOff || qualifierTableOpen} reportable />'));
  const lobby = stripComments(readSrc('components/ui/Lobby.jsx'));
  assert.ok(lobby.includes('<HandReplayViewer history={replayHand} onClose={() => setReplayHand(null)} reportable />'));
  const viewer = stripComments(readSrc('components/replay/HandReplayViewer.jsx'));
  assert.ok(viewer.includes("export default function HandReplayViewer({ history, onClose, hideStrength = false, reportable = false })"), 'default false');
  assert.ok(viewer.includes('className="replay-btn replay-report-btn"'));
  assert.ok(/className="replay-btn replay-report-btn"[\s\S]{0,200}>\s*Report a player in this hand\s*</.test(viewer));
  assert.ok(viewer.indexOf('className="replay-btn replay-report-btn"') < viewer.indexOf('onClick={handleShareHand}'), 'before Share Hand');
  assert.ok(viewer.includes('const showReport = reportable && !!reportConfig && reportConfig.enabled === true'));
  assert.ok(viewer.includes('reportSubjects.length > 0'));
  assert.ok(viewer.includes('if (!reportable) return undefined;'), 'no ask at all for a shared replay');
  assert.ok(viewer.includes('reportSubjects.map((s) =>'), 'the picker of names');
  // b5-fix F02: the picker shows the "<name> - Seat N" label for a repeated name
  assert.ok(viewer.includes('{s.label || s.name}'));
  assert.ok(viewer.includes('key={s.publicId}'));
  // b5-fix F03: hidden once the record is known to be 7 days old or more
  assert.ok(viewer.includes('&& replayReportWindowOpen(history, reportAskedAt);'));
  assert.ok(viewer.includes('.then((cfg) => { if (live) { setReportAskedAt(Date.now()); setReportConfig(cfg); } })'), 'the clock is read in the answer callback, never in render');
  assert.ok(viewer.includes('context: reportContextOf({ tableId: history && history.tableId, tournamentId: history && history.tournamentId, handNumber: history && history.handNumber })'));
  assert.ok(viewer.includes('<ReportPlayerSheet'));
  // Share Hand / Close are kept
  assert.ok(/onClick=\{handleShareHand\}[^>]*>\s*Share Hand/.test(viewer));
  assert.ok(viewer.includes('<button className="replay-close" onClick={onClose}>Close</button>'));
  // every mount in the app: only GameHUD + Lobby are reportable
  const mounts = ['App.jsx', 'components/game/GameHUD.jsx', 'components/ui/Lobby.jsx']
    .map((rel) => (stripComments(readSrc(rel)).match(/<HandReplayViewer[\s\S]*?\/>/g) || []).map((m) => [rel, m.includes('reportable')]))
    .flat();
  assert.deepEqual(mounts.map(([rel, r]) => `${rel}:${r}`), ['App.jsx:false', 'components/game/GameHUD.jsx:true', 'components/ui/Lobby.jsx:true']);
});

// ── no red, no registered sign, no exclamation marks ───────────────────────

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

test('no red: every colour literal in the report sheet, the report modules and the two cards that open it', () => {
  // the parser itself still catches red
  assert.ok(colorsIn('a{color:#E63946;border:1px solid red}').every(isRedColor));
  const files = [
    'components/ui/ReportPlayerSheet.jsx', 'utils/reportPlayer.js', 'utils/reportPlayerClient.js', 'services/reportPlayerService.js',
    'components/ui/PlayerNotes.jsx', 'components/replay/HandReplayViewer.jsx',
  ];
  const hits = [];
  let sheetColours = 0;
  for (const rel of files) {
    const found = colorsIn(stripComments(readSrc(rel)));
    if (rel.endsWith('ReportPlayerSheet.jsx')) sheetColours = found.length;
    for (const col of found) if (isRedColor(col)) hits.push(`${rel}: ${col.text}`);
  }
  assert.ok(sheetColours > 10, "the scan saw the sheet's colours");
  assert.deepEqual(hits, []);
  // the sheet adds no stylesheet of its own (inline styles only)
  assert.ok(!/import\s+['"][^'"]+\.css['"]/.test(readSrc('components/ui/ReportPlayerSheet.jsx')));
});

test('copy: TM sign only, never the registered sign; no exclamation marks in the report copy', () => {
  for (const rel of ['components/ui/ReportPlayerSheet.jsx', 'utils/reportPlayer.js', 'utils/reportPlayerClient.js', 'services/reportPlayerService.js',
    'components/ui/PlayerNotes.jsx', 'components/replay/HandReplayViewer.jsx']) {
    assert.ok(!readSrc(rel).includes('\u00ae'), `${rel}: never the registered sign`);
  }
  const sheet = stripComments(readSrc('components/ui/ReportPlayerSheet.jsx'));
  const literals = [...sheet.matchAll(/'((?:[^'\\\n]|\\.)*)'/g)].map((m) => m[1]);
  const jsxText = [...sheet.matchAll(/>([^<>{}=]*[A-Za-z][^<>{}=]*)</g)].map((m) => m[1].trim()).filter(Boolean);
  assert.ok(jsxText.includes('Cancel') && jsxText.includes('Close'), 'the JSX texts were read');
  for (const s of [...literals, ...jsxText]) assert.ok(!s.includes('!'), `no exclamation mark: ${s}`);
  for (const k of Object.keys(R)) {
    if (typeof R[k] === 'string') assert.ok(!R[k].includes('!'), k);
  }
  assert.ok(stripComments(readSrc('components/ui/PlayerNotes.jsx')).includes('Report player'));
});

// ── canonical-features ─────────────────────────────────────────────────────

test('canonical-features: the 4 step-7 tokens are non-comment manifest lines and literals in the source', () => {
  const raw = fs.readFileSync(new URL('canonical-features.txt', ROOT_DIR), 'utf8');
  assert.equal(count(raw, '\r'), 0, 'manifest stays LF');
  const deployTokens = raw.split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
  const tokens = ['report-player-button', 'replay-report-btn', 'report-player-sheet', 'Report a player in this hand'];
  for (const t of tokens) assert.ok(deployTokens.includes(t), `manifest line: ${t}`);
  const src = ['components/ui/PlayerNotes.jsx', 'components/replay/HandReplayViewer.jsx', 'components/ui/ReportPlayerSheet.jsx']
    .map((rel) => stripComments(readSrc(rel))).join('\n');
  assert.ok(src.includes('className="report-player-button"'));
  assert.ok(src.includes('className="replay-btn replay-report-btn"'));
  assert.ok(src.includes('className="report-player-sheet"'));
  assert.ok(/>\s*Report a player in this hand\s*</.test(src), 'JSX text (kept verbatim in the bundle)');
  // the earlier blocks are still there (never delete a feature line)
  for (const t of ['play-refusal-details', 'chat-refusal-notice', 'conduct-accept-sheet-online', 'onlineConductSheet']) {
    assert.ok(deployTokens.includes(t), `kept: ${t}`);
  }
});
