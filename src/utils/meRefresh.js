// 2026-11-26 (players / profiles build, ON-14; contract online C14). PURE - no
// imports, so the tests load it in Node.
//
// .online's roles / VIP self-heal (App.jsx refreshUserRolesFromMe, Pattern B)
// never ran: it accepted only an all-digits master id (`/^\d+$/`) while master
// ids are uuids, and it called GET /users/:id/me with no sign-in, which the
// master API refuses (REQUIRE_AUTH_ENFORCE=1). It now takes the uuid subject
// of this tab's own bearer and sends that bearer; from the SELF answer it
// keeps ONLY roles / isVip / vipLevel / vipExpiration (never email, phone or
// anything else the self shape carries).

/** A master user id (uuid, any case, with or without hyphens). */
export const MASTER_ID_RE = /^[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}$/i;

/** The master id to refresh from (the bearer's subject), or null = no call. */
export function masterIdForMe(sub) {
  const s = typeof sub === 'string' ? sub.trim() : '';
  return MASTER_ID_RE.test(s) ? s : null;
}

/** The fetch options for GET /users/:id/me: this tab's own bearer, no cookies. Null without a bearer. */
export function meRequestInit(bearer) {
  if (typeof bearer !== 'string' || !bearer) return null;
  return { method: 'GET', credentials: 'omit', headers: { Authorization: `Bearer ${bearer}` } };
}

/**
 * The store patch from a /me answer body (`{data}` or the user object): only
 * `userRoles` (array of strings), `isVip` (boolean), `vipLevel` (number) and
 * `vipExpiration` (`vipExpiration ?? vipLevelExpiration`, when set).
 */
export function mePatchFrom(body) {
  const user = body && typeof body === 'object' ? (body.data && typeof body.data === 'object' ? body.data : body) : null;
  const patch = {};
  if (!user) return patch;
  if (Array.isArray(user.roles)) patch.userRoles = user.roles.filter((r) => typeof r === 'string');
  if (typeof user.isVip === 'boolean') patch.isVip = user.isVip;
  if (typeof user.vipLevel === 'number' && Number.isFinite(user.vipLevel)) patch.vipLevel = user.vipLevel;
  const vipExp = user.vipExpiration ?? user.vipLevelExpiration ?? null;
  if (vipExp !== null && vipExp !== undefined) patch.vipExpiration = vipExp;
  return patch;
}

// 2026-12-11 (discipline step 5, P5-SPEC.md item 11). The master's SELF /me
// answer has carried `standing` since discipline step 2 (LIVE): {unreadNotices:
// {count, latestTitle, latestNoticeId}, conductAcceptRequired, conductVersion,
// dealerPaused, cardWanted}. .online keeps ONLY five values from it, for the
// account card ("You have a message about your American Pub Poker account")
// and the Code of Conduct sheet (store/accountNoticeStore.js, memory only).
// Nothing else from the SELF body is read here (never email, phone, a
// suspension, a notice id or a reason).
//
// Review fix (2026-12-11, B3-RP-1): conductAcceptRequired is LIVE since step 2
// (true for every account that has not accepted the published Code), so it
// cannot open the daily .online sheet by itself. The daily sheet waits for
// `standing.onlineConductSheet === true`, which only the step-5 master sends,
// and only while its ONLINE_CONDUCT_SHEET=1 (ships unset, turned on after the
// owner approves the sheet wording) for an account that has accepted NO
// version yet (a first-time ask; re-asks after a new Code stay on the player
// app). Missing (an older master, the switch off) = no daily sheet.

const MAX_NOTICE_TITLE = 120;

/** A Code of Conduct version: a positive integer, else null. */
export function conductVersionOf(v) {
  return typeof v === 'number' && Number.isInteger(v) && v > 0 ? v : null;
}

/**
 * `{unreadCount, latestTitle, conductAcceptRequired, conductVersion,
 * onlineConductSheet}` from a /me answer body (`{data}` or the user object), or
 * null when it carries no `standing` object (an older master, a failed
 * standing read, another shape).
 *   unreadCount            standing.unreadNotices.count (a number >= 0, else 0)
 *   latestTitle            standing.unreadNotices.latestTitle (a string, trimmed,
 *                          at most 120 characters, else null)
 *   conductAcceptRequired  standing.conductAcceptRequired (a boolean, else false)
 *   conductVersion         standing.conductVersion (a positive integer, else null)
 *   onlineConductSheet     standing.onlineConductSheet (true only when it is
 *                          exactly true, else false): the master's go-ahead for
 *                          the DAILY .online Code sheet (see above)
 */
export function standingFrom(body) {
  const user = body && typeof body === 'object' ? (body.data && typeof body.data === 'object' ? body.data : body) : null;
  const standing = user && user.standing;
  if (!standing || typeof standing !== 'object' || Array.isArray(standing)) return null;
  const unread = standing.unreadNotices && typeof standing.unreadNotices === 'object' ? standing.unreadNotices : null;
  const count = unread && typeof unread.count === 'number' && Number.isFinite(unread.count) && unread.count > 0
    ? Math.floor(unread.count)
    : 0;
  const title = unread && typeof unread.latestTitle === 'string' ? unread.latestTitle.trim().slice(0, MAX_NOTICE_TITLE) : '';
  return {
    unreadCount: count,
    latestTitle: title || null,
    conductAcceptRequired: standing.conductAcceptRequired === true,
    conductVersion: conductVersionOf(standing.conductVersion),
    onlineConductSheet: standing.onlineConductSheet === true,
  };
}

/** The channel .online records an acceptance under (the live CHECK allows it). */
export const CONDUCT_ACCEPT_CHANNEL = 'online';

/**
 * The fetch options for POST /conduct/accept {version, channel:'online'}:
 * this tab's own bearer (as meRequestInit), no cookies. Null without a bearer
 * or without a valid version (the caller reads the published one first).
 */
export function conductAcceptRequestInit(bearer, version) {
  const v = conductVersionOf(version);
  if (typeof bearer !== 'string' || !bearer || v === null) return null;
  return {
    method: 'POST',
    credentials: 'omit',
    headers: { Authorization: `Bearer ${bearer}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ version: v, channel: CONDUCT_ACCEPT_CHANNEL }),
  };
}

/**
 * The version a 409 `version_not_current` answer names, when it differs from
 * the one sent (the Code changed since it was read: accept the published one,
 * once). Null for any other answer.
 */
export function conductRetryVersion(status, body, sentVersion) {
  if (status !== 409 || !body || typeof body !== 'object' || body.code !== 'version_not_current') return null;
  const cur = conductVersionOf(body.currentVersion);
  return cur !== null && cur !== sentVersion ? cur : null;
}

/** The version in a GET /conduct/current answer (`{data:{version}}`), or null. */
export function publishedConductVersionOf(body) {
  const d = body && typeof body === 'object' ? (body.data && typeof body.data === 'object' ? body.data : body) : null;
  return d ? conductVersionOf(d.version) : null;
}
