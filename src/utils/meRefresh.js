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
