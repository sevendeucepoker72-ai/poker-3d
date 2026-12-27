/**
 * PlayCard - the table's own playing card for the Last Hand screens
 * (2026-12-27): the white face of the board and of his hole cards (rank over
 * suit), at any size (`--lh-cw`, set by the size class), in the colours he
 * chose: normal, four-colour or colour-blind (cardUtils.getCardColor). The old
 * replay drew dark spades on a dark blue chip.
 */
import { Fragment, useSyncExternalStore } from 'react';
import { SUIT_INDEX_TO_SYMBOL, SUIT_SYMBOLS, getCardColor, serverRankDisplay } from '../../utils/cardUtils';
import { loadSettings, SETTINGS_EVENT } from '../../services/settingsPrefs';
import { cardWords } from '../../utils/lastHands';

const subscribe = (cb) => {
  window.addEventListener(SETTINGS_EVENT, cb);
  return () => window.removeEventListener(SETTINGS_EVENT, cb);
};
// one string for both settings, so a change of either draws the cards again
const deckOf = () => {
  try { const s = loadSettings(); return `${s.colorBlindMode ? 'cb' : ''}|${s.fourColorDeck ? '4' : ''}`; } catch { return '|'; }
};
const useColorBlind = () => useSyncExternalStore(subscribe, deckOf, () => '|').startsWith('cb');

/** '3-card hand (7-high)': a line never breaks inside '7-high' or a low like '1-2-3-6-7'. */
export const HandWords = ({ text }) => String(text).split(' ').map((w, i) => (
  <Fragment key={i}>{i > 0 && ' '}{w.includes('-') ? <span className="lasth-nobreak">{w}</span> : w}</Fragment>
));

/** `card` null = a face-down card; `best` = one of the five that won (gold edge). */
export default function PlayCard({ card, size = 'md', best = false, dim = false }) {
  const colorBlind = useColorBlind();
  if (!card) return <span className={`lh-card lh-card--${size} lh-card--back`} aria-hidden="true" />;
  const symbol = typeof card.suit === 'number' ? SUIT_INDEX_TO_SYMBOL[card.suit] : (SUIT_SYMBOLS[card.suit] || '');
  return (
    <span
      className={`lh-card lh-card--${size}${best ? ' lh-card--best' : ''}${dim ? ' lh-card--dim' : ''}`}
      style={{ color: getCardColor(card.suit, colorBlind) }}
      role="img"
      aria-label={cardWords(card)}
    >
      <span className="lh-card__rank">{typeof card.rank === 'number' ? serverRankDisplay(card.rank) : card.rank}</span>
      <span className="lh-card__suit">{symbol}</span>
    </span>
  );
}
