/**
 * 2026-11-26 (owner orders 2026-11-25, FIX 1 + FIX 2, every tournament) -
 * what a tournament player is told about the sit-out limit and about a short
 * table that waits for players. Pure (no imports, no React, no store):
 * App.jsx, GameHUD, store/tournamentSeatStore and the rules / list modules
 * import it; tests/broadcast/tournamentSitOutLimit.test.mjs loads it in Node
 * (AGENT.md rule 22).
 *
 * FIX 2 (poker-server): nobody sits out more than a set number of hands in a
 * row at a tournament: 20 on an Online League night (owner 2026-12-31), 30 in
 * every other tournament. THE NUMBER IS THE SERVER'S (handsLimit below): every
 * sentence here takes it from what the server sent; SIT_OUT_LIMIT_HANDS (30)
 * only stands in for a server that does not say one. One timeout still sits
 * him out. After 3 hands in a row sitting out he is warned; at the limit he is
 * REMOVED at that hand's end, placed exactly like a bust (next finishing
 * place, no bounty, prize / points / seat per that place). A voluntary action,
 * I'm back and sitting back in end the run; a walk (everybody folds to him)
 * leaves it as it is, a reconnect alone does not end it. On a league night two
 * more things end it: his own tap on "Go to my table", and once the first sign
 * of him since the start (the hands before he came are not his).
 *
 * The Online League (owner 2026-12-31: "they have to be gone from start time
 * all the way to 1 hour past start - never playing 1 hand or they have to be
 * gone for 20 straight hands"): a player is removed for being away in two
 * cases only.
 *   A. Never there once from the start until late entry closes (7:00 PM MT),
 *      never played a hand: removed at the first hand end after it, whatever
 *      his count (noShow: true on that removal).
 *   B. At the limit, 20 hands in a row.
 * The older order stays (owner 2026-11-25 ~11:15 PM MT: "A player who is
 * seated before 6 and then leaves before never played a hand so they should
 * get the 1st hour to play a hand"): somebody who has not played a hand yet is
 * never removed before 7:00 PM, not even past the limit; from then on case B
 * holds for him too. "There" = any sign of him after the start: he signed up
 * late or re-entered, signed in (any device, seat or no seat), acted in a hand,
 * tapped I'm back, Sit out, Back to Lobby, "Go to my table" or Show, sat back in,
 * wrote in the table chat or sent an emoji (a night dealt late: he signed up or
 * was online after 6:00 PM). A tab left open since before the start is not one.
 * The server decides all of it (protectedUntil, noShowDue, noShow); nothing here
 * works it out.
 *
 * FIX 1 (poker-server): while 2 or more tables are in play, a table with fewer
 * than 4 players does not deal until balancing brings it to 4 or more.
 *
 * The server -> client contract (CONTRACTS.md C5; every field OPTIONAL and
 * additive - an older server sends none, and then every builder here returns
 * '' / null / today's text, so the client says exactly what it says today).
 * Two of its numbers mean the same wherever they are sent:
 *   handsLimit: that tournament's own limit, 20 on a league night, 30 else;
 *   protectedUntil: 7:00 PM MT (ms) ONLY while that time is what decides about
 *     him: he was never there since the start; or he was there, has not played
 *     a hand yet and his hands left run out before it (the server's estimate).
 *     Else null, and handsLeft is the truth to tell.
 * What is sent:
 *   socket 'tournamentSitOutWarning' {tournamentId, tableId, handsSatOut,
 *     handsLimit, handsLeft, protectedUntil: number|null, message} - once
 *     per sit-out streak, when the count reaches 3, to every live socket
 *     signed in as that entrant (`message` is the server's own copy; the
 *     client says its own words below);
 *   gameState.mySitOutLimit {handsSatOut, handsLimit, handsLeft,
 *     protectedUntil} for the viewer's own live seat while handsSatOut >= 1,
 *     else null (always present on a tournament table once the server has
 *     FIX 2: its presence is how the client knows the limit is enforced);
 *   eliminatedToSpectator / playerEliminated (direct, atSignIn and the room's)
 *     reason 'sat_out_limit' + handsSatOut (never the cash 'sit_out_limit',
 *     whose text says the chips went back to the balance - false here), and
 *     noShow: true for case A only (an Online League entrant who was never
 *     there from the start until late entry closed);
 *   tournamentFinishedForEntrant atSignIn (the tournament finished while he
 *     was away) carries the same reason / handsSatOut / noShow when he was
 *     removed (review fix 2026-11-26: finishedForEntrantRemovalLine);
 *   'sitOutToggled' {sittingOut: true, reason: 'timeout', tableId,
 *     protectedUntil: number|null, noShowDue: boolean, handsLimit} - the
 *     timeout toast (timeoutSitOutText). noShowDue: still away at this hand's
 *     end he goes: case A after 7:00 PM, and (2026-12-31, every tournament)
 *     his last hand before the limit. handsLimit is new 2026-12-31: without it the
 *     number is that table's mySitOutLimit.handsLimit, else 30. Neither
 *     protectedUntil nor noShowDue (a server from before 2026-11-26's review
 *     fix): that table's mySitOutLimit.protectedUntil, else today's text;
 *   gameState.tableHold 'short_table' | null (FIX 1);
 *   the qualifier list item's sitOutLimitHands (20 on a league night, 30 else)
 *     / minTablePlayers (4): the rules show their lines only while these are
 *     sent (rule 20).
 * Plain ASCII.
 */

/** The socket event of the 3-hand warning. */
export const TOURNAMENT_SIT_OUT_WARNING_EVENT = 'tournamentSitOutWarning';

/** The elimination reason of a removal for sitting out (never the cash 'sit_out_limit'). */
export const SAT_OUT_LIMIT_REASON = 'sat_out_limit';

/**
 * Stands in for the limit ONLY where the server sent none (an older server: 30
 * in every tournament). Never the limit of a tournament by itself: that is the
 * server's handsLimit (owner 2026-12-31: 20 on an Online League night).
 */
export const SIT_OUT_LIMIT_HANDS = 30;

/** The warning toast's title. */
export const SIT_OUT_WARNING_TITLE = 'Sitting out';

/** gameState.tableHold of a table held by FIX 1. */
export const SHORT_TABLE_HOLD = 'short_table';

/** The waiting line of a held short table (replaces "Waiting for players..."). */
export const SHORT_TABLE_WAITING_TEXT = 'Waiting for players to be moved to this table.';

/** The timeout toast as it reads today (98397e0; its first sentence is a lock token). */
export const TIMEOUT_SIT_OUT_TEXT = "Your time ran out, so you're sitting out. Tap I'm back to play again.";

/**
 * ... and with the limit, where the server enforces it: {hands} is the server's
 * number in words ("20 hands"). Whole literal (canonical-features greps it).
 */
export const TIMEOUT_SIT_OUT_LIMIT_TEXT = "Your time ran out, so you're sitting out. Tap I'm back to play again. You can't sit out more than {hands} in a row.";

/**
 * Review fix (2026-11-26) - the timeout toast of an Online League entrant while
 * 7:00 PM MT is what decides about him (protectedUntil in the future; who that
 * is: the contract above): removal when late entry closes, never a number of
 * hands. Whole literal (canonical-features greps it).
 */
export const TIMEOUT_SIT_OUT_PROTECTED_TEXT = "Your time ran out, so you're sitting out. Tap I'm back to play again. If you are still away when late entry closes, you will be removed.";

/**
 * ... and when he goes at this hand's end (the server's noShowDue): after 7:00
 * PM MT one who was never there since the start, whatever his count; in every
 * tournament one whose run reaches the limit with this hand. Whole literal.
 */
export const TIMEOUT_SIT_OUT_NO_SHOW_TEXT = "Your time ran out, so you're sitting out. Tap I'm back to play again. Come back this hand or you will be removed.";

function posInt(v) {
  if (v === null || v === undefined || v === '' || typeof v === 'boolean') return null;
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : null;
}

function nonNegInt(v) {
  if (v === null || v === undefined || v === '' || typeof v === 'boolean') return null;
  const n = Number(v);
  return Number.isInteger(n) && n >= 0 ? n : null;
}

function ordinal(n) {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return `${n}${s[(v - 20) % 10] || s[v] || s[0]}`;
}

function handsWord(n) {
  return n === 1 ? '1 hand' : `${n} hands`;
}

function protectedAt(raw, now) {
  const t = raw && Number(raw.protectedUntil);
  return raw && raw.protectedUntil !== null && raw.protectedUntil !== undefined
    && Number.isFinite(t) && t > 0 && Number.isFinite(now) && t > now;
}

/** Hands left before the removal: the server's handsLeft, else limit - sat out, else null. */
function handsLeftOf(raw) {
  const left = nonNegInt(raw && raw.handsLeft);
  if (left !== null) return left;
  const sat = nonNegInt(raw && raw.handsSatOut);
  const limit = posInt(raw && raw.handsLimit);
  return sat !== null && limit !== null ? Math.max(0, limit - sat) : null;
}

/**
 * Does the server enforce the sit-out limit at this table? Yes when its
 * gameState carries the `mySitOutLimit` key at all (null included: a FIX 2
 * server always sends it on a tournament table; an older one never does).
 */
export function sitOutLimitEnforcedAt(gameState) {
  return !!gameState && typeof gameState === 'object'
    && Object.prototype.hasOwnProperty.call(gameState, 'mySitOutLimit');
}

/**
 * The timeout toast ('sitOutToggled' {sittingOut: true, reason: 'timeout'}):
 *   - `toggled.noShowDue === true` (still away at this hand's end he is
 *     removed: an Online League entrant who was never there since the start,
 *     once 7:00 PM MT is past, whatever his count; in every tournament, one
 *     on his last hand before the limit) -> TIMEOUT_SIT_OUT_NO_SHOW_TEXT;
 *   - `toggled.protectedUntil` in the future (7:00 PM MT is what decides about
 *     him: the contract above) -> TIMEOUT_SIT_OUT_PROTECTED_TEXT;
 *   - otherwise today's text, plus "You can't sit out more than N hands in a
 *     row." when the server enforces the limit (`limitEnforced`, or the
 *     payload carries one of the fields: only a FIX 2 server sends them).
 * N is the server's number for that tournament (owner 2026-12-31: 20 on an
 * Online League night, 30 else): `toggled.handsLimit`, else `sitOutLimit`'s
 * handsLimit (that table's gameState.mySitOutLimit), else SIT_OUT_LIMIT_HANDS
 * (an older server: today's words). A handsLimit that is not a positive whole
 * number counts as not sent.
 * The server sets at most one of noShowDue / protectedUntil (its tests are now
 * > until / now <= until); noShowDue is checked first because it is the
 * server's own decision, not a clock compare. `sitOutLimit`'s protectedUntil is
 * the fallback ONLY while the payload carries neither of the two (a server from
 * before them): in the future -> the protected text. `now`: the
 * server-corrected clock.
 * Review fix 2026-11-26 (the toast promised a number of hands to an entrant the
 * server removes when late entry closes).
 */
export function timeoutSitOutText(limitEnforced, toggled = null, sitOutLimit = null, now = Date.now()) {
  const t = toggled && typeof toggled === 'object' && !Array.isArray(toggled) ? toggled : null;
  const sent = !!t && (Object.prototype.hasOwnProperty.call(t, 'protectedUntil')
    || Object.prototype.hasOwnProperty.call(t, 'noShowDue'));
  if (sent) {
    if (t.noShowDue === true) return TIMEOUT_SIT_OUT_NO_SHOW_TEXT;
    if (protectedAt(t, now)) return TIMEOUT_SIT_OUT_PROTECTED_TEXT;
  } else {
    const limit = readSitOutLimit(sitOutLimit);
    if (limit && protectedAt(limit, now)) return TIMEOUT_SIT_OUT_PROTECTED_TEXT;
  }
  const told = posInt(t && t.handsLimit);
  if (!limitEnforced && !sent && told === null) return TIMEOUT_SIT_OUT_TEXT;
  const hands = told || posInt(sitOutLimit && sitOutLimit.handsLimit) || SIT_OUT_LIMIT_HANDS;
  return TIMEOUT_SIT_OUT_LIMIT_TEXT.replace('{hands}', handsWord(hands));
}

/**
 * gameState.mySitOutLimit -> { handsSatOut, handsLimit, handsLeft,
 * protectedUntil } or null (absent, null, malformed or handsSatOut < 1).
 */
export function readSitOutLimit(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const handsSatOut = nonNegInt(raw.handsSatOut);
  if (handsSatOut === null || handsSatOut < 1) return null;
  const handsLimit = posInt(raw.handsLimit) || SIT_OUT_LIMIT_HANDS;
  const sent = nonNegInt(raw.handsLeft);
  const handsLeft = sent !== null ? sent : Math.max(0, handsLimit - handsSatOut);
  const p = Number(raw.protectedUntil);
  const protectedUntil = raw.protectedUntil !== null && raw.protectedUntil !== undefined && Number.isFinite(p) && p > 0 ? p : null;
  return { handsSatOut, handsLimit, handsLeft, protectedUntil };
}

/**
 * The sentence the sit-out note / the away banner adds at a tournament seat
 * (from gameState.mySitOutLimit): "Come back within 17 hands or you will be
 * removed." (the server's handsLeft) / "Come back this hand or you will be
 * removed." / while protectedUntil is in the future, so 7:00 PM MT is what
 * decides about him (the contract above), whatever handsLeft says: "If you are
 * still away when late entry closes, you will be removed." '' when the server
 * does not say (today's note).
 */
export function sitOutLimitSentence(raw, now = Date.now()) {
  const limit = readSitOutLimit(raw);
  if (!limit) return '';
  if (protectedAt(limit, now)) return 'If you are still away when late entry closes, you will be removed.';
  if (limit.handsLeft <= 1) return 'Come back this hand or you will be removed.';
  return `Come back within ${limit.handsLeft} hands or you will be removed.`;
}

/**
 * The 3-hand warning toast (socket 'tournamentSitOutWarning'): "You have sat
 * out 3 hands in a row. Come back within 17 hands or you will be removed from
 * the tournament." (20 on an Online League night; 27 where the limit is 30.)
 * While protectedUntil is in the future (7:00 PM MT is what decides, as in
 * sitOutLimitSentence): "... If you are still away when late entry closes, you
 * will be removed from the tournament." '' for a payload that is not an
 * object.
 */
export function sitOutWarningText(data, now = Date.now()) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return '';
  const sat = posInt(data.handsSatOut);
  const lead = sat ? `You have sat out ${handsWord(sat)} in a row.` : 'You are sitting out.';
  if (protectedAt(data, now)) return `${lead} If you are still away when late entry closes, you will be removed from the tournament.`;
  const left = handsLeftOf(data);
  if (left === null) {
    const limit = posInt(data.handsLimit) || SIT_OUT_LIMIT_HANDS;
    return `${lead} You can't sit out more than ${limit} hands in a row.`;
  }
  if (left <= 1) return `${lead} Come back this hand or you will be removed from the tournament.`;
  return `${lead} Come back within ${left} hands or you will be removed from the tournament.`;
}

/**
 * An elimination payload that is a removal for sitting out: the hands he sat
 * out in a row (the payload's handsSatOut: 20 at the limit of an Online League
 * night, 30 elsewhere; not sent = 30), else null (a bust, or an older server:
 * today's text).
 */
export function satOutRemovedHands(data) {
  if (!data || typeof data !== 'object' || data.reason !== SAT_OUT_LIMIT_REASON) return null;
  return posInt(data.handsSatOut) || SIT_OUT_LIMIT_HANDS;
}

/**
 * The removal of an Online League entrant who was never there from the start
 * until late entry closed and never played a hand: reason 'sat_out_limit' +
 * `noShow: true` (owner 2026-12-31: "gone from start time all the way to 1
 * hour past start - never playing 1 hand"; somebody who was there once is only
 * ever removed at the limit). He goes at the first hand end after 7:00 PM MT
 * WHATEVER his count, so a hand count (his real 14) would not say why: the
 * lines below say "because you were away the whole first hour" instead.
 * Absent / not true = the hand-count wording.
 */
export function satOutRemovedNoShow(data) {
  return !!data && typeof data === 'object' && data.reason === SAT_OUT_LIMIT_REASON && data.noShow === true;
}

/** Why a no-show was removed (the bust banner's reason line). Whole literal. */
export const NO_SHOW_REMOVED_TEXT = 'Removed because you were away the whole first hour.';

/**
 * The bust banner's reason line: "Removed for sitting out 20 hands in a
 * row." (his own count) / a no-show's NO_SHOW_REMOVED_TEXT, else null (a bust).
 */
export function bustBannerRemovalLine(elim) {
  const hands = satOutRemovedHands(elim);
  if (!hands) return null;
  return satOutRemovedNoShow(elim) ? NO_SHOW_REMOVED_TEXT : `Removed for sitting out ${handsWord(hands)} in a row.`;
}

/**
 * His own removal, direct / sign-in notice and the lobby banner line:
 * "<name|Your tournament>: you were removed for sitting out 20 hands in a row
 * and finished in position 7." (`hands` = his own count; the caller adds the
 * prize). `fallbackName`: the word used when there is no name (the toast's
 * 'Your tournament'; the lobby passes its own seat name). `noShow`
 * (satOutRemovedNoShow): "...: you were removed because you were away the whole
 * first hour, and finished in position 7." Whole literals (canonical-features
 * greps them).
 */
export function satOutRemovedOwnLine(name, position, hands, fallbackName = 'Your tournament', noShow = false) {
  const n = (typeof name === 'string' && name.trim()) || fallbackName;
  const pos = posInt(position);
  if (noShow === true) {
    return pos
      ? `${n}: you were removed because you were away the whole first hour, and finished in position ${pos}.`
      : `${n}: you were removed because you were away the whole first hour.`;
  }
  const h = posInt(hands) || SIT_OUT_LIMIT_HANDS;
  return pos
    ? `${n}: you were removed for sitting out ${handsWord(h)} in a row and finished in position ${pos}.`
    : `${n}: you were removed for sitting out ${handsWord(h)} in a row.`;
}

/**
 * Review fix (2026-11-26) - socket 'tournamentFinishedForEntrant' for a player
 * REMOVED for sitting out while away, told at his next sign-in after the
 * tournament finished ({tournamentId, position, prize?, tournamentName,
 * atSignIn: true, reason 'sat_out_limit', handsSatOut, noShow?}): his own
 * removal line, the words the 'playerEliminated' notice uses (the caller adds
 * the prize). null for a plain finish (no reason, the cash 'sit_out_limit', an
 * older server): the caller keeps tournamentFinishedText, today's words.
 */
export function finishedForEntrantRemovalLine(data, name) {
  const hands = satOutRemovedHands(data);
  if (!hands) return null;
  return satOutRemovedOwnLine(name, data.position, hands, undefined, satOutRemovedNoShow(data));
}

/** Seated at another table when his tournament seat was removed (App's eliminatedToSpectator toast). `noShow` as above. */
export function satOutRemovedElsewhereText(position, hands, noShow = false) {
  const pos = posInt(position);
  if (noShow === true) {
    return pos
      ? `Your tournament has ended: you were removed because you were away the whole first hour, and finished in position ${pos}.`
      : 'Your tournament has ended: you were removed because you were away the whole first hour.';
  }
  const h = posInt(hands) || SIT_OUT_LIMIT_HANDS;
  return pos
    ? `Your tournament has ended: you were removed for sitting out ${handsWord(h)} in a row and finished in position ${pos}.`
    : `Your tournament has ended: you were removed for sitting out ${handsWord(h)} in a row.`;
}

/**
 * The table room's copy of a removal: "<name> removed for sitting out (7th)",
 * his own: "You were removed for sitting out (7th)".
 */
export function satOutRemovedRoomText(name, position, own = false) {
  const pos = posInt(position);
  const at = pos ? ` (${ordinal(pos)})` : '';
  if (own) return `You were removed for sitting out${at}`;
  const n = (typeof name === 'string' && name.trim()) || 'A player';
  return `${n} removed for sitting out${at}`;
}

/**
 * The lobby Return banner's line for an AWAY seat that got the warning. The
 * banner stays up while hands go by and no count follows an away seat, so it
 * says the rule (the warning's own handsLimit; before 7:00 PM MT the
 * protectedUntil line, as in sitOutLimitSentence), never a count that goes
 * stale.
 */
export function awaySeatSitOutWarningLine(data, now = Date.now()) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return '';
  if (protectedAt(data, now)) return 'If you are still away when late entry closes, you will be removed from the tournament.';
  const limit = posInt(data.handsLimit) || SIT_OUT_LIMIT_HANDS;
  return `If you are away for ${limit} hands in a row, you will be removed from the tournament.`;
}

/**
 * FIX 1 - the table is held until balancing brings it to 4 or more players
 * (gameState.tableHold 'short_table'; never on a table the server marks as
 * cash, so a merged key from a tournament table cannot hold a cash table).
 */
export function shortTableHeldOf(gameState) {
  return !!gameState && typeof gameState === 'object'
    && gameState.isTournament !== false && gameState.tableHold === SHORT_TABLE_HOLD;
}
