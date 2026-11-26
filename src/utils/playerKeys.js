// 2026-11-26 (players / profiles build, ON-10; contract online C10). PURE - its
// only import is the import-free profileTarget.js, so the tests load it in Node.
//
// At a table, his notes / colour tags on a player and the HUD stats he
// collects were keyed by the DISPLAY NAME, so two players with the same name
// (e.g. both "Player") shared them. They are now keyed by the player's opaque
// public id (`pid:<publicId>`, the game server's `seats[].publicId` - live since
// 2026-10-11 - and, on a newer server, `handHistory.players[].publicId`); a
// seat without one (bots, an account-less seat, older records) keeps the name.
import { isPublicId } from './profileTarget.js';

export const PID_PREFIX = 'pid:';

/** The key for a seat / record row: `pid:<publicId>` when it has one, else the name, else null. */
export function playerKeyOf({ publicId, name } = {}) {
  if (isPublicId(publicId)) return `${PID_PREFIX}${publicId}`;
  const n = typeof name === 'string' ? name : (typeof name === 'number' && Number.isFinite(name) ? String(name) : '');
  return n ? n : null;
}

/**
 * The key of one hand-history row: its own `publicId` (newer server), else
 * the live seat at the same index of THAT table when it still holds the same
 * name (the seat may have changed hands since the hand ended), else the name.
 */
export function recordRowKey(row, liveSeats) {
  if (!row || typeof row !== 'object') return null;
  const name = row.name || row.playerName || '';
  if (isPublicId(row.publicId)) return `${PID_PREFIX}${row.publicId}`;
  const seats = Array.isArray(liveSeats) ? liveSeats : [];
  const live = Number.isInteger(row.seatIndex) ? seats.find((s) => s && s.seatIndex === row.seatIndex) || seats[row.seatIndex] : null;
  if (live && isPublicId(live.publicId) && name && (live.playerName || live.name) === name) {
    return `${PID_PREFIX}${live.publicId}`;
  }
  return playerKeyOf({ name });
}

/**
 * One-time move of a NAME-keyed note to the seat's `pid:` key the first time
 * that seat is seen (the notes map is changed in place). Never overwrites an
 * existing `pid:` entry. True when something moved.
 */
export function moveNameNoteToPublicId(notes, name, publicId) {
  if (!notes || typeof notes !== 'object' || !isPublicId(publicId) || !name) return false;
  const key = `${PID_PREFIX}${publicId}`;
  if (Object.prototype.hasOwnProperty.call(notes, key)) return false;
  if (!Object.prototype.hasOwnProperty.call(notes, name)) return false;
  notes[key] = notes[name];
  delete notes[name];
  return true;
}
