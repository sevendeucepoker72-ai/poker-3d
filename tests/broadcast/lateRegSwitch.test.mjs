// 2026-12-06 (owner, ~11:40 AM MT: "Also need a switch to open registration
// without restarting the server") - the .online client half of the late-entry
// switch (cross-repo contract part D). A site admin sets a running qualifier's
// late entry to Open / Closed / Automatic; a newer poker-server then sends on
// the list item and on the switch's qualifierTournamentUpdate:
//   lateRegOverride      'open' | 'closed' | null
//   lateRegOpen          can go false -> true now (a reopen)
//   lateRegClosedReason  + 'director' (the director's close)
//   lateRegUntil         the EFFECTIVE late-window end (moved by an extension)
// and every room of the event gets a serverAnnouncement (kind
// 'late_reg_reopened' / 'late_reg_closed'). An older server sends none of these:
// every line must then read word for word as before. Also here: the seat-place
// lines say "the seat-winning places", never "every player left wins a seat"
// (poker-server b0aacab: the 10-seat yearly cap and the seat pass-down mean a
// player in a seat-winning place may not get a seat himself).
// node:test, no dependency; loads the REAL pure modules (+ static guards on the
// JSX and the canonical-features manifest).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const SRC_DIR = new URL('../../src/', import.meta.url);
const L = await import(new URL('utils/qualifierList.js', SRC_DIR).href);
const R = await import(new URL('content/qualifierRules.js', SRC_DIR).href);
const F = await import(new URL('utils/tableFlows.js', SRC_DIR).href);
const A = await import(new URL('utils/serverAnnouncement.js', SRC_DIR).href);
const readSrc = (rel) => fs.readFileSync(new URL(rel, SRC_DIR), 'utf8');
const CANON = fs.readFileSync(new URL('../../canonical-features.txt', import.meta.url), 'utf8');
const ASCII = /^[\x20-\x7e]*$/;

// Sunday Dec 6, 2026 (MST = UTC-7): 11:00 AM start = 18:00Z; 1:00 PM = 20:00Z; 2:00 PM = 21:00Z; 3:00 PM = 22:00Z.
const START = '2026-12-06T18:00:00.000Z';
const NOT_BEFORE = '2026-12-06T20:00:00.000Z';
const UNTIL = '2026-12-06T21:00:00.000Z';
const EXTENDED = '2026-12-06T22:00:00.000Z';
const AT_1210 = Date.parse('2026-12-06T19:10:00.000Z');
const AT_1330 = Date.parse('2026-12-06T20:30:00.000Z');
const AT_1430 = Date.parse('2026-12-06T21:30:00.000Z');
const SUNDAY_PACKAGE = { 1: 3, 2: 2, 3: 2, 4: 2, 5: 1, 6: 1, 7: 1, 8: 1, 9: 1, 10: 1 };

/** The 2026-12-06 morning server (3be3983 + b0aacab): close-rule fields, no switch fields. */
const ruleRaw = (over = {}) => ({
  qualifierId: 'w-1206', type: 'weekly', name: 'Weekly Qualifier - Dec 6', status: 'running',
  scheduledAt: START, signupOpensAt: '2026-12-06T15:00:00.000Z', signupClosesAt: UNTIL, lateRegUntil: UNTIL,
  players: 12, seatsForTop: 10, seatPackage: SUNDAY_PACKAGE, lateRegClosesAtBubble: true, seedsHeldUntilEnd: true,
  lateRegOpen: true, lateRegClosedAt: null, lateRegClosedReason: null, tournamentId: 't-1206',
  lateRegCloseNotBefore: NOT_BEFORE, lateRegCloseAtPlayersLeft: 10, playersLeft: 11, ...over,
});
/** The switch server: + lateRegOverride on every item. */
const switchRaw = (over = {}) => ruleRaw({ lateRegOverride: null, ...over });
/** The live 2026-10-24 server: none of the 2026-12-06 fields. */
const olderRaw = (over = {}) => {
  const r = ruleRaw(over);
  for (const k of ['lateRegCloseNotBefore', 'lateRegCloseAtPlayersLeft', 'playersLeft']) if (!(k in over)) delete r[k];
  return r;
};
const norm = (raw) => L.normalizeQualifierItem(raw);
const CLOSED_BUBBLE = { lateRegOpen: false, lateRegClosedAt: '2026-12-06T20:05:00.000Z', lateRegClosedReason: 'seat_bubble', playersLeft: 10 };

/** QualifierLobby's updateHandler merge, as written there (status / cancelled / players, then the extras). */
function applyUpdate(q, data) {
  const validStatus = ['scheduled', 'registering', 'running', 'finished'].includes(data.status) ? data.status : null;
  return {
    ...q,
    status: validStatus || q.status,
    cancelled: data.cancelled === true ? true : q.cancelled,
    players: Number.isFinite(Number(data.registeredCount)) ? Number(data.registeredCount)
      : (typeof data.players === 'number' ? data.players : q.players),
    ...L.qualifierUpdateExtras(data),
  };
}

/** Everything the card, the detail window and the buttons show for one item at one moment. */
function view(q, now, { mine = false, eliminated = false, qualified = true } = {}) {
  const state = L.qualifierSignupState(q, now);
  const acts = F.qualifierRunningActions({ state, mine, eliminated: mine ? eliminated : q.eliminated, qualified, reEntriesLeft: null, tournamentId: q.tournamentId });
  const held = L.qualifierTablesHeld(q, now);
  return {
    state,
    home: L.qualifierHomeStatus(q, now).text,
    // The Play tab card's late line (QualifierLobby: reopened, else the tail, else the 2:00 PM words).
    playTab: state === 'late' && !held
      ? (L.qualifierLateReopenedText(q, now) || (L.qualifierLateWindowTail(q, now) ? `Late registration${L.qualifierLateWindowTail(q, now)}` : null))
      : null,
    // The blue note (renderAction: only while 'running').
    note: state === 'running' ? L.qualifierLateRegClosedText(q) : null,
    // The detail window's late line (QualifierDashboard order: closed note, reopened, rule text).
    detail: (state === 'running' ? L.qualifierLateRegClosedText(q) : null)
      || (L.qualifierLateReopenedText(q, now) ? `${L.qualifierLateReopenedText(q, now)}.` : null)
      || L.qualifierLateCloseRuleText(q),
    lateRegister: acts.lateRegister,
    reenter: F.qualifierRunningActions({ state, mine: true, eliminated: true, qualified, reEntriesLeft: null, tournamentId: q.tournamentId }).reenter,
  };
}

// ── The list item and the update frame ──────────────────────────────────────

test('normalize: lateRegOverride and the director reason pass through; junk and an older server read null', () => {
  assert.equal(norm(switchRaw({ lateRegOverride: 'open' })).lateRegOverride, 'open');
  assert.equal(norm(switchRaw({ lateRegOverride: 'closed' })).lateRegOverride, 'closed');
  for (const v of [null, undefined, 'auto', 'OPEN', true, 1, '']) assert.equal(norm(switchRaw({ lateRegOverride: v })).lateRegOverride, null, String(v));
  assert.equal(norm(olderRaw()).lateRegOverride, null);
  assert.equal(norm(switchRaw({ lateRegOpen: false, lateRegClosedReason: 'director' })).lateRegClosedReason, 'director');
  for (const r of ['seat_bubble', 'time']) assert.equal(norm(olderRaw({ lateRegOpen: false, lateRegClosedReason: r })).lateRegClosedReason, r);
  assert.equal(norm(switchRaw({ lateRegOpen: false, lateRegClosedReason: 'admin' })).lateRegClosedReason, null);
  // The effective end is simply the server's lateRegUntil.
  assert.equal(norm(switchRaw({ lateRegOverride: 'open', lateRegUntil: EXTENDED })).lateRegUntil, Date.parse(EXTENDED));
});

test('update extras: the switch fields merge ONLY when sent; an older frame merges exactly what it did', () => {
  // An older server's frames: unchanged.
  assert.deepEqual(L.qualifierUpdateExtras({ qualifierId: 'w', status: 'running', players: 12, registeredCount: 12 }), {});
  assert.deepEqual(L.qualifierUpdateExtras({ lateRegOpen: false, lateRegClosedAt: '2026-12-06T20:05:00.000Z', lateRegClosedReason: 'seat_bubble' }),
    { lateRegOpen: false, lateRegClosedAt: Date.parse('2026-12-06T20:05:00.000Z'), lateRegClosedReason: 'seat_bubble' });
  // The switch's reopen frame.
  assert.deepEqual(L.qualifierUpdateExtras({ lateRegOpen: true, lateRegClosedAt: null, lateRegClosedReason: null, lateRegUntil: EXTENDED, lateRegOverride: 'open' }),
    { lateRegOpen: true, lateRegClosedAt: null, lateRegClosedReason: null, lateRegUntil: Date.parse(EXTENDED), lateRegOverride: 'open' });
  // A reopen that does not name the close leaves no stale close behind (no latch).
  assert.deepEqual(L.qualifierUpdateExtras({ lateRegOpen: true }), { lateRegOpen: true, lateRegClosedAt: null, lateRegClosedReason: null });
  // The director's close.
  assert.deepEqual(L.qualifierUpdateExtras({ lateRegOpen: false, lateRegClosedAt: NOT_BEFORE, lateRegClosedReason: 'director', lateRegOverride: 'closed' }),
    { lateRegOpen: false, lateRegClosedAt: Date.parse(NOT_BEFORE), lateRegClosedReason: 'director', lateRegOverride: 'closed' });
  // 'auto': the override cleared; a junk / null lateRegUntil never clears the listed end.
  assert.deepEqual(L.qualifierUpdateExtras({ lateRegOverride: null }), { lateRegOverride: null });
  assert.deepEqual(L.qualifierUpdateExtras({ lateRegUntil: null }), {});
  assert.deepEqual(L.qualifierUpdateExtras({ lateRegUntil: 'later' }), {});
});

test('qualifierLateRegReopened: only a false -> true flip of the same event', () => {
  assert.equal(L.qualifierLateRegReopened({ lateRegOpen: false }, { lateRegOpen: true }), true);
  assert.equal(L.qualifierLateRegReopened({ lateRegOpen: false }, L.qualifierUpdateExtras({ lateRegOpen: true })), true);
  assert.equal(L.qualifierLateRegReopened({ lateRegOpen: true }, { lateRegOpen: true }), false);
  assert.equal(L.qualifierLateRegReopened({ lateRegOpen: null }, { lateRegOpen: true }), false);
  assert.equal(L.qualifierLateRegReopened({ lateRegOpen: false }, { lateRegOpen: false }), false);
  assert.equal(L.qualifierLateRegReopened({ lateRegOpen: false }, {}), false);
  assert.equal(L.qualifierLateRegReopened(undefined, { lateRegOpen: true }), false);
  assert.equal(L.qualifierLateRegReopened({ lateRegOpen: false }, undefined), false);
});

// ── Reopen: false -> true, through the update merge and the list ────────────

test('reopen through the update merge: buttons, card, note and detail window all come back; no closed state latches', () => {
  const closed = norm(switchRaw(CLOSED_BUBBLE));
  const before = view(closed, AT_1330);
  assert.equal(before.state, 'running');
  assert.equal(before.lateRegister, false);
  assert.equal(before.reenter, false);
  assert.equal(before.note, 'Late entry and re-entry closed: 10 players are left, all in the seat-winning places.');
  assert.equal(before.home, 'Running · late entry closed · the field is down to the seat-winning places');

  // The director reopens (no extension): the switch's lobby update.
  const frame = { qualifierId: 'w-1206', status: 'running', registeredCount: 12, players: 12, lateRegOpen: true, lateRegClosedAt: null, lateRegClosedReason: null,
    lateRegUntil: UNTIL, lateRegOverride: 'open', lateRegCloseNotBefore: NOT_BEFORE, lateRegCloseAtPlayersLeft: 10, playersLeft: 10 };
  const open = applyUpdate(closed, frame);
  const after = view(open, AT_1330);
  assert.equal(after.state, 'late');
  assert.equal(after.lateRegister, true, 'Late Register is back');
  assert.equal(after.reenter, true, 'Re-enter is back');
  assert.equal(after.note, null, 'no closed note');
  assert.equal(after.home, 'Late entry reopened - open until 2:00 PM MT');
  assert.equal(after.playTab, 'Late entry reopened - open until 2:00 PM MT');
  assert.equal(after.detail, 'Late entry reopened - open until 2:00 PM MT.');
  assert.equal(open.lateRegClosedReason, null);
  assert.equal(open.lateRegClosedAt, null);
  assert.equal(L.qualifierResultsTournamentId(open, AT_1330), 't-1206');
  assert.equal(L.featuredQualifier([open], AT_1330), open);

  // A reopen frame that carries only lateRegOpen (no close fields): the same, nothing latched.
  const bare = applyUpdate(closed, { qualifierId: 'w-1206', status: 'running', lateRegOpen: true });
  assert.equal(view(bare, AT_1330).state, 'late');
  assert.equal(view(bare, AT_1330).lateRegister, true);
  assert.equal(bare.lateRegClosedReason, null);

  // Closed again by the director, then reopened again: every cycle reads the live item.
  const dirClosed = applyUpdate(open, { qualifierId: 'w-1206', lateRegOpen: false, lateRegClosedAt: '2026-12-06T20:40:00.000Z', lateRegClosedReason: 'director', lateRegOverride: 'closed' });
  const d = view(dirClosed, AT_1330);
  assert.equal(d.state, 'running');
  assert.equal(d.lateRegister, false);
  assert.equal(d.reenter, false);
  assert.equal(d.note, 'Late entry and re-entry were closed by the tournament director.');
  assert.equal(d.detail, 'Late entry and re-entry were closed by the tournament director.');
  assert.equal(d.home, 'Running · late entry closed by the tournament director');
  const reopened = applyUpdate(dirClosed, frame);
  assert.deepEqual(view(reopened, AT_1330), after);
});

test('reopen through the list normalize: the next list item alone brings everything back', () => {
  const closed = norm(switchRaw(CLOSED_BUBBLE));
  const listed = norm(switchRaw({ lateRegOpen: true, lateRegClosedAt: null, lateRegClosedReason: null, lateRegOverride: 'open', playersLeft: 10 }));
  assert.equal(L.qualifierLateRegReopened(closed, listed), true);
  const v = view(listed, AT_1330);
  assert.equal(v.state, 'late');
  assert.equal(v.lateRegister, true);
  assert.equal(v.reenter, true);
  assert.equal(v.note, null);
  assert.equal(v.home, 'Late entry reopened - open until 2:00 PM MT');
  // The normalized list (sorted, deduped) carries it the same.
  const [q] = L.normalizeQualifierList([switchRaw({ lateRegOpen: true, lateRegOverride: 'open' })]);
  assert.equal(L.qualifierSignupState(q, AT_1330), 'late');
  assert.deepEqual(L.qualifierStatusCounts([q], AT_1330), { upcoming: 0, live: 1, finished: 0 });
});

test('the reopened line uses the EFFECTIVE end: an extension past 2:00 PM keeps the card in late entry', () => {
  // Closed at 2:00 PM ('time'), then reopened at 2:30 PM until 3:00 PM.
  const closedByTime = norm(switchRaw({ lateRegOpen: false, lateRegClosedAt: UNTIL, lateRegClosedReason: 'time', playersLeft: 9 }));
  assert.equal(view(closedByTime, AT_1430).state, 'running');
  assert.equal(view(closedByTime, AT_1430).home, 'Running · late entry closed');
  const frame = { qualifierId: 'w-1206', status: 'running', lateRegOpen: true, lateRegClosedAt: null, lateRegClosedReason: null, lateRegUntil: EXTENDED, lateRegOverride: 'open', playersLeft: 9 };
  const ext = applyUpdate(closedByTime, frame);
  const v = view(ext, AT_1430);
  assert.equal(v.state, 'late');
  assert.equal(v.lateRegister, true);
  assert.equal(v.reenter, true);
  assert.equal(v.home, 'Late entry reopened - open until 3:00 PM MT');
  assert.equal(v.playTab, 'Late entry reopened - open until 3:00 PM MT');
  assert.equal(v.detail, 'Late entry reopened - open until 3:00 PM MT.');
  // The same from the list item (the server's lateRegUntil is the effective end).
  assert.equal(L.qualifierLateReopenedText(norm(switchRaw({ lateRegOverride: 'open', lateRegUntil: EXTENDED })), AT_1430), 'Late entry reopened - open until 3:00 PM MT');
  // Once the effective end passes, the card says closed again (the server's 'time' close).
  assert.equal(L.qualifierSignupState(ext, Date.parse(EXTENDED) + 1000), 'running');
  assert.equal(L.qualifierLateReopenedText(ext, Date.parse(EXTENDED) + 1000), null);
});

test('the reopened line: only while the switch holds it open and the card is in late entry', () => {
  const q = norm(switchRaw({ lateRegOverride: 'open' }));
  assert.equal(L.qualifierLateReopenedText(q, AT_1210), 'Late entry reopened - open until 2:00 PM MT');
  // Never "... or 10 players left" / "open until at least 1:00 PM MT" while held open.
  assert.equal(L.qualifierLateWindowTail(q, AT_1210), null);
  assert.equal(L.qualifierLateWindowTail(q, AT_1330), null);
  assert.equal(L.qualifierHomeStatus(q, AT_1330).text, 'Late entry reopened - open until 2:00 PM MT');
  // No end sent: no time is made up.
  assert.equal(L.qualifierLateReopenedText(norm(switchRaw({ lateRegOverride: 'open', lateRegUntil: null, signupClosesAt: UNTIL, signupOpen: true })), AT_1330), 'Late entry reopened');
  // Not held open: null (the normal lines).
  for (const over of [{ lateRegOverride: null }, { lateRegOverride: 'closed', lateRegOpen: false, lateRegClosedReason: 'director' },
    { lateRegOverride: 'open', lateRegOpen: false, lateRegClosedReason: 'time' }, { lateRegOverride: 'open', lateRegOpen: null },
    { lateRegOverride: 'open', status: 'finished' }]) {
    assert.equal(L.qualifierLateReopenedText(norm(switchRaw(over)), AT_1330), null, JSON.stringify(over));
  }
  assert.equal(L.qualifierLateReopenedText(null, AT_1330), null);
  assert.ok(ASCII.test(L.qualifierLateReopenedText(q, AT_1330)));
});

test("'auto' after a director close: the override clears and the normal lines are back", () => {
  const dir = norm(switchRaw({ lateRegOpen: false, lateRegClosedReason: 'director', lateRegClosedAt: NOT_BEFORE, lateRegOverride: 'closed' }));
  const auto = applyUpdate(dir, { qualifierId: 'w-1206', lateRegOpen: true, lateRegClosedAt: null, lateRegClosedReason: null, lateRegOverride: null, lateRegUntil: UNTIL, playersLeft: 11 });
  assert.equal(auto.lateRegOverride, null);
  assert.equal(view(auto, AT_1210).home, 'Running · late entry open until at least 1:00 PM MT');
  assert.equal(view(auto, AT_1330).home, 'Running · late entry until 2:00 PM MT or 10 players left');
  assert.equal(view(auto, AT_1330).playTab, 'Late registration until 2:00 PM MT or 10 players left');
});

// ── The director's close ────────────────────────────────────────────────────

test("director close: the note, the detail window and the home status say so; no 'Late Register' / 'Re-enter'", () => {
  const q = norm(switchRaw({ lateRegOpen: false, lateRegClosedAt: '2026-12-06T19:00:00.000Z', lateRegClosedReason: 'director', lateRegOverride: 'closed' }));
  assert.equal(L.QUALIFIER_LATE_REG_DIRECTOR_CLOSED_TEXT, 'Late entry and re-entry were closed by the tournament director.');
  const v = view(q, AT_1210);
  assert.equal(v.state, 'running');
  assert.equal(v.note, 'Late entry and re-entry were closed by the tournament director.');
  assert.equal(v.detail, 'Late entry and re-entry were closed by the tournament director.');
  assert.equal(v.home, 'Running · late entry closed by the tournament director');
  assert.equal(v.lateRegister, false);
  assert.equal(v.reenter, false);
  // Without the close-rule fields too (the reason alone decides).
  assert.equal(L.qualifierLateRegClosedText(norm(olderRaw({ lateRegOpen: false, lateRegClosedReason: 'director' }))), 'Late entry and re-entry were closed by the tournament director.');
});

// ── The announcement ────────────────────────────────────────────────────────

test("serverAnnouncement: 'late_reg_reopened' is shown like 'late_reg_closed'; no kind is dropped", () => {
  const reopened = A.serverAnnouncementNotification({ kind: 'late_reg_reopened', message: 'Late entry and re-entry are open again until 3:00 PM MT.', tournamentId: 't-1206', qualifierId: 'w-1206', at: 1 });
  assert.deepEqual(reopened, { type: 'system', title: 'Announcement', message: 'Late entry and re-entry are open again until 3:00 PM MT.' });
  const closed = A.serverAnnouncementNotification({ kind: 'late_reg_closed', message: 'Late entry and re-entry are now closed by the tournament director.' });
  assert.deepEqual(closed, { type: 'system', title: 'Announcement', message: 'Late entry and re-entry are now closed by the tournament director.' });
  assert.deepEqual(A.serverAnnouncementNotification({ kind: 'something_new', message: 'Hello' }), { type: 'system', title: 'Announcement', message: 'Hello' });
  assert.deepEqual(A.serverAnnouncementNotification({ message: 'Admin note' }), { type: 'system', title: 'Announcement', message: 'Admin note' });
  assert.equal(A.serverAnnouncementNotification({ message: 'x'.repeat(400) }).message.length, 280);
  for (const d of [null, undefined, 'text', {}, { kind: 'late_reg_reopened' }, { message: '' }]) assert.equal(A.serverAnnouncementNotification(d), null);
  // App wires it with no kind filter.
  const app = readSrc('App.jsx');
  assert.match(app, /socket\.on\('serverAnnouncement', \(data\) => \{\n\s*const notice = serverAnnouncementNotification\(data\);\n\s*if \(notice\) notifyWithResult\(notice\);[^\n]*\n\s*\}\);/);
  // 2026-12-27 (owner: the end of a hand) - the same toast, held until the winner of the hand on screen is shown.
  assert.match(app, /const notifyWithResult = \(n\) => holdUntilResult\(\(\) => useProgressStore\.getState\(\)\.addNotification\(n\)\);/);
  assert.equal((app.match(/'serverAnnouncement'/g) || []).length, 1);
  assert.equal(/\.kind\s*===\s*'late_reg/.test(app), false);
});

// ── The seat-place lines (poker-server b0aacab's wording) ───────────────────

test('seat-place lines say "the seat-winning places", never that every player left wins a seat', async () => {
  const RETIRED = /every player left wins a seat|all of them win seats|wins a seat/;
  const shown = [];
  for (const over of [{}, CLOSED_BUBBLE, { ...CLOSED_BUBBLE, playersLeft: 7 }, { ...CLOSED_BUBBLE, playersLeft: null },
    { lateRegOverride: 'open' }, { lateRegOpen: false, lateRegClosedReason: 'director' }, { lateRegCloseAtPlayersLeft: 11 }]) {
    const q = norm(switchRaw(over));
    for (const now of [AT_1210, AT_1330, AT_1430]) {
      const v = view(q, now);
      shown.push(v.home, v.playTab, v.note, v.detail);
    }
    shown.push(...R.qualifierRulesFor(q).flatMap((s) => s.rules).filter((l) => /late entry|seat-winning|down to/i.test(l)));
  }
  for (const line of shown.filter(Boolean)) assert.equal(RETIRED.test(line), false, line);
  assert.ok(shown.includes('Late entry and re-entry closed: 10 players are left, all in the seat-winning places.'));
  assert.ok(shown.includes('Late entry and re-entry closed: 7 players are left, all in the seat-winning places.'));
  assert.ok(shown.includes('Late entry and re-entry closed: the field is down to the seat-winning places.'));
  assert.ok(shown.includes('Running · late entry closed · the field is down to the seat-winning places'));
  assert.ok(shown.includes('From 1:00 PM MT, they close as soon as the field is down to the seat-winning places (10 players). If the field is already down to 10 or fewer at 1:00 PM MT, they close then.'));
  assert.ok(shown.includes('Late entry and re-entry stay open until at least 1:00 PM MT. From then, they close as soon as the field is down to the seat-winning places (10 players). They close at 2:00 PM MT at the latest. If the field never has more than 10 players, they stay open until then.'));
  // The stream overlay says it the same way.
  const S = await import(new URL('broadcast/model/standings.js', SRC_DIR).href);
  assert.equal(S.bubbleLine({ prizes: { kind: 'seats', paidPlaces: 10, bubblePlace: 11 } }, { playersLeft: 10 }), 'Down to the seat-winning places');
});

// ── An older server: word for word as before ────────────────────────────────

test('older servers (no switch fields): every line word for word as before', () => {
  // The live 2026-10-24 server.
  const open = norm(olderRaw());
  assert.equal(open.lateRegOverride, null);
  assert.equal(L.qualifierLateReopenedText(open, AT_1330), null);
  assert.equal(L.qualifierHomeStatus(open, AT_1330).text, 'Running · late entry until 2:00 PM MT');
  assert.equal(L.qualifierLateWindowTail(open, AT_1330), null);
  assert.equal(L.qualifierLateCloseRuleText(open), null);
  const bubble = norm(olderRaw({ lateRegOpen: false, lateRegClosedAt: '2026-12-06T18:10:00.000Z', lateRegClosedReason: 'seat_bubble' }));
  assert.equal(L.qualifierHomeStatus(bubble, AT_1210).text, 'Running · late entry closed at the seat bubble');
  assert.equal(L.qualifierLateRegClosedText(bubble), 'Late entry and re-entry closed: the seat bubble was reached.');
  const time = norm(olderRaw({ lateRegOpen: false, lateRegClosedReason: 'time' }));
  assert.equal(L.qualifierHomeStatus(time, AT_1430).text, 'Running · late entry closed');
  assert.equal(L.qualifierLateRegClosedText(time), null);
  // The 2:00 PM-only server (no lateRegOpen at all).
  const plain = norm(olderRaw({ lateRegOpen: undefined, lateRegClosedAt: undefined, lateRegClosedReason: undefined, lateRegClosesAtBubble: undefined }));
  assert.equal(L.qualifierHomeStatus(plain, AT_1330).text, 'Running · late entry until 2:00 PM MT');
  assert.equal(L.qualifierHomeStatus(plain, AT_1430).text, 'Running · late entry closed');
  // The morning server (3be3983 + b0aacab: close-rule fields, no switch): its lines, no reopened text.
  const rule = norm(ruleRaw());
  assert.equal(rule.lateRegOverride, null);
  assert.equal(L.qualifierHomeStatus(rule, AT_1210).text, 'Running · late entry open until at least 1:00 PM MT');
  assert.equal(L.qualifierHomeStatus(rule, AT_1330).text, 'Running · late entry until 2:00 PM MT or 10 players left');
  assert.equal(L.qualifierLateReopenedText(rule, AT_1330), null);
  // An older frame merges no switch field and never moves lateRegUntil.
  const merged = applyUpdate(open, { qualifierId: 'w-1206', status: 'running', registeredCount: 13, players: 13 });
  assert.equal(merged.lateRegUntil, Date.parse(UNTIL));
  assert.equal(merged.lateRegOverride, null);
  assert.equal(merged.players, 13);
});

// ── Review fix C-D1: the Rules window keeps the STANDING rules under the switch ──

/** The late-entry lines of the Rules window (Schedule + the hand-for-hand line). */
function rulesLateLines(q) {
  return R.qualifierRulesFor(q)
    .filter((s) => s.heading === 'Schedule' || s.heading === 'Bubble and ties')
    .flatMap((s) => s.rules)
    .filter((l) => /late entry|they close|start has to wait|hand-for-hand\. Each table/i.test(l));
}
const STANDING = [
  'Late entry and re-entry stay open until at least 1:00 PM MT. They close at 2:00 PM MT at the latest.',
  'From 1:00 PM MT, they close as soon as the field is down to the seat-winning places (10 players). If the field is already down to 10 or fewer at 1:00 PM MT, they close then.',
  'If the field never has more than 10 players, late entry and re-entry stay open until 2:00 PM MT.',
];

test('rules window (C-D1): automatic mode reads the server end, word for word as before', () => {
  const lines = rulesLateLines(norm(switchRaw()));
  for (const l of STANDING) assert.ok(lines.includes(l), l);
  assert.ok(lines.includes('If the start has to wait for players, level 1 and every break start later. The late entry times (1:00 PM MT and 2:00 PM MT) do not move.'));
  assert.equal(R.qualifierRulesContext(norm(switchRaw())).lateRegDirector, undefined);
});

test("rules window (C-D1): under the switch it states the STANDING rules, never the director's effective end", () => {
  assert.equal(R.QUALIFIER_RULES_LATE_REG_UNTIL, '2:00 PM MT');
  const cases = {
    // Held open past 2:00 PM (the list item's lateRegUntil / signupClosesAt = 3:00 PM).
    extended: switchRaw({ lateRegOverride: 'open', lateRegUntil: EXTENDED, signupClosesAt: EXTENDED }),
    // Held open with no extension (the list item's end is 2:00 PM).
    heldOpen: switchRaw({ lateRegOverride: 'open' }),
    // An end before 1:00 PM through the direct API (the admin panel does not offer it).
    earlyEnd: switchRaw({ lateRegOverride: 'open', lateRegUntil: '2026-12-06T19:30:00.000Z', signupClosesAt: '2026-12-06T19:30:00.000Z' }),
    // Closed by the director.
    closed: switchRaw({ lateRegOverride: 'closed', lateRegOpen: false, lateRegClosedReason: 'director', lateRegClosedAt: '2026-12-06T19:00:00.000Z' }),
  };
  for (const [name, raw] of Object.entries(cases)) {
    for (const q of [norm(raw), raw]) {
      const ctx = R.qualifierRulesContext(q);
      assert.equal(ctx.lateRegDirector, true, name);
      assert.equal(ctx.lateRegUntilTime, '2:00 PM MT', name);
      const lines = rulesLateLines(q);
      for (const l of STANDING) assert.ok(lines.includes(l), `${name}: ${l}`);
      // The start-waits line keeps its first sentence only; the times may have been moved by him.
      assert.ok(lines.includes('If the start has to wait for players, level 1 and every break start later.'), name);
      for (const l of lines) {
        assert.equal(/do not move|3:00 PM|12:30 PM|even if only a few players are left/.test(l), false, `${name}: ${l}`);
        assert.ok(ASCII.test(l), l);
      }
    }
  }
  // The card still says what is in force now (the effective end).
  assert.equal(L.qualifierLateReopenedText(norm(cases.extended), AT_1430), 'Late entry reopened - open until 3:00 PM MT');
  // No close rule on the item (an older server, a league night): the switch adds nothing.
  const older = olderRaw({ lateRegOverride: 'open', lateRegUntil: EXTENDED });
  assert.equal(R.qualifierRulesContext(norm(older)).lateRegDirector, undefined);
  assert.equal(R.qualifierRulesContext(norm(older)).lateRegUntilTime, undefined);
});

// ── Review fix C-D2 / X-XR-1: a 'signup_closed' refusal also goes on reopen ──

test("closed refusal: 'registration_closed' and 'signup_closed' are remembered for their event; nothing else", () => {
  assert.deepEqual([...L.QUALIFIER_CLOSED_REFUSAL_CODES], ['registration_closed', 'signup_closed']);
  assert.deepEqual(L.qualifierClosedRefusal({ success: false, code: 'signup_closed', error: 'Signup window has closed', qualifierId: 'w-1206' }, 'Signup window has closed'),
    { id: 'w-1206', text: 'Signup window has closed' });
  assert.deepEqual(L.qualifierClosedRefusal({ success: false, code: 'registration_closed', qualifierId: 77 }, 'x'), { id: '77', text: 'x' });
  for (const data of [{ code: 'signup_not_open', qualifierId: 'w-1206' }, { code: 'not_qualified', qualifierId: 'w-1206' },
    { code: 'already_registered', qualifierId: 'w-1206' }, { code: 'signup_closed' }, { code: 'signup_closed', qualifierId: null },
    { error: 'Registration failed' }, null, undefined, 'signup_closed']) {
    assert.equal(L.qualifierClosedRefusal(data, 'text'), null, JSON.stringify(data));
  }
});

test("closed refusal: a tap refused 'signup_closed' just after 2:00 PM goes when the director reopens past 2:00 PM", () => {
  // QualifierLobby's dropClosedRefusalOnReopen, as written there (the listed item, the update's extras).
  const drop = (shown, listed, next) => !!shown && !!listed && listed.qualifierId === shown.id && L.qualifierLateRegReopened(listed, next);
  // 2:00:05 PM: the card (last list 1:59:58 PM) still offered Late Register; the server refused.
  const refusal = { success: false, code: 'signup_closed', error: 'Signup window has closed', qualifierId: 'w-1206' };
  const shown = L.qualifierClosedRefusal(refusal, refusal.error);
  assert.ok(shown);
  // The next list (asked at once after the refusal) says closed by the clock: the message stays.
  const closedByTime = norm(switchRaw({ lateRegOpen: false, lateRegClosedAt: UNTIL, lateRegClosedReason: 'time', playersLeft: 9 }));
  assert.equal(drop(shown, norm(switchRaw()), closedByTime), false);
  // 2:15 PM: the director opens until 3:30 PM; the update frame says open: the message goes.
  const extras = L.qualifierUpdateExtras({ qualifierId: 'w-1206', lateRegOpen: true, lateRegClosedAt: null, lateRegClosedReason: null, lateRegUntil: '2026-12-06T22:30:00.000Z', lateRegOverride: 'open' });
  assert.equal(drop(shown, closedByTime, extras), true);
  // ... and from the list alone too.
  assert.equal(drop(shown, closedByTime, norm(switchRaw({ lateRegOverride: 'open', lateRegUntil: '2026-12-06T22:30:00.000Z' }))), true);
  // Another event reopening never drops it.
  assert.equal(drop(shown, { ...closedByTime, qualifierId: 'other' }, extras), false);
});

// ── Static guards (JSX wiring, no red, the manifest) ────────────────────────

test('wiring: the Play tab line, the detail window order, the refusal that goes on reopen; blue only', () => {
  const lobby = readSrc('components/ui/QualifierLobby.jsx');
  assert.match(lobby, /const lateReopened = state === 'late' && !held \? qualifierLateReopenedText\(q, now\) : null;/);
  assert.match(lobby, /className="qualifier-late-reopened" style=\{\{ color: '#6abaff' \}\}>⏱ \{lateReopened\}/);
  assert.ok(lobby.indexOf('{lateReopened ? (') < lobby.indexOf(') : lateTail ? ('), 'the reopened line comes before the 1 PM tail');
  // The update merge spreads the extras LAST (a reopen overrides the listed close).
  assert.match(lobby, /: \(typeof data\.players === 'number' \? data\.players : q\.players\),\n\s*\.\.\.extras,\n\s*\}\)\)\);/);
  // A 'registration_closed' or 'signup_closed' refusal (qualifierClosedRefusal, review fix C-D2 /
  // X-XR-1) is remembered and dropped on that event's reopen (update + list).
  assert.match(lobby, /closedRefusalRef\.current = qualifierClosedRefusal\(data, failText\);/);
  assert.equal(/data\?\.code === 'registration_closed'/.test(lobby), false, 'one rule for the closed refusals');
  assert.match(lobby, /const shown = closedRefusalRef\.current;\n\s*if \(!shown \|\| shown\.id !== id\) return;\n\s*if \(!qualifierLateRegReopened\(listRef\.current\.find\(\(x\) => x\.qualifierId === id\), next\)\) return;/);
  assert.match(lobby, /const extras = qualifierUpdateExtras\(data\);\n\s*dropClosedRefusalOnReopen\(id, extras\);/);
  assert.match(lobby, /if \(closedRefusalRef\.current\) dropClosedRefusalOnReopen\(closedRefusalRef\.current\.id, next\.find/);
  assert.match(lobby, /setRegMsg\(\(m\) => \(m === shown\.text \? null : m\)\);/);
  const dash = readSrc('components/ui/QualifierDashboard.jsx');
  assert.match(dash, /if \(lateClosedText\) windowLines\.push\(lateClosedText\);\n\s*else if \(lateReopenedText\) windowLines\.push\(`\$\{lateReopenedText\}\.`\);\n\s*else if \(lateRuleText\) windowLines\.push\(lateRuleText\);/);
  for (const src of [lobby, dash, readSrc('utils/qualifierList.js'), readSrc('utils/serverAnnouncement.js')]) {
    assert.equal(/#(?:f00|ff0000|e53935|d32f2f|c62828|ff4d4f|ef4444|dc2626)\b/i.test(src), false, 'no red');
  }
});

test('canonical-features: the switch tokens are locked; the retired seat wording is replaced', () => {
  const lines = CANON.split(/\r?\n/);
  for (const t of ['lateRegOverride', 'qualifier-late-reopened', 'Late entry reopened - open until', 'closed by the tournament director',
    'all in the seat-winning places', 'the field is down to the seat-winning places', 'Down to the seat-winning places', 'signup_closed']) {
    assert.ok(lines.includes(t), t);
  }
  for (const t of ['players are left and all of them win seats', 'every player left wins a seat']) assert.equal(lines.includes(t), false, t);
});

// ── 2026-12-08 (owner's pick) - "extended" while open, "reopened" only after a real close ──
// The owner's words: late entry the director opens while it is still open shows
// "Late entry extended - open until H:MM PM MT"; "reopened" stays only after a real
// close (any reason). A newer poker-server sends lateRegExtended on the list item and
// every lobby push (true = extended, false = reopened after a close, null = no open
// switch); an older one never does, and the card then says "reopened" as before.

test('2026-12-08 normalize + extras: lateRegExtended passes through as a boolean, merges ONLY when sent; junk and an older server read null', () => {
  assert.equal(norm(switchRaw({ lateRegOverride: 'open', lateRegExtended: true })).lateRegExtended, true);
  assert.equal(norm(switchRaw({ lateRegOverride: 'open', lateRegExtended: false })).lateRegExtended, false);
  for (const v of [null, undefined, 'true', 1, 0, '', {}]) assert.equal(norm(switchRaw({ lateRegOverride: 'open', lateRegExtended: v })).lateRegExtended, null, String(v));
  assert.equal(norm(olderRaw()).lateRegExtended, null);
  assert.equal(norm(switchRaw()).lateRegExtended, null);
  assert.deepEqual(L.qualifierUpdateExtras({ lateRegExtended: true }), { lateRegExtended: true });
  assert.deepEqual(L.qualifierUpdateExtras({ lateRegExtended: false }), { lateRegExtended: false });
  assert.deepEqual(L.qualifierUpdateExtras({ lateRegExtended: null }), { lateRegExtended: null });
  assert.deepEqual(L.qualifierUpdateExtras({ lateRegExtended: 'yes' }), { lateRegExtended: null });
  assert.equal('lateRegExtended' in L.qualifierUpdateExtras({ lateRegOverride: 'open' }), false, 'an older frame never clears it');
});

test('2026-12-08 the card: held open while it was still open says "extended"; after a real close "reopened"; an older switch server "reopened"', () => {
  // Held open at 12:10 PM before any close (the same 2:00 PM end): "extended".
  const held = norm(switchRaw({ lateRegOverride: 'open', lateRegExtended: true }));
  assert.equal(L.qualifierLateReopenedText(held, AT_1210), 'Late entry extended - open until 2:00 PM MT');
  const v = view(held, AT_1330);
  assert.equal(v.state, 'late');
  assert.equal(v.home, 'Late entry extended - open until 2:00 PM MT');
  assert.equal(v.playTab, 'Late entry extended - open until 2:00 PM MT');
  assert.equal(v.detail, 'Late entry extended - open until 2:00 PM MT.');
  assert.equal(v.lateRegister, true);
  // Extended past 2:00 PM (the effective end).
  const past = norm(switchRaw({ lateRegOverride: 'open', lateRegExtended: true, lateRegUntil: EXTENDED, signupClosesAt: EXTENDED }));
  assert.equal(view(past, AT_1430).home, 'Late entry extended - open until 3:00 PM MT');
  // No end sent: the word alone.
  assert.equal(L.qualifierLateReopenedText({ ...held, lateRegUntil: null }, AT_1210), 'Late entry extended');
  assert.equal(L.qualifierLateReopenedText({ ...norm(switchRaw({ lateRegOverride: 'open', lateRegExtended: false })), lateRegUntil: null }, AT_1210), 'Late entry reopened');
  // Reopened after a close: "reopened" (the same " - " style).
  const reopened = norm(switchRaw({ lateRegOverride: 'open', lateRegExtended: false }));
  assert.equal(view(reopened, AT_1330).home, 'Late entry reopened - open until 2:00 PM MT');
  // A switch server without the field (2026-12-06's): "reopened", word for word as before.
  assert.equal(view(norm(switchRaw({ lateRegOverride: 'open' })), AT_1330).home, 'Late entry reopened - open until 2:00 PM MT');
  // Not held open: no such line whatever the field says.
  assert.equal(L.qualifierLateReopenedText(norm(switchRaw({ lateRegExtended: true })), AT_1330), null);
  for (const l of [v.home, v.detail]) assert.ok(ASCII.test(l.replace('·', '')), l);
});

test('2026-12-08 through the lobby pushes: open while open -> "extended"; the director closes; opens again -> "reopened"', () => {
  const listed = norm(switchRaw({ playersLeft: 12 }));
  const extended = applyUpdate(listed, { qualifierId: 'w-1206', status: 'running', lateRegOpen: true, lateRegClosedAt: null, lateRegClosedReason: null,
    lateRegUntil: UNTIL, lateRegOverride: 'open', lateRegExtended: true, playersLeft: 12 });
  assert.equal(view(extended, AT_1330).home, 'Late entry extended - open until 2:00 PM MT');
  // He moves the end to 3:00 PM: still "extended" (the server keeps it for the open streak).
  const moved = applyUpdate(extended, { qualifierId: 'w-1206', lateRegOpen: true, lateRegUntil: EXTENDED, lateRegOverride: 'open', lateRegExtended: true });
  assert.equal(view(moved, AT_1430).home, 'Late entry extended - open until 3:00 PM MT');
  const closed = applyUpdate(moved, { qualifierId: 'w-1206', lateRegOpen: false, lateRegClosedAt: '2026-12-06T21:35:00.000Z', lateRegClosedReason: 'director',
    lateRegUntil: UNTIL, lateRegOverride: 'closed', lateRegExtended: null });
  assert.equal(view(closed, AT_1430).home, 'Running · late entry closed by the tournament director');
  assert.equal(closed.lateRegExtended, null);
  const again = applyUpdate(closed, { qualifierId: 'w-1206', lateRegOpen: true, lateRegClosedAt: null, lateRegClosedReason: null,
    lateRegUntil: EXTENDED, lateRegOverride: 'open', lateRegExtended: false });
  assert.equal(view(again, AT_1430).home, 'Late entry reopened - open until 3:00 PM MT');
  assert.equal(view(again, AT_1430).detail, 'Late entry reopened - open until 3:00 PM MT.');
  // An older server's reopen frame (no lateRegExtended) after an "extended" streak: the listed
  // value is kept only while it is sent; this frame comes from a server that never sends it,
  // so the item never had it (null) and reads "reopened".
  const olderOpen = applyUpdate(norm(switchRaw()), { qualifierId: 'w-1206', lateRegOpen: true, lateRegOverride: 'open' });
  assert.equal(view(olderOpen, AT_1330).home, 'Late entry reopened - open until 2:00 PM MT');
});

test("2026-12-08 the toast: the server's \"extended until\" sentence is shown like any announcement (kind late_reg_reopened, extended:true)", () => {
  const msg = 'Late entry and re-entry are extended until 3:00 PM MT.';
  assert.deepEqual(A.serverAnnouncementNotification({ kind: 'late_reg_reopened', extended: true, message: msg, lateRegUntil: EXTENDED, tournamentId: 't-1206', qualifierId: 'w-1206', at: 1 }),
    { type: 'system', title: 'Announcement', message: msg });
  assert.deepEqual(A.serverAnnouncementNotification({ kind: 'late_reg_reopened', extended: true, message: 'Late entry and re-entry now close at 1:30 PM MT.' }),
    { type: 'system', title: 'Announcement', message: 'Late entry and re-entry now close at 1:30 PM MT.' });
});

test("2026-12-08 rules page: the director's line, in Schedule, for every weekly (automatic, under the switch, an older server); never on the league page; date bumped", () => {
  const LINE = 'The tournament director may close late entry early, reopen it, or extend it past 2:00 PM MT.';
  // 2026-12-27 (owner) - bumped again: 20 seconds to act, the away line corrected (tests/broadcast/turnClock.test.mjs).
  assert.equal(R.QUALIFIER_RULES_UPDATED, '2026-12-27');
  assert.equal(R.rulesUpdatedLine(), 'Updated Dec 27, 2026.');
  const cases = {
    automatic: switchRaw(), heldOpen: switchRaw({ lateRegOverride: 'open', lateRegExtended: true }),
    extended: switchRaw({ lateRegOverride: 'open', lateRegUntil: EXTENDED, signupClosesAt: EXTENDED }),
    closed: switchRaw({ lateRegOverride: 'closed', lateRegOpen: false, lateRegClosedReason: 'director' }), older: olderRaw(), none: null,
  };
  for (const [name, raw] of Object.entries(cases)) {
    const q = raw ? norm(raw) : null;
    const sched = R.qualifierRulesFor(q).find((s) => s.heading === 'Schedule').rules;
    assert.equal(sched.filter((l) => l === LINE).length, 1, name);
    // Right after the start-waits line (the "do not move" sentence is about a late START).
    const at = sched.indexOf(LINE);
    assert.match(sched[at - 1], /^If the start has to wait for players, level 1 and every break start later\./, name);
    assert.ok(rulesLateLines(q).includes(LINE), name);
  }
  assert.ok(ASCII.test(LINE));
  assert.equal(LINE.includes(String.fromCharCode(0xae)) || LINE.includes('(R)'), false);   // TM, never the registered mark
  // The Online League page has its own rules: no director line.
  const league = R.rulesPageFor(norm({ qualifierId: 'league-1', type: 'online_league', kind: 'league', name: 'Online League', status: 'running', scheduledAt: START }));
  assert.equal(JSON.stringify(league.sections).includes('extend it past 2:00 PM MT'), false);
});

test('2026-12-08 canonical-features: the "extended" tokens are locked', () => {
  const lines = CANON.split(/\r?\n/);
  for (const t of ['lateRegExtended', 'Late entry extended - open until', 'Late entry reopened - open until',
    'The tournament director may close late entry early, reopen it, or extend it past 2:00 PM MT.']) {
    assert.ok(lines.includes(t), t);
  }
  const src = readSrc('utils/qualifierList.js');
  assert.ok(src.includes('`Late entry extended - open until ${until}`'));
  assert.ok(src.includes('`Late entry reopened - open until ${until}`'));
});

// ── Review fix S2 (2026-12-08) - a SHORTENED window is neither "extended" nor "reopened" ──
// An API `until` EARLIER than the normal close, on a late entry that never closed
// (the admin panel sends an `until` only after the normal close), used to read
// "Late entry extended - open until 1:20 PM MT" while the toast said "... now close
// at 1:20 PM MT.". A newer poker-server sends lateRegShortened true (and
// lateRegExtended null); the card then says "Late entry open until 1:20 PM MT".
const AT_1300 = Date.parse('2026-12-06T20:00:00.000Z');
const SHORT_UNTIL = '2026-12-06T20:20:00.000Z';   // 1:20 PM MT

test('S2 normalize + extras: lateRegShortened is a real true only; merges ONLY when sent; an older server reads false', () => {
  assert.equal(norm(switchRaw({ lateRegOverride: 'open', lateRegShortened: true })).lateRegShortened, true);
  for (const v of [false, null, undefined, 'true', 1, {}]) assert.equal(norm(switchRaw({ lateRegOverride: 'open', lateRegShortened: v })).lateRegShortened, false, String(v));
  assert.equal(norm(olderRaw()).lateRegShortened, false);
  assert.equal(norm(switchRaw()).lateRegShortened, false);
  assert.deepEqual(L.qualifierUpdateExtras({ lateRegShortened: true }), { lateRegShortened: true });
  assert.deepEqual(L.qualifierUpdateExtras({ lateRegShortened: false }), { lateRegShortened: false });
  assert.deepEqual(L.qualifierUpdateExtras({ lateRegShortened: 'yes' }), { lateRegShortened: false });
  assert.equal('lateRegShortened' in L.qualifierUpdateExtras({ lateRegOverride: 'open', lateRegExtended: true }), false, 'an older frame never clears it');
});

test('S2 the card: held open to 1:20 PM (before the normal 2:00 PM close) says "Late entry open until 1:20 PM MT", never "extended" / "reopened"', () => {
  const short = norm(switchRaw({ lateRegOverride: 'open', lateRegExtended: null, lateRegShortened: true, lateRegUntil: SHORT_UNTIL, signupClosesAt: SHORT_UNTIL }));
  assert.equal(L.qualifierLateReopenedText(short, AT_1210), 'Late entry open until 1:20 PM MT');
  const v = view(short, AT_1300);
  assert.equal(v.state, 'late');
  assert.equal(v.home, 'Late entry open until 1:20 PM MT');
  assert.equal(v.playTab, 'Late entry open until 1:20 PM MT');
  assert.equal(v.detail, 'Late entry open until 1:20 PM MT.');
  assert.equal(v.lateRegister, true);
  for (const l of [v.home, v.playTab, v.detail]) {
    assert.doesNotMatch(l, /extended|reopened/, l);
    assert.ok(ASCII.test(l), l);
  }
  // It wins over a stray lateRegExtended either way (the server sends null with it).
  for (const ext of [true, false]) assert.equal(L.qualifierLateReopenedText({ ...short, lateRegExtended: ext }, AT_1210), 'Late entry open until 1:20 PM MT');
  // No end sent: the words alone.
  assert.equal(L.qualifierLateReopenedText({ ...short, lateRegUntil: null }, AT_1210), 'Late entry open');
  // Not held open: no such line whatever the field says.
  assert.equal(L.qualifierLateReopenedText(norm(switchRaw({ lateRegShortened: true })), AT_1210), null);
});

test('S2 through the lobby pushes: shortened -> "open until"; moved past 2:00 PM -> "extended" (the flag clears); an older server\'s frame keeps the listed value', () => {
  const listed = norm(switchRaw({ playersLeft: 12 }));
  const short = applyUpdate(listed, { qualifierId: 'w-1206', status: 'running', lateRegOpen: true, lateRegClosedAt: null, lateRegClosedReason: null,
    lateRegUntil: SHORT_UNTIL, lateRegOverride: 'open', lateRegExtended: null, lateRegShortened: true, playersLeft: 12 });
  assert.equal(view(short, AT_1300).home, 'Late entry open until 1:20 PM MT');
  const moved = applyUpdate(short, { qualifierId: 'w-1206', lateRegOpen: true, lateRegUntil: EXTENDED, lateRegOverride: 'open', lateRegExtended: true, lateRegShortened: false });
  assert.equal(moved.lateRegShortened, false);
  assert.equal(view(moved, AT_1430).home, 'Late entry extended - open until 3:00 PM MT');
  // The director closes: the shortened flag the server sends false; the closed line, as before.
  const closed = applyUpdate(short, { qualifierId: 'w-1206', lateRegOpen: false, lateRegClosedAt: '2026-12-06T20:10:00.000Z', lateRegClosedReason: 'director',
    lateRegUntil: UNTIL, lateRegOverride: 'closed', lateRegExtended: null, lateRegShortened: false });
  assert.equal(view(closed, AT_1300).home, 'Running · late entry closed by the tournament director');
  // An older switch server (no lateRegShortened): "reopened", word for word as before.
  const olderOpen = applyUpdate(norm(switchRaw()), { qualifierId: 'w-1206', lateRegOpen: true, lateRegOverride: 'open', lateRegUntil: SHORT_UNTIL });
  assert.equal(view(olderOpen, AT_1210).home, 'Late entry reopened - open until 1:20 PM MT');
});

test('S2 canonical-features: the shortened-window tokens are locked', () => {
  const lines = CANON.split(/\r?\n/);
  for (const t of ['lateRegShortened', 'Late entry open until']) assert.ok(lines.includes(t), t);
  assert.ok(readSrc('utils/qualifierList.js').includes('`Late entry open until ${until}`'));
});
