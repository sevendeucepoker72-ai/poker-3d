// 2026-11-26 (ON-10, contract online C10) — the player-notes store
// (`app_poker_player_notes`, this tab's sessionStorage; the blob also travels
// in saveProgress stats.clientData via persistenceService). Keys: `pid:<publicId>`
// for a seat with the game server's public id, else the name (utils/playerKeys.js).
import { syncToServer } from './persistenceService';
import { moveNameNoteToPublicId } from '../utils/playerKeys';

export const PLAYER_NOTES_KEY = 'app_poker_player_notes';

/** The notes map (`{ [key]: { note, color } }`), {} when none / unreadable. */
export function readPlayerNotes() {
  try {
    const parsed = JSON.parse(sessionStorage.getItem(PLAYER_NOTES_KEY) || '{}');
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

/** Store the notes map and schedule the (debounced) server sync. */
export function writePlayerNotes(notes) {
  try { sessionStorage.setItem(PLAYER_NOTES_KEY, JSON.stringify(notes)); } catch { /* storage full / blocked */ }
  syncToServer();
}

/**
 * One-time move of a name-keyed note to this seat's `pid:` key the first time
 * the seat is seen (never over an existing `pid:` note). True when moved.
 */
export function migratePlayerNote(playerName, publicId) {
  const notes = readPlayerNotes();
  if (!moveNameNoteToPublicId(notes, playerName, publicId)) return false;
  writePlayerNotes(notes);
  return true;
}
