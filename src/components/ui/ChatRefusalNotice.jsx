import { useEffect } from 'react';
import { useChatRefusalStore } from '../../store/chatRefusalStore';

/**
 * Shared notice for a chat refusal (2026-12-11, discipline step 5: a player
 * whose chat is turned off tried to post in club chat, table chat or a coach
 * whisper). Fed only by services/chatRefusal.js:reportChatRefusal, i.e. only
 * after poker-server answered 'error' {code:'chat_restricted'} - an older
 * server never does, so nothing shows for it.
 *
 * Mounted by App.jsx next to EVERY <PlayRefusalNotice/> (each screen returns
 * its own tree: customizer, career, table, lobby). Shows the server's sentence
 * verbatim and, when the frame named the player's own standing page, a gold
 * "Details" link (new tab). A blue/gold toast, never red; it hides after 8 s
 * or on a tap.
 */
const HIDE_AFTER_MS = 8000;

export default function ChatRefusalNotice() {
  const refusal = useChatRefusalStore((s) => s.refusal);
  const clear = useChatRefusalStore((s) => s.clear);
  if (!refusal) return null;
  // Keyed per refusal so a fresh refusal starts a fresh 8 s.
  return <ChatRefusalToast key={refusal.at} refusal={refusal} onDismiss={clear} />;
}

function ChatRefusalToast({ refusal, onDismiss }) {
  useEffect(() => {
    const left = Math.max(0, (Number(refusal.at) || 0) + HIDE_AFTER_MS - Date.now());
    const timer = setTimeout(onDismiss, Math.min(left, HIDE_AFTER_MS));
    return () => clearTimeout(timer);
  }, [refusal.at, onDismiss]);

  return (
    <div
      className="chat-refusal-notice"
      role="status"
      aria-live="polite"
      onClick={onDismiss}
      title="Tap to close"
      style={{
        position: 'fixed',
        top: 'calc(env(safe-area-inset-top, 0px) + 80px)',
        left: '50%',
        transform: 'translateX(-50%)',
        zIndex: 10051,
        width: 'min(92vw, 360px)',
        boxSizing: 'border-box',
        padding: '12px 16px',
        borderRadius: 12,
        background: 'linear-gradient(135deg, rgba(12,28,72,0.97), rgba(8,18,48,0.97))',
        border: '1px solid rgba(255,210,74,0.55)',
        boxShadow: '0 8px 28px rgba(0,0,0,0.55)',
        color: '#e8eefc',
        textAlign: 'center',
        cursor: 'pointer',
        fontFamily: 'system-ui, -apple-system, Segoe UI, Roboto, sans-serif',
      }}
    >
      <div style={{ color: '#ffd24a', fontWeight: 700, fontSize: 14.5, lineHeight: 1.4 }}>
        {refusal.message}
      </div>
      {refusal.detailsUrl && (
        <div style={{ marginTop: 6 }}>
          <a
            className="chat-refusal-details"
            href={refusal.detailsUrl}
            target="_blank"
            rel="noopener noreferrer"
            onClick={(e) => e.stopPropagation()}
            style={{ color: '#ffd24a', fontSize: 13, fontWeight: 700, textDecoration: 'underline' }}
          >
            Details
          </a>
        </div>
      )}
    </div>
  );
}
