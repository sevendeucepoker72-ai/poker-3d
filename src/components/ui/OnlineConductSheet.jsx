import { useCallback, useEffect, useState } from 'react';
import { useAccountNoticeStore } from '../../store/accountNoticeStore';
import { useLiveTableOverlayStore } from '../../store/liveTableOverlayStore';
import { acceptConduct, canAcceptConductHere } from '../../services/conductApi';
import { focusIntoDialog, trapTabKey } from '../../utils/dialogFocus';

/**
 * The Code of Conduct sheet on .online (2026-12-11, discipline step 5,
 * P5-SPEC.md item 11). Opened by store/accountNoticeStore.js:
 *   a. once a day (Denver date, localStorage `apk_conduct_sheet_day`) only
 *      while the master's SELF /me says standing.onlineConductSheet === true
 *      (its ONLINE_CONDUCT_SHEET switch, unset until the owner approves this
 *      wording; a first-time ask only - never conductAcceptRequired alone);
 *   b. at once on poker-server's 'conduct_acceptance_required' refusal of a
 *      qualifier / Online League entry (services/playRefusal.js), with the
 *      server's sentence on top.
 * [Read it] opens americanpub.poker/conduct in a new tab (the sheet stays),
 * [I agree] accepts through services/conductApi.js (POST /conduct/accept,
 * channel 'online', this tab's own bearer; never a fetch here), [Not now]
 * closes it (Esc and a tap outside too). A tab with no bearer of its own gets
 * no [I agree], only "Accept it at americanpub.poker/conduct.".
 *
 * Rendered by App.jsx on the LOBBY only, never over a live table (it also
 * waits while the multi-table overlay is open). Blue / navy with gold, never
 * red. The brand line carries the trademark sign (U+2122), never the
 * registered sign.
 */
const CONDUCT_URL = 'https://americanpub.poker/conduct';
const TITLE_TEXT = 'Our Code of Conduct';
const BODY_TEXT = 'American Pub Poker™ is a free league for everyone. Every player agrees to the Code of Conduct: respect for players, dealers and bar staff; fair play; one account per person. Breaking it can lead to a warning or a suspension. You only need to do this once.';
const DONE_TEXT = "Thanks. You're all set.";
const FAILED_TEXT = "That didn't go through. Try again, or accept it at americanpub.poker/conduct.";
const NO_BEARER_TEXT = 'Accept it at americanpub.poker/conduct.';
const GOLD = '#ffd24a';

export default function OnlineConductSheet() {
  const sheet = useAccountNoticeStore((s) => s.sheet);
  const liveTablesOpen = useLiveTableOverlayStore((s) => s.open);
  if (!sheet || liveTablesOpen > 0) return null;
  // Keyed per opening so every sheet starts clean.
  return <ConductSheet key={sheet.at} sheet={sheet} />;
}

function ConductSheet({ sheet }) {
  const closeSheet = useAccountNoticeStore((s) => s.closeSheet);
  const markConductAccepted = useAccountNoticeStore((s) => s.markConductAccepted);
  const standingVersion = useAccountNoticeStore((s) => (s.standing ? s.standing.conductVersion : null));
  const [canAgree] = useState(() => canAcceptConductHere());
  const [phase, setPhase] = useState('idle'); // 'idle' | 'busy' | 'done' | 'failed'
  const busy = phase === 'busy';

  const close = useCallback(() => { if (phase !== 'busy') closeSheet(); }, [phase, closeSheet]);

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') close(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [close]);

  const dialogRef = useCallback((el) => {
    if (el && typeof document !== 'undefined') focusIntoDialog(el, document.activeElement);
  }, []);

  const agree = () => {
    if (busy || phase === 'done') return;
    setPhase('busy');
    acceptConduct(sheet.conductVersion || standingVersion)
      .then((r) => {
        try { markConductAccepted(r && r.version); } catch { /* best-effort */ }
        setPhase('done');
      })
      .catch((e) => {
        try { console.warn('[conduct-accept] failed', e?.status || 0, e?.code || ''); } catch { /* ignore */ }
        setPhase('failed');
      });
  };

  const goldBtn = {
    flex: 1.4, minHeight: 46, padding: '10px 14px', borderRadius: 10, fontSize: 15, fontWeight: 800,
    background: 'linear-gradient(135deg, #ffd24a, #e6b422)', color: '#0a1628', border: 'none',
    cursor: busy ? 'default' : 'pointer', opacity: busy ? 0.6 : 1,
  };
  const quietBtn = {
    flex: 1, minHeight: 46, padding: '10px 14px', borderRadius: 10, fontSize: 15, fontWeight: 700,
    background: 'rgba(120,160,255,0.12)', color: '#eaf1ff', border: '1px solid rgba(120,160,255,0.35)',
    cursor: busy ? 'default' : 'pointer', textAlign: 'center', textDecoration: 'none',
    boxSizing: 'border-box', display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
  };

  return (
    <div
      className="conduct-accept-backdrop-online"
      onClick={(e) => { if (e.target === e.currentTarget) close(); }}
      style={{
        position: 'fixed', inset: 0, zIndex: 10060, background: 'rgba(4, 10, 24, 0.72)',
        display: 'flex', alignItems: 'flex-end', justifyContent: 'center',
      }}
    >
      <div
        ref={dialogRef}
        className="conduct-accept-sheet-online"
        role="dialog"
        aria-modal="true"
        aria-labelledby="conduct-accept-online-title"
        onKeyDown={(e) => trapTabKey(e, e.currentTarget, document.activeElement)}
        style={{
          width: '100%', maxWidth: 480, boxSizing: 'border-box',
          background: 'linear-gradient(180deg, #0c1a44 0%, #081434 100%)',
          borderTop: `2px solid ${GOLD}`, borderLeft: `1px solid ${GOLD}`, borderRight: `1px solid ${GOLD}`,
          borderRadius: '16px 16px 0 0', color: '#eaf1ff',
          padding: '20px 20px calc(18px + env(safe-area-inset-bottom, 0px))',
          boxShadow: '0 -12px 40px rgba(0,0,0,0.5)',
          fontFamily: 'system-ui, -apple-system, Segoe UI, Roboto, sans-serif',
        }}
      >
        <h2 id="conduct-accept-online-title" style={{ margin: '0 0 10px', fontSize: 19, fontWeight: 800, color: GOLD }}>
          {TITLE_TEXT}
        </h2>
        {sheet.source === 'refusal' && sheet.message ? (
          <p className="conduct-accept-online-required" role="alert" style={{ margin: '0 0 10px', fontSize: 14, lineHeight: 1.5, fontWeight: 700, color: '#eaf1ff' }}>
            {sheet.message}
          </p>
        ) : null}
        <p style={{ margin: '0 0 16px', fontSize: 14.5, lineHeight: 1.55, color: '#c7d6f5' }}>
          {BODY_TEXT}
        </p>

        {phase === 'done' && (
          <p className="conduct-accept-online-done" role="status" style={{ margin: '0 0 12px', fontSize: 14.5, fontWeight: 700, color: GOLD }}>
            {DONE_TEXT}
          </p>
        )}
        {phase === 'failed' && (
          <p className="conduct-accept-online-error" role="alert" style={{ margin: '0 0 12px', fontSize: 13.5, color: '#93c5fd' }}>
            {FAILED_TEXT}
          </p>
        )}
        {!canAgree && phase !== 'done' && (
          <p className="conduct-accept-online-elsewhere" style={{ margin: '0 0 12px', fontSize: 13.5, color: '#cfe0ff' }}>
            {NO_BEARER_TEXT}
          </p>
        )}

        {phase === 'done' ? (
          <div style={{ display: 'flex', gap: 10 }}>
            <button type="button" className="conduct-accept-online-ok" onClick={closeSheet} style={goldBtn} data-autofocus="">
              OK
            </button>
          </div>
        ) : (
          <>
            <div style={{ display: 'flex', gap: 10 }}>
              <a
                className="conduct-accept-online-read"
                href={CONDUCT_URL}
                target="_blank"
                rel="noopener noreferrer"
                style={quietBtn}
              >
                Read it
              </a>
              {canAgree && (
                <button
                  type="button"
                  className="conduct-accept-online-agree"
                  onClick={agree}
                  disabled={busy}
                  aria-busy={busy}
                  style={goldBtn}
                  data-autofocus=""
                >
                  I agree
                </button>
              )}
            </div>
            <div style={{ display: 'flex', justifyContent: 'center', marginTop: 10 }}>
              <button
                type="button"
                className="conduct-accept-online-later"
                onClick={close}
                disabled={busy}
                style={{
                  padding: '6px 10px', border: 'none', background: 'transparent', cursor: busy ? 'default' : 'pointer',
                  color: 'rgba(207,224,255,0.8)', fontSize: 13, textDecoration: 'underline',
                }}
              >
                Not now
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
