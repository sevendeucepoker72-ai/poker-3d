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
import { buildLastHands, revealWait, turnSecondsLeft, turnToShow } from '../../utils/lastHands';

const NONE = [];
const clock = () => Date.now();

/**
 * His hands, oldest first (utils/lastHands buildLastHands). `on` false (a
 * shared link: a visitor's own hands have no business there) = none.
 * The table's list is cleared by Back to Lobby and holds 20; the lobby hand
 * log keeps his hands through that, a table move and a reconnect.
 * An all-in hand of a tournament joins the list when its board is turned over
 * on the table, not when the record comes in (revealWait).
 */
export function useLastHands(on = true) {
  const tableRecords = useTableStore((s) => (on ? s.handHistories : NONE));
  const shownCards = useTableStore((s) => (on ? s.shownCards : null));
  const logRecords = useProgressStore((s) => (on ? s.handLog : NONE));
  const myName = useGameStore((s) => (on ? s.playerName : ''));
  const [shown, setShown] = useState(0); // counts the held hands let go
  const entries = useMemo(
    () => (on && shown >= 0 ? buildLastHands({ tableRecords, logRecords, myName, shownCards, now: clock() }) : NONE),
    [on, tableRecords, logRecords, myName, shownCards, shown],
  );
  useEffect(() => {
    const now = clock();
    const wait = Math.max(0, ...logRecords.slice(-8).map((r) => revealWait(r, now)));
    if (!wait) return undefined;
    const t = setTimeout(() => setShown((n) => n + 1), wait + 30);
    return () => clearTimeout(t);
  }, [logRecords, shown]);
  return { entries, myName };
}

/**
 * His turn: { mine, startedAt, timeoutMs, seconds, elsewhere } (`seconds` null
 * = no clock known; `elsewhere` = at another table he plays, not the one on
 * screen: only while its clock still runs, a table he no longer hears from
 * must not hold the screen).
 */
export function useOwnTurn(on = true) {
  const gameState = useTableStore((s) => (on ? s.gameState : null));
  const activeTables = useTableStore((s) => (on ? s.activeTables : null));
  const skew = useTimerStore((s) => s.clockSkewMs);
  const { mine, startedAt, timeoutMs, elsewhere = false } = useMemo(() => turnToShow(gameState, activeTables), [gameState, activeTables]);
  const [now, setNow] = useState(() => serverNow());
  useEffect(() => {
    if (!mine) return undefined;
    const t = setInterval(() => setNow(serverNow()), 250);
    return () => clearInterval(t);
  }, [mine, startedAt, skew]);
  const seconds = turnSecondsLeft({ mine, startedAt, timeoutMs }, now);
  return { mine: mine && !(elsewhere && !(seconds > 0)), startedAt, timeoutMs, seconds, elsewhere };
}
