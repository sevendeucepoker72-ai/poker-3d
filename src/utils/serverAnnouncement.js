/**
 * poker-server's `serverAnnouncement` frame -> the toast the player sees
 * (App.jsx's listener; pure, so the tests load it in Node).
 *
 * Batch 5 (2026-07-01): admin broadcast / maintenance announcements. Every
 * frame that carries a message is shown, WHATEVER its `kind`: the qualifier
 * late-entry notices ride on this event too - kind 'late_reg_closed'
 * (2026-10-24 seat-bubble close; 2026-12-06 also the tournament director's
 * close) and, from 2026-12-06 (owner: "Also need a switch to open registration
 * without restarting the server"), kind 'late_reg_reopened' ("Late entry and
 * re-entry are open again until 3:00 PM MT."). A kind this client does not know
 * is never dropped: the server's sentence is shown as sent (cut to 280 chars).
 *
 * Returns { type, title, message } for addNotification, or null (no message).
 */
export const SERVER_ANNOUNCEMENT_MAX_CHARS = 280;

export function serverAnnouncementNotification(data) {
  if (!data || typeof data !== 'object' || !data.message) return null;
  return { type: 'system', title: 'Announcement', message: String(data.message).slice(0, SERVER_ANNOUNCEMENT_MAX_CHARS) };
}
