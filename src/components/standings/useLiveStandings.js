/**
 * The standings of the event he plays (or watches), for the table screen
 * (2026-12-29). GameHUD calls it with the SHOWN table (shownTableStore: a hand
 * that is still being turned over is not over yet) and gets everything the
 * button, the small board and the list need.
 */
import { useEffect, useMemo, useState } from 'react';
import { liveStandings, newestCount, ownBust, standingsButton, standingsEventOf } from '../../utils/liveStandings';
import { closeStandings, openStandings, useLiveStandingsStore, watchStandings } from '../../store/liveStandingsStore';

const NOTHING_YET = { top: '', bottom: '', label: 'Standings' };

/** This runs inside the table screen: what cannot be read is not there, it never takes the table down. */
function readable(read, otherwise) {
  try {
    return read();
  } catch (e) {
    console.error('[standings] not read:', e);
    return otherwise;
  }
}

/**
 * { eventId, model, key: {top, bottom, label}, event, clock, count, bust, open,
 *   slow, onOpen, onClose } - eventId null at every table that has no standings
 * (cash, Sit & Go, private): then nothing is asked and nothing is drawn.
 * count / bust: the numbers for the table's own strip and bust line while the
 * standings know them better (newestCount, ownBust); null = the table's own.
 */
export function useLiveStandings({ gameState, clock, ownName }) {
  const eventId = readable(() => standingsEventOf(gameState), null)?.tournamentId ?? null;
  useEffect(() => (eventId ? watchStandings(eventId) : undefined), [eventId]);

  const answer = useLiveStandingsStore((s) => s.answer);
  const openNow = useLiveStandingsStore((s) => s.open);
  const slow = useLiveStandingsStore((s) => s.slow);

  // (the table's clock is a new object with every frame: only its numbers count)
  const { playersLeft = null, entries = null, avgStack = null, sb = null, bb = null, level = null } = clock || {};
  const numbers = useMemo(() => (clock ? { playersLeft, entries, avgStack, sb, bb, level } : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [!!clock, playersLeft, entries, avgStack, sb, bb, level]);
  const mine = answer && eventId && String(answer.tournamentId) === String(eventId) ? answer : null;
  const model = useMemo(() => (mine ? readable(() => liveStandings(mine, { ownName, clock: numbers }), null) : null), [mine, ownName, numbers]);
  const key = useMemo(() => readable(() => standingsButton(model, numbers), NOTHING_YET), [model, numbers]);
  const bust = useMemo(() => ownBust(model), [model]);
  const [newest, setNewest] = useState(null);
  const now = newestCount(newest, numbers, model);
  if (now !== newest) setNewest(now); // (this same render again, before anything is drawn)

  return {
    eventId,
    model,
    key,
    event: mine && mine.event && typeof mine.event === 'object' ? mine.event : null,
    clock: numbers,
    count: now.count,
    bust,
    open: !!eventId && openNow,
    slow,
    onOpen: openStandings,
    onClose: closeStandings,
  };
}
