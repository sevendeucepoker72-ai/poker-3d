// 2026-12-11 (player discipline step 9, the .online local-ban clean-up;
// P9-SPEC.md section 6, with the OWNER DEFAULT of 2026-12-14: the mirror on
// the main record is a NOTE only - it blocks nothing there). PURE: no React,
// no socket, no imports, so tests/broadcast/onlineLocalBan.test.mjs loads it
// in Node.
//
// The admin dashboard's four emergency tools (Ban, IP Ban, Unban, Kick) and
// the new "Add to main record" each open a reason + confirm sheet instead of
// emitting at once. The sheet's confirm sends ONE request:
//   banUser / adminIPBan / unbanUser / adminKickPlayer / adminMirrorLocalBan
//   { userId, reason }
// and the answer comes on userBanned / adminIPBanResult / userUnbanned /
// adminKickResult / adminMirrorLocalBanResult (poker-server P9 adds
// success / code / error / mirror / banSaved; an older server answers
// userBanned / userUnbanned with { userId } only, ignores `reason`, and has
// no adminMirrorLocalBan at all).
//
// Every server-dependent line is gated on a field an older poker-server
// never sends: `masterUserId` and `banKind` on each adminStats user, the
// top-level `localBanMirrors`, and `mirror` / `banSaved` on the answers.
// Against an older server the dashboard is today's dashboard plus the sheet.
//
// Staff-only copy (the owner reads it; it is never shown to a player). No red,
// no emojis, no registered sign. The player-facing refusal sentence
// (LOCAL_BAN_MESSAGE) belongs to poker-server and is not written here.

export const LOCAL_BAN_REASON_MAX = 500;
export const ADMIN_PROFILE_BASE = 'https://admin.americanpub.poker/users/';
/** One request per confirm: the button waits for the answer or this long. */
export const LOCAL_BAN_TIMEOUT_MS = 8000;
export const LOCAL_BAN_NO_ANSWER_TEXT = 'No answer from the game server. Check the list before trying again.';

export const PICK_PLAYER_TEXT = 'Pick a player first.';
export const REASON_REQUIRED_TEXT = 'Say why (staff only).';
export const REASON_TOO_LONG_TEXT = 'The reason is longer than 500 characters.';
export const ACTION_FAILED_TEXT = 'Action failed';
export const SAVING_TEXT = 'Saving...';
export const CANCEL_TEXT = 'Cancel';
export const SUSPEND_IN_ADMIN_TEXT = 'Suspend with notice in the admin app';
export const ADD_TO_RECORD_TEXT = 'Add to main record';
export const BANNED_ONLY_TEXT = 'Banned only';

export const SHEET_MODES = ['ban', 'ip_ban', 'unban', 'kick', 'mirror'];
export const EVENT_FOR = {
  ban: 'banUser',
  ip_ban: 'adminIPBan',
  unban: 'unbanUser',
  kick: 'adminKickPlayer',
  mirror: 'adminMirrorLocalBan',
};
/** The event that answers each mode's request. */
export const RESULT_EVENT_FOR = {
  ban: 'userBanned',
  ip_ban: 'adminIPBanResult',
  unban: 'userUnbanned',
  kick: 'adminKickResult',
  mirror: 'adminMirrorLocalBanResult',
};
/** The dashboard's dedicated listener: these five never go through the generic "Done" toast. */
export const LOCAL_BAN_RESULT_EVENTS = [
  'userBanned', 'userUnbanned', 'adminIPBanResult', 'adminKickResult', 'adminMirrorLocalBanResult',
];

const REASON_REQUIRED = { ban: true, ip_ban: true, unban: true, kick: false, mirror: true };

// ── the sheet copy (P9-SPEC.md section 6 table + the OWNER DEFAULT block) ──

const BAN_BODY_HEAD = "This blocks the account on americanpubpoker.online only: they can't sign in or play here. Bar games are not affected.";
// OWNER DEFAULT 2026-12-14: the mirror is a note on the main record (no rule, no message, blocks nothing there).
const BAN_BODY_RECORD = 'It is added to their main record as a note, with no rule and no message to the player. The note blocks nothing outside americanpubpoker.online.';
const BAN_BODY_NOT_LINKED = 'This .online account is not linked to an American Pub Poker account, so it is not added to a main record.';
const IP_BAN_TAIL = "It also blocks the IP addresses they are connected from until the game server restarts. Everyone on the same network (a bar's Wi-Fi) is blocked too.";
const UNBAN_BODY = 'They can sign in and play on americanpubpoker.online again. The note this tool added to their main record is closed too. A suspension given in the admin app stays until it is lifted there.';
const KICK_BODY = 'This signs them out of americanpubpoker.online and takes them off their tables: cash chips go back to their bank, and a tournament seat they are playing is disqualified. They can sign in again.';
const MIRROR_BODY = 'It shows on their main record as a note, with no rule and no message to the player. Nothing changes on americanpubpoker.online.';
const REASON_REQUIRED_LABEL = 'Reason (required, staff only)';
const REASON_OPTIONAL_LABEL = 'Reason (optional, staff only)';

const hasOwn = (o, k) => !!o && typeof o === 'object' && Object.prototype.hasOwnProperty.call(o, k);
const nonEmptyString = (v) => typeof v === 'string' && v.trim() !== '';

/**
 * The ban / ip_ban body. `linked`: true (the server sent a master id), false
 * (a newer server sent `masterUserId` empty: the account has no main record),
 * null / undefined (an older server never sends the field and never adds
 * anything to a main record, so the sheet says nothing about one).
 */
function banBody(linked) {
  if (linked === true) return `${BAN_BODY_HEAD} ${BAN_BODY_RECORD}`;
  if (linked === false) return `${BAN_BODY_HEAD} ${BAN_BODY_NOT_LINKED}`;
  return BAN_BODY_HEAD;
}

/**
 * `{ title, body, reasonLabel, reasonRequired, confirm }` for one sheet mode,
 * or null for an unknown mode. `name` = nameOf(user); `linked` = linkedOf(user).
 */
export function sheetCopy(mode, { name, linked } = {}) {
  const who = nonEmptyString(name) ? name : 'this player';
  switch (mode) {
    case 'ban':
      return { title: `Ban ${who} from americanpubpoker.online`, body: banBody(linked), reasonLabel: REASON_REQUIRED_LABEL, reasonRequired: true, confirm: 'Ban from .online' };
    case 'ip_ban':
      return { title: `IP ban ${who}`, body: `${banBody(linked)} ${IP_BAN_TAIL}`, reasonLabel: REASON_REQUIRED_LABEL, reasonRequired: true, confirm: 'IP ban' };
    case 'unban':
      return { title: `Unban ${who} on americanpubpoker.online`, body: UNBAN_BODY, reasonLabel: REASON_REQUIRED_LABEL, reasonRequired: true, confirm: 'Unban' };
    case 'kick':
      return { title: `Kick ${who}`, body: KICK_BODY, reasonLabel: REASON_OPTIONAL_LABEL, reasonRequired: false, confirm: 'Kick' };
    case 'mirror':
      return { title: `Add this .online ban to ${who}'s main record`, body: MIRROR_BODY, reasonLabel: REASON_REQUIRED_LABEL, reasonRequired: true, confirm: ADD_TO_RECORD_TEXT };
    default:
      return null;
  }
}

// ── the user fields a newer server adds (adminStats users[]) ────────────────

// Every spelling Postgres (and so the main record) accepts for a uuid: 32 hex
// digits, either case, at most one '-' after any group of 4 (never first or
// last), optionally in ONE '{' ... '}' pair (poker-api utils/uuid.js).
const UUID_RE = /^(?:\{([0-9a-fA-F]{4}(?:-?[0-9a-fA-F]{4}){7})\}|([0-9a-fA-F]{4}(?:-?[0-9a-fA-F]{4}){7}))$/;

/**
 * The admin app's profile page for a MASTER user id (lower case, 8-4-4-4-12),
 * or null when the id is not a uuid (an older server sends none).
 */
export function adminProfileUrl(masterUserId) {
  if (typeof masterUserId !== 'string') return null;
  const m = UUID_RE.exec(masterUserId);
  if (!m) return null;
  const h = (m[1] || m[2]).replace(/-/g, '').toLowerCase();
  return `${ADMIN_PROFILE_BASE}${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

const BAN_KINDS = ['ban', 'merged', 'retired'];
const SYSTEM_KINDS = ['merged', 'retired'];

/** 'ban' | 'merged' | 'retired' from a newer server, else `banned` ? 'ban' : null. */
export function banKindOf(user) {
  if (!user || typeof user !== 'object') return null;
  if (BAN_KINDS.includes(user.banKind)) return user.banKind;
  return user.banned ? 'ban' : null;
}

/** The name staff know the row by: the display name, else the login username. */
export function nameOf(user) {
  if (!user || typeof user !== 'object') return '';
  if (nonEmptyString(user.displayName)) return user.displayName;
  return typeof user.username === 'string' ? user.username : '';
}

/** true / false from a newer server's `masterUserId`; null when the field is absent (an older server). */
export function linkedOf(user) {
  if (!hasOwn(user, 'masterUserId')) return null;
  return nonEmptyString(user.masterUserId);
}

// ── the request ────────────────────────────────────────────────────────────

/**
 * `{ event, payload: { userId, reason } }` for the sheet's confirm, or
 * `{ error }` (the sentence the sheet shows). The reason is trimmed; Kick's is
 * optional (an empty one is sent as ''), every other mode needs one.
 */
export function localBanPayload(mode, userId, reason) {
  if (!SHEET_MODES.includes(mode)) return { error: ACTION_FAILED_TEXT };
  const idOk = (typeof userId === 'number') || (typeof userId === 'string' && /^\s*\d+\s*$/.test(userId));
  const id = idOk ? Number(userId) : NaN;
  if (!Number.isSafeInteger(id) || id <= 0) return { error: PICK_PLAYER_TEXT };
  const text = typeof reason === 'string' ? reason.trim() : '';
  if (REASON_REQUIRED[mode] && !text) return { error: REASON_REQUIRED_TEXT };
  if (text.length > LOCAL_BAN_REASON_MAX) return { error: REASON_TOO_LONG_TEXT };
  return { event: EVENT_FOR[mode], payload: { userId: id, reason: text } };
}

/** The optimistic list update a confirm applies (ban / ip_ban -> banned, unban -> not); kick / mirror none. */
export function optimisticBanPatch(user, mode) {
  if (!user || typeof user !== 'object') return user;
  const keepKind = SYSTEM_KINDS.includes(user.banKind);
  if (mode === 'ban' || mode === 'ip_ban') {
    return { ...user, banned: true, ...(hasOwn(user, 'banKind') && !keepKind ? { banKind: 'ban' } : {}) };
  }
  if (mode === 'unban') {
    return { ...user, banned: false, ...(hasOwn(user, 'banKind') && !keepKind ? { banKind: null } : {}) };
  }
  return user;
}

// 2026-12-14 (step 9 review F21) - no answer in LOCAL_BAN_TIMEOUT_MS (the
// game server refused on its generic 'error' event, or never answered): the
// row goes back to what it was before the confirm, so "Check the list" shows
// the server's state and the Ban / Unban button is the right one again.
const PATCHED_MODES = ['ban', 'ip_ban', 'unban'];

/**
 * The row's ban fields before a confirm's optimistic update: `{ banned,
 * banKind }` (banKind only when the row has it), or null when the mode
 * changes nothing (kick, mirror) or there is no row.
 */
export function banFieldsBefore(user, mode) {
  if (!PATCHED_MODES.includes(mode) || !user || typeof user !== 'object') return null;
  return { banned: user.banned, ...(hasOwn(user, 'banKind') ? { banKind: user.banKind } : {}) };
}

/** The row with `before` (banFieldsBefore) put back, or the row unchanged. */
export function restoreBanFields(user, before) {
  if (!user || typeof user !== 'object' || !before || typeof before !== 'object') return user;
  return { ...user, ...before };
}

/**
 * The list after request `{ userId, before, statsSeq }` got no answer: its row
 * put back - unless a fresh adminStats list came in since the confirm
 * (`statsSeqNow` moved on), which already shows what the server holds.
 */
export function usersAfterNoAnswer(users, request, statsSeqNow) {
  if (!Array.isArray(users) || !request || typeof request !== 'object' || !request.before) return users;
  if (request.statsSeq !== statsSeqNow) return users;
  return users.map((u) => (u && u.id === request.userId ? restoreBanFields(u, request.before) : u));
}

// Fix round 2 (G06): poker-server refuses getAdminStats with
// adminStats { error: 'Access denied', code } where `code` is the admin
// gate's reason (live 55f11a8 and step 9 alike). 'admin_check_unavailable'
// means the master API did not answer the admin check, NOT that this staff
// member is not an admin - and it is exactly what the no-answer timer's
// re-ask (F21) meets when the admin check is down. The dashboard keeps the
// list it shows (with a blue note); only a definite answer (not_site_admin,
// not_signed_in, or no code from an older server) shows "Access denied".
export const ADMIN_CHECK_UNAVAILABLE_TEXT = 'The game server could not check your admin access right now, so the list was not refreshed.';

/** True for an adminStats refusal that means "the admin check is unavailable" (not "not an admin"). */
export function adminCheckUnavailable(data) {
  return !!data && typeof data === 'object' && !!data.error && data.code === 'admin_check_unavailable';
}

// ── the answers ────────────────────────────────────────────────────────────

const ERROR_MAX = 300;

function serverError(res) {
  const e = res && typeof res.error === 'string' ? res.error.trim() : '';
  return e ? e.slice(0, ERROR_MAX) : ACTION_FAILED_TEXT;
}

/** The toast tail for a ban's `mirror` (no field = an older server: nothing). */
function banMirrorTail(res) {
  switch (res && res.mirror) {
    case 'queued': return ' Adding it to their main record.';
    case 'not_linked': return ' This account is not linked to a main record.';
    case 'actor_not_linked': return ' Your admin session is not linked, so it was not added to their main record.';
    case 'enqueue_failed': return ' It was not added to their main record: use Add to main record later.';
    default: return '';
  }
}

// Fix round 2 (G05): an unban whose mirror failed (enqueue_failed,
// actor_not_linked) closes nothing, but the game server does not say whether
// a note is open (a ban that was never added left none), so the tail only
// says what to do IF there is one. Staff-only.
const UNBAN_NOTE_MAYBE_OPEN_TAIL = ' If their main record has a .online ban note, close it in the admin app.';

/**
 * The toast tail for an unban's `mirror` (no field = an older server:
 * nothing). 'queued' closes the note; a failed unban mirror (step 9 review
 * F17: enqueue_failed / actor_not_linked) leaves any open note open, and
 * nothing on the game server closes it later, so staff are told to close it
 * by hand if there is one. 'not_linked' (no main record) and 'not_needed'
 * add nothing.
 */
function unbanMirrorTail(res) {
  switch (res && res.mirror) {
    case 'queued': return ' Lifting it on their main record.';
    case 'enqueue_failed':
    case 'actor_not_linked':
      return UNBAN_NOTE_MAYBE_OPEN_TAIL;
    default: return '';
  }
}

/**
 * A success: not a refusal (`success: false`) and, on an IP ban, the account
 * ban was saved (`banSaved` is not false; an older server never sends it).
 */
export function answerOk(res) {
  return !(res && (res.success === false || res.banSaved === false));
}

// The IP ban's banSaved false: the toast says what the spec says (the
// drawer's Ban opens a new sheet). Fix round 2 (G07): the IP Ban sheet that
// stays open (F22) says what ITS confirm does: it runs the IP ban again with
// the reason still typed, and that saves the account ban too. Staff-only.
const IP_BAN_NOT_SAVED_TOAST = ' The account ban was not saved: press Ban to try again.';
const IP_BAN_NOT_SAVED_SHEET = ' The account ban was not saved: press IP ban below to try again.';

function ipBanText(res, notSavedTail) {
  const n = Math.max(0, Math.trunc(Number(res && res.ipsBanned) || 0));
  const notSaved = res && res.banSaved === false ? notSavedTail : '';
  return `IP ban done: ${n} IP address(es) blocked.${notSaved}${banMirrorTail(res)}`;
}

/** The toast text for one of LOCAL_BAN_RESULT_EVENTS. */
export function resultText(event, res) {
  if (res && res.success === false) return serverError(res);
  switch (event) {
    case 'userBanned':
      return `Banned on .online.${banMirrorTail(res)}`;
    case 'userUnbanned':
      return `Unbanned on .online.${unbanMirrorTail(res)}`;
    case 'adminIPBanResult':
      return ipBanText(res, IP_BAN_NOT_SAVED_TOAST);
    case 'adminKickResult':
      return 'Kicked.';
    case 'adminMirrorLocalBanResult':
      return 'Adding it to their main record.';
    default:
      return 'Done';
  }
}

/**
 * True when this answer is for request / sheet `{ mode, userId }`: the mode's
 * answer event and the same player (an answer with no id, e.g. the refusal of
 * a bad id, counts as this one).
 */
export function answersRequest(request, event, res) {
  if (!request || typeof request !== 'object') return false;
  if (RESULT_EVENT_FOR[request.mode] !== event) return false;
  const rid = res && res.userId !== null && res.userId !== undefined ? Number(res.userId) : NaN;
  return !(Number.isFinite(rid) && rid !== Number(request.userId));
}

/**
 * The sentence a sheet kept open by an answer shows: the toast's
 * (resultText), except the IP ban whose account ban was not saved, where the
 * sheet names its own confirm ("press IP ban below"; fix round 2, G07).
 */
export function sheetErrorText(event, res) {
  if (event === 'adminIPBanResult' && res && res.success !== false && res.banSaved === false) {
    return ipBanText(res, IP_BAN_NOT_SAVED_SHEET);
  }
  return resultText(event, res);
}

/**
 * The open sheet after an answer: unchanged when the answer is not for it (a
 * different mode / player, or the sheet has not sent anything); null (closed)
 * on a success (answerOk); kept open with sheetErrorText otherwise: the
 * server's sentence on a refusal, and the IP ban's "The account ban was not
 * saved" when banSaved is false (step 9 review F22: the reason stays typed;
 * pressing the sheet's IP ban again runs the IP ban again, which saves the
 * account ban too).
 * sheet = { mode, userId, sent, pendingId, error }.
 */
export function sheetAfterResult(sheet, event, res) {
  if (!sheet || typeof sheet !== 'object' || !sheet.sent) return sheet;
  if (!answersRequest(sheet, event, res)) return sheet;
  if (answerOk(res)) return null;
  return { ...sheet, pendingId: 0, error: sheetErrorText(event, res) };
}

// ── the main-record line (a newer server's `localBanMirrors`) ────────────────

/** This user's latest mirror row `{op, status, code, at}` from `localBanMirrors`, or null. */
export function mirrorEntryFor(mirrors, userId) {
  if (!mirrors || typeof mirrors !== 'object' || Array.isArray(mirrors)) return null;
  const key = String(userId);
  if (!Object.prototype.hasOwnProperty.call(mirrors, key)) return null;
  const e = mirrors[key];
  return e && typeof e === 'object' ? e : null;
}

function refusedWords(code) {
  if (code === 'player_not_found') return 'no such account';
  if (code === 'actor_not_site_admin') return 'the admin is not a site admin there';
  return typeof code === 'string' ? code.trim().slice(0, 60) : '';
}

/** The drawer's main-record line for a banned user. */
export function mirrorStatusText(entry) {
  if (!entry || typeof entry !== 'object' || entry.op === 'unban') return 'Not on their main record';
  switch (entry.status) {
    case 'sent': return 'On their main record';
    case 'pending': return 'Being added to their main record';
    case 'not_linked': return 'Not linked to a main record';
    case 'actor_not_linked': return 'Not on their main record: the admin who banned was not linked';
    case 'refused': {
      const w = refusedWords(entry.code);
      return w ? `The main record refused it (${w})` : 'The main record refused it';
    }
    default: return 'Not on their main record';
  }
}

/**
 * True when "Add to main record" is offered: no mirror yet, the latest was an
 * unban, or the admin who banned had no main-record link (P9-SPEC.md Switches
 * table: "can be added later with Add to main record by a linked admin").
 */
export function mirrorNeedsAdd(entry) {
  if (!entry || typeof entry !== 'object') return true;
  return entry.op === 'unban' || entry.status === 'actor_not_linked';
}

// ── row chip, drawer, filter ───────────────────────────────────────────────

export const SYSTEM_BAN_NOTE = {
  merged: 'Closed by an account merge. Its chips and history moved to the kept account.',
  retired: 'The old built-in admin login, retired. It stays banned.',
};
const CHIP_TEXT = { ban: 'Banned', merged: 'Merged account', retired: 'Retired admin login' };

/** The row chip ('Banned' / 'Merged account' / 'Retired admin login'), or null. */
export function banChipText(user) {
  const kind = banKindOf(user);
  return kind ? CHIP_TEXT[kind] : null;
}

/**
 * Everything the user drawer shows for the local-ban tools:
 *  - hideBanButtons: a merge tombstone / the retired admin seed (Ban, Unban,
 *    IP Ban hidden; Kick stays) with `systemNote` in their place;
 *  - suspendUrl: the admin app's profile (a newer server's master id, not a
 *    tombstone), shown as "Suspend with notice in the admin app";
 *  - mirrorLine / canAddToRecord: only for a banned user when the server sent
 *    `localBanMirrors`; the button only with a master id.
 */
export function localBanDrawerView(user, mirrors) {
  const kind = banKindOf(user);
  const system = SYSTEM_KINDS.includes(kind);
  const view = {
    kind,
    hideBanButtons: system,
    systemNote: system ? SYSTEM_BAN_NOTE[kind] : null,
    suspendUrl: system ? null : adminProfileUrl(user && user.masterUserId),
    mirrorLine: null,
    canAddToRecord: false,
  };
  const mirrorsSent = !!mirrors && typeof mirrors === 'object' && !Array.isArray(mirrors);
  if (kind === 'ban' && mirrorsSent) {
    const entry = mirrorEntryFor(mirrors, user.id);
    view.mirrorLine = mirrorStatusText(entry);
    view.canAddToRecord = mirrorNeedsAdd(entry) && nonEmptyString(user.masterUserId);
  }
  return view;
}

/** The "Banned only" toggle shows only when the server sends `banKind`. */
export function bannedFilterShown(users) {
  return Array.isArray(users) && users.some((u) => hasOwn(u, 'banKind'));
}

/** Rows the "Banned only" list keeps (banKind 'ban'; merged / retired not counted). */
export function isBannedOnlyRow(user) {
  return banKindOf(user) === 'ban';
}

export function bannedCountLine(users) {
  const n = Array.isArray(users) ? users.filter(isBannedOnlyRow).length : 0;
  return `Banned on .online: ${n} (merged and retired accounts not counted)`;
}
