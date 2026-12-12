import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { sendReport } from '../../services/reportPlayerService';
import { REPORT_FOOTNOTE, REPORT_TEXT_MAX, buildReportPayload, guardKeyOutsideSheet, reportContextOf } from '../../utils/reportPlayer';
import { focusIntoDialog, trapTabKey, restoreFocusTo } from '../../utils/dialogFocus';

/**
 * "Report a player" on .online (2026-12-11, player discipline step 7,
 * P7-SPEC.md section 7). Opened from PlayerNotes ("Report player", a seat's
 * card) and from the hand replay ("Report a player in this hand", the
 * player's own replays only). The parents show those entries only after
 * poker-server's getReportConfig says enabled (ONLINE_REPORTS_ENABLED=1), so
 * this sheet never shows on today's server.
 *
 * Props: subject {publicId, name, label?} (the reported player, a real
 * account's public id; `label` is the replay picker's "<name> - Seat N" for
 * a name shown twice, b5-fix F02), reportContext {tableId, tournamentId,
 * handNumber} (hints only: poker-server sends its own values to the office),
 * sections [{code, heading}] (the server's list: Code sections 1-5), onClose,
 * returnFocusRef (optional, b5-fix F23: a ref to the control that gets focus
 * back when the control that opened the sheet is gone, e.g. the replay's
 * "Report a player in this hand" button after its picker closed).
 *
 * One emit per tap through services/reportPlayerService.js (ack, 15 s
 * timeout, never queued). The answer is the server's sentence: a final one
 * (thanks, already reported, the daily limit, not at a table together, ...)
 * replaces the form with the sentence and Close; a retry one (the relay
 * failed, wait a moment, no answer) keeps the form filled. Navy / blue with
 * gold, errors #93C5FD, never red; no exclamation marks. A report sends
 * nothing to anyone and the reported player is never told.
 */
const GOLD = '#ffd24a';
const ERROR_BLUE = '#93C5FD';
const TITLE_TEXT = 'Report a player';
const WHAT_TEXT = 'What happened';
const MORE_TEXT = 'Tell us more';
const PLACEHOLDER_TEXT = 'Describe what happened. Stick to what you saw or heard.';

export default function ReportPlayerSheet({ subject, reportContext, sections, onClose, returnFocusRef = null }) {
  const titleId = useId();
  const [ruleCode, setRuleCode] = useState('');
  const [text, setText] = useState('');
  const [phase, setPhase] = useState('form'); // 'form' | 'busy' | 'answered'
  const [answer, setAnswer] = useState(null); // normalizeReportResult(...)
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);

  // Focus moves into the sheet on open and back to the opener on close. The
  // replay's picker button that opened it is gone by then (b5-fix F23):
  // focus then goes to `returnFocusRef` (the replay's report button).
  const [opener] = useState(() => (typeof document !== 'undefined' ? document.activeElement : null));
  useEffect(() => () => {
    const doc = typeof document !== 'undefined' ? document : null;
    if (restoreFocusTo(opener, doc)) return;
    if (returnFocusRef && returnFocusRef.current) restoreFocusTo(returnFocusRef.current, doc);
  }, [opener, returnFocusRef]);
  const dialogEl = useRef(null);
  const dialogRef = useCallback((el) => {
    dialogEl.current = el;
    if (el && typeof document !== 'undefined') focusIntoDialog(el, document.activeElement);
  }, []);
  useEffect(() => {
    if (phase === 'answered' && dialogEl.current) focusIntoDialog(dialogEl.current, null);
  }, [phase]);

  const busy = phase === 'busy';
  const close = useCallback(() => { if (!busy && typeof onClose === 'function') onClose(); }, [busy, onClose]);

  // b5-fix F04: a key typed while focus is OUTSIDE the sheet (the page body,
  // after a tap on its text in some browsers / Safari after a button) never
  // reaches the live table's hotkeys: a window listener in the CAPTURE phase
  // stops it first (Escape closes, Tab comes back in). Removed on close.
  const closeRef = useRef(close);
  useEffect(() => { closeRef.current = close; }, [close]);
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return undefined;
    const onWindowKeyDown = (e) => {
      guardKeyOutsideSheet(e, dialogEl.current, {
        onEscape: () => closeRef.current(),
        trapTab: trapTabKey,
        active: typeof document !== 'undefined' ? document.activeElement : null,
      });
    };
    window.addEventListener('keydown', onWindowKeyDown, true);
    return () => window.removeEventListener('keydown', onWindowKeyDown, true);
  }, []);

  // b5-fix F22: the backdrop closes the sheet only when the press STARTED on
  // it too (a text selection dragged out of the textarea and released over
  // the backdrop clicks the backdrop, and must not throw the report away).
  const downOnBackdrop = useRef(false);
  const noteBackdropDown = (e) => { downOnBackdrop.current = e.target === e.currentTarget; };

  const list = Array.isArray(sections) ? sections : [];
  const ctx = reportContextOf(reportContext);
  const payload = ctx
    ? buildReportPayload({
      publicId: subject && subject.publicId,
      tableId: ctx.tableId,
      tournamentId: ctx.tournamentId,
      handNumber: ctx.handNumber,
      ruleCode,
      text,
    })
    : null;
  const canSend = !!payload && !busy;

  const send = () => {
    if (!canSend) return;
    setPhase('busy');
    setAnswer(null);
    sendReport(payload)
      .then((r) => {
        if (!alive.current) return;
        setAnswer(r);
        setPhase(r && (r.ok || !r.retryable) ? 'answered' : 'form');
      })
      .catch(() => {
        if (!alive.current) return;
        setAnswer(null);
        setPhase('form');
      });
  };

  const onKeyDown = (e) => {
    // Keys typed here never reach the table's hotkeys (window listeners).
    e.stopPropagation();
    if (e.key === 'Escape') { e.preventDefault(); close(); return; }
    // b5-fix F04: the dialog itself (tabIndex -1, focused by a tap on its
    // text) is not one of its Tab stops: Tab / Shift+Tab go to the first /
    // last one instead of leaving the sheet.
    const active = typeof document !== 'undefined' ? document.activeElement : null;
    trapTabKey(e, e.currentTarget, active === e.currentTarget ? null : active);
  };
  const whoText = (subject && typeof subject.label === 'string' && subject.label.trim())
    || (subject && subject.name) || 'Player';

  const goldBtn = {
    flex: 1.4, minHeight: 46, padding: '10px 14px', borderRadius: 10, fontSize: 15, fontWeight: 800,
    background: 'linear-gradient(135deg, #ffd24a, #e6b422)', color: '#0a1628', border: 'none',
    cursor: canSend ? 'pointer' : 'default', opacity: canSend ? 1 : 0.55,
  };
  const quietBtn = {
    flex: 1, minHeight: 46, padding: '10px 14px', borderRadius: 10, fontSize: 15, fontWeight: 700,
    background: 'rgba(120,160,255,0.12)', color: '#eaf1ff', border: '1px solid rgba(120,160,255,0.35)',
    cursor: busy ? 'default' : 'pointer',
  };
  const labelStyle = { display: 'block', margin: '0 0 6px', fontSize: 12, fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase', color: '#9fb4dc' };
  const retryLine = phase === 'form' && answer && !answer.ok ? answer.message : '';

  const sheet = (
    <div
      className="report-player-backdrop"
      onPointerDown={noteBackdropDown}
      onMouseDown={noteBackdropDown}
      onClick={(e) => {
        e.stopPropagation();
        const startedHere = downOnBackdrop.current;
        downOnBackdrop.current = false;
        if (startedHere && e.target === e.currentTarget) close();
      }}
      style={{
        position: 'fixed', inset: 0, zIndex: 10080, background: 'rgba(4, 10, 24, 0.72)',
        display: 'flex', alignItems: 'flex-end', justifyContent: 'center',
      }}
    >
      <div
        ref={dialogRef}
        className="report-player-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onKeyDown={onKeyDown}
        style={{
          outline: 'none',
          width: '100%', maxWidth: 480, maxHeight: '92vh', overflowY: 'auto', boxSizing: 'border-box',
          background: 'linear-gradient(180deg, #0c1a44 0%, #081434 100%)',
          borderTop: `2px solid ${GOLD}`, borderLeft: `1px solid ${GOLD}`, borderRight: `1px solid ${GOLD}`,
          borderRadius: '16px 16px 0 0', color: '#eaf1ff',
          padding: '20px 20px calc(18px + env(safe-area-inset-bottom, 0px))',
          boxShadow: '0 -12px 40px rgba(0,0,0,0.5)',
          fontFamily: 'system-ui, -apple-system, Segoe UI, Roboto, sans-serif',
        }}
      >
        <h2 id={titleId} style={{ margin: '0 0 6px', fontSize: 19, fontWeight: 800, color: GOLD }}>
          {TITLE_TEXT}
        </h2>
        <p className="report-player-who" style={{ margin: '0 0 14px', fontSize: 14.5, color: '#c7d6f5' }}>
          Who: {whoText}
        </p>

        {phase === 'answered' && answer ? (
          <>
            {answer.ok ? (
              <p className="report-player-sent" role="status" style={{ margin: '0 0 16px', fontSize: 14.5, lineHeight: 1.55, color: '#eaf1ff' }}>
                {answer.message}
              </p>
            ) : (
              <p className="report-player-error" role="alert" style={{ margin: '0 0 16px', fontSize: 14.5, lineHeight: 1.55, color: ERROR_BLUE }}>
                {answer.message}
              </p>
            )}
            <div style={{ display: 'flex', gap: 10 }}>
              <button type="button" className="report-player-close" onClick={close} style={{ ...goldBtn, cursor: 'pointer', opacity: 1 }} data-autofocus="">
                Close
              </button>
            </div>
          </>
        ) : (
          <>
            <fieldset className="report-player-what" style={{ border: 'none', margin: '0 0 14px', padding: 0 }}>
              <legend style={{ ...labelStyle, padding: 0 }}>{WHAT_TEXT}</legend>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {list.map((s) => {
                  const on = ruleCode === s.code;
                  return (
                    <label
                      key={s.code}
                      style={{
                        display: 'flex', alignItems: 'center', gap: 10, minHeight: 40, padding: '6px 12px',
                        borderRadius: 10, cursor: busy ? 'default' : 'pointer', fontSize: 14.5,
                        background: on ? 'rgba(255,210,74,0.12)' : 'rgba(120,160,255,0.08)',
                        border: `1px solid ${on ? GOLD : 'rgba(120,160,255,0.3)'}`,
                        color: on ? GOLD : '#eaf1ff',
                      }}
                    >
                      <input
                        type="radio"
                        name={`${titleId}-what`}
                        value={s.code}
                        checked={on}
                        disabled={busy}
                        onChange={() => setRuleCode(s.code)}
                        style={{ accentColor: GOLD, margin: 0 }}
                      />
                      <span>{s.heading}</span>
                    </label>
                  );
                })}
              </div>
            </fieldset>

            <label htmlFor={`${titleId}-text`} style={labelStyle}>{MORE_TEXT}</label>
            <textarea
              id={`${titleId}-text`}
              className="report-player-text"
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder={PLACEHOLDER_TEXT}
              maxLength={REPORT_TEXT_MAX}
              disabled={busy}
              rows={4}
              style={{
                width: '100%', minHeight: 96, maxHeight: '36vh', padding: '10px 12px', boxSizing: 'border-box', display: 'block',
                borderRadius: 10, border: '1px solid rgba(120,160,255,0.35)', background: 'rgba(8,20,52,0.85)',
                color: '#eaf1ff', fontSize: 14.5, fontFamily: 'inherit', resize: 'vertical', outline: 'none',
              }}
            />
            <div className="report-player-count" style={{ margin: '4px 0 10px', fontSize: 12, color: '#9fb4dc', textAlign: 'right' }}>
              {text.length} / {REPORT_TEXT_MAX}
            </div>
            <p className="report-player-footnote" style={{ margin: '0 0 14px', fontSize: 13, lineHeight: 1.5, color: '#9fb4dc' }}>
              {REPORT_FOOTNOTE}
            </p>

            {retryLine ? (
              <p className="report-player-error" role="alert" style={{ margin: '0 0 12px', fontSize: 13.5, color: ERROR_BLUE }}>
                {retryLine}
              </p>
            ) : null}

            <div style={{ display: 'flex', gap: 10 }}>
              <button type="button" className="report-player-cancel" onClick={close} disabled={busy} style={quietBtn}>
                Cancel
              </button>
              <button
                type="button"
                className="report-player-send"
                onClick={send}
                disabled={!canSend}
                aria-busy={busy}
                style={goldBtn}
              >
                {busy ? 'Sending…' : 'Send report'}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );

  if (typeof document === 'undefined' || !document.body) return sheet;
  return createPortal(sheet, document.body);
}
