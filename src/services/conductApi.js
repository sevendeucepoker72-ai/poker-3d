/**
 * conductApi - accept the American Pub Poker Code of Conduct from .online
 * (2026-12-11, discipline step 5, P5-SPEC.md item 11 and Deviation 1).
 *
 *   POST ${API_BASE}/conduct/accept {version, channel:'online'}
 *     requireAuth on the master API: the identity is the verified bearer's
 *     subject, never a body field. -> {success, data:{accepted, version, acceptedAt}};
 *     409 version_not_current {currentVersion} when a newer Code was published
 *     (accepted ONCE more with that version, as the player app does).
 *   GET  ${API_BASE}/conduct/current (public) -> {data:{version, ...}}: only
 *     when no version is known yet.
 *
 * The bearer is THIS tab's own (tokenStorage.getHttpBearer, AGENT.md rule 11:
 * a ticket tab never sends another account's token), sent like the /me
 * self-heal (utils/meRefresh.meRequestInit: no cookies). No bearer = nothing
 * is sent (the sheet then says "Accept it at americanpub.poker/conduct.").
 * Components never call fetch themselves: they call acceptConduct().
 */
import { API_BASE } from '../config';
import { getHttpBearer } from './tokenStorage';
import { fetchWithTimeout } from '../utils/fetchWithTimeout';
import {
  conductAcceptRequestInit,
  conductRetryVersion,
  conductVersionOf,
  publishedConductVersionOf,
} from '../utils/meRefresh';

const TIMEOUT_MS = 8000;

/** True when this tab holds its own bearer (the sheet offers "I agree" only then). */
export function canAcceptConductHere() {
  try {
    return !!getHttpBearer();
  } catch {
    return false;
  }
}

function acceptError(status, code) {
  const e = new Error('conduct_accept_failed');
  e.status = status;
  e.code = code || null;
  return e;
}

async function readJson(res) {
  try {
    return await res.json();
  } catch {
    return null;
  }
}

async function publishedVersion() {
  const res = await fetchWithTimeout(`${API_BASE}/conduct/current`, { method: 'GET', credentials: 'omit' }, TIMEOUT_MS);
  const body = await readJson(res);
  const v = res.ok ? publishedConductVersionOf(body) : null;
  if (v === null) throw acceptError(res.status || 0, body && body.code);
  return v;
}

/**
 * Accept the Code for this tab's account. `version` = the one the master
 * named (/me standing.conductVersion, or the refusal frame's conductVersion);
 * without one the published version is read first. Resolves
 * {version, acceptedAt}; throws an Error with `status` / `code` otherwise.
 */
export async function acceptConduct(version) {
  const bearer = getHttpBearer();
  if (!bearer) throw acceptError(401, 'no_bearer');
  let v = conductVersionOf(version);
  if (v === null) v = await publishedVersion();

  const post = (ver) => fetchWithTimeout(`${API_BASE}/conduct/accept`, conductAcceptRequestInit(bearer, ver), TIMEOUT_MS);
  let res = await post(v);
  let body = await readJson(res);
  const retry = conductRetryVersion(res.status, body, v);
  if (retry !== null) {
    v = retry;
    res = await post(v);
    body = await readJson(res);
  }
  if (!res.ok) throw acceptError(res.status, body && body.code);
  const d = body && body.data && typeof body.data === 'object' ? body.data : (body || {});
  return { version: conductVersionOf(d.version) || v, acceptedAt: typeof d.acceptedAt === 'string' ? d.acceptedAt : null };
}
