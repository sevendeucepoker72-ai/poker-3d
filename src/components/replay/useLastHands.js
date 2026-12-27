/**
 * The Last Hand screen's live inputs (2026-12-27): his hands from the two
 * lists the app already keeps, and his turn at the table on screen. All the
 * decisions are in utils/lastHands.js (pure, tested in Node).
 */
import { useEffect, useMemo, useState } from 'react';
import { useTableStore } from '../../store/tableStore';
import { useProgressStore } from '../../store/progressStore';
import { useGameStore } from '../../store/gameStore';
import { useTimerStore, serverNow } from '../../store/timerStore';
import { buildLastHands, ownTurnOf, turnSecondsLeft } from '../../utils/lastHands';

const NONE = [];

/**
 * His hands, oldest first (utils/lastHands buildLastHands). `on` false (a
 * shared link: a visitor's own hands have no business there) = none.
 * The table's list is cleared by Back to Lobby and holds 20; the lobby hand
 * log keeps his hands through that, a table move and a reconnect.
 */
export function useLastHands(on = true) {
  const tableRecords = useTableStore((s) => (on ? s.handHistories : NONE));
  const shownCards = useTableStore((s) => (on ? s.shownCards : null));
  const logRecords = useProgressStore((s) => (on ? s.handLog : NONE));
  const myName = useGameStore((s) => (on ? s.playerName : ''));
  const entries = useMemo(
    () => (on ? buildLastHands({ tableRecords, logRecords, myName, shownCards }) : NONE),
    [on, tableRecords, logRecords, myName, shownCards],
  );
  return { entries, myName };
}

/** His turn at the table on screen: { mine, startedAt, timeoutMs, seconds } (`seconds` null = no clock known). */
export function useOwnTurn(on = true) {
  const gameState = useTableStore((s) => (on ? s.gameState : null));
  const skew = useTimerStore((s) => s.clockSkewMs);
  const { mine, startedAt, timeoutMs } = useMemo(() => ownTurnOf(gameState), [gameState]);
  const [now, setNow] = useState(() => serverNow());
  useEffect(() => {
    if (!mine) return undefined;
    const t = setInterval(() => setNow(serverNow()), 250);
    return () => clearInterval(t);
  }, [mine, startedAt, skew]);
  return { mine, startedAt, timeoutMs, seconds: turnSecondsLeft({ mine, startedAt, timeoutMs }, now) };
}
