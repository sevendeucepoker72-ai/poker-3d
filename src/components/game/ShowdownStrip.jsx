/**
 * 2026-12-27 (owner: "the end of hand thing is sometimes way too fast and
 * people can't see what happened") - the showdown result as a strip along the
 * bottom of the screen. It was a sheet over a 75% black screen, so nobody ever
 * saw the board it was about. Everything the sheet said is still here: each pot
 * with its winner, hand name, amount and five cards, every shown hand, the
 * player's own mucked note, the other mucked hands and the Split Pot line.
 *
 * It never covers the board: it is as tall as its lines need, at most from
 * the board's lower edge to the bottom of the screen (more lines scroll), and
 * the table behind it is not dimmed. A tap on it (or Esc) puts it away.
 */
import { useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { useShownTableStore, handEndNow } from '../../store/shownTableStore';
import { TABLE_GEOMETRY_EVENT } from './useTableGeometry';
import './ShowdownStrip.css';

const GAP = 8;
const MIN_HEIGHT = 120;

/** The room under the board, in px (null = no board measured: the CSS default). */
function roomUnderBoard() {
  if (typeof document === 'undefined') return null;
  const board = document.querySelector('.hud-community');
  const box = board ? board.getBoundingClientRect() : null;
  if (!box || box.height <= 0) return null;
  const vv = window.visualViewport?.height;
  const height = Math.min(window.innerHeight, vv && vv > 0 ? vv : window.innerHeight);
  return Math.max(MIN_HEIGHT, Math.floor(height - box.bottom - GAP));
}

/**
 * The quiet line that runs out as the next hand comes: drawn by CSS alone, from
 * the moment the winner is shown to the end of the window. Nothing where the
 * hand end is not timed, for a hand joined half way (nobody knows how long is
 * left), or with reduced motion.
 */
export function HandEndLine() {
  const startedAt = useShownTableStore((s) => s.startedAt);
  const resultAt = useShownTableStore((s) => s.resultAt);
  const totalMs = useShownTableStore((s) => s.totalMs);
  const style = useMemo(() => {
    if (startedAt === null || totalMs <= 0) return null;
    const span = Math.max(1, totalMs - resultAt);
    return {
      animationDuration: `${span}ms`,
      animationDelay: `${Math.round(resultAt - (handEndNow() - startedAt))}ms`,
    };
  }, [startedAt, resultAt, totalMs]);
  if (!style) return null;
  return <span className="hand-end-line" aria-hidden="true"><i key={startedAt} style={style} /></span>;
}

/**
 * pots    [{ label, rows: [{ key, name, handName, amount, cards }] }]
 * hands   [{ key, name, cards, handName, won, note }]
 * mucked  [{ key, name, text }]
 * waiting true = the shown cards are not here yet
 * banner  the Split Pot line (or null); footer: extra buttons (Show Hand / Muck)
 */
export default function ShowdownStrip({ pots, hands, mucked, waiting, banner, footer, onClose }) {
  const [room, setRoom] = useState(null);

  useLayoutEffect(() => {
    let raf = 0;
    const read = () => { raf = 0; setRoom(roomUnderBoard()); };
    const schedule = () => { if (!raf) raf = requestAnimationFrame(read); };
    read();
    window.addEventListener('resize', schedule);
    window.addEventListener('orientationchange', schedule);
    window.addEventListener(TABLE_GEOMETRY_EVENT, schedule);
    return () => {
      if (raf) cancelAnimationFrame(raf);
      window.removeEventListener('resize', schedule);
      window.removeEventListener('orientationchange', schedule);
      window.removeEventListener(TABLE_GEOMETRY_EVENT, schedule);
    };
  }, []);

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div
      className="showdown-strip"
      role="region"
      aria-label="Showdown result"
      style={room ? { maxHeight: room } : undefined}
      onClick={onClose}
    >
      <HandEndLine />
      <div className="sds-head">
        <span className="sds-title">Showdown</span>
        {banner}
        <button type="button" className="sds-close" onClick={(e) => { e.stopPropagation(); onClose(); }}>Tap to close</button>
      </div>
      <div className="sds-body">
        <div className="sds-pots">
          {pots.map((pot) => (
            <div key={pot.key} className="sds-pot">
              {pot.rows.map((row) => (
                <div key={row.key} className="sds-win">
                  <div className="sds-win-top">
                    {pot.label ? <span className="sds-pot-label">{pot.label}</span> : <span className="sds-badge">{row.badge}</span>}
                    <span className="sds-win-name">{row.name}</span>
                    <span className="sds-win-amount">+{row.amount.toLocaleString()} chips</span>
                  </div>
                  <div className="sds-win-hand">
                    {row.handName && <span className="sds-win-handname">{row.handName}</span>}
                    {row.cards && <span className="sds-cards">{row.cards}</span>}
                  </div>
                </div>
              ))}
            </div>
          ))}
        </div>
        <div className="sds-hands">
          {waiting && <div className="sds-hand sds-waiting">Waiting for cards to reveal...</div>}
          {hands.map((h) => (
            <div key={h.key} className={`sds-hand${h.won ? ' sds-hand--won' : ''}`}>
              <span className="sds-hand-name">{h.name}</span>
              <span className="sds-cards">{h.cards}</span>
              <span className="sds-hand-eval">{h.handName}</span>
              {h.note && <span className="sds-note">{h.note}</span>}
            </div>
          ))}
          {mucked.map((m) => (
            <div key={m.key} className="sds-hand showdown-hand-mucked">
              <span className="sds-hand-name">{m.name}</span>
              <span className="sds-hand-eval sds-muck">{m.text}</span>
            </div>
          ))}
        </div>
      </div>
      {footer}
    </div>
  );
}
