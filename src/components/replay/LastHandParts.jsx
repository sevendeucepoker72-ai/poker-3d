/**
 * The parts of the Last Hand screen (2026-12-27): the strip of hands, the
 * result, and what happened street by street. Each only draws an entry of
 * utils/lastHands.js; none of them decides anything.
 */
import { Fragment, memo, useEffect, useRef } from 'react';
import PlayCard, { HandWords } from './PlayCard';
import {
  chips, endingLines, isBest, isBoardGame, playersOf, resultParts, sidePotsOf, stakesText, streetsOf, stripAmount, stripWords, whereAndWhen, winningCards,
} from '../../utils/lastHands';

const cardKey = (c, i) => `${c.rank}-${c.suit}-${i}`;

/** One tap per hand: its number, his cards, what it did to his stack. Oldest left, newest right. */
export const HandStrip = memo(function HandStrip({ items, openKey, newKeys, onPick }) {
  const box = useRef(null);
  // the open hand is always in view: on opening, on Older / Newer, and when a
  // hand is added on the right (the strip never jumps away from it)
  useEffect(() => {
    const el = box.current;
    const chip = el && el.querySelector('[aria-current="true"]');
    if (!chip) return;
    const left = chip.offsetLeft - (el.clientWidth - chip.offsetWidth) / 2;
    if (typeof el.scrollTo === 'function') el.scrollTo({ left, behavior: 'auto' });
    else el.scrollLeft = left;
  }, [openKey, items.length]);
  return (
    <div className="lasth-strip" ref={box} role="group" aria-label="Your hands, newest last">
      {items.map((e) => {
        const amount = stripAmount(e);
        const cards = e.mine && Array.isArray(e.mine.holeCards) ? e.mine.holeCards : [];
        const isOpen = e.key === openKey;
        const fresh = !isOpen && newKeys.includes(e.key);
        return (
          <button
            key={e.key}
            type="button"
            className={`lasth-chip lasth-chip--${amount.tone}${isOpen ? ' lasth-chip--open' : ''}${fresh ? ' lasth-chip--new' : ''}`}
            aria-current={isOpen ? 'true' : undefined}
            aria-label={`${stripWords(e)}${fresh ? ', new' : ''}`}
            onClick={() => onPick(e)}
          >
            <span className="lasth-chip__n">{fresh ? 'New' : (e.own ? e.n : '')}</span>
            <span className={`lasth-chip__cards${cards.length > 2 ? ' lasth-chip__cards--many' : ''}`} aria-hidden="true">
              {cards.length > 0
                ? cards.map((c, i) => <PlayCard key={cardKey(c, i)} card={c} size="xs" />)
                : <><PlayCard card={null} size="xs" /><PlayCard card={null} size="xs" /></>}
            </span>
            <span className="lasth-chip__amt">{amount.text}</span>
          </button>
        );
      })}
    </div>
  );
});

function Board({ rec, best }) {
  const board = Array.isArray(rec.communityCards) ? rec.communityCards.filter(Boolean) : [];
  if (!board.length && !isBoardGame(rec)) return null; // Stud / Draw: no board at all
  if (!board.length) return <div className="lasth-noboard">The hand ended before the flop</div>;
  return (
    <div className="lasth-board" role="group" aria-label="The board">
      {board.map((c, i) => <PlayCard key={cardKey(c, i)} card={c} size="xl" best={isBest(best, c)} />)}
      {Array.from({ length: Math.max(0, 5 - board.length) }, (_, i) => <span key={`none-${i}`} className="lh-card lh-card--xl lh-card--none" aria-hidden="true" />)}
    </div>
  );
}

function PlayerRow({ r, best }) {
  // what the hand did to his stack; an old record without stacks: what he took
  const net = typeof r.net === 'number' ? r.net : (r.won ? r.amount : 0);
  const amount = net > 0 ? `+${chips(net)}` : net < 0 ? `-${chips(-net)}` : '';
  return (
    <li className={`lasth-row${r.won ? ' lasth-row--won' : ''}${r.me ? ' lasth-row--me' : ''}${r.folded ? ' lasth-row--folded' : ''}${r.cards && r.cards.length > 4 ? ' lasth-row--wide' : r.cards && r.cards.length > 2 ? ' lasth-row--many' : ''}`}>
      <span className="lasth-row__cards">
        {r.cards
          ? r.cards.map((c, i) => <PlayCard key={cardKey(c, i)} card={c} size="md" best={r.won && r.shown && isBest(best, c)} />)
          : <><PlayCard card={null} size="md" /><PlayCard card={null} size="md" /></>}
      </span>
      <span className="lasth-row__text">
        <span className="lasth-row__name">
          <span className="lasth-row__who">{r.me ? 'You' : r.name}</span>
          {r.tags.map((t) => <span key={t} className={`lasth-tag${t === 'Dealer' ? ' lasth-tag--dealer' : ''}`}>{t}</span>)}
        </span>
        {(r.note || r.showedAfter) && (
          <span className={`lasth-row__note${r.handName ? ' lasth-row__note--hand' : ''}`}>
            <HandWords text={[r.note, r.showedAfter ? 'showed after' : ''].filter(Boolean).join(', ')} />
          </span>
        )}
      </span>
      {amount && <span className="lasth-row__amt">{amount}</span>}
    </li>
  );
}

/** 'Riley K., Morgan T., Quinn D.': a line never breaks inside a name. */
const Names = ({ names }) => names.map((n, i) => (
  <Fragment key={i}>{i > 0 && ' '}<span className="lasth-nobreak">{n}{i < names.length - 1 && ','}</span></Fragment>
));

/** The result at a glance: the big line, the board, who won with what, his own cards. */
export const HandResult = memo(function HandResult({ entry, now }) {
  const rec = entry.rec;
  const line = resultParts(entry);
  const best = winningCards(rec);
  const { rows, folded, satOut } = playersOf(entry);
  const pots = sidePotsOf(rec, entry.mine ? entry.mine.seat : -1);
  const stakes = stakesText(rec);
  const small = whereAndWhen(rec, now);
  return (
    <section className={`lasth-result lasth-tone--${line.tone}`} aria-label="The result">
      <div className="lasth-line-box">
        <div className="lasth-headline">{line.headline}</div>
        {line.parts.length > 0 && (
          <div className="lasth-detail">
            {line.parts.map((t, i) => <Fragment key={t}>{i > 0 && ' '}<span>{t}{i < line.parts.length - 1 && '.'}</span></Fragment>)}
          </div>
        )}
      </div>
      <Board rec={rec} best={best} />
      <ul className="lasth-rows">
        {rows.map((r) => <PlayerRow key={r.seat} r={r} best={best} />)}
      </ul>
      {pots.length > 0 && (
        <ul className="lasth-pots" aria-label="The pots">
          {pots.map((p) => (
            <li key={p.label} className="lasth-pot">
              <span className="lasth-pot__label">{p.label}</span>
              <span className="lasth-pot__amt">{chips(p.amount)}</span>
              <span className="lasth-pot__who">
                {p.winners.map((w) => `${w.me ? 'You' : w.name}${p.winners.length > 1 && w.amount !== null ? ` ${chips(w.amount)}` : ''}`).join(', ')}
              </span>
            </li>
          ))}
        </ul>
      )}
      {folded.length > 0 && (
        <p className="lasth-quiet"><span className="lasth-quiet__k">Folded</span> <Names names={folded.map((r) => (r.tags.includes('Dealer') ? `${r.name} (dealer)` : r.name))} /></p>
      )}
      {satOut.length > 0 && (
        <p className="lasth-quiet"><span className="lasth-quiet__k">Sat out</span> <Names names={satOut} /></p>
      )}
      {(stakes || small.length > 0) && (
        <p className="lasth-meta">{[stakes, ...small].filter(Boolean).map((t) => <span key={t}>{t}</span>)}</p>
      )}
    </section>
  );
});

/** What happened: Preflop / Flop / Turn / River with the new cards, the pot and one short line per action. */
export const HandStory = memo(function HandStory({ entry }) {
  const streets = streetsOf(entry);
  const end = endingLines(entry);
  if (!streets.length && !end.length) return null;
  return (
    <section className="lasth-story" aria-label="What happened">
      <h3 className="lasth-story__title">What happened</h3>
      {streets.map((s) => (
        <div key={s.key} className="lasth-street">
          <div className="lasth-street__head">
            <span className="lasth-street__name">{s.title}</span>
            {s.cards.length > 0 && (
              <span className="lasth-street__cards">{s.cards.map((c, i) => <PlayCard key={cardKey(c, i)} card={c} size="sm" />)}</span>
            )}
            {s.pot > 0 && <span className="lasth-street__pot">Pot {chips(s.pot)}</span>}
          </div>
          {s.quiet && <div className="lasth-act lasth-act--quiet">{s.quiet}</div>}
          {s.lines.map((l, i) => (
            <div key={i} className={`lasth-act lasth-act--${l.tone}${l.me ? ' lasth-act--me' : ''}`}>
              <span className="lasth-act__who">{l.who}</span>
              <span className="lasth-act__what">{l.text}</span>
            </div>
          ))}
        </div>
      ))}
      <div className="lasth-street lasth-street--end">
        {end.map((l) => (
          <div key={l.seat} className={`lasth-act lasth-act--end${l.me ? ' lasth-act--me' : ''}`}>
            <span><b>{l.who}</b> {l.text}</span>
          </div>
        ))}
      </div>
    </section>
  );
});
