/**
 * chatRefusal - the .online client's half of discipline step 5 (2026-12-11,
 * scopes: "chat only").
 *
 * poker-server refuses a chat message from a player whose chat is turned off
 * (a chat-only restriction, or one added to a suspension) with
 *
 *   socket 'error' { code: 'chat_restricted', message, detailsUrl?, event }
 *
 * on club chat (sendClubMessage, every message type), table chat
 * (chatMessage) and coach whispers (coachWhisper). Play is never refused for
 * it. This module is the ONE place the client recognises that frame; the
 * shared <ChatRefusalNotice/> (mounted next to every <PlayRefusalNotice/>)
 * shows the server's sentence verbatim, with a gold "Details" link when the
 * frame carries the whitelisted standing page.
 *
 * An older server never sends 'chat_restricted': nothing here runs for it, so
 * any mix of versions shows today's screens.
 *
 * Also home of the refusal `detailsUrl` whitelist shared with
 * services/playRefusal.js (a refusal link is only ever the player's own
 * standing page on the player app; anything else in the frame is dropped).
 *
 * Node-loadable (the tests import it): only explicit-extension imports.
 */
import { useChatRefusalStore } from '../store/chatRefusalStore.js';

export const CHAT_RESTRICTED = 'chat_restricted';

/** The only link a refusal frame may carry (the player's own standing page). */
export const STANDING_DETAILS_URL = 'https://americanpub.poker/standing';

/** Fallback when a chat refusal carries no sentence (the server always sends one). */
export const CHAT_RESTRICTED_FALLBACK_TEXT = 'Your chat is turned off. You can still play.';

const MAX_TEXT = 300;

/**
 * A refusal frame's `detailsUrl`, kept ONLY when it is exactly the standing
 * page; null otherwise (missing, another host, another path, not a string).
 */
export function refusalDetailsUrl(frame) {
  const url = frame && typeof frame === 'object' ? frame.detailsUrl : null;
  return url === STANDING_DETAILS_URL ? STANDING_DETAILS_URL : null;
}

/** True for poker-server's chat refusal frame. */
export function isChatRefusal(frame) {
  return !!frame && typeof frame === 'object' && frame.code === CHAT_RESTRICTED;
}

/**
 * The sentence to show for a chat refusal: the server's own words (trimmed,
 * at most 300 characters), else the fallback. Null when the frame is not a
 * chat refusal, so callers can write `chatRefusalText(f) || <their text>`.
 */
export function chatRefusalText(frame) {
  if (!isChatRefusal(frame)) return null;
  const server = typeof frame.message === 'string' ? frame.message.trim() : '';
  return server ? server.slice(0, MAX_TEXT) : CHAT_RESTRICTED_FALLBACK_TEXT;
}

/** The notice's fields for a chat refusal frame, or null. */
export function chatRefusalFrom(frame) {
  if (!isChatRefusal(frame)) return null;
  const event = typeof frame.event === 'string' && frame.event.trim() ? frame.event.trim().slice(0, 40) : null;
  return { message: chatRefusalText(frame), detailsUrl: refusalDetailsUrl(frame), event };
}

// Every listener for one socket frame receives the SAME object (App's global
// 'error' handler plus a screen's own, e.g. ClubsPanel): handle each frame once.
const _handledFrames = new WeakSet();

/**
 * If `frame` is a chat refusal, show it in the shared <ChatRefusalNotice/>
 * (once per frame) and return true; the caller must not show it again.
 * Returns false for any other frame, which the caller handles as before.
 */
export function reportChatRefusal(frame) {
  const refusal = chatRefusalFrom(frame);
  if (!refusal) return false;
  if (_handledFrames.has(frame)) return true;
  _handledFrames.add(frame);
  try { console.warn('[chat-refusal]', refusal.event || 'chat'); } catch { /* ignore */ }
  try {
    useChatRefusalStore.getState().show({ ...refusal, at: Date.now() });
  } catch { /* the caller still knows it was a refusal */ }
  return true;
}
