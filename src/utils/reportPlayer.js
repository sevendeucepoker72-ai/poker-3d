/**
 * Report a player on .online (2026-12-11, player discipline step 7,
 * P7-SPEC.md section 7). PURE: no React, no socket, no imports, so
 * tests/broadcast/onlineReportPlayer.test.mjs loads it in Node.
 *
 * Every report entry (PlayerNotes "Report player", the replay's "Report a
 * player in this hand") stays HIDDEN until poker-server's getReportConfig ack
 * says enabled: true. poker-server says so only with ONLINE_REPORTS_ENABLED=1,
 * a signed-in socket and the published Code's sections (1-5; "The venue" is
 * left out on .online). An older poker-server never answers, so nothing shows.
 *
 * The sentences are copied byte for byte from P7-SPEC.md section 2 /
 * OWNER-DECISIONS-2026-12-10.md section 2 (new player-facing wording: it only
 * shows once the switch is on, after the owner approves it). The brand
 * carries the trademark sign (U+2122), never the registered sign. No
 * exclamation marks. A report sends nothing to anyone (no text, no notice).
 */

export const REPORT_RETRY = 'Your report did not go through. Try again in a minute.';
export const REPORT_THANKS = 'Thanks. Your report went to the American Pub Poker™ office. The player will not be told who reported them. We may not be able to tell you what we decide.';
export const REPORT_FOOTNOTE = 'The player is never told who reported them. False reports break the Code of Conduct too.';
export const REPORT_TEXT_MAX = 1000;

/** A seat account's public id (poker-server publicIdentity): "p" + 15 hex. Bots / account-less seats have none. */
export const REPORT_PUBLIC_ID_RE = /^p[0-9a-f]{15}$/;

const MAX_SECTIONS = 20;
const MAX_CODE = 8;
const MAX_HEADING = 80;
const MAX_ID = 64;
const MAX_NAME = 40;
const MAX_MESSAGE = 300;

/**
 * Codes after which the form stays filled so the player can send again (the
 * relay failed / a burst or in-flight wait / the ack never came). Every other
 * answer is final for this report: the sheet shows it and offers Close.
 * server_error (poker-server could not finish the report) says "try again"
 * too, so it keeps the form as well.
 */
const RETRYABLE_CODES = new Set(['relay_failed', 'report_in_progress', 'too_fast', 'server_error']);

const off = () => ({ enabled: false, sections: [] });

/**
 * The getReportConfig ack (poker-server `reportConfigResult`:
 * {enabled, sections:[{code, heading}], textMax, requestId?}) in the only
 * shape the UI reads: {enabled:true, sections} when the server says exactly
 * enabled === true AND sends at least one usable {code, heading} pair of
 * strings; anything else (an old server's silence, a malformed frame, an
 * empty list) is {enabled:false, sections:[]}.
 */
export function normalizeReportConfig(frame) {
  if (!frame || typeof frame !== 'object' || frame.enabled !== true || !Array.isArray(frame.sections)) return off();
  const sections = [];
  const seen = new Set();
  for (const s of frame.sections.slice(0, MAX_SECTIONS)) {
    if (!s || typeof s !== 'object') continue;
    const code = typeof s.code === 'string' ? s.code.trim() : '';
    const heading = typeof s.heading === 'string' ? s.heading.replace(/\s+/g, ' ').trim() : '';
    if (!code || code.length > MAX_CODE || !heading || seen.has(code)) continue;
    seen.add(code);
    sections.push({ code, heading: heading.slice(0, MAX_HEADING) });
  }
  return sections.length > 0 ? { enabled: true, sections } : off();
}

/** True when `id` is a seat account's public id (never a bot, never a name). */
export function isReportablePublicId(id) {
  return typeof id === 'string' && REPORT_PUBLIC_ID_RE.test(id);
}

/** Report button hidden when off: only with the server's yes AND a real account's public id. */
export function reportEntryVisible(config, subject) {
  if (!config || config.enabled !== true || !Array.isArray(config.sections) || config.sections.length === 0) return false;
  return !!subject && isReportablePublicId(subject.publicId);
}

function idText(v) {
  if (typeof v === 'number' && Number.isFinite(v)) v = String(v);
  if (typeof v !== 'string') return null;
  const t = v.trim();
  return t && t.length <= MAX_ID ? t : null;
}

/**
 * Where the report is about: {tableId, tournamentId, handNumber} from a table
 * snapshot (App's notesPlayer.report: the table on screen when the seat was
 * tapped) or a hand record. Null without a usable tableId (then no entry).
 * tournamentId / handNumber are hints only: poker-server sends its own values.
 */
export function reportContextOf(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const tableId = idText(raw.tableId);
  if (!tableId) return null;
  return {
    tableId,
    tournamentId: idText(raw.tournamentId),
    handNumber: Number.isInteger(raw.handNumber) && raw.handNumber >= 0 ? raw.handNumber : null,
  };
}

function cleanName(v) {
  const t = typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '';
  return t ? t.slice(0, MAX_NAME) : 'Player';
}

function viewerSeatOf(history) {
  if (Number.isInteger(history.viewerSeat) && history.viewerSeat >= 0) return history.viewerSeat;
  // an older copy without viewerSeat: this client's own stamp (App handHistory)
  if (Number.isInteger(history.yourSeat) && history.yourSeat >= 0) return history.yourSeat;
  return null;
}

/**
 * The players of a hand record who can be reported from its replay: rows with
 * a real public id (bots have none), never the viewer's own seat, one entry
 * per account, as {publicId, name, seatIndex, label}. [] when the record
 * names no table.
 *
 * b5-fix F02 (2026-12-11): two accounts can share a public name (website
 * names are not unique; every account without a valid name reads 'Player').
 * `label` is the name, or "<name> - Seat N" when that name shows more than
 * once in the list (N as the table shows seats: seatIndex + 1), so the picker
 * button and the sheet's Who line never offer two identical choices.
 */
export function replaySubjects(history) {
  if (!history || typeof history !== 'object' || !Array.isArray(history.players)) return [];
  if (!idText(history.tableId)) return [];
  const viewer = viewerSeatOf(history);
  const out = [];
  const seen = new Set();
  // the viewer's own account is never offered, whichever row carries it
  for (const p of history.players) {
    if (viewer !== null && p && typeof p === 'object' && p.seatIndex === viewer && isReportablePublicId(p.publicId)) seen.add(p.publicId);
  }
  for (const p of history.players) {
    if (!p || typeof p !== 'object' || !isReportablePublicId(p.publicId)) continue;
    if (viewer !== null && p.seatIndex === viewer) continue;
    if (seen.has(p.publicId)) continue;
    seen.add(p.publicId);
    const seatIndex = Number.isInteger(p.seatIndex) && p.seatIndex >= 0 ? p.seatIndex : null;
    out.push({ publicId: p.publicId, name: cleanName(p.name), seatIndex });
  }
  const nameCount = new Map();
  for (const s of out) {
    const k = s.name.toLowerCase();
    nameCount.set(k, (nameCount.get(k) || 0) + 1);
  }
  return out.map((s) => ({
    ...s,
    label: nameCount.get(s.name.toLowerCase()) > 1 && s.seatIndex !== null ? `${s.name} - Seat ${s.seatIndex + 1}` : s.name,
  }));
}

/**
 * b5-fix F03 (2026-12-11): a report from a replay is accepted only while the
 * two players are seated together right now, or with the reporter's stored
 * copy of a hand from the last 7 days (poker-server social/reportPlayer.ts,
 * created_at > NOW() - 7 days); anything older is a final not_together. The
 * replay's entry is hidden once the record's age is KNOWN to be past that.
 */
export const REPORT_REPLAY_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
// Anything before 2020 is not a real epoch-ms stamp (a seconds stamp, a junk
// number): treated as unknown, so the entry stays and the server decides.
const MIN_EPOCH_MS = 1577836800000;

function epochMsOf(v) {
  let ms = null;
  if (typeof v === 'number') ms = v;
  else if (v instanceof Date) ms = v.getTime();
  else if (typeof v === 'string' && v.trim()) {
    const t = v.trim();
    ms = /^\d+$/.test(t) ? Number(t) : Date.parse(t);
  }
  return typeof ms === 'number' && Number.isFinite(ms) && ms >= MIN_EPOCH_MS ? ms : null;
}

/**
 * When a hand record was played, as epoch ms: its `receivedAt` (this
 * client's clock when the live record arrived), else its `timestamp` (the
 * server's stored created_at on a copy loaded from the account). Null when
 * neither is a readable time.
 */
export function replayRecordAt(history) {
  if (!history || typeof history !== 'object') return null;
  const received = epochMsOf(history.receivedAt);
  return received !== null ? received : epochMsOf(history.timestamp);
}

/**
 * False only when the record's age is known and 7 days or more at `now`
 * (epoch ms). An unknown age (no stamp, an unreadable stamp, no clock)
 * stays true: the server still decides.
 */
export function replayReportWindowOpen(history, now) {
  const at = replayRecordAt(history);
  if (at === null || typeof now !== 'number' || !Number.isFinite(now)) return true;
  return now - at < REPORT_REPLAY_MAX_AGE_MS;
}

/**
 * b5-fix F04 (2026-12-11): the open report sheet's window keydown guard,
 * registered in the CAPTURE phase while the sheet is mounted. A key whose
 * target is OUTSIDE the sheet (focus fell to the page body after a tap on
 * the sheet's text, or Safari kept no focus after a button) is stopped
 * there, so it never reaches the live table's hotkeys (GameHUD's window
 * listener: Space = check / call, f = fold, a = all-in). Escape closes the
 * sheet (`onEscape`; the sheet ignores it while a send is in flight); Tab
 * goes back into the sheet through `trapTab` (dialogFocus.trapTabKey).
 * Keys inside the sheet are left to its own onKeyDown. Returns what it did:
 * 'none' | 'inside' | 'escape' | 'tab' | 'blocked'.
 */
export function guardKeyOutsideSheet(event, dialog, { onEscape, trapTab, active = null } = {}) {
  if (!event || !dialog) return 'none';
  const target = event.target;
  if (target && typeof dialog.contains === 'function' && dialog.contains(target)) return 'inside';
  if (typeof event.stopPropagation === 'function') event.stopPropagation();
  if (event.key === 'Escape') {
    if (typeof event.preventDefault === 'function') event.preventDefault();
    if (!event.isComposing && typeof onEscape === 'function') onEscape();
    return 'escape';
  }
  if (event.key === 'Tab') {
    if (typeof trapTab === 'function') trapTab(event, dialog, active);
    return 'tab';
  }
  return 'blocked';
}

/** Control characters out (C0 except the line break, DEL, C1), then trimmed. */
export function cleanReportText(v) {
  if (typeof v !== 'string') return '';
  let out = '';
  for (const ch of v) {
    const c = ch.codePointAt(0);
    if (c === 10 || (c >= 32 && c !== 127 && !(c >= 128 && c <= 159))) out += ch;
  }
  return out.trim();
}

/**
 * The `reportPlayer` emit body ({publicId, tableId, tournamentId?,
 * handNumber?, ruleCode, text}), or null when it cannot be sent (no real
 * public id, no table, no section, no words or more than 1000 characters).
 */
export function buildReportPayload({ publicId, tableId, tournamentId, handNumber, ruleCode, text } = {}) {
  if (!isReportablePublicId(publicId)) return null;
  const ctx = reportContextOf({ tableId, tournamentId, handNumber });
  if (!ctx) return null;
  const code = typeof ruleCode === 'string' ? ruleCode.trim() : '';
  if (!code || code.length > MAX_CODE) return null;
  const body = cleanReportText(text);
  if (!body || body.length > REPORT_TEXT_MAX) return null;
  const out = { publicId, tableId: ctx.tableId, ruleCode: code, text: body };
  if (ctx.tournamentId) out.tournamentId = ctx.tournamentId;
  if (ctx.handNumber !== null) out.handNumber = ctx.handNumber;
  return out;
}

/**
 * The sentence to show for a reportPlayer answer: the server's ack `message`
 * (poker-server words every answer), else REPORT_RETRY. A timeout / no
 * socket (`err`) is always REPORT_RETRY. An ok answer with no message is the
 * thanks.
 */
export function reportResultText(res, err) {
  if (err) return REPORT_RETRY;
  if (res && typeof res === 'object') {
    const m = typeof res.message === 'string' ? res.message.replace(/\s+/g, ' ').trim() : '';
    if (m) return m.slice(0, MAX_MESSAGE);
    if (res.ok === true) return REPORT_THANKS;
  }
  return REPORT_RETRY;
}

/**
 * A reportPlayer answer as the sheet reads it: {ok, code, message, duplicate,
 * retryable}. `duplicate` (already reported) is still ok: the office has it.
 */
export function normalizeReportResult(res, err) {
  if (err || !res || typeof res !== 'object') {
    return { ok: false, code: null, message: REPORT_RETRY, duplicate: false, retryable: true };
  }
  const ok = res.ok === true;
  const code = typeof res.code === 'string' && res.code ? res.code.slice(0, 40) : null;
  return {
    ok,
    code,
    message: reportResultText(res, null),
    duplicate: ok && res.duplicate === true,
    retryable: !ok && (code === null || RETRYABLE_CODES.has(code)),
  };
}
