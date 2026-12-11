import { create } from 'zustand';

/**
 * The chat refusal the shared <ChatRefusalNotice/> is showing, if any
 * (2026-12-11, discipline step 5: scopes, chat only).
 *
 * Written only by services/chatRefusal.js:reportChatRefusal, i.e. only when
 * poker-server has just refused a chat message this player tried to send
 * (club chat, table chat, a coach whisper) with code 'chat_restricted'. An
 * older server never sends that code, so nothing here is ever shown by it.
 * Memory only: never persisted.
 *
 * refusal: null | { message, detailsUrl, event, at }
 *   message     the server's sentence (trimmed, at most 300 characters)
 *   detailsUrl  'https://americanpub.poker/standing' or null (whitelisted)
 *   event       the refused socket event ('sendClubMessage', 'chatMessage',
 *               'coachWhisper') or null
 *   at          Date.now() when reported (also the notice's React key)
 */
export const useChatRefusalStore = create((set) => ({
  refusal: null,
  show: (refusal) => set({ refusal }),
  clear: () => set({ refusal: null }),
}));
