/**
 * The Online League's points board for the standings at the table (2026-12-29):
 * the running season's, the same board the website and the player app open with.
 * Public data of the master API (no sign-in is sent). The points are the
 * master's, never worked out here.
 */
import { API_BASE } from '../config';
import { ownMasterAvatarRef } from '../utils/avatarService';
import { seasonBoard } from '../utils/liveStandings';
import { currentSeasonOf } from '../utils/standingsBoard';

const KEEP_MS = 60 * 1000;
const WAIT_MS = 12 * 1000;
const ROWS = 100;

let kept = null; // { key, at, value }
let asking = null; // { key, promise }

async function getJson(path) {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), WAIT_MS);
  try {
    // (no-cache: the master lets a browser hand out its own copy for up to 13 minutes; so it asks first)
    const res = await fetch(`${API_BASE}${path}`, { signal: stop.signal, cache: 'no-cache' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

async function load(leagueId, ownId) {
  // (no list of seasons: the board of the championship year still tells him his points)
  const season = currentSeasonOf(await getJson('/public/seasons').catch(() => null));
  const q = new URLSearchParams({ leagueId, limit: String(ROWS) });
  if (season) q.set('season', season.key);
  if (ownId) q.set('playerId', ownId);
  const board = seasonBoard(await getJson(`/public/leaderboard?${q}`), ownId);
  if (!board) throw new Error('no board');
  return { season, board, ownKnown: !!ownId };
}

/**
 * { season: {key, name} | null, board, ownKnown }; rejects when it cannot be had. A
 * minute old at most; `fresh` = asked now (the night is over, its points are coming).
 */
export function loadLeagueBoard(leagueId, { fresh = false } = {}) {
  const ownId = ownMasterAvatarRef();
  const key = `${leagueId}|${ownId || ''}`;
  if (!fresh && kept && kept.key === key && Math.abs(Date.now() - kept.at) < KEEP_MS) return Promise.resolve(kept.value);
  if (asking && asking.key === key) return asking.promise;
  const promise = load(leagueId, ownId)
    .then((value) => { kept = { key, at: Date.now(), value }; return value; })
    .finally(() => { if (asking && asking.promise === promise) asking = null; });
  asking = { key, promise };
  return promise;
}
