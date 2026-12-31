/**
 * Qualifier tournaments as the lobby shows them (R2 contract C3, 2026-10-11 —
 * TOURNEY-2 / TOURNEY-13 / APPUI-44 / AUTH-9).
 *
 * poker-server lists ONLY the qualifiers the master schedule lists, each
 *   { qualifierId, masterQualifierId, type, scheduledAt (ISO), signupOpensAt,
 *     signupClosesAt, lateRegUntil, status:'scheduled'|'registering'|'running'|
 *     'finished', registered:boolean, players:number,
 *     structure:{ startingStack, levels:[{sb,bb,ante,minutes}] }, seatsForTop }
 * and results carry the asking player's own `place` and `wonSeat`. A newer
 * server adds (2026-10-23, all optional) `tablesOpen` + `dealsAt` (the tables
 * are open early and the cards held until then; only with status 'running')
 * and `structure.breaks` {everyLevels, minutes} (only while breaks are ON:
 * an explicit `enabled: false` / `on: false` reads as no breaks).
 *
 * The lobby renders this list ONLY (never a built-in default qualifier, never
 * the admin config store). Every field the server did not send stays unknown:
 * signup is NEVER assumed open, a structure / seat count that was not sent is
 * not shown, and "registered" comes from the server (an older server that has
 * no flag: this tab's own registration answers, never a name match).
 *
 * Pure module (no React): the lobby, the dashboard and the offline harness.
 */

import { ECONOMY_TIME_ZONE, denverDateKey } from './denverTime.js';
// 2026-11-21 (owner: "Do not show the monthly qualifiers") - one flag hides them.
import { MONTHLY_QUALIFIERS_SHOWN, withoutHiddenMonthlyQualifiers } from './monthlyQualifiers.js';
// 2026-11-25 (owner: see who is registered / who busted in each position) - the lobby lists.
import { registrantNamesOf } from './tournamentLists.js';

const STATUSES = new Set(['scheduled', 'registering', 'running', 'finished']);

// ── The Online League (owner 2026-11-21) ─────────────────────────────────────
// A free No-Limit Hold'em tournament on americanpubpoker.online, Monday to
// Saturday at 6:00 PM MT. poker-server lists it as a qualifier-registry item of
// type 'online_league' (kind 'league', requiresCredit false, ONE re-entry, 4:00
// PM sign-up, late entry until 7:00 PM, 10-minute levels), but ONLY to a lobby
// that asks for it: every `getQualifierTournaments` emit sends
// QUALIFIER_LIST_REQUEST. An older server ignores the payload and lists no
// league item, and an older cached client (no payload) is never sent one (it
// would call a free event "not yet qualified" and offer credit copy). The
// league's id, points / prize switches and minimum field come from the server
// item (`leagueId`, `leaguePoints`, `leaguePrize`, `leagueAwardsMinField`):
// nothing about the league is hard-coded here except its type name.
export const ONLINE_LEAGUE_TYPE = 'online_league';
/** The payload of every `getQualifierTournaments` emit: this lobby shows league items. */
export const QUALIFIER_LIST_REQUEST = Object.freeze({ kinds: Object.freeze(['league']) });

const LEAGUE_ID_RE = /^[0-9a-f-]{32,36}$/i;

function ms(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = typeof v === 'number' ? v : Date.parse(String(v));
  return Number.isFinite(n) ? n : null;
}

function posInt(v) {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : null;
}

function nonNegInt(v) {
  return Number.isInteger(v) && v >= 0 ? v : null;
}

export function ordinal(n) {
  const v = Math.floor(Number(n));
  if (!Number.isFinite(v) || v <= 0) return '';
  const s = ['th', 'st', 'nd', 'rd'];
  const m = v % 100;
  return v + (s[(m - 20) % 10] || s[m] || s[0]);
}

export function qualifierTypeLabel(type) {
  const t = String(type || '').toLowerCase();
  if (t === 'weekly') return 'Weekly';
  if (t === 'monthly') return 'Monthly';
  if (t === ONLINE_LEAGUE_TYPE) return 'Online League';
  return t ? t.charAt(0).toUpperCase() + t.slice(1) : 'Qualifier';
}

function defaultName(type) {
  const t = String(type || '').toLowerCase();
  // 2026-11-21 - hidden with the monthly qualifiers (utils/monthlyQualifiers.js;
  // a monthly item never reaches a player list while the flag is off).
  if (MONTHLY_QUALIFIERS_SHOWN && t === 'monthly') return 'Monthly Major Qualifier';
  if (t === 'weekly') return 'Weekly Qualifier';
  if (t === ONLINE_LEAGUE_TYPE) return 'Online League';
  return 'Qualifier Tournament';
}

/**
 * 2026-10-23 (owner: "take breaks") — a newer server's additive
 * `structure.breaks` {everyLevels, minutes} (a break after every Nth level);
 * null when absent or not usable. `seconds` is read when `minutes` is not sent.
 * Review fix-up: breaks can be switched off live on the server (QUALIFIER_BREAKS=0
 * or POST /api/qualifiers/breaks {on:0}), so the card must not promise them then.
 * The server sends `structure.breaks` only while breaks are on; an explicit
 * `enabled: false` (or `on: false`) is read as off as well.
 */
function normalizeBreaks(raw) {
  if (!raw || typeof raw !== 'object') return null;
  if (raw.enabled === false || raw.on === false) return null;
  const everyLevels = Number(raw.everyLevels);
  const min = Number(raw.minutes);
  const sec = Number(raw.seconds);
  const minutes = Number.isFinite(min) && min > 0 ? min : (Number.isFinite(sec) && sec > 0 ? sec / 60 : null);
  if (!Number.isInteger(everyLevels) || everyLevels < 1 || everyLevels > 60 || minutes == null || minutes > 120) return null;
  return { everyLevels, minutes: Math.round(minutes * 10) / 10 };
}

function normalizeStructure(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const startingStack = posInt(raw.startingStack);
  const levels = Array.isArray(raw.levels)
    ? raw.levels.map((l) => ({
      sb: Math.max(0, Math.floor(Number(l?.sb) || 0)),
      bb: Math.max(0, Math.floor(Number(l?.bb) || 0)),
      ante: Math.max(0, Math.floor(Number(l?.ante) || 0)),
      minutes: Math.max(0, Number(l?.minutes ?? l?.duration) || 0),
    })).filter((l) => l.bb > 0).slice(0, 60)
    : [];
  if (!startingStack && levels.length === 0) return null;
  const breaks = normalizeBreaks(raw.breaks);
  return breaks ? { startingStack, levels, breaks } : { startingStack, levels };
}

function normalizeResult(raw) {
  // The asking player's own result: top level (C3) or a nested object.
  const src = raw && typeof raw.result === 'object' && raw.result ? raw.result
    : (raw && typeof raw.myResult === 'object' && raw.myResult ? raw.myResult : raw);
  const place = posInt(src?.place);
  const wonSeat = typeof src?.wonSeat === 'boolean' ? src.wonSeat : null;
  // 2026-10-21 — a seat package can pay several seats for one place.
  const seats = posInt(src?.seats);
  return place || wonSeat !== null ? { place, wonSeat, ...(seats ? { seats } : {}) } : null;
}

/**
 * 2026-10-21 (owner: "1st gets 3 seats, 2nd thru 4th get 2 seats and 5th
 * through 10th get 1 seat") — the server's `seatPackage` ({place: seats}) →
 * a clean {place: seats}, or null.
 */
export function normalizeSeatPackage(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const out = {};
  let total = 0;
  for (const [k, v] of Object.entries(raw)) {
    const place = Number(k);
    const seats = Number(v);
    if (!Number.isInteger(place) || place < 1 || place > 100 || !Number.isInteger(seats) || seats < 1 || seats > 10) return null;
    out[place] = seats;
    total += seats;
  }
  return total > 0 ? out : null;
}

/** {total, topN, parts: ['1st: 3', '2nd–4th: 2 each', ...]} for a seat package (null without one). */
export function seatPackageSummary(pkg) {
  const p = normalizeSeatPackage(pkg);
  if (!p) return null;
  const places = Object.keys(p).map(Number).sort((a, b) => a - b);
  const groups = [];
  for (const pl of places) {
    const g = groups[groups.length - 1];
    if (g && g.to === pl - 1 && g.n === p[pl]) g.to = pl;
    else groups.push({ from: pl, to: pl, n: p[pl] });
  }
  return {
    total: places.reduce((s, pl) => s + p[pl], 0),
    topN: places[places.length - 1],
    parts: groups.map((g) => (g.from === g.to ? `${ordinal(g.from)}: ${g.n}` : `${ordinal(g.from)}–${ordinal(g.to)}: ${g.n} each`)),
  };
}

/**
 * 2026-10-24 — why late entry closed: 'seat_bubble' | 'time', else null.
 * 2026-12-06 (owner: "Also need a switch to open registration without
 * restarting the server") — + 'director': the tournament director closed it
 * with the late-entry switch (a newer poker-server; an older one never sends it).
 */
function lateRegReasonOf(v) {
  return v === 'seat_bubble' || v === 'time' || v === 'director' ? v : null;
}

/**
 * 2026-12-06 — the director's late-entry switch on a running qualifier (a newer
 * poker-server's `lateRegOverride`): 'open' (held open: the automatic early
 * close does not fire, open until the EFFECTIVE lateRegUntil), 'closed' (closed
 * by the director, reason 'director'), else null (automatic: the normal rules;
 * an older server never sends it).
 */
function lateRegOverrideOf(v) {
  return v === 'open' || v === 'closed' ? v : null;
}

/**
 * 2026-12-08 (owner's pick) - a newer poker-server's `lateRegExtended`: true =
 * the director opened a late entry the players last saw OPEN (an extension),
 * false = he reopened it after a real close (any reason), else null (no open
 * switch, or an older server that never sends it).
 */
function lateRegExtendedOf(v) {
  return typeof v === 'boolean' ? v : null;
}

/** 2026-11-21 — 'league' | 'qualifier': the server's `kind`, else from the type. */
function kindOf(rawKind, type) {
  if (rawKind === 'league' || rawKind === 'qualifier') return rawKind;
  return type === ONLINE_LEAGUE_TYPE ? 'league' : 'qualifier';
}

/** 2026-11-21 — an integer >= 1, else null (the server's minimum field for awards). */
function minFieldOf(v) {
  return Number.isInteger(v) && v >= 1 ? v : null;
}

/**
 * 2026-11-25 — the server's `resultsTournamentId`: a string id, null (the
 * server says there is none), or undefined (not sent: an older server).
 */
function resultsIdOf(raw) {
  if (!raw || typeof raw !== 'object' || !('resultsTournamentId' in raw) || raw.resultsTournamentId === undefined) return undefined;
  const v = raw.resultsTournamentId;
  if ((typeof v === 'string' && v) || (typeof v === 'number' && Number.isFinite(v))) return String(v);
  return null;
}

/**
 * 2026-11-26 (review round 2) — the server's `resultsQualifierId`: the
 * qualifier EVENT whose results `resultsTournamentId` is (this card's own id
 * while it runs / once it finished, the previous event's on an upcoming
 * card). A string, null (none / not named), or undefined (not sent).
 */
function resultsQualifierIdOf(raw) {
  if (!raw || typeof raw !== 'object' || raw.resultsQualifierId === undefined) return undefined;
  const v = raw.resultsQualifierId;
  if ((typeof v === 'string' && v) || (typeof v === 'number' && Number.isFinite(v))) return String(v);
  return null;
}

/** One list item → the shape the lobby renders; null when it has no id. */
export function normalizeQualifierItem(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const qualifierId = raw.qualifierId != null ? String(raw.qualifierId) : '';
  if (!qualifierId) return null;
  const type = String(raw.type ?? raw.qualifierType ?? '').toLowerCase();
  const statusRaw = String(raw.status || '').toLowerCase();
  const status = STATUSES.has(statusRaw) ? statusRaw : (statusRaw === 'starting' ? 'running' : 'unknown');
  const players = typeof raw.players === 'number' ? raw.players
    : (Number.isFinite(Number(raw.registeredCount)) ? Number(raw.registeredCount)
      : (Array.isArray(raw.players) ? raw.players.length : 0));
  return {
    qualifierId,
    masterQualifierId: raw.masterQualifierId != null ? String(raw.masterQualifierId) : null,
    type,
    typeLabel: qualifierTypeLabel(type),
    name: raw.name ? String(raw.name).slice(0, 80) : (raw.qualifierName ? String(raw.qualifierName).slice(0, 80) : defaultName(type)),
    scheduledAt: ms(raw.scheduledAt),
    signupOpensAt: ms(raw.signupOpensAt),
    signupClosesAt: ms(raw.signupClosesAt),
    lateRegUntil: ms(raw.lateRegUntil),
    status,
    // R2 review (K3-5) — the server cancelled it (too few players / taken off
    // the schedule): every credit it consumed was refunded.
    cancelled: raw.cancelled === true,
    registered: typeof raw.registered === 'boolean' ? raw.registered : null,
    // Gameplay audit F142 (2026-10-21) — per viewer: his entry is OUT (busted;
    // null = the server does not say), and how many re-entries he has left
    // (null = unknown / not registered).
    eliminated: typeof raw.eliminated === 'boolean' ? raw.eliminated : null,
    reEntriesLeft: Number.isInteger(raw.reEntriesLeft) && raw.reEntriesLeft >= 0 ? raw.reEntriesLeft : null,
    // 2026-10-22 (owner: "re entries if they have more credits and each entry
    // consume a credit") — per viewer, from a newer server: his unused credits
    // of this tier, the per-event re-entry cap (null = none: each re-entry
    // uses one credit) and how many re-entries he has made. null = the server
    // did not say (an older server, anonymous, or not loaded yet).
    creditsHeld: nonNegInt(raw.creditsHeld),
    maxReEntries: nonNegInt(raw.maxReEntries),
    reEntries: nonNegInt(raw.reEntries),
    players: Math.max(0, Math.floor(players) || 0),
    maxPlayers: posInt(raw.maxPlayers),
    structure: normalizeStructure(raw.structure),
    seatsForTop: posInt(raw.seatsForTop),
    seatPackage: normalizeSeatPackage(raw.seatPackage),
    tournamentId: raw.tournamentId != null && raw.tournamentId !== '' ? String(raw.tournamentId) : null,
    // 2026-10-23 (owner: "open the rooms 10 minutes before game start") — a
    // newer server opens the tables early and HOLDS the cards until `dealsAt`:
    // `tablesOpen` true while held. Absent (an older server) = false / null.
    tablesOpen: raw.tablesOpen === true,
    dealsAt: ms(raw.dealsAt),
    // 2026-10-23 (Weekly Qualifier Rules review fix-up) — two flags a newer
    // poker-server sets on the qualifier once it does these, read ONLY by the
    // rules page (content/qualifierRules.js qualifierRulesContext): late entry
    // and re-entry close at the seat bubble, and a running qualifier's deck
    // seeds stay private until it ends. Absent (today's server) = false, and
    // the rules say what today's server does (2:00 PM close; each hand's seed
    // can be checked once that hand ends).
    lateRegClosesAtBubble: raw.lateRegClosesAtBubble === true,
    seedsHeldUntilEnd: raw.seedsHeldUntilEnd === true,
    // 2026-11-26 (owner orders 2026-11-25) — two numbers a newer poker-server
    // puts on the list item once it enforces them, read by the rules
    // (qualifierRulesContext) and the league registrant note: the hands in a
    // row a player may be away before he is removed (FIX 2: 20 on an Online
    // League night, owner 2026-12-31; 30 on every other item) and the
    // fewest players a table deals to while 2+ tables play (FIX 1, 4).
    // Absent (today's server) = null, and nothing says either rule.
    sitOutLimitHands: posInt(raw.sitOutLimitHands),
    minTablePlayers: posInt(raw.minTablePlayers),
    // 2026-12-27 (owner: 20 seconds to act instead of 30) — the turn clock a
    // newer poker-server runs at a tournament table, for the rules page only
    // (the table's own countdown follows gameState.turnTimeout). Absent = null:
    // the rules keep today's 30-second line.
    turnSeconds: posInt(raw.turnSeconds),
    // 2026-10-24 (owner 2026-10-23: "Fix both") — the live late-entry state from a
    // newer poker-server: lateRegOpen (true / false while running; null = the
    // server does not say, e.g. today's server or not running), when and why it
    // closed ('seat_bubble' | 'time'). Absent = the 2:00 PM lateRegUntil rule, as before.
    lateRegOpen: typeof raw.lateRegOpen === 'boolean' ? raw.lateRegOpen : null,
    lateRegClosedAt: ms(raw.lateRegClosedAt),
    lateRegClosedReason: lateRegReasonOf(raw.lateRegClosedReason),
    // 2026-12-06 (owner: "Also need a switch to open registration without
    // restarting the server") — the director's switch: 'open' | 'closed' | null
    // (automatic, or an older server). While it is 'open' the server's
    // `lateRegUntil` is the EFFECTIVE end (after any extension past 2:00 PM).
    lateRegOverride: lateRegOverrideOf(raw.lateRegOverride),
    // 2026-12-08 (owner's pick: "Late entry extended - open until H:MM PM MT" when
    // the director opens a late entry that had NOT closed; "reopened" only after a
    // real close) - a newer poker-server's lateRegExtended while the switch holds
    // late entry open: true = extended, false = reopened after a close, null = no
    // open switch or an older server (the card then says "reopened", as before).
    lateRegExtended: lateRegExtendedOf(raw.lateRegExtended),
    // Review fix S2 (2026-12-08) - a newer poker-server's lateRegShortened: true =
    // the switch holds open a late entry that had NOT closed, to an end EARLIER
    // than the normal close (a raw API until): neither "extended" nor "reopened",
    // the card says "Late entry open until 1:20 PM MT". Anything else (and an
    // older server, which never sends it) = false.
    lateRegShortened: raw.lateRegShortened === true,
    // 2026-12-06 (owner: "Late entry shouldn't close until atleast 1pm and after
    // that when it reach 10 players") - additive, from a newer poker-server, on
    // every event that closes late entry early (weekly / monthly qualifiers; null
    // on an Online League night): the earliest moment it may close early
    // (lateRegCloseNotBefore = the scheduled start + 2 hours: 1:00 PM MT for an
    // 11:00 AM start) and the players-left count that closes it from then
    // (lateRegCloseAtPlayersLeft = the last seat place: 10 for the Sunday
    // package), plus the live players-left count while the event runs
    // (playersLeft). Absent (an older server) = null: every line reads as before.
    lateRegCloseNotBefore: ms(raw.lateRegCloseNotBefore),
    lateRegCloseAtPlayersLeft: posInt(raw.lateRegCloseAtPlayersLeft),
    // The newer server sends the two keys on EVERY item (null = this event has
    // no early close: the 2:00 PM clock only, whatever lateRegClosesAtBubble says).
    lateRegCloseRuleSent: raw.lateRegCloseNotBefore !== undefined || raw.lateRegCloseAtPlayersLeft !== undefined,
    playersLeft: nonNegInt(raw.playersLeft),
    // 2026-11-21 (owner: the Online League) — additive, from a newer poker-server:
    // kind ('league' for an Online League night, else 'qualifier'; from the type
    // when not sent), requiresCredit (false = free entry; null = not sent), the
    // league's id (the standings link), whether its points / the winner's chair
    // prize are on (null = not sent), and the minimum number of finishers a night
    // needs for its weekly credits + prize (null = 1, no minimum).
    kind: kindOf(raw.kind, type),
    requiresCredit: typeof raw.requiresCredit === 'boolean' ? raw.requiresCredit : null,
    leagueId: typeof raw.leagueId === 'string' && LEAGUE_ID_RE.test(raw.leagueId) ? raw.leagueId : null,
    leaguePoints: typeof raw.leaguePoints === 'boolean' ? raw.leaguePoints : null,
    leaguePrize: raw.leaguePrize === 'chair_month' ? 'chair_month' : null,
    leagueAwardsMinField: minFieldOf(raw.leagueAwardsMinField),
    // 2026-11-25 (owner: "see who is registered in the lobby and a list ... who
    // busted in each position") — additive, from a newer poker-server: the PUBLIC
    // names of everyone registered, in registration order, each person once
    // (null = not sent: no Registered control), and the tournament whose
    // standings the Results list shows — the running one, else the latest
    // finished one (null = none; undefined = not sent, see qualifierResultsTournamentId).
    registrantNames: registrantNamesOf(raw),
    resultsTournamentId: resultsIdOf(raw),
    // 2026-11-26 — the event that pointer belongs to (see qualifierResultsTournamentId).
    resultsQualifierId: resultsQualifierIdOf(raw),
    result: normalizeResult(raw),
    // An older server's own window verdict (it had no status for "not open yet").
    legacySignupOpen: typeof raw.signupOpen === 'boolean' ? raw.signupOpen : null,
  };
}

/** The server list → normalized items, soonest first (unscheduled last). */
export function normalizeQualifierList(list) {
  if (!Array.isArray(list)) return [];
  const out = [];
  const seen = new Set();
  for (const raw of list) {
    const q = normalizeQualifierItem(raw);
    if (!q || seen.has(q.qualifierId)) continue;
    seen.add(q.qualifierId);
    out.push(q);
  }
  return out.sort((a, b) => (a.scheduledAt ?? Infinity) - (b.scheduledAt ?? Infinity));
}

/**
 * Where signup stands for this qualifier right now — from the server's
 * status and window only. NEVER 'open' without the server saying so.
 *   scheduled  signup has not opened yet (opensAt when known)
 *   open       signup is open
 *   late       running, late registration open (until lateRegUntil)
 *   running    running, late registration over
 *   closed     signup window is over (not started / no late reg)
 *   finished   over
 *   unknown    the server sent no status and no window
 */
export function qualifierSignupState(q, now = Date.now()) {
  if (!q) return 'unknown';
  if (q.status === 'finished') return 'finished';
  if (q.status === 'running') {
    // 2026-10-24 — a newer server closed late entry early (the seat bubble): no Late
    // Register / Re-enter, whatever lateRegUntil says.
    // 2026-12-06 — it can REOPEN now (the director's switch): read from the item's
    // live lateRegOpen every time, never remembered (lateRegUntil is the effective end).
    if (q.lateRegOpen === false) return 'running';
    if (q.lateRegUntil != null) return now < q.lateRegUntil ? 'late' : 'running';
    // An older server's window end IS its late-registration end.
    if (q.legacySignupOpen === true || (q.signupClosesAt != null && now < q.signupClosesAt && q.legacySignupOpen !== false)) return 'late';
    return 'running';
  }
  // 2026-10-23 — the server says 'registering' only once ITS clock has passed
  // signupOpensAt (qualifierStatusOf), so that wins over this device's clock:
  // a device running a couple of minutes slow hid Register after the 8:00 flip.
  if (q.status === 'registering' && !(q.signupClosesAt != null && now > q.signupClosesAt)) return 'open';
  if (q.signupOpensAt != null && now < q.signupOpensAt) return 'scheduled';
  if (q.signupClosesAt != null && now > q.signupClosesAt) return 'closed';
  if (q.status === 'registering') return 'open';
  if (q.status === 'scheduled') return 'scheduled';
  if (q.legacySignupOpen === true) return 'open';
  if (q.legacySignupOpen === false) return 'closed';
  return 'unknown';
}

/** Counts for the section header: upcoming (not started), live, finished. */
export function qualifierStatusCounts(list, now = Date.now()) {
  const counts = { upcoming: 0, live: 0, finished: 0 };
  for (const q of Array.isArray(list) ? list : []) {
    const s = qualifierSignupState(q, now);
    if (s === 'finished') counts.finished++;
    else if (s === 'late' || s === 'running') counts.live++;
    else counts.upcoming++;
  }
  return counts;
}

/** "You finished 3rd — you won a championship seat!" / "... you won 3 championship seats!" (null without a place). */
export function qualifierResultText(result) {
  const place = posInt(result?.place);
  if (!place) return null;
  const seats = posInt(result?.seats);
  if (result?.wonSeat === true && seats > 1) return `You finished ${ordinal(place)} — you won ${seats} championship seats!`;
  return result?.wonSeat === true
    ? `You finished ${ordinal(place)} — you won a championship seat!`
    : `You finished ${ordinal(place)}.`;
}

// ── Online League copy (owner 2026-11-21) ────────────────────────────────────
// Free entry, ONE re-entry, points like a live venue league, the top 5 each
// night earn a weekly qualifier credit, the winner a 1-month seat subscription
// to a live game (owner 2026-11-25: "It should be more clear its a 1month seat
// subscription to a live game"; was "a free month in a chair"). Never a
// championship "seat" (no championship seats from a league night; the only
// "seat" word is the prize's "seat subscription"), never
// "credit" for entering, and a credit / prize is promised only while the
// server's switches say it is given (`leaguePoints`, `leaguePrize`) and the
// field is big enough (`leagueAwardsMinField`).

/** An Online League night: the server's kind 'league', or its type. */
export function isLeagueItem(q) {
  if (!q || typeof q !== 'object') return false;
  if (q.kind === 'league') return true;
  return String(q.type ?? q.qualifierType ?? '').toLowerCase() === ONLINE_LEAGUE_TYPE;
}

/**
 * Entry needs no qualifier credit: the server's `requiresCredit: false`, or a
 * league item that does not say (every league night is free). The server's
 * entry gate is the authority; this only picks the copy and the buttons.
 */
export function qualifierEntryIsFree(q) {
  if (!q || typeof q !== 'object') return false;
  if (q.requiresCredit === false) return true;
  return q.requiresCredit !== true && isLeagueItem(q);
}

/**
 * Re-entries left at a FREE event (credits never limit it): the server's
 * `reEntriesLeft`, else the cap minus the re-entries made; null = unknown.
 */
export function leagueReentriesLeft(q) {
  if (!q || typeof q !== 'object') return null;
  if (Number.isInteger(q.reEntriesLeft) && q.reEntriesLeft >= 0) return q.reEntriesLeft;
  if (Number.isInteger(q.maxReEntries) && q.maxReEntries >= 0 && Number.isInteger(q.reEntries) && q.reEntries >= 0) {
    return Math.max(0, q.maxReEntries - q.reEntries);
  }
  return null;
}

/** The night's weekly credits + prize are given at this field size (min unset / 1 = always). */
export function leagueAwardsFieldOk(minField, field) {
  const min = minFieldOf(minField) || 1;
  if (min <= 1) return true;
  const n = Number(field);
  return Number.isInteger(n) && n >= min;
}

/**
 * 2026-11-21 repair round 2 — the owner gave the Online League's top 5 each
 * night the WEEKLY qualifier credit, so the weekly's "how to earn a credit"
 * copy names that route too - only while the list carries a league night that
 * gives it (the server lists one only while the league is on and the client
 * asked; the credits ride on its points: `leaguePoints`).
 */
export function onlineLeagueGivesWeeklyCredit(list) {
  return Array.isArray(list) && list.some((x) => isLeagueItem(x) && x.leaguePoints === true);
}
export const ONLINE_LEAGUE_WEEKLY_ROUTE_TEXT = 'Or finish top 5 in a nightly Online League game here on americanpubpoker.online (free, Monday to Saturday at 6:00 PM MT).';

export const ONLINE_LEAGUE_POINTS_TEXT = 'Points post to the Online League standings.';
export const ONLINE_LEAGUE_TOP5_CREDIT_TEXT = "Top 5 earn a weekly qualifier credit for Sunday's Weekly Qualifier - yours shows in the American Pub Poker app.";
export const ONLINE_LEAGUE_PRIZE_WON_TEXT = 'You won a 1-month seat subscription to a live game - claim it in the American Pub Poker app.';

/**
 * A finished league night's line on the card / detail window: "You finished
 * 3rd. Points post to the Online League standings." (the points sentence only
 * while the server does not say points are off); null with nothing to say.
 */
export function onlineLeagueResultText(result, q) {
  const place = posInt(result?.place);
  const parts = [];
  if (place) parts.push(`You finished ${ordinal(place)}.`);
  if (!q || q.leaguePoints !== false) parts.push(ONLINE_LEAGUE_POINTS_TEXT);
  return parts.length ? parts.join(' ') : null;
}

/** The finished line for any listed item: the league line for a league night, else qualifierResultText. */
export function qualifierItemResultText(q) {
  if (!q) return null;
  return isLeagueItem(q) ? onlineLeagueResultText(q.result, q) : qualifierResultText(q.result);
}

/**
 * The home card's league lines (null for any other item):
 *   entry   "Free entry · 1 re-entry · late entry until 7:00 PM MT" (from the server's fields)
 *   points  "Every finisher earns league points; top 5 earn a weekly qualifier credit" (leaguePoints true only)
 *   prize   "Winner: a 1-month seat subscription to a live game" (leaguePrize, points not off)
 * A minimum field (leagueAwardsMinField > 1) adds "(nights with N+ finishers)" to the award lines.
 */
export function onlineLeagueCardLines(q) {
  if (!isLeagueItem(q)) return null;
  const parts = [];
  if (qualifierEntryIsFree(q)) parts.push('Free entry');
  const cap = Number.isInteger(q.maxReEntries) && q.maxReEntries >= 0 ? q.maxReEntries : null;
  if (cap === 0) parts.push('no re-entry');
  else if (cap === 1) parts.push('1 re-entry');
  else if (cap !== null) parts.push(`${cap} re-entries`);
  if (q.lateRegUntil != null) parts.push(`late entry until ${formatDenverTime(q.lateRegUntil)}`);
  const min = minFieldOf(q.leagueAwardsMinField) || 1;
  const minNote = min > 1 ? ` (nights with ${min}+ finishers)` : '';
  return {
    entry: parts.join(' · '),
    points: q.leaguePoints === true ? `Every finisher earns league points; top 5 earn a weekly qualifier credit${minNote}` : null,
    prize: q.leaguePrize === 'chair_month' && q.leaguePoints !== false ? `Winner: a 1-month seat subscription to a live game${minNote}` : null,
  };
}

/** The detail window's league paragraph (null for any other item). */
export function onlineLeagueAboutText(q) {
  if (!isLeagueItem(q)) return null;
  const min = minFieldOf(q.leagueAwardsMinField) || 1;
  const minNote = min > 1 ? ` on nights with ${min} or more finishers` : '';
  let text = "Online League: free No-Limit Hold'em for every American Pub Poker member, Monday to Saturday at 6:00 PM MT. Sign-up opens at 3:00 PM; late entry and one re-entry until 7:00 PM; 10-minute levels.";
  if (q.leaguePoints === true) text += ` Every finisher earns league points; the top 5 earn a weekly qualifier credit for the Sunday Weekly Qualifier${minNote}.`;
  if (q.leaguePrize === 'chair_month' && q.leaguePoints !== false) text += ` The winner gets a 1-month seat subscription (4 games) to a live American Pub Poker game${minNote}.`;
  return text;
}

/**
 * The Game Over line for a finished Online League night (the per-socket
 * `tournamentFinished` with kind 'league'): never "seat" or "chips".
 *   "Online League complete! You finished 3rd. Points post to the Online League standings."
 *   + the top-5 weekly-credit sentence (leaguePoints true, 1st-5th, field >= min)
 *   + the winner's prize sentence (1st, leaguePrize, points not off, field >= min)
 */
export function onlineLeagueCompleteMessage(data, myUserId) {
  const rows = Array.isArray(data?.results) ? data.results.filter((r) => r && typeof r === 'object') : [];
  const mine = myUserId != null ? rows.find((r) => r.userId != null && String(r.userId) === String(myUserId)) : null;
  const place = posInt(data?.place) || posInt(data?.myResult?.place) || posInt(mine?.place) || posInt(mine?.position);
  let msg = 'Online League complete!';
  if (place) msg += ` You finished ${ordinal(place)}.`;
  if (data?.leaguePoints !== false) msg += ` ${ONLINE_LEAGUE_POINTS_TEXT}`;
  const fieldOk = leagueAwardsFieldOk(data?.leagueAwardsMinField, data?.field);
  if (data?.leaguePoints === true && place && place <= 5 && fieldOk) msg += ` ${ONLINE_LEAGUE_TOP5_CREDIT_TEXT}`;
  if (place === 1 && data?.leaguePrize === 'chair_month' && data?.leaguePoints !== false && fieldOk) msg += ` ${ONLINE_LEAGUE_PRIZE_WON_TEXT}`;
  return msg;
}

/**
 * "Top 3 win a championship seat" — only when the server said how many. With
 * a seat package (2026-10-21): "The top 10 win 15 championship seats (1st: 3,
 * 2nd–4th: 2 each, 5th–10th: 1 each)".
 */
export function seatsForTopText(seatsForTop, seatPackage) {
  const pkg = seatPackageSummary(seatPackage);
  if (pkg) return `The top ${pkg.topN} win ${pkg.total} championship seats (${pkg.parts.join(', ')})`;
  const n = posInt(seatsForTop);
  if (!n) return null;
  return n === 1 ? 'The winner earns a championship seat' : `Top ${n} win a championship seat`;
}

// ── The .online home page's qualifier (owner 2026-10-22) ─────────────────────
// "the qualifier should be at the top of the home page at .online": one card,
// the next / current event, its start in Denver time, its seat package, its
// status (late entry until the SERVER's lateRegUntil — the client never
// computes a late time) and the player's own credits / re-entries.

let denverClockFmt = null;
let denverDayFmt = null;
const tidy = (s) => String(s).replace(/[\u202f\u00a0]/g, ' ');

/** "2:00 PM MT" — a time on the Denver clock ('' without one). */
export function formatDenverTime(t) {
  const v = ms(t);
  if (v == null) return '';
  try {
    if (!denverClockFmt) denverClockFmt = new Intl.DateTimeFormat('en-US', { timeZone: ECONOMY_TIME_ZONE, hour: 'numeric', minute: '2-digit' });
    return `${tidy(denverClockFmt.format(new Date(v)))} MT`;
  } catch { return new Date(v).toISOString(); }
}

/** "Sun, Oct 25 · 11:00 AM MT" — a day + time on the Denver clock ('' without one). */
export function formatDenverWhen(t) {
  const v = ms(t);
  if (v == null) return '';
  try {
    if (!denverDayFmt) denverDayFmt = new Intl.DateTimeFormat('en-US', { timeZone: ECONOMY_TIME_ZONE, weekday: 'short', month: 'short', day: 'numeric' });
    return `${tidy(denverDayFmt.format(new Date(v)))} · ${formatDenverTime(v)}`;
  } catch { return new Date(v).toISOString(); }
}

// ── Early tables, the "be online" note, breaks (2026-10-23) ─────────────────
// Owner 2026-10-22: "open the rooms 10 minutes before game start so people can
// join and then start the game on time ... take breaks". A newer server seats
// the entrants from 10:50 and holds the cards until `dealsAt` (11:00). Every
// field is additive: an older server sends none, and then nothing changes.

/** When the cards are dealt: the server's dealsAt, else the start (null = unknown). */
export function qualifierDealsAt(q) {
  if (!q) return null;
  if (q.dealsAt != null) return q.dealsAt;
  return q.scheduledAt != null ? q.scheduledAt : null;
}

/**
 * The tables are open and the cards are held: the server's `tablesOpen` on a
 * RUNNING event (the open sets status 'running'), until `dealsAt` on this
 * device's clock (the list after the deal says false).
 * Review fix-up: only with status 'running', so every place that reads it (the
 * home eyebrow, the Play tab's hold line, the status line, "Take your seat")
 * agrees with qualifierSignupState's 'late' / 'running'. A tablesOpen beside
 * any other status is ignored and the card follows the status.
 */
export function qualifierTablesHeld(q, now = Date.now()) {
  if (!q || q.tablesOpen !== true || q.status !== 'running') return false;
  return q.dealsAt == null || now < q.dealsAt;
}

/** An Online League registrant's note: anyone not here at the start is still seated and blinded out. */
export const ONLINE_LEAGUE_NO_SHOW_TEXT = 'Anyone not here when it starts is still seated and blinded out until they arrive.';

/**
 * 2026-11-26 (owner FIX 2) — appended to the league note while the server
 * enforces the sit-out limit (the item's sitOutLimitHands): when a no-show is
 * removed (he finishes in the next place). Owner 2026-12-31 ("they have to be
 * gone from start time all the way to 1 hour past start - never playing 1
 * hand"): only one who was away from the start until late entry closes. One
 * who was there at all after the start is not removed then, so the sentence
 * says "from the start until", never "has not played a hand" or "away then"
 * alone. (The other case, 20 hands in a row, is on the rules page.)
 */
export const ONLINE_LEAGUE_NO_SHOW_REMOVED_TEXT = 'Anyone who is away from the start until late entry closes is removed then.';

/** A registrant's note before the start: be online at the start or be released (+ refund). */
export function qualifierBeOnlineText(q) {
  const at = q && q.scheduledAt != null ? formatDenverTime(q.scheduledAt) : '';
  // 2026-11-25 (owner: "It should seat you and blind you out", Online League
  // only) — a league night's no-shows are seated and blinded out (poker-server
  // qualifierNoShow.noShowsSeatedAbsent), never released.
  // 2026-11-26 (owner FIX 2) — and one who is away from the start until late
  // entry closes is removed then (owner 2026-12-31), said only while the
  // server sends sitOutLimitHands (rule 20).
  if (isLeagueItem(q)) {
    const note = posInt(q.sitOutLimitHands)
      ? `${ONLINE_LEAGUE_NO_SHOW_TEXT} ${ONLINE_LEAGUE_NO_SHOW_REMOVED_TEXT}`
      : ONLINE_LEAGUE_NO_SHOW_TEXT;
    return at
      ? `Be on americanpubpoker.online by ${at}. ${note}`
      : `Be on americanpubpoker.online at the start. ${note}`;
  }
  // 2026-11-21 — a free event (the Online League) used no credit: nothing to refund.
  if (qualifierEntryIsFree(q)) {
    return at
      ? `Be on americanpubpoker.online by ${at} — anyone not here when it starts is released.`
      : 'Be on americanpubpoker.online when it starts — anyone not here then is released.';
  }
  return at
    ? `Be on americanpubpoker.online by ${at} — anyone not here when it starts is released and the credit refunded.`
    : 'Be on americanpubpoker.online when it starts — anyone not here then is released and the credit refunded.';
}

/** "Tables are open — take your seat. Cards are dealt at 11:00 AM MT." */
export function qualifierTablesOpenText(q) {
  const at = formatDenverTime(qualifierDealsAt(q));
  return at ? `Tables are open — take your seat. Cards are dealt at ${at}.` : 'Tables are open — take your seat.';
}

/** The status line while the tables are held: "Tables open · cards at 11:00 AM MT". */
export function qualifierTablesOpenStatusText(q) {
  const at = formatDenverTime(qualifierDealsAt(q));
  return at ? `Tables open · cards at ${at}` : 'Tables open';
}

/** "5-min break every 5 levels" from a structure's breaks (null without). */
export function qualifierBreaksText(structure) {
  const b = structure && structure.breaks;
  if (!b || b.enabled === false || b.on === false) return null;
  if (!Number.isInteger(b.everyLevels) || b.everyLevels < 1 || !(Number(b.minutes) > 0)) return null;
  return `${b.minutes}-min break every ${b.everyLevels === 1 ? 'level' : `${b.everyLevels} levels`}`;
}

/**
 * The additive fields of a 'qualifierTournamentUpdate' frame to merge into a
 * listed item: `tablesOpen` / `dealsAt` ONLY when the frame carries them (an
 * older server's update has neither, and they are then left as listed).
 */
export function qualifierUpdateExtras(data) {
  const out = {};
  if (!data || typeof data !== 'object') return out;
  if (typeof data.tablesOpen === 'boolean') out.tablesOpen = data.tablesOpen;
  // 2026-10-24 — the seat-bubble close, pushed the moment it happens (the card stops
  // offering late entry at once instead of after the next poll).
  if (typeof data.lateRegOpen === 'boolean') out.lateRegOpen = data.lateRegOpen;
  if (data.lateRegClosedAt !== undefined) out.lateRegClosedAt = ms(data.lateRegClosedAt);
  if (data.lateRegClosedReason !== undefined) out.lateRegClosedReason = lateRegReasonOf(data.lateRegClosedReason);
  // 2026-12-06 (owner: "Also need a switch to open registration without
  // restarting the server") — late entry can now REOPEN (the director's switch,
  // or 'auto' before the close is due). Open means not closed: a reopen frame
  // that does not name the close leaves no stale close behind (no latch).
  if (data.lateRegOpen === true) {
    if (data.lateRegClosedAt === undefined) out.lateRegClosedAt = null;
    if (data.lateRegClosedReason === undefined) out.lateRegClosedReason = null;
  }
  // The switch's mode, and the EFFECTIVE late-window end (it moves with an
  // extension past 2:00 PM), ONLY when the frame carries them (an older
  // server's update has neither: the listed values stay; never cleared by junk).
  if (data.lateRegOverride !== undefined) out.lateRegOverride = lateRegOverrideOf(data.lateRegOverride);
  // 2026-12-08 - "extended" vs "reopened", ONLY when the frame carries it (an
  // older server never does: the listed value, null, stays).
  if (data.lateRegExtended !== undefined) out.lateRegExtended = lateRegExtendedOf(data.lateRegExtended);
  // Review fix S2 - a shortened window, ONLY when the frame carries it (an older
  // server never does: the listed value, false, stays).
  if (data.lateRegShortened !== undefined) out.lateRegShortened = data.lateRegShortened === true;
  if (data.lateRegUntil !== undefined) {
    const until = ms(data.lateRegUntil);
    if (until != null) out.lateRegUntil = until;
  }
  // 2026-12-06 — the late-entry close rule (not before 1:00 PM, then at N
  // players left) and the live players-left count, ONLY when the frame carries
  // them (an older server's update has none: the listed values stay).
  if (data.lateRegCloseNotBefore !== undefined) out.lateRegCloseNotBefore = ms(data.lateRegCloseNotBefore);
  if (data.lateRegCloseAtPlayersLeft !== undefined) out.lateRegCloseAtPlayersLeft = posInt(data.lateRegCloseAtPlayersLeft);
  if (data.playersLeft !== undefined) out.playersLeft = nonNegInt(data.playersLeft);
  if (data.dealsAt === null) out.dealsAt = null;
  else if (data.dealsAt !== undefined) {
    const v = ms(data.dealsAt);
    if (v != null) out.dealsAt = v;
  }
  // 2026-11-25 — the lobby lists, ONLY when the frame carries them (never the
  // frame's `players`: an older server's update could name registrations by
  // their registration name, which is not a public name).
  if (Array.isArray(data.registrantNames)) out.registrantNames = registrantNamesOf(data);
  const resultsId = resultsIdOf(data);
  if (resultsId !== undefined) {
    out.resultsTournamentId = resultsId;
    // 2026-11-26 — the pointer and the event it belongs to travel together
    // (a frame that does not name the event leaves it unknown: null).
    out.resultsQualifierId = resultsQualifierIdOf(data) ?? null;
  }
  return out;
}

/**
 * 2026-11-25 — the tournament whose standings a qualifier card's Results
 * control opens, or null (no Results control): the server's
 * `resultsTournamentId` (the running one, else the latest finished one, kept
 * >= 24 h); while the event is live and that is not known yet (an older
 * server, or the list before the start push), its running `tournamentId`
 * (today's server answers standings for a running tournament by id). Never
 * for a cancelled event, and never a guess for a finished one.
 * 2026-11-26 review fix (round 2) — once the event is LIVE its own running
 * `tournamentId` wins: the start / status pushes carry no pointer, so the
 * list's pre-start pointer (the PREVIOUS night) was opened until the next
 * list landed (0.3-2 s, up to the 10 s poll). A live or finished card whose
 * pointer names ANOTHER event (`resultsQualifierId` set and not this one:
 * left over from before the start) shows no Results until the list names
 * its own.
 */
export function qualifierResultsTournamentId(q, now = Date.now()) {
  if (!q || q.cancelled === true) return null;
  const state = qualifierSignupState(q, now);
  const live = state === 'running' || state === 'late';
  if (live && q.tournamentId) return String(q.tournamentId);
  if (typeof q.resultsTournamentId !== 'string' || !q.resultsTournamentId) return null;
  const otherEvent = typeof q.resultsQualifierId === 'string' && q.resultsQualifierId !== '' && q.resultsQualifierId !== q.qualifierId;
  if (otherEvent && (live || state === 'finished')) return null;
  return q.resultsTournamentId;
}

/**
 * The one qualifier the home page shows: a live one first, else the soonest
 * one not finished (open / upcoming / waiting to start), else the latest
 * finished one the server still lists (its result); null when none.
 * 2026-11-21 (owner: "Do not show the monthly qualifiers") - never a monthly
 * one while MONTHLY_QUALIFIERS_SHOWN is false (not even its cancelled card).
 */
export function featuredQualifier(list, now = Date.now()) {
  const items = withoutHiddenMonthlyQualifiers((Array.isArray(list) ? list : []).filter((q) => q && q.qualifierId));
  if (items.length === 0) return null;
  const byStart = [...items].sort((a, b) => (a.scheduledAt ?? Infinity) - (b.scheduledAt ?? Infinity));
  const states = new Map(byStart.map((q) => [q, qualifierSignupState(q, now)]));
  const live = byStart.find((q) => states.get(q) === 'late' || states.get(q) === 'running');
  if (live) return live;
  const next = byStart.find((q) => states.get(q) !== 'finished');
  if (next) return next;
  const dated = byStart.filter((q) => q.scheduledAt != null);
  return dated.length ? dated[dated.length - 1] : byStart[0];
}

// ── Late entry: not before 1:00 PM, then at N players left (2026-12-06) ─────
// Owner rule 2026-12-06: "Late entry shouldn't close until atleast 1pm and after
// that when it reach 10 players". A newer poker-server sends, on every event
// that closes late entry early (weekly / monthly qualifiers; null on a league
// night), lateRegCloseNotBefore (the scheduled start + 2 hours) and
// lateRegCloseAtPlayersLeft (the last seat place), and the live playersLeft
// while it runs. From lateRegCloseNotBefore, late entry and re-entry close as
// soon as the field (having played above that count) is down to it; at
// lateRegUntil (2:00 PM MT) at the latest. The server decides; these helpers
// only word it. Without the fields (an older server) every line reads as before.

/** The top place that wins a seat: the seat package's last place, else seatsForTop (null = unknown). */
function lastSeatPlaceOf(q) {
  const pkg = normalizeSeatPackage(q && q.seatPackage);
  if (pkg) return Math.max(...Object.keys(pkg).map(Number));
  return posInt(q && q.seatsForTop);
}

/**
 * The server's early late-entry close for this event, or null (an older
 * server, a league night, or a field missing): { closeAt, notBefore, until,
 * early, allWin }. `early` is false when notBefore is not before lateRegUntil
 * (then only the 2:00 PM clock closes it); `allWin` = everyone left at the
 * close finishes in a seat place (closeAt is not above the last seat place, or
 * that place is not known). Reads a normalized item or the server's raw one.
 */
export function qualifierLateCloseRule(q) {
  if (!q || typeof q !== 'object') return null;
  const closeAt = posInt(q.lateRegCloseAtPlayersLeft);
  const notBefore = ms(q.lateRegCloseNotBefore);
  if (!closeAt || notBefore == null) return null;
  const until = ms(q.lateRegUntil);
  const top = lastSeatPlaceOf(q);
  return { closeAt, notBefore, until, early: until == null || notBefore < until, allWin: top == null || closeAt <= top };
}

/**
 * The words after "late entry" / "Late registration" while late entry is open
 * under the early close (null = no early close: the caller keeps its 2:00 PM
 * words):
 *   before 1:00 PM   " open until at least 1:00 PM MT"
 *   from 1:00 PM     " until 2:00 PM MT or 10 players left"
 *                    (" until 2:00 PM MT" while the server still has it open
 *                    with 10 or fewer left: a field that never had more)
 * Review note (C2) - right at 1:00 PM a list read just BEFORE 1:00 PM can show
 * " until 2:00 PM MT" for a field the server is about to close, until the next
 * list (10 s poll; poker-server's list read applies a due close) or the close's
 * own qualifierTournamentUpdate (lateRegOpen false) arrives. Kept on purpose:
 * " ... or 10 players left" would read wrong for the whole hour on a field that
 * never had more than 10, and the server refuses a late entry once closed.
 */
export function qualifierLateWindowTail(q, now = Date.now()) {
  // 2026-12-06 — held open by the director's switch: the early close does not
  // fire, so never "... or 10 players left" (qualifierLateReopenedText says it).
  if (q && q.lateRegOverride === 'open') return null;
  const rule = qualifierLateCloseRule(q);
  if (!rule || !rule.early) return null;
  const until = rule.until != null ? formatDenverTime(rule.until) : '';
  if (now < rule.notBefore) return ` open until at least ${formatDenverTime(rule.notBefore)}`;
  if (!until) return ` open until ${rule.closeAt} players are left`;
  const left = q.status === 'running' ? nonNegInt(q.playersLeft) : null;
  if (left != null && left >= 1 && left <= rule.closeAt) return ` until ${until}`;
  return ` until ${until} or ${rule.closeAt} players left`;
}

/**
 * The detail window's late-entry sentence under the early close (null = none:
 * the caller keeps "Late registration closes 2:00 PM MT."):
 * "Late entry and re-entry stay open until at least 1:00 PM MT. From then,
 * they close as soon as the field is down to the seat-winning places (10
 * players). They close at 2:00 PM MT at the latest. If the field never has
 * more than 10 players, they stay open until then."
 * Review fix (C1) - the last sentence is the rules page's exception: poker-server
 * closes early only for a field that PLAYED above the count (lateEntryPeakAlive >
 * closeAtAlive), so a field that never had more stays open to the 2:00 PM clock.
 * 2026-12-06 (late-entry switch round) - it says PLACES, never "every player
 * left wins a seat" (poker-server b0aacab's truthful wording): the master's
 * 10-seat yearly cap and the seat pass-down mean a player who finishes in a
 * seat-winning place may not get a seat himself.
 */
export function qualifierLateCloseRuleText(q) {
  const rule = qualifierLateCloseRule(q);
  if (!rule || !rule.early) return null;
  const from = formatDenverTime(rule.notBefore);
  const until = rule.until != null ? formatDenverTime(rule.until) : '';
  let text = `Late entry and re-entry stay open until at least ${from}. From then, they close as soon as the field is down to `;
  text += rule.allWin ? `the seat-winning places (${rule.closeAt} players).` : `${rule.closeAt} players.`;
  if (until) text += ` They close at ${until} at the latest. If the field never has more than ${rule.closeAt} players, they stay open until then.`;
  return text;
}

/**
 * The card's players line: { left, count, text } - count in bold, then text.
 * While the event runs (cards dealt, not the held early tables) and the server
 * sends its live count: "11" + " left of 12 players" (left true); otherwise
 * "12" (or "12/100" with a cap) + " registered", as before.
 */
export function qualifierPlayersLine(q, now = Date.now()) {
  const players = Math.max(0, Math.floor(Number(q && q.players) || 0));
  const left = q && q.status === 'running' && !qualifierTablesHeld(q, now) ? nonNegInt(q.playersLeft) : null;
  if (left != null && left >= 1) {
    return { left: true, count: String(left), text: players >= left ? ` left of ${players} player${players === 1 ? '' : 's'}` : ' left' };
  }
  return { left: false, count: `${players}${q && q.maxPlayers ? `/${q.maxPlayers}` : ''}`, text: ' registered' };
}

// ── The director's late-entry switch (2026-12-06) ───────────────────────────
// Owner 2026-12-06: "Also need a switch to open registration without restarting
// the server". A site admin sets a running qualifier's late entry to Open /
// Closed / Automatic (admin site -> master API -> poker-server). A newer
// poker-server then sends, on the list item and on the switch's
// qualifierTournamentUpdate: lateRegOverride ('open' | 'closed' | null),
// lateRegOpen (it can go false -> true now), lateRegClosedReason 'director' for
// a director close, and the EFFECTIVE lateRegUntil (moved by an extension past
// 2:00 PM). 2026-12-08: + lateRegExtended (true = he opened a late entry that
// had not closed: "extended"; false = reopened after a close; review fix S2: +
// lateRegShortened, held open to an end before the normal close). Every room of
// the event also gets a serverAnnouncement (kind
// 'late_reg_reopened' / 'late_reg_closed'), shown like any announcement. An
// older server sends none of these: every line reads as before.

/** The director's close (reason 'director'): the card's note and the detail window. */
export const QUALIFIER_LATE_REG_DIRECTOR_CLOSED_TEXT = 'Late entry and re-entry were closed by the tournament director.';

/**
 * The card line while the director's switch holds late entry open (override
 * 'open', the server says open, the card is in late entry): "Late entry
 * reopened - open until 3:00 PM MT" (the EFFECTIVE end, on the Denver clock);
 * "Late entry reopened" when the server sent no end; null otherwise.
 * 2026-12-08 (owner's pick) - "Late entry extended - open until 3:00 PM MT"
 * when a newer server says the director opened a late entry the players last
 * saw OPEN (`lateRegExtended` true); "reopened" stays only after a real close
 * (false) and for an older server that never says (null). Same " - " style.
 * Review fix S2 (2026-12-08) - "Late entry open until 1:20 PM MT" when the
 * server says the director held open a late entry that had not closed but
 * moved its end EARLIER than the normal close (`lateRegShortened` true): a
 * shorter window is neither "extended" nor "reopened". It wins over both.
 */
export function qualifierLateReopenedText(q, now = Date.now()) {
  if (!q || q.lateRegOverride !== 'open' || q.lateRegOpen !== true) return null;
  if (qualifierSignupState(q, now) !== 'late') return null;
  const until = q.lateRegUntil != null ? formatDenverTime(q.lateRegUntil) : '';
  // Every sentence written out whole: each is a canonical-features token (the
  // deploy greps the built bundle for the literal text).
  if (q.lateRegShortened === true) return until ? `Late entry open until ${until}` : 'Late entry open';
  if (q.lateRegExtended === true) return until ? `Late entry extended - open until ${until}` : 'Late entry extended';
  return until ? `Late entry reopened - open until ${until}` : 'Late entry reopened';
}

/**
 * Late entry went from closed to open between two views of the same event
 * (the previous item said `lateRegOpen: false`, the next one says true): the
 * lobby drops a "late entry is closed" refusal it still shows for it.
 * `next` may be a full item or a qualifierUpdateExtras patch.
 */
export function qualifierLateRegReopened(prev, next) {
  return !!prev && !!next && prev.lateRegOpen === false && next.lateRegOpen === true;
}

/**
 * The qualifierRegistrationResult refusal codes that mean "this event is closed
 * to an entry right now", so the lobby remembers the refusal and drops it once
 * THAT event reopens (qualifierLateRegReopened): 'registration_closed' (the
 * early close at the seat-winning places, the director's close, ...) and
 * 'signup_closed' ("Signup window has closed": poker-server's answer to a tap
 * after the late window's EFFECTIVE end, 2:00 PM MT or the director's
 * extension). Review fix C-D2 / X-XR-1 (2026-12-06): only 'registration_closed'
 * was remembered, so a tap refused just after 2:00 PM left "Signup window has
 * closed" on screen through a director's reopen past 2:00 PM, the case the
 * extension exists for.
 */
export const QUALIFIER_CLOSED_REFUSAL_CODES = Object.freeze(['registration_closed', 'signup_closed']);

/** A refusal to remember as { id, text } (see QUALIFIER_CLOSED_REFUSAL_CODES), or null. Never throws. */
export function qualifierClosedRefusal(data, text) {
  if (!data || typeof data !== 'object' || data.qualifierId == null) return null;
  if (!QUALIFIER_CLOSED_REFUSAL_CODES.includes(data.code)) return null;
  return { id: String(data.qualifierId), text };
}

/**
 * The home card's status line: { state, text }.
 *   scheduled  "Sign-up opens 8:00 AM MT"
 *   open       "Sign-up open · starts 11:00 AM MT"
 *   late       "Running · late entry until 2:00 PM MT"
 *              (2026-12-06, a newer server: "Running · late entry open until
 *              at least 1:00 PM MT", then "Running · late entry until 2:00 PM
 *              MT or 10 players left")
 *              (held open by the director's switch: "Late entry reopened -
 *              open until 3:00 PM MT", or "Late entry extended - open until
 *              3:00 PM MT" when it had not closed, "Late entry open until
 *              1:20 PM MT" when it had not closed and now ends before the
 *              normal close, qualifierLateReopenedText)
 *              (tables open early, cards held: "Tables open · cards at 11:00 AM MT")
 *   running    "Running · late entry closed"
 *              (closed early: "Running · late entry closed · the field is down
 *              to the seat-winning places"; an older server: "... closed at the
 *              seat bubble"; the director's close: "Running · late entry closed
 *              by the tournament director")
 *   closed     "Sign-up closed"
 *   finished   "Finished" / "Cancelled"
 */
export function qualifierHomeStatus(q, now = Date.now()) {
  const state = qualifierSignupState(q, now);
  if (!q) return { state, text: '' };
  if ((state === 'late' || state === 'running') && qualifierTablesHeld(q, now)) {
    return { state, text: qualifierTablesOpenStatusText(q) };
  }
  switch (state) {
    case 'scheduled': {
      if (q.signupOpensAt == null) return { state, text: 'Sign-up opens soon' };
      const sameDay = q.scheduledAt != null && denverDateKey(q.signupOpensAt) === denverDateKey(q.scheduledAt);
      return { state, text: `Sign-up opens ${sameDay ? formatDenverTime(q.signupOpensAt) : formatDenverWhen(q.signupOpensAt)}` };
    }
    case 'open':
      return { state, text: q.scheduledAt != null && q.scheduledAt > now ? `Sign-up open · starts ${formatDenverTime(q.scheduledAt)}` : 'Sign-up open · starting soon' };
    case 'late': {
      // 2026-12-06 — held open by the director's switch (the effective end).
      const reopened = qualifierLateReopenedText(q, now);
      if (reopened) return { state, text: reopened };
      // 2026-12-06 — a newer server's early close (not before 1:00 PM, then at N left).
      const tail = qualifierLateWindowTail(q, now);
      if (tail) return { state, text: `Running · late entry${tail}` };
      return { state, text: q.lateRegUntil != null ? `Running · late entry until ${formatDenverTime(q.lateRegUntil)}` : 'Running · late entry open' };
    }
    case 'running': {
      // 2026-12-06 — closed with the director's switch (a newer server only).
      if (q.lateRegClosedReason === 'director') return { state, text: 'Running · late entry closed by the tournament director' };
      if (q.lateRegClosedReason !== 'seat_bubble') return { state, text: 'Running · late entry closed' };
      // 2026-12-06 — closed early at the last seat place: everyone left is in a
      // seat-winning PLACE (never "wins a seat": the 10-seat cap / pass-down).
      const rule = qualifierLateCloseRule(q);
      return { state, text: rule && rule.allWin ? 'Running · late entry closed · the field is down to the seat-winning places' : 'Running · late entry closed at the seat bubble' };
    }
    case 'closed':
      return { state, text: 'Sign-up closed' };
    case 'finished':
      return { state, text: q.cancelled ? 'Cancelled' : 'Finished' };
    default:
      return { state, text: q.scheduledAt != null ? `Starts ${formatDenverWhen(q.scheduledAt)}` : 'Start time to be announced' };
  }
}

/**
 * 2026-10-24 (owner 2026-10-23: "Fix both") — the card's short reason once late
 * entry closed at the seat bubble (null otherwise).
 * 2026-12-06 (owner: "... after that when it reach 10 players") — a newer
 * server closes it at the LAST seat place (lateRegCloseAtPlayersLeft), so every
 * player left is in a seat-winning place: "Late entry and re-entry closed: 10
 * players are left, all in the seat-winning places." (the live playersLeft;
 * without it "... closed: the field is down to the seat-winning places.").
 * An older server (no close count): as before.
 * 2026-12-06 (late-entry switch round) — PLACES, never "all of them win seats" /
 * "every player left wins a seat" (poker-server b0aacab's truthful wording: the
 * master's 10-seat yearly cap and the seat pass-down mean a player in a
 * seat-winning place may not get a seat himself). And the director's close
 * (reason 'director', a newer server only): "Late entry and re-entry were
 * closed by the tournament director."
 */
export function qualifierLateRegClosedText(q) {
  if (q && q.lateRegClosedReason === 'director') return QUALIFIER_LATE_REG_DIRECTOR_CLOSED_TEXT;
  if (!q || q.lateRegClosedReason !== 'seat_bubble') return null;
  const rule = qualifierLateCloseRule(q);
  if (!rule || !rule.allWin) return 'Late entry and re-entry closed: the seat bubble was reached.';
  const left = q.status === 'running' ? nonNegInt(q.playersLeft) : null;
  if (left != null && left >= 2 && left <= rule.closeAt) return `Late entry and re-entry closed: ${left} players are left, all in the seat-winning places.`;
  return 'Late entry and re-entry closed: the field is down to the seat-winning places.';
}

/**
 * The viewer's unused credits of this qualifier's tier: the list item's
 * `creditsHeld` (a newer server), else the 'qualifications' answer for the
 * tier ({qualified, credits} | false); null = unknown (not loaded yet).
 */
export function qualifierCreditsHeld(q, qualForType) {
  if (q && Number.isInteger(q.creditsHeld) && q.creditsHeld >= 0) return q.creditsHeld;
  if (qualForType === false) return 0;
  if (qualForType && typeof qualForType === 'object') {
    const n = Number(qualForType.credits);
    if (Number.isInteger(n) && n >= 0) return n;
    return qualForType.qualified ? null : 0;
  }
  return null;
}

/**
 * He holds a credit of this tier (what the server's entry gate checks).
 * 2026-11-21 — a FREE event (the server's requiresCredit false: the Online
 * League) needs no credit: always true, whatever his credits.
 */
export function qualifierIsQualified(q, qualForType) {
  if (qualifierEntryIsFree(q)) return true;
  if (q && Number.isInteger(q.creditsHeld) && q.creditsHeld >= 0) return q.creditsHeld > 0;
  return !!(qualForType && qualForType.qualified);
}

/**
 * How many more times he can re-enter (each re-entry uses one credit): the
 * server's `reEntriesLeft`, never more than the credits he holds; null =
 * unknown (then the 'qualifications' answer decides, as before).
 */
export function qualifierReentriesAvailable(q, credits) {
  const left = q && Number.isInteger(q.reEntriesLeft) && q.reEntriesLeft >= 0 ? q.reEntriesLeft : null;
  const held = Number.isInteger(credits) && credits >= 0 ? credits : null;
  if (left == null) return held;
  if (held == null) return left;
  return Math.min(left, held);
}

/**
 * The server's re-entry CAP, not his credits, is what stops him: the per-event
 * cap (`maxReEntries`) is used up (`reEntries`), or the server's
 * `reEntriesLeft` is 0 while he still holds a credit of the tier (the live
 * server's reEntriesLeft is a cap of 3 minus re-entries made; a newer one's is
 * min(cap left, credits held)). Review fix-up 2026-10-22: the home line said
 * "no credits left" to a player holding credits.
 */
export function qualifierReentryCapReached(q, credits) {
  if (!q) return false;
  if (Number.isInteger(q.maxReEntries) && Number.isInteger(q.reEntries) && q.reEntries >= q.maxReEntries) return true;
  return q.reEntriesLeft === 0 && Number.isInteger(credits) && credits > 0;
}

/**
 * The home card's "you" line (null when there is nothing to add to the
 * action area): credits held, registered, out + re-entries available.
 */
export function qualifierHomeYouText(q, { state, registered, credits, reentries, qualified } = {}) {
  if (!q || state === 'finished') return null;
  // 2026-11-21 (owner: the Online League) — a free event: no credit words at all.
  if (qualifierEntryIsFree(q)) {
    if (registered && q.eliminated === true) {
      if (state !== 'late') return "You're out · late entry is closed";
      const n = Number.isInteger(reentries) && reentries >= 0 ? reentries : leagueReentriesLeft(q);
      if (n === null) return "You're out · you can re-enter";
      if (n > 0) return `You're out · ${n} re-entr${n === 1 ? 'y' : 'ies'} left`;
      return q.maxReEntries === 0 ? "You're out · no re-entry" : "You're out · re-entry used";
    }
    return registered ? "You're entered" : null;
  }
  // 2026-11-21 - no "monthly credits" line while the monthly qualifiers are hidden.
  const unit = MONTHLY_QUALIFIERS_SHOWN && q.type === 'monthly' ? 'monthly' : (q.type === 'weekly' ? 'weekly' : 'qualifier');
  const creditsText = (n) => `${n} ${unit} credit${n === 1 ? '' : 's'}`;
  if (registered && q.eliminated === true) {
    if (state === 'late') {
      const n = Number.isInteger(reentries) ? reentries : null;
      if (n !== null && n > 0) return `You're out · re-enter with a credit (${n} left)`;
      if (n === null && qualified) return "You're out · re-enter with a credit";
      if (qualifierReentryCapReached(q, credits)) return "You're out · re-entry limit reached";
      return "You're out · no credits left to re-enter";
    }
    return "You're out · late entry is closed";
  }
  const held = Number.isInteger(credits) && credits >= 0 ? credits : null;
  if (registered) return held !== null ? `You're entered · ${creditsText(held)} left` : "You're entered";
  if (held !== null && held > 0) return `You hold ${creditsText(held)} · each entry uses 1`;
  return null;
}

// ── When to read his credits ('getQualifications') again ────────────────────
// Review fix-up 2026-10-22. A credit comes BACK after poker-server answers:
// a withdraw is answered before its refund lands, a cancellation /
// server-restart notice is sent before the release, a no-show release happens
// while he is offline. Read too early, the answer is the post-entry count (0
// for a one-credit player) and Register / Late Register stay hidden. So the
// lobby asks again QUALIFICATIONS_RECHECK_MS after such an event, on a
// signed-in socket. And a lobby mount reuses an answer under
// QUALIFICATIONS_REUSE_MS old (the home tab mounts on every visit; each ask can
// make poker-server download the whole credit list), unless a re-read is due.

/** How long after a withdraw / cancellation / release the credits are read again. */
export const QUALIFICATIONS_RECHECK_MS = 2500;
/** A mount reuses a 'qualifications' answer younger than this (same account). */
export const QUALIFICATIONS_REUSE_MS = 60 * 1000;

/**
 * The qualifiers he WAS registered for (server `registered: true`) that the
 * new list says he no longer is (`registered: false` — withdrawn on another
 * device, released at the start, restarted): a credit may be on its way back.
 * `prevIds` = the ids registered in the previous list (a Set). An event no
 * longer listed, or one whose flag is unknown (null), is not a drop.
 * Returns { registeredIds, dropped }.
 */
export function qualifierRegistrationsDropped(prevIds, list) {
  const registeredIds = new Set();
  const nowFalse = new Set();
  for (const q of Array.isArray(list) ? list : []) {
    if (!q || !q.qualifierId) continue;
    if (q.registered === true) registeredIds.add(q.qualifierId);
    else if (q.registered === false) nowFalse.add(q.qualifierId);
  }
  let dropped = false;
  for (const id of prevIds instanceof Set ? prevIds : []) {
    if (nowFalse.has(id)) { dropped = true; break; }
  }
  return { registeredIds, dropped };
}

/**
 * What a lobby mount does about his credits:
 *   'wait'  — a re-read is already scheduled (its answer reaches this mount);
 *   'reuse' — the cached answer is this account's and under reuseMs old;
 *   'ask'   — ask now.
 * cache = { owner, data, at } | null.
 */
export function qualificationsMountPlan({ cache, owner, now = Date.now(), recheckPending = false, reuseMs = QUALIFICATIONS_REUSE_MS } = {}) {
  if (recheckPending) return 'wait';
  if (cache && owner != null && cache.owner === owner && cache.data && typeof cache.data === 'object'
      && Number.isFinite(cache.at) && now >= cache.at && now - cache.at < reuseMs) return 'reuse';
  return 'ask';
}

/**
 * Is this `tournamentFinished` frame a QUALIFIER's (seats, not chips)? The
 * rule tournamentCompleteMessage always used: a qualifier flag / id, a
 * top-level or own-row `wonSeat`, or any row carrying `wonSeat`. (Sit & Go
 * fix-all F7: utils/tournamentFinish adds an own line only when this is false.)
 */
export function qualifierFinishFrame(data, myUserId) {
  const rows = Array.isArray(data?.results) ? data.results.filter((r) => r && typeof r === 'object') : [];
  const mine = myUserId != null ? rows.find((r) => r.userId != null && String(r.userId) === String(myUserId)) : null;
  const wonSeat = typeof data?.wonSeat === 'boolean' ? data.wonSeat
    : (typeof mine?.wonSeat === 'boolean' ? mine.wonSeat : null);
  // 2026-11-21 — an Online League night (kind 'league') is a qualifier-registry
  // event too: no chip own-line, no chip bankroll result.
  return data?.isQualifier === true || data?.qualifierId != null || wonSeat !== null
    || data?.kind === 'league' || rows.some((r) => typeof r.wonSeat === 'boolean');
}

/**
 * The Game Over line for a finished tournament (App's table overlay). A
 * qualifier pays SEATS, not chips: the player's own place and whether it won
 * a seat (C3 per-socket `place` / `wonSeat`, or his results row by account
 * id); never "<winner> wins 0 chips". A chip tournament keeps the winner line.
 */
export function tournamentCompleteMessage(data, myUserId) {
  // 2026-11-21 (owner: the Online League) — a league night pays points (and the
  // top 5 a weekly credit, the winner a 1-month seat subscription), never
  // championship seats or chips.
  if (data && typeof data === 'object' && data.kind === 'league') return onlineLeagueCompleteMessage(data, myUserId);
  const rows = Array.isArray(data?.results) ? data.results.filter((r) => r && typeof r === 'object') : [];
  const mine = myUserId != null ? rows.find((r) => r.userId != null && String(r.userId) === String(myUserId)) : null;
  const place = posInt(data?.place) || posInt(mine?.place) || posInt(mine?.position);
  const wonSeat = typeof data?.wonSeat === 'boolean' ? data.wonSeat
    : (typeof mine?.wonSeat === 'boolean' ? mine.wonSeat : null);
  const seats = posInt(data?.myResult?.seats) || posInt(data?.seats) || posInt(mine?.seats);
  const isQualifier = qualifierFinishFrame(data, myUserId);
  if (isQualifier) {
    const line = qualifierResultText({ place, wonSeat, seats });
    return line ? `Qualifier complete! ${line}` : 'Qualifier complete!';
  }
  const winner = rows.find((r) => Number(r.position) === 1);
  const payout = Number(winner?.payout) || 0;
  const who = winner?.playerName ? String(winner.playerName) : 'The winner';
  return payout > 0 ? `Tournament Complete! ${who} wins ${payout.toLocaleString()} chips!` : `Tournament Complete! ${who} wins the tournament!`;
}
