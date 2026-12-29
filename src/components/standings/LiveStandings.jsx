/**
 * The standings while he plays (2026-12-29, owner: "When people are playing in
 * league or the weekly qualifier they want to know the standings while they
 * play. It should show").
 *
 *  - StandingsKey    the button on the table, always there at an Online League or
 *                    qualifier table: "4th / of 14". Right of the menu key, so it
 *                    covers nothing (LiveStandings.css; the skin's `app-h-st` flag
 *                    makes the room for it).
 *  - StandingsBoard  the first places and his own, always open on the table, where
 *                    a computer (or a big tablet) has the room for it: it measures
 *                    the seats and stays away when there is none.
 *  - StandingsSheet  the list: his own line, who is still in, who is out, and on a
 *                    league night the season's points. Like the Last Hand screen it
 *                    never costs him his turn: it closes when his turn starts.
 *
 * What is shown comes from utils/liveStandings.js and utils/standingsBoard.js (pure,
 * tested in Node), asked for by store/liveStandingsStore.js; an answer that
 * would give away a hand still being turned over waits for the winner there.
 */
import { Component, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ordinal, seatsForTopText } from '../../utils/qualifierList';
import { focusIntoDialog, restoreFocusTo, trapTabKey } from '../../utils/dialogFocus';
import { turnStart, turnStep } from '../../utils/lastHands';
import { miniRows } from '../../utils/liveStandings';
import {
  bbText, boardFit, boardStep, chipsShare, chipsText, seasonCard, seasonTitle, seatLineAfter, seatsText, shortChipsText,
  standingsCard, standingsSubline,
} from '../../utils/standingsBoard';
import { loadLeagueBoard } from '../../services/leagueBoard';
import { cinematicEnabled } from '../scene/cinematicSkin';
import { TABLE_GEOMETRY_EVENT } from '../game/useTableGeometry';
import { TurnNotice } from '../replay/HandReplayViewer';
import { useOwnTurn } from '../replay/useLastHands';
import { LATE_TAP_MS, lastHandOpened, stopLateTaps } from '../replay/lastHandScreen';
import './LiveStandings.css';

/** The table never goes down with the standings: a part that fails is not drawn. */
class Quiet extends Component {
  constructor(props) {
    super(props);
    this.state = { failed: false };
  }

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error) {
    console.error('[standings] not drawn:', error);
  }

  render() {
    return this.state.failed ? null : this.props.children;
  }
}

/** Three steps with the first place on top. */
function PodiumIcon() {
  return (
    <svg viewBox="0 0 32 32" width="28" height="28" aria-hidden="true" focusable="false">
      <rect x="4" y="16" width="7.4" height="10" rx="1.2" fill="#a9c6e6" />
      <rect x="12.3" y="10" width="7.4" height="16" rx="1.2" fill="#ffd24a" />
      <rect x="20.6" y="19" width="7.4" height="7" rx="1.2" fill="#7fb4e6" />
      <path d="M16 3.2l1.1 2.3 2.5.3-1.9 1.7.5 2.5L16 8.8 13.8 10l.5-2.5-1.9-1.7 2.5-.3z" fill="#ffe9a8" />
    </svg>
  );
}

function Crown({ label = 'Chip leader' }) {
  return (
    <svg className="standings-crown" viewBox="0 0 24 18" width="18" height="14" role="img" aria-label={label}>
      <path d="M2 4.5l5 4.2L12 1.5l5 7.2 5-4.2-1.8 11H3.8z" fill="#ffd24a" stroke="#7a5a10" strokeWidth="0.8" strokeLinejoin="round" />
    </svg>
  );
}

// ── The button on the table ────────────────────────────────────────────────

export function StandingsKey(props) {
  return props.view.eventId ? <Quiet><Key {...props} /></Quiet> : null;
}

function Key({ view, onOpen }) {
  const { top, bottom, label } = view.key;
  return (
    <button type="button" className="standings-btn" onClick={onOpen} aria-label={label} title="Standings" aria-haspopup="dialog" data-feature="live-standings">
      {top ? (
        <>
          <b className={`standings-btn__top${top.length > 4 ? ' standings-btn__top--long' : ''}`}>{top}</b>
          <span className="standings-btn__bottom">{bottom}</span>
        </>
      ) : <PodiumIcon />}
    </button>
  );
}

// ── The small board on a computer ──────────────────────────────────────────

// What the board must not touch: the seats (their circle, name plate, cards), the
// top bar's lines and whatever stands on the table's left side.
const IN_THE_WAY = '.table2d-scene .seat-pod__avatar-wrap, .table2d-scene .seat-pod__nameplate, .table2d-scene .seat-pod__cards, '
  + '.table2d-scene .seat-pod__label, .table2d-scene .seat-pod__sit-btn, .hud .app-strip__panel, .hud .app-top > .app-info, .hud .app-ticker, '
  + '.hud .hud-bottom, .hud .session-tracker, .hud .app-spectator-banner, .hud .hud-nameplate-me, .hud .hud-cards-floating';

// The seats it stands beside keep room for what shows there now and then, so the board does
// not cover it and does not change with it: the action bubble, the chips won or lost and the
// WINNER tag over the seat's circle, the dealer button at its side.
const SEATS_BESIDE = '.table2d-scene .seat-pod--ring-l:not(.seat-pod--hero) .seat-pod__avatar-wrap';
const withItsTags = ({ x, y, w, h }) => ({ x: x - 24, y: y - 36, w: w + 48, h: h + 36 });

const boxOf = (el) => {
  const r = el.getBoundingClientRect();
  return { x: r.left, y: r.top, w: r.width, h: r.height };
};

/** The table's oval (its rim) as boxes: the board stays off the wood too. */
function ovalBoxes() {
  const felt = document.querySelector('.table2d-scene .table2d-felt');
  if (!felt) return [];
  const { x, y, w, h } = boxOf(felt);
  if (!(w > 0) || !(h > 0)) return [];
  const boxes = [];
  const steps = 24;
  for (let i = 0; i < steps; i++) {
    const top = y + (h / 2) * (i / steps);
    const up = (y + h / 2 - (top + h / 2 / steps)) / (h / 2); // 1 at the top, 0 in the middle
    const half = 0.43 * w * Math.sqrt(Math.max(0, 1 - up * up));
    const left = x + 0.43 * w - half;
    boxes.push({ x: left, y: top, w: Math.max(1, x + w - left), h: h / 2 / steps });
  }
  return boxes;
}

/** Where the board fits now: { left, top, width, rows } or null. */
function measureBoard(need) {
  const menu = document.querySelector('.hud .hud-options-wrapper');
  if (!menu) return null;
  const m = boxOf(menu);
  if (!(m.w > 0)) return null;
  const top = Math.round(m.y + m.h + 10);
  const left = Math.round(m.x);
  const boxes = [...document.querySelectorAll(IN_THE_WAY)].map(boxOf)
    .concat([...document.querySelectorAll(SEATS_BESIDE)].map(boxOf).map(withItsTags), ovalBoxes());
  const fit = boardFit({ x: left, y: top, bottom: window.innerHeight || 0 }, boxes, need);
  return fit ? { left, top, ...fit } : null;
}

/**
 * `tableKey` / `seatsKey` / `handKey`: the table, the taken seats and the hand on
 * screen. For one table and one window size the board only gets smaller while things
 * move (utils/standingsBoard.js boardStep); once they stand still - a little into each
 * hand, half a second after the window or the felt changed - it takes the room there is.
 */
export function StandingsBoard(props) {
  return cinematicEnabled && props.view.eventId ? <Quiet><Board {...props} /></Quiet> : null;
}

function Board({ view, onOpen, tableKey, seatsKey, handKey }) {
  const { model } = view;
  const need = model && !model.finished && !model.even ? model.rows.length : 0;
  const on = need > 1;
  const [place, setPlace] = useState(null);
  const kept = useRef({ key: '', place: null });
  const needRef = useRef(need);
  useEffect(() => { needRef.current = need; }, [need]);

  useLayoutEffect(() => {
    if (!on) return undefined;
    let raf = 0;
    let settled = false;
    const measure = () => {
      raf = 0;
      const key = `${window.innerWidth}x${window.innerHeight}|${tableKey}|${seatsKey}`;
      const was = kept.current.key === key ? kept.current.place : null;
      // (his opened session panel lies over the board and goes again: it takes no room)
      if (was && document.querySelector('.hud .session-tracker-panel')) return;
      const next = boardStep(was, measureBoard(needRef.current), settled);
      settled = false;
      kept.current = { key, place: next };
      setPlace((p) => (JSON.stringify(p) === JSON.stringify(next) ? p : next));
    };
    const soon = () => { if (!raf) raf = requestAnimationFrame(measure); };
    const still = () => { settled = true; soon(); };
    let after = 0;
    const moved = () => { soon(); clearTimeout(after); after = setTimeout(still, 500); };
    soon();
    // (the seats are measured and moved after the first frames; the cards come later)
    const again = [150, 500, 1300].map((ms) => setTimeout(soon, ms)).concat(setTimeout(still, 2600));
    window.addEventListener('resize', moved);
    window.addEventListener('orientationchange', moved);
    window.addEventListener(TABLE_GEOMETRY_EVENT, moved);
    return () => {
      if (raf) cancelAnimationFrame(raf);
      again.forEach(clearTimeout);
      clearTimeout(after);
      window.removeEventListener('resize', moved);
      window.removeEventListener('orientationchange', moved);
      window.removeEventListener(TABLE_GEOMETRY_EVENT, moved);
    };
  }, [on, tableKey, seatsKey, handKey]);

  const rows = useMemo(() => (on && place ? miniRows(model, place.rows) : []), [on, place, model]);
  if (!on || !place || !rows.length) return null;
  return (
    <button
      type="button"
      className="standings-mini"
      style={{ left: place.left, top: place.top, width: place.width }}
      onClick={onOpen}
      title="Open the standings"
      aria-label={`${view.key.label}. Open the list`}
      aria-haspopup="dialog"
    >
      <span className="standings-mini__head"><b>Standings</b><span>{model.left} left</span></span>
      {rows.map((r) => (r.gap
        ? <span key={r.key} className="standings-mini__gap" aria-hidden="true"><i /><i /><i /></span>
        : (
          <span key={r.key} className={`standings-mini__row${r.you ? ' standings-mini__row--you' : ''}`}>
            <span className="standings-mini__place">{r.place}</span>
            <span className="standings-mini__name">{r.name}</span>
            <span className="standings-mini__chips">{shortChipsText(r.chips)}</span>
          </span>
        )))}
    </button>
  );
}

// ── The list ───────────────────────────────────────────────────────────────

function Card({ card }) {
  if (!card) return null;
  return (
    <div className={`standings-card${card.place ? '' : ' standings-card--plain'}`}>
      {card.place && (
        <div className="standings-card__place" aria-hidden="true">
          <b>{card.place}</b>
          {card.of && <span>{card.of}</span>}
        </div>
      )}
      <div className="standings-card__text">
        <span className={card.place ? 'standings-sr' : 'standings-card__title'}>{card.title}</span>
        {card.facts.length > 0 && <span className="standings-card__facts">{card.facts.map((f) => <b key={f}>{f}</b>)}</span>}
        {card.gap && <span className="standings-card__gap">{card.gap}</span>}
      </div>
    </div>
  );
}

const You = () => <span className="standings-you"> You</span>;

function Row({ row, lead, most, tables, seats }) {
  const share = chipsShare(row.chips, most);
  return (
    <div role="row" className={`standings-row${row.you ? ' standings-row--you' : ''}`} style={share ? { '--share': `${share}%` } : undefined}>
      <span role="cell" className="standings-row__place">
        {row.place ?? '-'}
        {seats && row.seats > 0 && <PlaceSeats n={row.seats} />}
      </span>
      <span role="cell" className="standings-row__who">
        <span className="standings-row__name">
          <span>{row.name}</span>
          {lead && <Crown />}
          {row.you && <You />}
        </span>
      </span>
      {tables && <span role="cell" className="standings-row__table">{row.table ?? ''}</span>}
      <span role="cell" className="standings-row__chips">{chipsText(row.chips)}</span>
      <span role="cell" className="standings-row__bb">{bbText(row.bb).replace(' BB', '')}</span>
    </div>
  );
}

function StillIn({ model }) {
  const tables = model.tables > 1 && model.rows.some((r) => r.table);
  const most = model.rows.reduce((n, r) => Math.max(n, r.chips || 0), 0);
  const line = seatLineAfter(model.rows, model.seatPlaces);
  // (seats under the place number and 7-digit chips need a wider column)
  const wide = `${model.seatPlaces > 0 ? ' standings-table--seats' : ''}${most >= 1000000 ? ' standings-table--big' : ''}`;
  return (
    <div role="table" aria-label="Still in" className={`standings-table${tables ? ' standings-table--tables' : ''}${wide}`}>
      <div role="row" className="standings-head">
        <span role="columnheader">#</span>
        <span role="columnheader">Player</span>
        {tables && <span role="columnheader">Table</span>}
        <span role="columnheader">Chips</span>
        <span role="columnheader">BB</span>
      </div>
      {model.rows.map((r, i) => [
        <Row key={r.key} row={r} lead={r.place === 1} most={most} tables={tables} seats={model.seatPlaces > 0} />,
        i === line ? <div key="seat-line" role="row" className="standings-seatline"><span role="cell">Seat-winning places end here</span></div> : null,
      ])}
    </div>
  );
}

/** What a PLACE wins, under its number; never beside a name, which would say that this player gets it (AGENT.md rule 30). */
const PlaceSeats = ({ n }) => <span className="standings-row__seats"><span className="standings-sr"> wins </span>{seatsText(n)}</span>;

/** Why a player who is out has no place. */
function outText(r) {
  if (r.disqualified) return 'Disqualified';
  return r.pending ? 'Not set yet' : '';
}

function Out({ model }) {
  return (
    <div role="table" aria-label={model.finished ? 'Final places' : 'Out'} className="standings-table standings-table--out">
      {model.out.map((r) => (
        <div key={r.key} role="row" className={`standings-row${r.you ? ' standings-row--you' : ''}`}>
          <span role="cell" className="standings-row__place standings-row__place--text">
            {r.disqualified ? 'DQ' : r.placeText || '-'}
            {r.seats > 0 && <PlaceSeats n={r.seats} />}
          </span>
          <span role="cell" className="standings-row__who">
            <span className="standings-row__name"><span>{r.name}</span>{r.you && <You />}</span>
          </span>
          <span role="cell" className="standings-row__won">{outText(r)}</span>
        </div>
      ))}
    </div>
  );
}

const POINTS_AGAIN_MS = 10 * 1000;
const POINTS_AGAIN_TIMES = 12;

/**
 * The season's board: { state: 'loading' | 'failed' | 'ready', data, again }. When
 * the night is over the master adds its points in a moment: the board is asked for
 * again every 10 s while he looks at it, and the one on screen stays until then.
 */
function useLeagueBoard(leagueId, on, nightOver) {
  const [tries, setTries] = useState(0);
  const [got, setGot] = useState(null); // { leagueId, tries, data } - data null = it failed
  useEffect(() => {
    if (!on || !leagueId) return undefined;
    let live = true;
    let timer = 0;
    let left = nightOver ? POINTS_AGAIN_TIMES : 0;
    const load = () => {
      const show = (data) => {
        if (!live) return;
        setGot((was) => (!data && was && was.data && was.leagueId === leagueId ? was : { leagueId, tries, data }));
        if (left > 0) { left -= 1; timer = setTimeout(load, POINTS_AGAIN_MS); }
      };
      loadLeagueBoard(leagueId, { fresh: nightOver }).then(show, () => show(null));
    };
    load();
    return () => { live = false; clearTimeout(timer); };
  }, [leagueId, on, tries, nightOver]);
  const mine = got && got.leagueId === leagueId && (got.data || got.tries === tries) ? got : null;
  return { state: !mine ? 'loading' : mine.data ? 'ready' : 'failed', data: mine ? mine.data : null, again: () => setTries((n) => n + 1) };
}

function Season({ league }) {
  if (league.state === 'loading') return <p className="standings-say">Getting the league points...</p>;
  if (league.state === 'failed') {
    return (
      <div className="standings-say">
        <p>The league points can&apos;t be shown right now.</p>
        <button type="button" className="standings-again" onClick={league.again}>Try again</button>
      </div>
    );
  }
  const { board } = league.data;
  if (!board.rows.length) return <p className="standings-say">Nobody has points yet this season.</p>;
  const most = board.rows[0].points;
  return (
    <div role="table" aria-label="League points" className="standings-table standings-table--season">
      <div role="row" className="standings-head">
        <span role="columnheader">#</span>
        <span role="columnheader">Player</span>
        <span role="columnheader">Nights</span>
        <span role="columnheader">Points</span>
      </div>
      {board.rows.map((r) => (
        <div key={`${r.rank}-${r.name}`} role="row" className={`standings-row${r.you ? ' standings-row--you' : ''}`} style={{ '--share': `${chipsShare(r.points, most)}%` }}>
          <span role="cell" className="standings-row__place">{r.rank}</span>
          <span role="cell" className="standings-row__who">
            <span className="standings-row__name"><span>{r.name}</span>{r.rank === 1 && <Crown label="First in points" />}{r.you && <You />}</span>
          </span>
          <span role="cell" className="standings-row__table">{r.games}</span>
          <span role="cell" className="standings-row__chips">{chipsText(r.points)}</span>
        </div>
      ))}
    </div>
  );
}

/** The small print under the list. (The server sends a league night's result to the master when its last hand is over.) */
function notesOf(tab, model, event) {
  if (tab === 'season') {
    if (event && event.leaguePoints === false) return [];
    return [model.finished ? "Tonight's points can take a few minutes to show here." : "Tonight's points are added after the last hand."];
  }
  if (model.kind === 'league') return model.prizeLines;
  if (!(model.seatPlaces > 0)) return [];
  const seats = seatsForTopText(model.seatPlaces, event && event.seatPackage);
  return seats ? [`${seats}.`] : [];
}

/**
 * What gets the focus back when the list closes: the control he opened it with - but not
 * after a mouse click. Space is his Check / Call key, and with the focus back on the
 * button it opened the list again.
 */
function openerOf() {
  const el = typeof document !== 'undefined' ? document.activeElement : null;
  try { return el && (el.matches(':focus-visible') || !window.matchMedia('(pointer: fine)').matches) ? el : null; } catch { return el; }
}

/** Is the screen wider than high? A turned phone lays the list out anew. */
function useSideways() {
  const [sideways, setSideways] = useState(() => window.innerWidth > window.innerHeight);
  useEffect(() => {
    const look = () => setSideways(window.innerWidth > window.innerHeight);
    window.addEventListener('resize', look);
    return () => window.removeEventListener('resize', look);
  }, []);
  return sideways;
}

export function StandingsSheet({ view }) {
  const { model, event, clock, slow, onClose } = view;
  const [picked, setPicked] = useState('in');
  const screenRef = useRef(null);
  const bodyRef = useRef(null);

  const leagueId = model && model.kind === 'league' ? model.leagueId : null;
  const tabs = [];
  if (model && !model.finished) tabs.push({ id: 'in', label: 'Still in', n: model.left });
  if (model && (model.finished || model.out.length > 0)) tabs.push({ id: 'out', label: model.finished ? 'Final places' : 'Out', n: model.finished ? 0 : model.out.length });
  if (leagueId) tabs.push({ id: 'season', label: 'League points', n: 0 });
  const tab = tabs.some((t) => t.id === picked) ? picked : (tabs[0] ? tabs[0].id : null);
  const league = useLeagueBoard(leagueId, tab === 'season', !!(model && model.finished));

  // ── His turn comes first (as on the Last Hand screen) ──
  const turn = useOwnTurn(true);
  const { mine: myTurn, startedAt: turnStartedAt } = turn;
  const turnState = useRef(turnStart(turn));
  const closeRef = useRef(onClose);
  useEffect(() => { closeRef.current = onClose; }, [onClose]);
  useEffect(() => {
    const next = turnStep(turnState.current, { mine: myTurn, startedAt: turnStartedAt });
    turnState.current = next;
    if (next.action === 'close') closeRef.current();
  }, [myTurn, turnStartedAt]);
  // Under it lie Fold / Raise / All-In and the bare felt, where a tap checks or calls. It went
  // by itself (his turn, another table on the screen): a tap or a key on its way is for the
  // list. He closed it with a tap: the second one of a double tap is. After Escape he means
  // whatever he does.
  const closedBy = useRef('itself');
  useLayoutEffect(() => () => { if (closedBy.current !== 'escape') stopLateTaps(LATE_TAP_MS, { keys: closedBy.current === 'itself' }); }, []);
  const close = () => { closedBy.current = 'tap'; onClose(); };

  // A notice that goes away by itself (Game Over) waits until this is closed.
  useEffect(() => lastHandOpened(), []);

  // No key reaches the table's hotkeys; Escape closes, Tab stays inside, the
  // arrow and page keys move the list.
  useEffect(() => {
    const onKey = (e) => {
      e.stopPropagation();
      if (e.key === 'Tab') { trapTabKey(e, screenRef.current, document.activeElement); return; }
      if (e.key === 'Escape') { e.preventDefault(); closedBy.current = 'escape'; closeRef.current(); return; }
      const body = bodyRef.current;
      const by = body ? { ArrowDown: 46, ArrowUp: -46, PageDown: body.clientHeight * 0.9, PageUp: -body.clientHeight * 0.9 }[e.key] : 0;
      if (by) { e.preventDefault(); body.scrollTop += by; }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);
  const [opener] = useState(openerOf);
  useEffect(() => { focusIntoDialog(screenRef.current, document.activeElement); }, []);
  useEffect(() => () => { restoreFocusTo(opener, document); }, [opener]);

  // His own row in sight, once for each list he opens and when he turns the phone.
  const ready = tab === 'season' ? league.state === 'ready' : !!model;
  const sideways = useSideways();
  useLayoutEffect(() => {
    const body = bodyRef.current;
    if (!body || !ready) return;
    body.scrollTop = 0;
    const row = body.querySelector('.standings-row--you');
    if (!row) return;
    const b = body.getBoundingClientRect();
    const r = row.getBoundingClientRect();
    if (r.bottom > b.bottom - 8) body.scrollTop = r.top - b.top - (b.height - r.height) / 2;
  }, [tab, ready, sideways]);

  const card = tab === 'season'
    ? (league.data ? seasonCard(league.data.board, ordinal, league.data.ownKnown) : null)
    : standingsCard(model, ordinal);
  const notes = model ? notesOf(tab, model, event) : [];
  const under = tab === 'season'
    ? ['Online League', league.data ? seasonTitle(league.data.season) : ''].filter(Boolean)
    : standingsSubline(model, clock);

  // A tap beside the list does nothing (as on the Last Hand screen): Close, Escape and Back close it.
  return createPortal(
    <div className="standings-root" ref={screenRef}>
      <div className="standings-sheet" role="dialog" aria-modal="true" aria-label="Standings" data-tab={tab || 'none'}>
        <div className={`standings-panel${myTurn ? ' standings-panel--turn' : ''}`}>
          <header className="standings-top">
            <h2 className="standings-title">
              Standings
              {under.length > 0 && <span className="standings-under"><span>{under.map((t) => <span key={t}><i aria-hidden="true">·</i>{t} </span>)}</span></span>}
            </h2>
            <button type="button" className="standings-sheet__close" onClick={close}>Close</button>
          </header>
          {myTurn && <TurnNotice seconds={turn.seconds} timeoutMs={turn.timeoutMs} elsewhere={turn.elsewhere} onBack={close} />}
          <Card card={card} />
          {tabs.length > 1 && (
            <div className="standings-tabs" role="group" aria-label="Lists">
              {tabs.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  data-tab={t.id}
                  aria-pressed={tab === t.id}
                  className={`standings-tab${tab === t.id ? ' standings-tab--on' : ''}`}
                  onClick={() => setPicked(t.id)}
                >
                  {t.label}{t.n > 0 && <span className="standings-tab__n">{t.n}</span>}
                </button>
              ))}
            </div>
          )}
          <div className="standings-body" ref={bodyRef} tabIndex={-1}>
            {!model && <p className="standings-say">{slow ? 'The standings are taking longer than usual. They show as soon as they are here.' : 'Getting the standings...'}</p>}
            {model && tab === 'in' && <StillIn model={model} />}
            {model && tab === 'out' && <Out model={model} />}
            {tab === 'season' && <Season league={league} />}
          </div>
          {notes.length > 0 && <footer className="standings-notes">{notes.map((t) => <p key={t}>{t}</p>)}</footer>}
        </div>
      </div>
    </div>, document.body);
}
