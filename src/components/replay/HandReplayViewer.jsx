import { useState, useEffect, useLayoutEffect, useRef, useCallback, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { getReportConfig } from '../../services/reportPlayerService';
import { replaySubjects, reportContextOf, replayReportWindowOpen } from '../../utils/reportPlayer';
import { replayShareParam } from '../../utils/replayPayload';
import { focusIntoDialog, restoreFocusTo, trapTabKey } from '../../utils/dialogFocus';
import { keyAction, openView, positionOf, resultLine, soloEntry, swipeOf, titleOf, turnStart, turnStep, usable } from '../../utils/lastHands';
import ReportPlayerSheet from '../ui/ReportPlayerSheet';
import HandReplaySteps from './HandReplaySteps';
import { HandResult, HandStory, HandStrip } from './LastHandParts';
import { useLastHands, useOwnTurn } from './useLastHands';
import { LATE_TAP_MS, lastHandOpened, stopLateTaps } from './lastHandScreen';
import './LastHands.css';

/*
 * The Last Hand screen (rebuilt 2026-12-27, owner: "the last hand feature
 * needs to back atleast 5 hands and needs improved majorly").
 *
 * It opens on the RESULT of the hand it is given: what it did to his stack,
 * the board, who won with what, his own cards; what happened street by street
 * is on the same screen, and the step-by-step replay is behind "Play it back".
 * His own hands are a strip to tap, with Older / Newer, a swipe and the arrow
 * keys (useLastHands: the table's list and the lobby hand log as one).
 *
 *  - The open hand is held by its key (`<tableId>:<handNumber>`): a hand that
 *    finishes meanwhile only joins the strip.
 *  - It never costs him his turn: opened between hands it closes when his turn
 *    starts; opened during his turn it shows the seconds left and the way back
 *    (utils/lastHands turnStep). While it is open no key reaches the table's
 *    fold / call / raise hotkeys; Escape closes it.
 *  - `reportable` = the player's OWN replays (GameHUD, Lobby): the strip, his
 *    result line and "Report a player in this hand". A shared link (App, no
 *    sign-in) shows that one hand only, with nobody marked as "You".
 *
 * All of its facts come from utils/lastHands.js (pure, tests/broadcast/
 * lastHands.test.mjs); nothing here reads a record itself.
 */

/**
 * "Your turn": the seconds left and the way back, above everything on the
 * screen. A screen reader hears the words once, not a number every second.
 */
export function TurnNotice({ seconds, timeoutMs, onBack, elsewhere = false, floating = false }) {
  const total = Math.max(1, Math.round(timeoutMs / 1000));
  const left = seconds === null ? 1 : Math.max(0, Math.min(1, seconds / total));
  return (
    <div className={`lasth-turn${floating ? ' lasth-turn--floating' : ''}${elsewhere ? ' lasth-turn--else' : ''}${seconds !== null && seconds <= 5 ? ' lasth-turn--low' : ''}`}>
      <span className="lasth-turn__text">
        <span role="alert">{elsewhere ? 'Your turn at another table' : 'Your turn'}</span>
        {seconds !== null && <b className="lasth-turn__secs" aria-hidden="true">{seconds}</b>}
      </span>
      <button type="button" className="lasth-turn__back" onClick={onBack}>Back to the table</button>
      <span className="lasth-turn__bar" aria-hidden="true"><span style={{ width: `${left * 100}%` }} /></span>
    </div>
  );
}

// 2026-12-11 (player discipline step 7, P7-SPEC.md section 7) - `reportable`
// (default false): passed ONLY by the player's own replays (GameHUD, Lobby),
// never by a shared replay link (App, no sign-in: that viewer was not
// necessarily at the hand). "Report a player in this hand" shows only when
// poker-server's getReportConfig says enabled (ONLINE_REPORTS_ENABLED=1) and
// the record names its table and at least one OTHER real account (bots and
// the viewer's own seat are left out). It opens a small picker of those
// names, then ReportPlayerSheet with the record's table / tournament / hand.
// b5-fix (2026-12-11): a name shown twice reads "<name> - Seat N" (F02); the
// entry is hidden once the record is known to be 7 days old or more, since
// poker-server can no longer accept it (F03); closing the sheet puts focus
// back on the report button (F23).
//
// Share Hand and Report always work on the hand that is OPEN (`history`);
// `onSheet` tells the screen that a report is being written.
function HandTools({ history, reportable, onSheet }) {
  const [shareToast, setShareToast] = useState(false);
  const [reportConfig, setReportConfig] = useState(null);
  const [reportPicking, setReportPicking] = useState(false);
  const [reportTarget, setReportTarget] = useState(null); // { subject, context } snapshotted at the pick
  const [reportAskedAt, setReportAskedAt] = useState(null); // the clock when the config answer came (F03)
  const reportBtnRef = useRef(null);

  useEffect(() => {
    if (!reportable) return undefined;
    let live = true;
    getReportConfig()
      .then((cfg) => { if (live) { setReportAskedAt(Date.now()); setReportConfig(cfg); } })
      .catch(() => { /* hidden */ });
    return () => { live = false; };
  }, [reportable]);
  const reportSubjects = useMemo(() => (reportable ? replaySubjects(history) : []), [reportable, history]);
  const showReport = reportable && !!reportConfig && reportConfig.enabled === true
    && reportSubjects.length > 0 && !!reportContextOf(history)
    && replayReportWindowOpen(history, reportAskedAt);
  const pickReportSubject = useCallback((subject) => {
    setReportPicking(false);
    setReportTarget({
      subject,
      context: reportContextOf({ tableId: history && history.tableId, tournamentId: history && history.tournamentId, handNumber: history && history.handNumber }),
    });
  }, [history]);

  const sheetOpen = !!reportTarget;
  useEffect(() => { onSheet(sheetOpen); }, [sheetOpen, onSheet]);

  const handleShareHand = useCallback(() => {
    // The hand as a URL parameter (replayPayload.replayShareParam) — viewable by anyone without login.
    // Copy path: try async Clipboard API first, fall back to execCommand for
    // older browsers / HTTP origins / sandboxed iframes, and alert the user
    // with the URL if both paths fail (previously a silent .catch meant the
    // "Link copied!" toast lied — the user thought it copied but it hadn't).
    let url;
    try {
      const encoded = replayShareParam(history);
      url = `${window.location.origin}${window.location.pathname}?replay=${encoded}`;
    } catch {
      // Encoding failure — nothing to copy. Surface to user so they aren't
      // left with a false "Link copied!" toast.
      alert("Couldn't build share link — please try again.");
      return;
    }

    const legacyCopy = () => {
      try {
        const ta = document.createElement('textarea');
        ta.value = url;
        ta.setAttribute('readonly', '');
        ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0;pointer-events:none';
        document.body.appendChild(ta);
        ta.focus();
        ta.select();
        const ok = document.execCommand('copy');
        document.body.removeChild(ta);
        return ok;
      } catch {
        return false;
      }
    };

    const onSuccess = () => {
      setShareToast(true);
      setTimeout(() => setShareToast(false), 2500);
    };
    const onFailure = () => {
      alert("Couldn't copy — please copy manually: " + url);
    };

    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(url).then(onSuccess).catch(() => {
        if (legacyCopy()) onSuccess();
        else onFailure();
      });
    } else if (legacyCopy()) {
      onSuccess();
    } else {
      onFailure();
    }
  }, [history]);

  return (
    <div className="lasth-tools">
      <div className="lasth-tools__row">
        {showReport && (
          <button
            ref={reportBtnRef}
            type="button"
            className="replay-btn replay-report-btn"
            onClick={() => setReportPicking((v) => !v)}
            aria-expanded={reportPicking}
          >
            Report a player in this hand
          </button>
        )}
        <button type="button" className="replay-btn lasth-share" onClick={handleShareHand}>
          Share Hand
          {shareToast && <span className="lasth-toast" role="status">Link copied</span>}
        </button>
      </div>

      {showReport && reportPicking && (
        <div
          ref={showWhole}
          className="replay-report-picker"
          role="group"
          aria-label="Report a player"
          style={{
            display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px', maxWidth: 'min(92vw, 640px)',
            margin: '0 0 8px', padding: '10px 12px', borderRadius: '10px', boxSizing: 'border-box',
            background: 'linear-gradient(180deg, #0c1a44 0%, #081434 100%)', border: '1px solid #ffd24a',
          }}
        >
          <span style={{ color: '#ffd24a', fontSize: '0.85rem', fontWeight: 700, marginRight: '4px' }}>Who</span>
          {reportSubjects.map((s) => (
            <button
              key={s.publicId}
              type="button"
              className="replay-btn replay-report-pick"
              onClick={() => pickReportSubject(s)}
            >
              {s.label || s.name}
            </button>
          ))}
          <button type="button" className="replay-btn" onClick={() => setReportPicking(false)}>
            Cancel
          </button>
        </div>
      )}
      {reportable && reportTarget && reportConfig && reportConfig.enabled === true && (
        <ReportPlayerSheet
          key={reportTarget.subject.publicId}
          subject={reportTarget.subject}
          reportContext={reportTarget.context}
          sections={reportConfig.sections}
          onClose={() => setReportTarget(null)}
          returnFocusRef={reportBtnRef}
        />
      )}
    </div>
  );
}

/** The names to pick from open under the button: scrolled into sight. */
function showWhole(el) {
  if (el && el.scrollIntoView) el.scrollIntoView({ block: 'nearest' });
}

export default function HandReplayViewer({ history, onClose, hideStrength = false, reportable = false }) {
  const { entries, myName } = useLastHands(reportable);
  // The hand he is reading: an entry of the list, held by its key.
  const [open, setOpen] = useState(() => soloEntry(history, myName, { shared: !reportable }));
  const view = useMemo(() => openView(entries, open), [entries, open]);
  const { entry, items, older, newer } = view;
  // Hands that finished while the screen was open and he has not looked at.
  const [known, setKnown] = useState(() => entries.map((e) => e.key));
  const newKeys = useMemo(() => entries.filter((e) => e.own && !known.includes(e.key)).map((e) => e.key), [entries, known]);
  const [openedAt] = useState(() => Date.now());

  const [replaying, setReplaying] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const bodyRef = useRef(null);
  const screenRef = useRef(null);
  const stepKeys = useRef(null);

  const go = useCallback((e) => {
    if (!e) return;
    setOpen(e);
    setKnown((k) => (k.includes(e.key) ? k : [...k, e.key]));
    if (bodyRef.current) bodyRef.current.scrollTop = 0;
  }, []);

  // ── His turn comes first ──
  const turn = useOwnTurn(reportable);
  const { mine: myTurn, startedAt: turnStartedAt } = turn;
  const turnState = useRef(turnStart(turn));
  const closeRef = useRef(onClose);
  const closedBy = useRef('tap');
  useEffect(() => { closeRef.current = onClose; }, [onClose]);
  useEffect(() => {
    const next = turnStep(turnState.current, { mine: myTurn, startedAt: turnStartedAt }, sheetOpen);
    turnState.current = next;
    if (next.action === 'close') { closedBy.current = 'turn'; closeRef.current(); }
  }, [myTurn, turnStartedAt, sheetOpen]);

  // A notice that goes away by itself (Game Over) waits until this is closed.
  useEffect(() => lastHandOpened(), []);

  // ── Keyboard: none of it reaches the table's hotkeys ──
  // (a window listener in the CAPTURE phase, like the report sheet's; while
  // that sheet is open its own guard has the keys)
  const keyState = useRef({});
  useLayoutEffect(() => { keyState.current = { sheetOpen, replaying, older, newer, go, myTurn }; });
  // Gone while it is his turn: its buttons lay over Fold / Raise / All-In. It closed itself: a tap or a key on
  // its way is for this screen. He closed it with a tap: the second one of a double tap is. After Escape he
  // means whatever he does.
  useLayoutEffect(() => () => {
    if (keyState.current.myTurn && closedBy.current !== 'escape') stopLateTaps(LATE_TAP_MS, { keys: closedBy.current === 'turn' });
  }, []);
  useEffect(() => {
    const onKey = (e) => {
      const s = keyState.current;
      if (s.sheetOpen) return;
      const what = keyAction(e, { replaying: s.replaying });
      e.stopPropagation();
      if (what === 'tab') { trapTabKey(e, screenRef.current, document.activeElement); return; }
      if (what === 'pass' || what === 'hold') return;
      e.preventDefault();
      if (what === 'escape') { if (s.replaying && !s.myTurn) setReplaying(false); else { closedBy.current = 'escape'; closeRef.current(); } }
      else if (what === 'older') s.go(s.older);
      else if (what === 'newer') s.go(s.newer);
      else if (stepKeys.current) stepKeys.current[what]();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);
  // Focus moves in on open and back to the button that opened it on close.
  const [opener] = useState(() => (typeof document !== 'undefined' ? document.activeElement : null));
  useEffect(() => { focusIntoDialog(screenRef.current, document.activeElement); }, [replaying]);
  useEffect(() => () => { restoreFocusTo(opener, document); }, [opener]);

  // ── Swipe: to the right = the older hand, to the left = the newer one ──
  const touch = useRef(null);
  const onTouchStart = (e) => {
    touch.current = e.touches.length === 1 ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null;
  };
  const onTouchEnd = (e) => {
    const from = touch.current;
    touch.current = null;
    if (!from || !e.changedTouches.length) return;
    const dir = swipeOf(e.changedTouches[0].clientX - from.x, e.changedTouches[0].clientY - from.y);
    if (dir) go(dir === 'older' ? older : newer);
  };

  // a stored hand with nothing in it: say so (it used to draw nothing while the
  // screen was "open" and held every key)
  if (!entry || !usable(entry.rec)) {
    return createPortal(
      <div className="lasth-root" ref={screenRef}>
        <div className="lasth" role="dialog" aria-modal="true" aria-label="Last hand">
          <div className="lasth-panel lasth-panel--none">
            <p className="lasth-none">This hand was not saved, so there is nothing to show.</p>
            <button type="button" className="lasth-play" onClick={onClose}>Close</button>
          </div>
        </div>
      </div>, document.body);
  }

  const notice = myTurn ? <TurnNotice seconds={turn.seconds} timeoutMs={turn.timeoutMs} elsewhere={turn.elsewhere} onBack={onClose} /> : null;
  const position = positionOf(entry);
  const hasList = items.length > 1;

  // On <body>, not inside the table: there the table tabs of a second table and
  // the app banner were drawn over the title and the Close button.
  if (replaying) {
    return createPortal(
      <div className="lasth-root" ref={screenRef}>
        <HandReplaySteps key={entry.key} history={entry.rec} onClose={() => setReplaying(false)} hideStrength={hideStrength} keysRef={stepKeys} notice={notice} />
      </div>, document.body);
  }

  return createPortal(
    <div className="lasth-root" ref={screenRef}>
      <div className="lasth" role="dialog" aria-modal="true" aria-label={titleOf(entry)} data-feature="last-hands-v2">
        <div className={`lasth-panel${notice ? ' lasth-panel--turn' : ''}`}>
          {/* what a screen reader says when another hand is picked */}
          <span className="lasth-sr" aria-live="polite">{`${titleOf(entry)}. ${resultLine(entry).headline}`}</span>
          <header className="lasth-top">
            <h2 className="lasth-title">
              {titleOf(entry)}
              {position && <span className="lasth-pos">{position}</span>}
            </h2>
            <button className="replay-close" onClick={onClose}>Close</button>
          </header>
          {notice}
          {hasList && <HandStrip items={items} openKey={entry.key} newKeys={newKeys} onPick={go} />}
          <div className="lasth-body" ref={bodyRef} onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
            <HandResult key={`r${entry.key}`} entry={entry} now={openedAt} />
            <HandStory key={`s${entry.key}`} entry={entry} />
            <HandTools key={entry.key} history={entry.rec} reportable={reportable} onSheet={setSheetOpen} />
          </div>
          <footer className="lasth-foot">
            {hasList && <button type="button" className="lasth-nav" disabled={!older} onClick={() => go(older)}><span aria-hidden="true">&lsaquo;</span> Older</button>}
            <button type="button" className="lasth-play" onClick={() => setReplaying(true)}>Play it back</button>
            {hasList && <button type="button" className={`lasth-nav${newKeys.length ? ' lasth-nav--new' : ''}`} disabled={!newer} onClick={() => go(newer)}>Newer <span aria-hidden="true">&rsaquo;</span></button>}
          </footer>
        </div>
      </div>
      {/* a report is being written when his turn starts: said above the sheet, nothing he typed is lost */}
      {sheetOpen && myTurn && createPortal(<TurnNotice seconds={turn.seconds} timeoutMs={turn.timeoutMs} elsewhere={turn.elsewhere} onBack={onClose} floating />, document.body)}
    </div>, document.body);
}
