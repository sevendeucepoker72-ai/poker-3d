import { create } from 'zustand';

/**
 * The play refusal the shared <PlayRefusalNotice/> is showing, if any.
 *
 * Written only by services/playRefusal.js:reportPlayRefusal, i.e. only when
 * poker-server has just refused something the player tried to do (join a
 * table, register for a tournament or qualifier, rebuy, ...). Nothing writes
 * it on login, on a timer or on a push, so the client never announces a
 * suspension on its own (owner decision 2026-10-07).
 *
 * refusal: null | { code, message, detailsUrl, at }
 *   code       'player_suspended' | 'login_required' | 'guest_disabled'
 *   message    the server's text, verbatim
 *   detailsUrl 2026-12-11 (discipline step 5): the frame's `detailsUrl`, kept
 *              only when it is exactly 'https://americanpub.poker/standing'
 *              (services/chatRefusal.refusalDetailsUrl), else null. The
 *              notice shows a gold "Details" link for it. An older server
 *              never sends one.
 *   at         Date.now() when reported (also the notice's React key)
 */
export const usePlayRefusalStore = create((set) => ({
  refusal: null,
  show: (refusal) => set({ refusal }),
  clear: () => set({ refusal: null }),
}));
