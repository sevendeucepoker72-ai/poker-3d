import { useAccountNoticeStore, accountCardVisible } from '../../store/accountNoticeStore';
import { useLiveTableOverlayStore } from '../../store/liveTableOverlayStore';
import { useGuestCarryStore } from '../../services/guestCarryOver';

/**
 * "You have a message about your American Pub Poker account" (2026-12-11,
 * discipline step 5, P5-SPEC.md item 11). Shown while the master's SELF /me
 * says the player has unread account notices (standing.unreadNotices.count >
 * 0, kept by utils/meRefresh.standingFrom into store/accountNoticeStore.js),
 * once per app open: "Not now" and "Read it" put it away for this page load.
 * "Read it" opens the player's standing page on the player app in a new tab
 * (the notices live there). The latest notice's title is the second line.
 *
 * Rendered by App.jsx on the LOBBY only (never over a live table: it also
 * waits while the multi-table overlay is open, and while the one-time guest
 * carry-over offer sits in the same place). An older master sends no
 * `standing`: nothing shows. Blue / navy with gold buttons, never red.
 */
export const ACCOUNT_NOTICE_TEXT = 'You have a message about your American Pub Poker account';
export const ACCOUNT_STANDING_URL = 'https://americanpub.poker/standing';

export default function AccountNoticeCard() {
  const visible = useAccountNoticeStore(accountCardVisible);
  const latestTitle = useAccountNoticeStore((s) => (s.standing ? s.standing.latestTitle : null));
  const dismissCard = useAccountNoticeStore((s) => s.dismissCard);
  const liveTablesOpen = useLiveTableOverlayStore((s) => s.open);
  const guestPhase = useGuestCarryStore((s) => s.phase);
  if (!visible || liveTablesOpen > 0 || guestPhase !== 'idle') return null;

  const goldBtn = {
    padding: '10px 18px', borderRadius: 10, border: 'none', cursor: 'pointer',
    background: 'linear-gradient(135deg, #ffd24a, #e6b422)',
    color: '#0a1628', fontWeight: 700, fontSize: 14, textDecoration: 'none',
    display: 'inline-block',
  };
  const quietBtn = {
    padding: '10px 16px', borderRadius: 10, cursor: 'pointer',
    background: 'transparent', color: '#cfe0ff', fontSize: 14,
    border: '1px solid rgba(255,210,74,0.45)',
  };

  return (
    <div
      className="account-notice-card"
      role="dialog"
      aria-live="polite"
      aria-label={ACCOUNT_NOTICE_TEXT}
      style={{
        position: 'fixed',
        bottom: 'calc(env(safe-area-inset-bottom, 0px) + 96px)',
        left: '50%',
        transform: 'translateX(-50%)',
        zIndex: 10044,
        width: 'min(92vw, 400px)',
        boxSizing: 'border-box',
        padding: '16px 18px',
        borderRadius: 14,
        background: 'linear-gradient(135deg, rgba(12,28,72,0.98), rgba(8,18,48,0.98))',
        border: '1px solid rgba(255,210,74,0.55)',
        boxShadow: '0 10px 36px rgba(0,0,0,0.6)',
        color: '#e8eefc',
        textAlign: 'center',
        fontFamily: 'system-ui, -apple-system, Segoe UI, Roboto, sans-serif',
      }}
    >
      <div style={{ color: '#ffd24a', fontWeight: 700, fontSize: 15, lineHeight: 1.4 }}>
        {ACCOUNT_NOTICE_TEXT}
      </div>
      {latestTitle && (
        <div className="account-notice-title" style={{ marginTop: 6, fontSize: 13.5, color: '#cfe0ff', lineHeight: 1.4 }}>
          {latestTitle}
        </div>
      )}
      <div style={{ display: 'flex', gap: 10, justifyContent: 'center', flexWrap: 'wrap', marginTop: 14 }}>
        <a
          className="account-notice-read"
          href={ACCOUNT_STANDING_URL}
          target="_blank"
          rel="noopener noreferrer"
          // After the browser has followed the link: a link taken out of the
          // page inside its own click handler is not followed.
          onClick={() => { setTimeout(() => dismissCard(), 0); }}
          style={goldBtn}
        >
          Read it
        </a>
        <button
          type="button"
          className="account-notice-later"
          onClick={() => dismissCard()}
          style={quietBtn}
        >
          Not now
        </button>
      </div>
    </div>
  );
}
