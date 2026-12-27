/**
 * HandReplaySteps - "Play it back": the step-by-step replay of one hand
 * (blinds posted, hole cards dealt, each action, each street, the showdown).
 * It was the whole Last Hand screen (HandReplayViewer) until 2026-12-27; the
 * result now comes first and this opens from it, already playing. The steps
 * come from the record's chronological actionLog (replaySteps.js, R2
 * TABLEUI-16): the board shows on each street change and the pot follows the
 * real chip movements.
 */
import { useState, useEffect, useImperativeHandle, useRef, useCallback, useMemo } from 'react';
import { evaluateHandStrength } from '../../utils/handStrength';
import { buildReplaySteps } from './replaySteps';
import { autoActionNote, plainActionText } from '../../utils/handLog';
import { isBoardGame, streetTitle, winnersOf, withHand } from '../../utils/lastHands';
import PlayCard, { HandWords } from './PlayCard';
import './HandReplayViewer.css';

// The table's own white card, small (it was a dark chip: a dark spade on it
// could not be read).
function ReplayCard({ card }) {
  return card ? <PlayCard card={card} size="sm" /> : null;
}

// 2026-10-23 review fix-up (owner: "Turn all off") — `hideStrength`: opened
// from a QUALIFIER table (GameHUD's helpToolsOff), a revealed hand shows only
// its name on each street, never the hand-strength percent (the same metric
// the live hand pill no longer shows there). Lobby / shared replays unchanged.
//
// `keysRef` receives { back, next } for the screen's arrow keys; `notice` is
// the "Your turn" bar, drawn above everything here too.
export default function HandReplaySteps({ history, onClose, hideStrength = false, keysRef = null, notice = null }) {
  const steps = useMemo(() => buildReplaySteps(history), [history]);
  const [currentStep, setCurrentStep] = useState(0);
  const [wantPlay, setPlaying] = useState(true); // it opens playing
  const [speed, setSpeed] = useState(1);
  const intervalRef = useRef(null);

  const step = steps[currentStep] || steps[0];
  // The players in ONE order for the whole replay: who was still in at the end,
  // then he himself, then who folded. A phone shows five or six of nine above
  // the keys: the ones the hand is about are among them, and no tile jumps.
  const seatRank = useMemo(() => {
    const end = steps[steps.length - 1];
    return new Map((end ? end.playerStates : []).map((p) => [p.seatIndex, !p.folded ? 0 : p.seatIndex === history.viewerSeat ? 1 : 2]));
  }, [steps, history]);
  const winners = useMemo(() => winnersOf(history), [history]);
  const playing = wantPlay && currentStep < steps.length - 1; // it stops by itself on the last step

  // Auto-play
  useEffect(() => {
    if (playing) {
      intervalRef.current = setTimeout(() => {
        setCurrentStep((prev) => Math.min(prev + 1, steps.length - 1));
      }, 1500 / speed);
    }
    return () => {
      if (intervalRef.current) clearTimeout(intervalRef.current);
    };
  }, [playing, currentStep, speed, steps.length]);

  const handlePlay = useCallback(() => {
    if (currentStep >= steps.length - 1) {
      setCurrentStep(0);
    }
    setPlaying(true);
  }, [currentStep, steps.length]);

  const handlePause = useCallback(() => setPlaying(false), []);
  const handleStepForward = useCallback(() => {
    setPlaying(false);
    setCurrentStep((prev) => Math.min(prev + 1, steps.length - 1));
  }, [steps.length]);
  const handleStepBack = useCallback(() => {
    setPlaying(false);
    setCurrentStep((prev) => Math.max(prev - 1, 0));
  }, []);

  useImperativeHandle(keysRef, () => ({ back: handleStepBack, next: handleStepForward }), [handleStepBack, handleStepForward]);

  if (!history || steps.length === 0) return null;

  // five places for the board from the first step when the hand had one
  const boardSize = steps.some((s) => s.communityCards.length > 0) ? 5 : 0;
  const boardGame = boardSize > 0 || isBoardGame(history); // Stud and draw games have no board at all
  const dealt = !['setup', 'antes', 'blinds'].includes(step.type); // no cards on the table before the deal
  const progressPct = steps.length > 1 ? (currentStep / (steps.length - 1)) * 100 : 0;

  return (
    <div className="replay-overlay replay-overlay--steps" role="dialog" aria-modal="true" aria-label={`Hand replay #${history.handNumber ?? ''}`}>
      <div className="replay-steps-top">
        {notice}
        <div className="replay-title">Hand Replay #{history.handNumber}</div>
        <button type="button" className="replay-btn replay-steps-back" onClick={onClose}>Back to the result</button>
      </div>

      <div className="replay-stage">
        {/* Left: Player list */}
        <div className="replay-players">
          {[...step.playerStates].sort((a, b) => seatRank.get(a.seatIndex) - seatRank.get(b.seatIndex)).map((p) => {
            const isActive = p.seatIndex === step.activeSeat;
            const isWinner = step.winners && step.winners.some((w) => w.seatIndex === p.seatIndex);
            return (
              <div
                key={p.seatIndex}
                className={`replay-player-row ${isActive ? 'active' : ''} ${p.folded ? 'folded' : ''} ${isWinner ? 'winner' : ''} ${p.seatIndex === history.viewerSeat ? 'replay-player-row--me' : ''}`}
              >
                <span className="replay-player-name">
                  {isWinner ? '\u2605 ' : ''}{p.name}
                </span>
                <div className="replay-player-cards">
                  {p.revealed && p.holeCards && p.holeCards.map((c, i) => (
                    <ReplayCard key={i} card={c} />
                  ))}
                  {/* Sit & Go fix-all F20 — a mucked losing hand reads "Mucked", never cards. */}
                  {!p.revealed && !p.folded && p.mucked && (
                    <span className="replay-card replay-mucked" style={{ color: '#93c5fd' }}>Mucked</span>
                  )}
                  {dealt && !p.revealed && !p.folded && !p.mucked && (
                    <>
                      <PlayCard card={null} size="sm" />
                      <PlayCard card={null} size="sm" />
                    </>
                  )}
                </div>
                {/* R3 (TABLEUI-6, contract H1) — a hand name only next to its shown cards. */}
                {p.handName && p.revealed && p.holeCards && step.type === 'showdown' && (
                  <span className="replay-player-hand-name"><HandWords text={p.handName} /></span>
                )}
                {/* Hand equity at current street */}
                {p.revealed && p.holeCards && step.communityCards.length >= 3 && !p.folded && (() => {
                  // 2026-07-05 audit P2 fix: pass the replayed hand's variant so an
                  // Omaha replay uses the must-use-exactly-2 rule, not Hold'em any-5.
                  const hs = evaluateHandStrength(p.holeCards, step.communityCards, { variant: history.variant });
                  if (!hs) return null;
                  if (hideStrength) {
                    return (
                      <span className="replay-player-equity replay-player-equity--plain">
                        {hs.name}
                      </span>
                    );
                  }
                  const pct = Math.round(hs.strength * 100);
                  const color = pct >= 60 ? '#ffd24a' : pct >= 30 ? '#cfe3f8' : '#93c5fd';
                  return (
                    <span className="replay-player-equity" style={{ color }}>
                      {pct}% {hs.name}
                    </span>
                  );
                })()}
                <span className="replay-player-chips">{(p.chips || 0).toLocaleString()}</span>
              </div>
            );
          })}
        </div>

        {/* Center: Community cards, pot, action */}
        <div className="replay-center">
          <div className="replay-phase-label">
            {step.type === 'showdown' && step.playerStates.filter((p) => !p.folded).length < 2 ? 'Everyone else folded' : streetTitle(step.phase)}
          </div>

          {boardGame && <div className="replay-community-cards">
            {step.communityCards.map((c, i) => (
              <PlayCard key={i} card={c} size="xl" />
            ))}
            {boardSize > 0
              ? Array.from({ length: Math.max(0, boardSize - step.communityCards.length) }, (_, i) => <span key={`none${i}`} className="lh-card lh-card--xl lh-card--none" />)
              : <span className="replay-noboard">The hand ended before the flop</span>}
          </div>}

          <div className="replay-pot">Pot: {(step.pot || 0).toLocaleString()}</div>

          <div className="replay-action-display">
            {step.type === 'setup' && <span className="replay-action-text">Dealer is shuffling...</span>}
            {step.type === 'antes' && <span className="replay-action-text">Antes posted</span>}
            {step.type === 'street' && <span className="replay-action-text">{step.label}</span>}
            {step.type === 'deal' && <span className="replay-action-text">Cards dealt to all players</span>}
            {step.type === 'community' && <span className="replay-action-text">{step.label}</span>}
            {(step.type === 'action' || step.type === 'blinds') && (
              <>
                <span className="replay-action-player">
                  {step.playerStates.find((p) => p.seatIndex === step.activeSeat)?.name || 'Player'}
                </span>
                <span className="replay-action-text">
                  {plainActionText(step.playerStates.find((p) => p.seatIndex === step.activeSeat)?.currentAction)}
                  {/* F3 — an action the turn clock took: '(timed out)' / '(away)'. */}
                  {autoActionNote(step)}
                </span>
              </>
            )}
            {/* one line per winner (all his pots); his hand only when he showed it, never
                'with Won by fold' for an uncontested pot (utils/lastHands winnersOf) */}
            {step.type === 'showdown' && winners.map((w) => (
              <span key={w.seat}>
                <span className="replay-action-player">{w.name}</span>
                <span className="replay-action-text"> took </span>
                <span className="replay-action-amount">{w.amount.toLocaleString('en-US')}</span>
                {w.handName && <span className="replay-action-text"><HandWords text={withHand(w.handName)} /></span>}
              </span>
            ))}
          </div>
        </div>
      </div>

      {/* Timeline */}
      <div className="replay-timeline">
        <div className="replay-timeline-bar">
          <div className="replay-timeline-progress" style={{ width: `${progressPct}%` }} />
        </div>
        <div className="replay-timeline-dots">
          {steps.map((_, i) => (
            <div
              key={i}
              className={`replay-timeline-dot ${i < currentStep ? 'passed' : ''} ${i === currentStep ? 'current' : ''}`}
              onClick={() => { setPlaying(false); setCurrentStep(i); }}
            />
          ))}
        </div>
        <div className="replay-step-counter">Step {currentStep + 1} / {steps.length}</div>
      </div>

      {/* Controls */}
      <div className="replay-controls">
        <button className="replay-btn" onClick={handleStepBack} disabled={currentStep === 0}>
          &laquo; Back
        </button>
        {playing ? (
          <button className="replay-btn active" onClick={handlePause}>Pause</button>
        ) : (
          <button className="replay-btn" onClick={handlePlay}>Play</button>
        )}
        <button className="replay-btn" onClick={handleStepForward} disabled={currentStep >= steps.length - 1}>
          Next &raquo;
        </button>

        <div className="replay-speed-group">
          {[1, 2, 4].map((s) => (
            <button
              key={s}
              className={`replay-speed-btn ${speed === s ? 'active' : ''}`}
              onClick={() => setSpeed(s)}
            >
              {s}x
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
