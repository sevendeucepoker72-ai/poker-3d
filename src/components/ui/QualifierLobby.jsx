import { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { useGameStore } from '../../store/gameStore';
import { checkConnection, getSocket } from '../../services/socketService';
// 2026-10-20 — a registered player's way back to his seat in a running qualifier.
import { awaySeatOfTournament, noteTournamentSeat } from '../../store/tournamentSeatStore';
import { clearTableLeft } from '../../services/leftTables';
// 2026-10-23 (owner: "Turn all off") — a qualifier's tournament id: no help tools at its tables.
// 2026-11-02 (owner: stream the qualifiers) — the streaming notice + the broadcast opt-out.
import {
  noteQualifierTournamentId, noteQualifierTournamentIds,
  QUALIFIER_BROADCAST_NOTICE_TEXT, BROADCAST_OPT_OUT_LABEL, BROADCAST_OPTED_OUT_TEXT,
  broadcastOptOutOf, broadcastOptOutReply, mergeBroadcastOptOut, broadcastOptOutFor, broadcastOptOutErrorText,
} from '../../utils/qualifierHelpTools';
import { qualifierRunningActions } from '../../utils/tableFlows';
import { returnToTournament } from '../../services/tournamentReturn';
import { reportPlayRefusal, runPlayFlow, GAME_SERVER_UNREACHABLE_TEXT } from '../../services/playRefusal';
import {
  normalizeQualifierList, qualifierSignupState, qualifierStatusCounts,
  seatsForTopText,
  featuredQualifier, qualifierHomeStatus, formatDenverWhen, formatDenverTime,
  qualifierCreditsHeld, qualifierIsQualified, qualifierReentriesAvailable, qualifierHomeYouText,
  QUALIFICATIONS_RECHECK_MS, qualificationsMountPlan, qualifierRegistrationsDropped,
  qualifierTablesHeld, qualifierBeOnlineText, qualifierTablesOpenText, qualifierTablesOpenStatusText,
  qualifierBreaksText, qualifierUpdateExtras, qualifierLateRegClosedText,
  // 2026-12-06 (owner: late entry open until at least 1:00 PM, then closes at the
  // last seat place) — the running card's players-left line and late-entry window.
  qualifierPlayersLine, qualifierLateWindowTail,
  // 2026-12-06 (owner: "Also need a switch to open registration without restarting
  // the server") — late entry held open / reopened by the director's switch.
  qualifierLateReopenedText, qualifierLateRegReopened,
  // Review fix C-D2 / X-XR-1 — which refusals go when that event reopens.
  qualifierClosedRefusal,
} from '../../utils/qualifierList';
// 2026-11-21 (owner: the Online League) — every list request asks for league
// nights too (QUALIFIER_LIST_REQUEST); a league night is free (no credit words),
// has one re-entry, earns points, and links to its standings in the player app.
import {
  QUALIFIER_LIST_REQUEST, isLeagueItem, qualifierEntryIsFree, leagueReentriesLeft,
  qualifierItemResultText, onlineLeagueCardLines,
  // Repair round 2 — the weekly's credit copy names the Online League route.
  onlineLeagueGivesWeeklyCredit, ONLINE_LEAGUE_WEEKLY_ROUTE_TEXT,
} from '../../utils/qualifierList';
import { withBridge } from '../../services/bridge';
import { PLAYER_APP } from '../../config';
import { useProgressStore } from '../../store/progressStore';
import QualifierDashboard from './QualifierDashboard';
// 2026-10-23 (owner) — the Weekly Qualifier Rules (text: content/qualifierRules.js).
// 2026-11-21 — a league night's card links to the Online League Rules instead.
import QualifierRules from './QualifierRules';
import { qualifierHasWeeklyRules, qualifierHasLeagueRules } from '../../content/qualifierRules';
// 2026-11-21 (owner: "I said turn them off. Don't show them at all." / "Do not
// show the monthly qualifiers.") - ONE flag hides every monthly qualifier here:
// no row, no home card, no cancelled card, no "Monthly Major" line.
import { MONTHLY_QUALIFIERS_SHOWN, withoutHiddenMonthlyQualifiers, monthlyQualifierHidden } from '../../utils/monthlyQualifiers';
// 2026-11-25 (owner: "for all online tournaments to be able to see who is
// registered in the lobby and a list for it to show who busted in each
// position") - Registered (N) + Results on every card, the league night's too.
import { qualifierResultsTournamentId } from '../../utils/qualifierList';
import { RegisteredToggle, ResultsButton } from './TournamentLists';

// A first entry waits on the master API's credit consume (awaited server-side),
// so allow longer than a table join before calling the server unreachable.
const REGISTER_WATCHDOG_MS = 20000;
// An older server has no per-player `registered` flag: this tab remembers its
// own registration answers (per account), never a match on a player's name.
const LOCAL_REG_KEY = 'poker_qual_reg_v1';

export const QUALIFIER_NO_LIST_TEXT = 'No qualifier tournaments are scheduled right now.';

function readLocalRegs(owner) {
  try {
    const raw = sessionStorage.getItem(LOCAL_REG_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    if (parsed && owner && parsed.owner === owner && Array.isArray(parsed.ids)) return new Set(parsed.ids.map(String));
  } catch { /* ignore */ }
  return new Set();
}
function writeLocalRegs(owner, ids) {
  try {
    if (!owner) return;
    sessionStorage.setItem(LOCAL_REG_KEY, JSON.stringify({ owner, ids: [...ids] }));
  } catch { /* ignore */ }
}

function formatCountdown(target, now = Date.now()) {
  if (target == null) return '';
  const diff = target - now;
  if (diff <= 0) return 'now';
  const d = Math.floor(diff / 86400000);
  const h = Math.floor((diff % 86400000) / 3600000);
  const m = Math.floor((diff % 3600000) / 60000);
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${m}m`;
  return `${Math.max(1, m)}m`;
}

// Review fix-up 2026-10-22 — every qualifier time on the Denver clock with its
// zone ("Sun, Oct 25 · 2:00 PM MT"), as the home card says it; it was the
// browser's zone with no label, so the two surfaces disagreed away from Denver.
function formatWhen(t) {
  return formatDenverWhen(t);
}

// Review fix-up 2026-10-22 — his credits ('qualifications'), shared by every
// mount of this lobby (the home card / the Play tab; one at a time): the last
// answer, and a re-read that waits for a refund to land. Module state, so a
// re-read one mount scheduled outlives it and its answer reaches the next.
let qualCache = null;              // { owner, data, at } — reused by a mount (QUALIFICATIONS_REUSE_MS)
let qualRecheckTimer = null;       // a scheduled re-read (QUALIFICATIONS_RECHECK_MS)
let qualRecheckOnSignIn = false;   // due while the socket was down / not signed in: ask after the next sign-in
let qualSocketSignedIn = false;    // the socket signed in since it last connected (kept by the mounted lobby)
let qualListAfterAnswer = false;   // ask for the list once the answer is in (its creditsHeld reads the fresh cache)

/** Ask for his credits now; a mount meanwhile asks too (never reuses the old count). */
function askQualificationsNow({ listAfter = false } = {}) {
  const socket = getSocket();
  if (!socket) return;
  qualCache = null;
  if (listAfter) qualListAfterAnswer = true;
  try { socket.emit('getQualifications'); } catch { /* the next mount asks */ }
}

/**
 * A credit may be on its way back (a withdraw answered before its refund, a
 * cancellation / restart notice sent before the release, a released entry):
 * read his credits again QUALIFICATIONS_RECHECK_MS from now, on a signed-in
 * socket (an unsigned socket is answered "not qualified"; then the next
 * sign-in asks). One at a time. `alsoAfterSignIn` (a game-server restart):
 * ask again after the next sign-in as well, whatever the timer got.
 */
function scheduleQualificationsRecheck({ alsoAfterSignIn = false } = {}) {
  qualCache = null;
  if (alsoAfterSignIn) qualRecheckOnSignIn = true;
  if (qualRecheckTimer) return;
  qualRecheckTimer = setTimeout(() => {
    qualRecheckTimer = null;
    const socket = getSocket();
    if (!socket || !socket.connected || !qualSocketSignedIn) { qualRecheckOnSignIn = true; return; }
    askQualificationsNow({ listAfter: true });
  }, QUALIFICATIONS_RECHECK_MS);
}

function reusableQualifications(owner) {
  return qualificationsMountPlan({ cache: qualCache, owner, now: Date.now(), recheckPending: !!qualRecheckTimer }) === 'reuse'
    ? qualCache.data : null;
}

// 2026-11-02 (owner: stream the qualifiers) — "Show me as Player on
// broadcasts": the server's answer for this account ({owner, optOut}), shared
// by every mount (a remount shows it at once, then asks again). It is the
// SERVER's value (poker-server users.stats.broadcastOptOut): asked on mount,
// after every sign-in and on tab resume, and merged from any signed-in frame
// that carries `broadcastOptOut` (CLAUDE.md Pattern B self-heal; a change made
// on another device reaches this tab). Never set from a guess.
let broadcastOptOutCache = null;
const BROADCAST_OPT_OUT_WATCHDOG_MS = 10000;

function askBroadcastOptOut() {
  const socket = getSocket();
  if (!socket || !socket.connected) return;
  try { socket.emit('getBroadcastOptOut', {}); } catch { /* the next sign-in / resume asks */ }
}

// 2026-11-21 — the Online League: its own icon, blue (never red).
const TYPE_ICONS = { weekly: '🗓️', monthly: '🏆', online_league: '🃏' };
const TYPE_COLORS = { weekly: '#ffd24a', monthly: '#9db8ff', online_league: '#6abaff' };

/**
 * 2026-11-21 (owner: the Online League) — "Online League standings →": the
 * league's board in the player app. The bridged URL (it carries this tab's
 * id_token) is built AT CLICK and never rendered into the DOM.
 */
function openLeagueStandings(leagueId) {
  if (!leagueId) return;
  try {
    const url = `${PLAYER_APP}/leaderboards?league=${encodeURIComponent(leagueId)}`;
    window.open(withBridge(url), '_blank', 'noopener');
  } catch { /* a blocked pop-up: nothing else to do */ }
}

const box = (extra = {}) => ({
  padding: '10px 14px', borderRadius: 8, fontSize: '0.82rem', textAlign: 'center', lineHeight: 1.45, ...extra,
});

// 2026-10-23 — the registrant's notes (blue + gold, never red): 'gold' = the
// tables are open, 'blue' = be online at the start.
const noteStyle = (tone) => (tone === 'gold'
  ? box({ background: 'rgba(255,210,74,0.12)', border: '1px solid rgba(255,210,74,0.5)', color: '#ffd24a', fontWeight: 700, fontSize: '0.8rem', overflowWrap: 'anywhere' })
  : box({ background: 'rgba(106,186,255,0.08)', border: '1px solid rgba(106,186,255,0.32)', color: '#cfe0ff', fontSize: '0.76rem', overflowWrap: 'anywhere' }));

export const QUALIFIER_WAITING_FOR_PLAYERS_TEXT = 'You have a seat at a new table. The first hand is dealt as soon as another player joins it.';

/**
 * variant 'home' (owner 2026-10-22: "the qualifier should be at the top of the
 * home page at .online") — ONE card, the next / current qualifier
 * (`featuredQualifier`), at the top of the lobby's home tab; nothing at all
 * while there is none. Same data, actions and registration flow as the Play
 * tab's full list (only one of the two is mounted at a time).
 */
export default function QualifierLobby({ onSpectate, variant, onSeeAll, onOpenResults }) {
  const home = variant === 'home';
  const playerName = useGameStore((s) => s.playerName);
  const userId = useGameStore((s) => s.userId);
  const owner = userId != null ? String(userId) : null;

  const [list, setList] = useState([]);
  const [listLoaded, setListLoaded] = useState(false);
  // 2026-11-21 — the shown list for the socket handlers (a registration answer
  // names its event: an Online League night is called that, not "Qualifier").
  const listRef = useRef([]);
  useEffect(() => { listRef.current = list; }, [list]);
  // A recent answer for this account (another mount's) is shown at once.
  const [qualStatus, setQualStatus] = useState(() => reusableQualifications(owner) || { weekly: false, monthly: false });
  const [qualLoaded, setQualLoaded] = useState(() => reusableQualifications(owner) != null);
  const [localRegs, setLocalRegs] = useState(() => readLocalRegs(owner));
  const [openDashboard, setOpenDashboard] = useState(null); // qualifierId or null
  const [now, setNow] = useState(() => Date.now());
  const [redeemCode, setRedeemCode] = useState('');        // Batch 5b: entry-code redemption
  const [redeemMsg, setRedeemMsg] = useState(null);        // { ok, text }
  const [redeeming, setRedeeming] = useState(false);
  // The qualifier whose Register / Withdraw awaits an answer, and the last
  // non-refusal failure, shown verbatim. Refusals (suspended / no account) go
  // to the shared PlayRefusalNotice instead.
  const [pendingReg, setPendingReg] = useState(null); // { id, kind }
  const [regMsg, setRegMsg] = useState(null);
  // 2026-12-06 (owner: "Also need a switch to open registration without
  // restarting the server") — the "late entry is closed" refusal shown in regMsg
  // ({ id, text }, code 'registration_closed', or 'signup_closed' after the late
  // window's end: qualifierClosedRefusal): dropped once THAT event reopens
  // (lateRegOpen false -> true), so no closed message outlives the reopen.
  const closedRefusalRef = useRef(null);
  // 2026-10-23 (owner) — the Weekly Qualifier Rules window (the card's "Rules"
  // link): the id of the qualifier it was opened from, or null. Review fix-up:
  // the window reads that qualifier's own seat package / bubble / server flags.
  const [rulesFor, setRulesFor] = useState(null);
  // 2026-11-02 — the broadcast opt-out ({owner, optOut}; see broadcastOptOutCache),
  // the toggle in flight, and its last refusal (blue note).
  const [optOutState, setOptOutState] = useState(() => broadcastOptOutCache);
  const [optOutPending, setOptOutPending] = useState(null); // the value asked for, or null
  const [optOutMsg, setOptOutMsg] = useState(null);
  const optOutPendingRef = useRef(null);
  useEffect(() => { optOutPendingRef.current = optOutPending; }, [optOutPending]);
  const optOut = broadcastOptOutFor(optOutState, owner);

  // Self-heal (Pattern B): the server's opt-out on mount, after every sign-in,
  // on tab resume, and from any signed-in frame that carries it. A value that
  // did not change is a no-op (mergeBroadcastOptOut returns the same object).
  useEffect(() => {
    const socket = getSocket();
    if (!socket || owner == null) return undefined;
    // (Another account's answer is never shown: broadcastOptOutFor checks the owner.)
    const merge = (value, why) => {
      const prev = broadcastOptOutCache;
      const next = mergeBroadcastOptOut(prev, value, owner);
      if (next === prev) return;
      broadcastOptOutCache = next;
      if (prev && prev.owner === next.owner) {
        // eslint-disable-next-line no-console
        try { console.debug(`[broadcast-optout-auto-heal] merged from ${why}`); } catch { /* ignore */ }
      }
      setOptOutState(next);
    };
    const onResult = (res) => {
      const r = broadcastOptOutReply(res);
      if (!r) return;
      if (r.ok) {
        // The answer to his own toggle ends it; an earlier read does not.
        if (optOutPendingRef.current === null || optOutPendingRef.current === r.optOut) {
          setOptOutPending(null);
          setOptOutMsg(null);
        }
        merge(r.optOut, 'broadcastOptOutResult');
        return;
      }
      if (optOutPendingRef.current === null) return; // a refused read: nothing to say
      setOptOutPending(null);
      setOptOutMsg(broadcastOptOutErrorText(r.code));
    };
    const onSignedInFrame = (frame) => {
      try {
        const v = broadcastOptOutOf(frame);
        if (v !== null) merge(v, 'profile');
      } catch { /* best-effort */ }
    };
    const onSignIn = (res) => {
      if (!res || res.success !== true) return;
      onSignedInFrame(res);
      askBroadcastOptOut();
    };
    const onResume = () => askBroadcastOptOut();
    socket.on('broadcastOptOutResult', onResult);
    socket.on('loginResult', onSignIn);
    socket.on('durableState', onSignedInFrame);
    socket.on('playerProgress', onSignedInFrame);
    try { window.addEventListener('poker3d:tab-resumed', onResume); } catch { /* ignore */ }
    askBroadcastOptOut();
    return () => {
      socket.off('broadcastOptOutResult', onResult);
      socket.off('loginResult', onSignIn);
      socket.off('durableState', onSignedInFrame);
      socket.off('playerProgress', onSignedInFrame);
      try { window.removeEventListener('poker3d:tab-resumed', onResume); } catch { /* ignore */ }
    };
  }, [owner]);

  // A toggle with no answer (an older server has no such event) says so.
  useEffect(() => {
    if (optOutPending === null) return undefined;
    const t = setTimeout(() => {
      setOptOutPending(null);
      setOptOutMsg(broadcastOptOutErrorText('no_answer'));
    }, BROADCAST_OPT_OUT_WATCHDOG_MS);
    return () => clearTimeout(t);
  }, [optOutPending]);

  const toggleBroadcastOptOut = useCallback((want) => {
    const socket = getSocket();
    if (!socket || !socket.connected) { setOptOutMsg(GAME_SERVER_UNREACHABLE_TEXT); return; }
    setOptOutMsg(null);
    setOptOutPending(want);
    try { socket.emit('setBroadcastOptOut', { optOut: want }); } catch { setOptOutPending(null); }
  }, []);

  // Another account on this tab: its own (empty) local registrations.
  useEffect(() => { setLocalRegs(readLocalRegs(owner)); }, [owner]);
  // Countdowns / window states move with time.
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(t);
  }, []);

  const noteLocalReg = useCallback((qualifierId, on) => {
    setLocalRegs((prev) => {
      const next = new Set(prev);
      if (on) next.add(String(qualifierId)); else next.delete(String(qualifierId));
      writeLocalRegs(owner, next);
      return next;
    });
  }, [owner]);

  // Batch 5b: listen for the entry-code redemption result.
  useEffect(() => {
    const socket = getSocket();
    if (!socket) return undefined;
    const onResult = (res) => {
      setRedeeming(false);
      // A C5 play refusal goes to the shared PlayRefusalNotice; the code stays
      // in the box (the gate runs before the code is claimed).
      if (reportPlayRefusal(res)) { setRedeemMsg(null); return; }
      if (res?.success) {
        // 2026-11-21 - a monthly code's credit is not called "monthly" while they are hidden.
        const tier = res.tier || 'weekly';
        const tierWord = monthlyQualifierHidden({ type: String(tier) }) ? '' : `${tier} `;
        setRedeemMsg({ ok: true, text: `Code redeemed — ${tierWord}qualifier credit added!` });
        setRedeemCode('');
        askQualificationsNow({ listAfter: true }); // refresh qualification status
      } else {
        setRedeemMsg({ ok: false, text: res?.error || 'Could not redeem code' });
      }
      setTimeout(() => setRedeemMsg(null), 4000);
    };
    socket.on('redeemEntryCodeResult', onResult);
    return () => socket.off('redeemEntryCodeResult', onResult);
  }, []);

  // Qualification status + the server's qualifier list.
  useEffect(() => {
    const socket = getSocket();
    if (!socket) { setQualLoaded(true); return undefined; }
    // AUTH-9 — identity is the signed-in account (server side): no phone, no name.
    // Review fix-up 2026-10-22 — the lobby renders signed in; a reconnect signs
    // in again ('loginResult'). His credits: a recent answer of this account is
    // reused, a scheduled re-read is waited for, else asked now (after the
    // sign-in when the socket is down: an unsigned ask is answered "not qualified").
    qualSocketSignedIn = socket.connected;
    const plan = qualificationsMountPlan({ cache: qualCache, owner, now: Date.now(), recheckPending: !!qualRecheckTimer });
    if (plan === 'reuse') { setQualStatus(qualCache.data); setQualLoaded(true); }
    else if (plan === 'ask') {
      if (socket.connected) { qualRecheckOnSignIn = false; askQualificationsNow(); }
      else qualRecheckOnSignIn = true;
    }
    socket.emit('getQualifierTournaments', QUALIFIER_LIST_REQUEST);
    const loadingTimeout = setTimeout(() => { setQualLoaded(true); setListLoaded(true); }, 8000);

    const qualHandler = (data) => {
      const answer = data && typeof data === 'object' ? data : { weekly: false, monthly: false };
      if (qualSocketSignedIn && owner != null) qualCache = { owner, data: answer, at: Date.now() };
      setQualStatus(answer);
      setQualLoaded(true);
      if (qualListAfterAnswer) {
        qualListAfterAnswer = false;
        try { socket.emit('getQualifierTournaments', QUALIFIER_LIST_REQUEST); } catch { /* next poll */ }
      }
    };
    // A (re)connected socket signs in again; a re-read that came due while it
    // could not ask runs now.
    const signInHandler = (res) => {
      if (!res || res.success !== true) return;
      qualSocketSignedIn = true;
      if (qualRecheckOnSignIn && !qualRecheckTimer) { qualRecheckOnSignIn = false; askQualificationsNow({ listAfter: true }); }
    };
    const disconnectHandler = () => { qualSocketSignedIn = false; };
    // A qualifier he was registered for was cancelled / released / the game
    // server restarted: the notice comes before the refund lands.
    const cancelHandler = (d) => { scheduleQualificationsRecheck({ alsoAfterSignIn: d?.reason === 'server_restart' }); };
    // 2026-10-23 — the per-viewer fields of a started / finished event (the
    // tables-open hold, eliminated, results) come with the LIST, not with the
    // update broadcast: when an event's status changes, ask for the list once,
    // a moment later (spread over ~2 s: the update goes to every lobby at once).
    const knownStatus = new Map();
    let listAskTimer = null;
    const askListSoon = () => {
      if (listAskTimer) return;
      listAskTimer = setTimeout(() => {
        listAskTimer = null;
        try { socket.emit('getQualifierTournaments', QUALIFIER_LIST_REQUEST); } catch { /* next poll */ }
      }, 300 + Math.floor(Math.random() * 1700));
    };
    // 2026-12-06 — late entry reopened (the director's switch, or 'auto' before
    // the close is due): a "late entry is closed" refusal still shown for that
    // event goes (only that refusal: another message stays).
    const dropClosedRefusalOnReopen = (id, next) => {
      const shown = closedRefusalRef.current;
      if (!shown || shown.id !== id) return;
      if (!qualifierLateRegReopened(listRef.current.find((x) => x.qualifierId === id), next)) return;
      closedRefusalRef.current = null;
      setRegMsg((m) => (m === shown.text ? null : m));
    };
    const updateHandler = (data) => {
      // An older server's delta: status / count only (its player names are not used).
      if (!data?.qualifierId) return;
      const id = String(data.qualifierId);
      const validStatus = ['scheduled', 'registering', 'running', 'finished'].includes(data.status) ? data.status : null;
      try { noteQualifierTournamentId(data.tournamentId); } catch { /* best-effort */ }
      if (validStatus && knownStatus.has(id) && knownStatus.get(id) !== validStatus) askListSoon();
      if (validStatus && knownStatus.has(id)) knownStatus.set(id, validStatus);
      const extras = qualifierUpdateExtras(data);
      dropClosedRefusalOnReopen(id, extras);
      setList((prev) => prev.map((q) => (q.qualifierId !== id ? q : {
        ...q,
        status: validStatus || q.status,
        cancelled: data.cancelled === true ? true : q.cancelled,
        players: Number.isFinite(Number(data.registeredCount)) ? Number(data.registeredCount)
          : (typeof data.players === 'number' ? data.players : q.players),
        ...extras,
      })));
    };
    const startHandler = (data) => {
      try { noteQualifierTournamentId(data?.tournamentId); } catch { /* best-effort */ }
      if (!data?.qualifierId) return;
      setList((prev) => prev.map((q) => (q.qualifierId !== String(data.qualifierId) ? q
        : { ...q, status: 'running', tournamentId: data.tournamentId != null ? String(data.tournamentId) : q.tournamentId })));
      askListSoon();
    };
    const regResultHandler = (data) => {
      setPendingReg(null);
      // 2026-10-22 — every entry and re-entry uses one credit (a refusal
      // refunds it): read his credits again after every answer, so Register /
      // Re-enter and "N left" follow what he holds now. Review fix-up: an entry
      // is consumed (and a refused one refunded) BEFORE its answer, so ask at
      // once; a WITHDRAW is answered before its refund lands, so ask once it
      // has had time to (asked at once, he read 0 and Register stayed hidden).
      if (data?.success && data.unregistered) scheduleQualificationsRecheck();
      else askQualificationsNow({ listAfter: true });
      if (data?.success) {
        setRegMsg(null);
        if (data.qualifierId) noteLocalReg(data.qualifierId, !data.unregistered);
        let leagueNight = false;
        try { leagueNight = isLeagueItem(listRef.current.find((x) => x.qualifierId === String(data.qualifierId))) || data.kind === 'league'; } catch { /* best-effort */ }
        // A newer server may seat a late entry / re-entry alone at a new table.
        if (data.waitingForPlayers === true) {
          try { useProgressStore.getState().addNotification({ type: 'mission', title: leagueNight ? 'Online League seat' : 'Qualifier seat', message: QUALIFIER_WAITING_FOR_PLAYERS_TEXT }); } catch { /* best-effort */ }
        }
        // Gameplay audit F142 (2026-10-21) — a RE-ENTRY seated him at once
        // (a fresh stack, blinds running): take him to that table. A newer
        // server also sends qualifierTournamentStarted (App does the same;
        // doing it twice is harmless); an older one sends only this.
        if (data.reentry === true && data.tableId != null) {
          try { noteQualifierTournamentId(data.tournamentId); } catch { /* best-effort */ }
          try { noteTournamentSeat({ tournamentId: data.tournamentId, tableId: data.tableId, name: leagueNight ? 'Online League' : 'Qualifier Tournament' }); } catch { /* best-effort */ }
          try { clearTableLeft(data.tableId); } catch { /* ignore */ }
          try { useGameStore.getState().setScreen('table'); } catch { /* ignore */ }
        }
        // The server's own flag + count, at once.
        try { socket.emit('getQualifierTournaments', QUALIFIER_LIST_REQUEST); } catch { /* next poll */ }
        return;
      }
      if (reportPlayRefusal(data)) { setRegMsg(null); return; }
      const failText = data?.error || data?.message || 'Registration failed — please try again.';
      // 2026-12-06 — remember a "late entry is closed" refusal: it goes if that event reopens.
      // Review fix C-D2 / X-XR-1: 'signup_closed' too (a tap just after 2:00 PM, then the
      // director reopens past 2:00 PM).
      closedRefusalRef.current = qualifierClosedRefusal(data, failText);
      setRegMsg(failText);
    };

    // Adaptive polling with exponential backoff (10s, doubling to 2 min while
    // no list arrives; back to 10s on every list).
    const BASE_MS = 10000;
    const MAX_MS = 120000;
    let currentDelay = BASE_MS;
    let lastListAt = Date.now();
    let pollTimer = null;
    // Review fix-up 2026-10-22 — a registration the server dropped (released
    // at the start, withdrawn on another device, a restart): re-read his credits.
    let prevRegistered = new Set();
    const listHandler = (raw) => {
      currentDelay = BASE_MS;
      lastListAt = Date.now();
      const all = normalizeQualifierList(raw);
      // Help tools stay off at EVERY qualifier's tables, a hidden monthly one included.
      try { noteQualifierTournamentIds(all); } catch { /* best-effort */ }
      const { registeredIds, dropped } = qualifierRegistrationsDropped(prevRegistered, all);
      prevRegistered = registeredIds;
      if (dropped) scheduleQualificationsRecheck();
      knownStatus.clear();
      for (const q of all) knownStatus.set(q.qualifierId, q.status);
      // 2026-11-21 (owner: "Do not show the monthly qualifiers") - the list the
      // lobby shows (rows, home card, counts, detail, rules) has no monthly event
      // while MONTHLY_QUALIFIERS_SHOWN is false; the server's registry can still
      // hold one (e.g. a cancelled one for ~24 h). Updates only patch listed rows.
      const next = withoutHiddenMonthlyQualifiers(all);
      // 2026-12-06 — a late entry that reopened since the last list drops its closed refusal.
      if (closedRefusalRef.current) dropClosedRefusalOnReopen(closedRefusalRef.current.id, next.find((x) => x.qualifierId === closedRefusalRef.current.id));
      // 2026-10-23 — the windows / countdowns move with every list (the local
      // tick is 30 s; the state used to lag the server's flip by up to ~40 s).
      setNow(Date.now());
      setList(next);
      setListLoaded(true);
    };
    const scheduleNextPoll = () => {
      pollTimer = setTimeout(() => {
        if (Date.now() - lastListAt > currentDelay * 2) currentDelay = Math.min(MAX_MS, currentDelay * 2);
        socket.emit('getQualifierTournaments', QUALIFIER_LIST_REQUEST);
        scheduleNextPoll();
      }, currentDelay);
    };
    scheduleNextPoll();

    socket.on('qualifications', qualHandler);
    socket.on('qualifierTournamentList', listHandler);
    socket.on('qualifierTournamentUpdate', updateHandler);
    socket.on('qualifierRegistrationResult', regResultHandler);
    socket.on('qualifierTournamentStarted', startHandler);
    socket.on('loginResult', signInHandler);
    socket.on('disconnect', disconnectHandler);
    socket.on('qualifierCancelled', cancelHandler);
    return () => {
      socket.off('qualifications', qualHandler);
      socket.off('qualifierTournamentList', listHandler);
      socket.off('qualifierTournamentUpdate', updateHandler);
      socket.off('qualifierRegistrationResult', regResultHandler);
      socket.off('qualifierTournamentStarted', startHandler);
      socket.off('loginResult', signInHandler);
      socket.off('disconnect', disconnectHandler);
      socket.off('qualifierCancelled', cancelHandler);
      if (pollTimer) clearTimeout(pollTimer);
      if (listAskTimer) clearTimeout(listAskTimer);
      clearTimeout(loadingTimeout);
      // (a scheduled re-read of his credits is module state: it outlives this mount)
    };
  }, [noteLocalReg, owner]);

  // While a Register / Withdraw is in flight: some refusals arrive on the
  // shared 'error' event instead of qualifierRegistrationResult, so listen for
  // it during that window only, and give up after REGISTER_WATCHDOG_MS.
  useEffect(() => {
    if (!pendingReg) return undefined;
    const socket = getSocket();
    if (!socket) return undefined;
    const onServerError = (err) => {
      setPendingReg(null);
      if (reportPlayRefusal(err)) { setRegMsg(null); return; }
      setRegMsg(err?.message || 'Registration failed — please try again.');
    };
    socket.on('error', onServerError);
    const watchdog = setTimeout(() => {
      setPendingReg(null);
      // A withdraw the server ignored (an older server answers some branches
      // with nothing) is not proof it is unreachable: ask for the list again.
      if (pendingReg.kind === 'withdraw') { try { socket.emit('getQualifierTournaments', QUALIFIER_LIST_REQUEST); } catch { /* ignore */ } return; }
      setRegMsg(GAME_SERVER_UNREACHABLE_TEXT);
    }, REGISTER_WATCHDOG_MS);
    return () => {
      socket.off('error', onServerError);
      clearTimeout(watchdog);
    };
  }, [pendingReg]);

  // Play-refusal replay (services/playRefusal.js): a login_required on a
  // still-signed-in tab re-authenticates the socket and runs this registration
  // again ONCE through the latest handleRegister, unless the lobby unmounted.
  const handleRegisterRef = useRef(null);
  const mountedRef = useRef(false);
  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);
  const handleRegister = useCallback((q) => {
    const socket = getSocket();
    if (!socket) return;
    setRegMsg(null);
    setPendingReg({ id: q.qualifierId, kind: 'register' });
    runPlayFlow(() => {
      if (mountedRef.current && handleRegisterRef.current) handleRegisterRef.current(q);
    }, () => socket.emit('registerQualifierTournament', { qualifierId: q.qualifierId, playerName }));
  }, [playerName]);
  useEffect(() => { handleRegisterRef.current = handleRegister; }, [handleRegister]);

  // Batch 5b: redeem an entry code (re-runnable for the play-refusal replay).
  const sendRedeem = useCallback(function sendRedeemOnce(code) {
    if (!mountedRef.current) return;
    const socket = getSocket();
    if (!socket) return;
    setRedeemMsg(null);
    setRedeeming(true);
    runPlayFlow(() => sendRedeemOnce(code), () => socket.emit('redeemEntryCode', { code }));
  }, []);
  const handleRedeem = () => {
    const code = redeemCode.trim().toUpperCase();
    if (!code || redeeming) return;
    sendRedeem(code);
  };

  const handleUnregister = useCallback((q) => {
    const socket = getSocket();
    if (!socket) return;
    setRegMsg(null);
    setPendingReg({ id: q.qualifierId, kind: 'withdraw' });
    socket.emit('unregisterQualifierTournament', { qualifierId: q.qualifierId });
  }, []);

  const handleSpectate = useCallback((tournamentId) => {
    const socket = getSocket();
    if (!socket || !tournamentId) return;
    socket.emit('spectateTournament', { tournamentId });
    if (onSpectate) onSpectate();
  }, [onSpectate]);

  // 2026-10-20 — "Go to my table": a REGISTERED player in a running
  // qualifier is taken back to his own seat (it was "Watch Live", which made
  // him a spectator of his own event — the server now refuses that). An away
  // seat this tab knows goes through the usual Return (services/tournamentReturn);
  // otherwise (a reload / another device) the server finds his absent seat by
  // account (`returnToTournamentSeat` {tournamentId}); its 'reconnectedToTable'
  // opens the table, and a refusal is shown here.
  const handleGoToMyTable = useCallback((q) => {
    setRegMsg(null);
    const away = awaySeatOfTournament(q.tournamentId);
    if (away) { returnToTournament(away.key).catch(() => { /* answered in the store */ }); return; }
    const socket = getSocket();
    if (!socket || !socket.connected) { setRegMsg(GAME_SERVER_UNREACHABLE_TEXT); return; }
    socket.emit('returnToTournamentSeat', { tournamentId: q.tournamentId }, (r) => {
      if (r && r.success === false) {
        if (reportPlayRefusal(r)) return;
        setRegMsg(r.error || 'We could not find your seat in this qualifier.');
      }
    });
    checkConnection(); // 2027-01-01 — on a dead connection this tap goes nowhere: found out in about 4 s
  }, []);

  const isRegistered = useCallback((q) => (q.registered !== null ? q.registered : localRegs.has(q.qualifierId)), [localRegs]);
  const counts = useMemo(() => qualifierStatusCounts(list, now), [list, now]);
  const featured = useMemo(() => (home ? featuredQualifier(list, now) : null), [home, list, now]);

  if (list.length === 0) {
    // The home page shows nothing until there is a qualifier to show.
    if (home) return null;
    if (!listLoaded) {
      return (
        <div style={{ color: '#8298c4', fontSize: '0.85rem', padding: '12px 0', display: 'flex', alignItems: 'center', gap: 8 }}>
          <span style={{ display: 'inline-block', width: 10, height: 10, borderRadius: '50%', background: '#ffd24a33', border: '1px solid #ffd24a', animation: 'pulse 1.2s infinite' }} />
          Checking available qualifiers…
        </div>
      );
    }
    return <div className="qualifier-empty" style={{ color: '#8298c4', fontSize: '0.85rem', padding: '12px 0' }}>{QUALIFIER_NO_LIST_TEXT}</div>;
  }

  const renderAction = (q, compact = false) => {
    const state = qualifierSignupState(q, now);
    const qs = qualStatus?.[q.type];
    // 2026-10-22 — a newer server's per-viewer `creditsHeld` first (fresh with
    // every list), else the 'qualifications' answer, as before.
    const qualified = qualifierIsQualified(q, qs);
    // 2026-11-21 (owner: the Online League) — a FREE event (the server's
    // requiresCredit false): no credit words anywhere, never the "Not yet
    // qualified" box, and credits never limit its re-entry (its own cap does).
    const free = qualifierEntryIsFree(q);
    const mine = isRegistered(q);
    const pend = pendingReg && pendingReg.id === q.qualifierId ? pendingReg.kind : null;
    const pad = compact ? '10px 14px' : '12px 18px';
    if (!qualLoaded && !free) return <div style={{ color: '#8298c4', fontSize: '0.8rem', padding: '10px 0' }}>Checking qualification…</div>;
    if (state === 'finished' && q.cancelled) {
      // R2 review (K3-5) — a cancelled event never says "completed".
      // R3 (contract Q1) — no reason here: a game-server restart cancels with
      // the same update as too few players (the toast says which).
      return (
        <div className="qualifier-result-line" style={box({ background: 'rgba(130,152,196,0.08)', border: '1px solid rgba(130,152,196,0.25)', color: '#cfe0ff' })}>
          {free ? 'Cancelled.' : 'Cancelled. Any qualifier credit it used was refunded.'}
        </div>
      );
    }
    if (state === 'finished') {
      // 2026-11-21 — a league night's line: his place + "Points post to the Online League standings."
      const line = qualifierItemResultText(q);
      return (
        <div className="qualifier-result-line" style={box({ background: 'rgba(130,152,196,0.08)', border: '1px solid rgba(130,152,196,0.25)', color: line ? (q.result?.wonSeat ? '#ffd24a' : '#cfe0ff') : '#9fb4d8' })}>
          {line || 'Tournament completed'}
        </div>
      );
    }
    if (state === 'running' || state === 'late') {
      // Gameplay audit F142 (2026-10-21) — a registrant whose entry is OUT
      // (the server's per-viewer `eliminated`) gets Re-enter during late
      // registration (a credit + re-entries left), else a plain "out" line —
      // never "Go to my table", which the server refuses for a busted entry.
      // `eliminated` absent (an older server): as before.
      // 2026-10-22 (owner: "re entries if they have more credits") — the
      // re-entries he can make: the server's count, never more than the
      // credits he holds (each re-entry uses one).
      // 2026-11-21 — a free event: its own re-entry cap only (the Online League: one).
      const reEntriesLeft = free ? leagueReentriesLeft(q) : qualifierReentriesAvailable(q, qualLoaded ? qualifierCreditsHeld(q, qs) : null);
      const acts = qualifierRunningActions({
        state, mine, eliminated: q.eliminated, qualified, reEntriesLeft, tournamentId: q.tournamentId,
      });
      const canLate = acts.lateRegister;
      // 2026-10-23 (owner: "open the rooms 10 minutes before game start") — a
      // newer server's tables are open and the cards held until dealsAt: an
      // entry now is a plain Register, his own seat is "Take your seat", and a
      // registrant still in is told to sit down and to be here at the start.
      const held = qualifierTablesHeld(q, now);
      const heldNotes = held && mine && q.eliminated !== true ? (
        <>
          <div className="qualifier-tables-open" style={noteStyle('gold')}>{qualifierTablesOpenText(q)}</div>
          <div className="qualifier-be-online-note" style={noteStyle('blue')}>{qualifierBeOnlineText(q)}</div>
        </>
      ) : null;
      const row = (
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {acts.reenter && (
            <button className="qualifier-reenter" onClick={(e) => { e.stopPropagation(); handleRegister(q); }} disabled={!!pend} style={{ flex: 1, minWidth: 140, padding: pad, borderRadius: 8, fontWeight: 800, fontSize: '0.88rem', background: 'linear-gradient(135deg,#ffd24a,#e6b422)', color: '#0a1628', border: 'none', cursor: pend ? 'default' : 'pointer', opacity: pend ? 0.7 : 1 }}>
              {pend === 'register' ? 'Registering…' : (free
                ? (Number.isInteger(reEntriesLeft) ? `Re-enter (${reEntriesLeft} left)` : 'Re-enter — Free')
                : 'Re-enter (uses 1 credit)')}
            </button>
          )}
          {acts.outLine && (
            <div className="qualifier-out-line" style={box({ flex: 1, background: 'rgba(106,186,255,0.08)', border: '1px solid rgba(106,186,255,0.25)', color: '#cfe0ff' })}>
              {isLeagueItem(q) ? 'You are out of this Online League game.' : 'You are out of this qualifier.'}
            </div>
          )}
          {canLate && (
            <button onClick={(e) => { e.stopPropagation(); handleRegister(q); }} disabled={!!pend} style={{ flex: 1, minWidth: 140, padding: pad, borderRadius: 8, fontWeight: 700, fontSize: '0.88rem', background: 'linear-gradient(135deg,#ffd24a,#e6b422)', color: '#0a1628', border: 'none', cursor: pend ? 'default' : 'pointer', opacity: pend ? 0.7 : 1 }}>
              {pend === 'register' ? 'Registering…' : (free
                ? (held ? 'Register — Free' : 'Late Register — Free')
                : (held ? 'Register (uses 1 credit)' : 'Late Register (uses 1 credit)'))}
            </button>
          )}
          {acts.goToTable && (
            <button className="qualifier-go-to-my-table" onClick={(e) => { e.stopPropagation(); handleGoToMyTable(q); }} style={{ flex: 1, minWidth: 140, padding: pad, borderRadius: 8, fontWeight: 800, fontSize: '0.88rem', background: 'linear-gradient(135deg,#ffd24a,#e6b422)', color: '#0a1628', border: 'none', cursor: 'pointer' }}>
              {held ? 'Take your seat' : '↩ Go to my table'}
            </button>
          )}
          {acts.watch && (
            <button onClick={(e) => { e.stopPropagation(); handleSpectate(q.tournamentId); }} style={{ flex: 1, minWidth: 120, padding: pad, borderRadius: 8, fontWeight: 700, fontSize: '0.88rem', background: 'rgba(106,186,255,0.14)', color: '#cfe0ff', border: '1px solid rgba(106,186,255,0.5)', cursor: 'pointer' }}>
              Watch Live
            </button>
          )}
          {!canLate && !acts.reenter && !acts.outLine && !q.tournamentId && (
            <div style={box({ flex: 1, background: 'rgba(106,186,255,0.08)', border: '1px solid rgba(106,186,255,0.25)', color: '#cfe0ff' })}>In progress</div>
          )}
        </div>
      );
      // 2026-10-24 (owner 2026-10-23: "Fix both") — late entry and re-entry closed at the
      // seat bubble (a newer server): no late-entry button, a short reason (blue, never red).
      // 2026-12-06 — the director's close (reason 'director') gets the same blue note; a
      // reopen brings state 'late' back, so the note goes and the buttons come back.
      const closedText = state === 'running' ? qualifierLateRegClosedText(q) : null;
      const closedNote = closedText ? <div className="qualifier-late-closed-bubble" style={noteStyle('blue')}>{closedText}</div> : null;
      if (!heldNotes && !closedNote) return row;
      return <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>{heldNotes}{closedNote}{row}</div>;
    }
    if (mine) {
      const canWithdraw = state === 'open' || state === 'scheduled';
      const registeredRow = (
        <div style={{ display: 'flex', gap: 8 }}>
          <div style={box({ flex: 1, background: 'rgba(255,210,74,0.1)', border: '1px solid rgba(255,210,74,0.35)', color: '#ffd24a', fontWeight: 700 })}>✓ Registered</div>
          {canWithdraw && (
            <button onClick={(e) => { e.stopPropagation(); handleUnregister(q); }} disabled={!!pend} style={{ padding: '10px 14px', borderRadius: 8, fontSize: '0.8rem', background: 'transparent', border: '1px solid rgba(120,160,255,0.5)', color: '#cfe0ff', cursor: pend ? 'default' : 'pointer', opacity: pend ? 0.6 : 1 }}>
              {pend === 'withdraw' ? 'Withdrawing…' : 'Withdraw'}
            </button>
          )}
        </div>
      );
      // 2026-10-23 — before the start, a registrant learns what the no-show
      // rule does (only the "started without you" notice said it, afterwards).
      if (!canWithdraw) return registeredRow;
      return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {registeredRow}
          <div className="qualifier-be-online-note" style={noteStyle('blue')}>{qualifierBeOnlineText(q)}</div>
        </div>
      );
    }
    if (state === 'open') {
      if (qualified) {
        return (
          <button onClick={(e) => { e.stopPropagation(); handleRegister(q); }} disabled={!!pend} style={{ width: '100%', padding: pad, borderRadius: 8, fontWeight: 700, fontSize: '0.9rem', background: 'linear-gradient(135deg,#ffd24a,#e6b422)', color: '#0a1628', border: 'none', cursor: pend ? 'default' : 'pointer', opacity: pend ? 0.7 : 1 }}>
            {pend === 'register' ? 'Registering…' : (free ? 'Register — Free' : "Register — You're Qualified!")}
          </button>
        );
      }
      return (
        <div style={box({ background: 'rgba(12,28,72,0.6)', border: '1px solid rgba(255,210,74,0.25)', color: '#cfe0ff' })}>
          {/* Review fix-up 2026-10-22 — "(see above)" only where HOW TO QUALIFY is above (the Play tab). */}
          {/* 2026-11-21 — the monthly line only while MONTHLY_QUALIFIERS_SHOWN (no monthly event is listed otherwise). */}
          {/* Repair round 2 — the weekly also names the Online League's top-5 route while a league night gives it. */}
          {MONTHLY_QUALIFIERS_SHOWN && q.type === 'monthly'
            ? `Not yet qualified — qualify via a Weekly, league standings, or attendance${home ? '' : ' (see above)'}`
            : (q.type === 'weekly' && onlineLeagueGivesWeeklyCredit(list)
              ? 'Not yet qualified — finish top 5 in any live game or in a nightly Online League game to earn entry'
              : 'Not yet qualified — finish top 5 in any live game to earn entry')}
        </div>
      );
    }
    if (state === 'scheduled') {
      return (
        <div style={box({ background: 'rgba(255,210,74,0.06)', border: '1px solid rgba(255,210,74,0.25)', color: '#ffd24a' })}>
          {q.signupOpensAt != null ? `Signup opens in ${formatCountdown(q.signupOpensAt, now)} — ${formatWhen(q.signupOpensAt)}` : 'Signup has not opened yet'}
          {qualified && !free ? ' · you are qualified' : ''}
        </div>
      );
    }
    if (state === 'closed') return <div style={box({ background: 'rgba(130,152,196,0.08)', border: '1px solid rgba(130,152,196,0.2)', color: '#9fb4d8' })}>Signup window has closed</div>;
    return <div style={box({ background: 'rgba(130,152,196,0.08)', border: '1px solid rgba(130,152,196,0.2)', color: '#9fb4d8' })}>Signup times have not been announced yet</div>;
  };

  // Registration failure, verbatim. Fixed + above the QualifierDashboard
  // modal (zIndex 1000). Blue + gold, not red.
  const regMsgNode = regMsg ? (
    <div
      className="qualifier-register-msg"
      role="alert"
      onClick={() => setRegMsg(null)}
      style={{
        position: 'fixed', top: 80, left: '50%', transform: 'translateX(-50%)',
        zIndex: 3100, width: 'min(92vw, 360px)', boxSizing: 'border-box',
        padding: '10px 16px', borderRadius: 10, cursor: 'pointer',
        background: 'linear-gradient(135deg, rgba(12,28,72,0.97), rgba(8,18,48,0.97))',
        border: '1px solid rgba(255,210,74,0.55)', color: '#ffd24a',
        fontSize: 13, fontWeight: 600, lineHeight: 1.4, textAlign: 'center',
        boxShadow: '0 4px 20px rgba(0,0,0,0.5)',
      }}
    >
      {regMsg} <span style={{ opacity: 0.7, fontWeight: 400, marginLeft: 6 }}>(tap to dismiss)</span>
    </div>
  ) : null;

  // 2026-10-23 (owner) — the weekly card's "Rules" link (blue + gold). It
  // opens the rules on their own, never the detail window under them.
  // 2026-11-21 (owner: the Online League) — a league night's card links to the
  // Online League Rules (content/onlineLeagueRules.js) in the same window.
  const rulesLink = (q, label) => ((qualifierHasWeeklyRules(q) || qualifierHasLeagueRules(q)) ? (
    <button
      className="qualifier-rules-link"
      onClick={(e) => { e.stopPropagation(); setRulesFor(q.qualifierId); }}
      aria-label={qualifierHasLeagueRules(q) ? 'Online League Rules' : 'Weekly Qualifier Rules'}
      style={{
        background: 'rgba(255,210,74,0.08)', border: '1px solid rgba(255,210,74,0.45)', color: '#ffd24a',
        borderRadius: 16, padding: '6px 12px', minHeight: 32, fontWeight: 700, fontSize: '0.76rem', cursor: 'pointer',
      }}
    >
      📋 {label}
    </button>
  ) : null);
  const rulesNode = rulesFor
    ? <QualifierRules qualifier={list.find((x) => x.qualifierId === rulesFor)} onClose={() => setRulesFor(null)} />
    : null;

  // 2026-11-21 (owner: the Online League) — a league night's lines (blue +
  // gold only): free entry / re-entry / late entry, every finisher's points +
  // the top-5 weekly qualifier credit, the winner's 1-month seat subscription
  // - each award line only while the server says it is given (utils/qualifierList
  // onlineLeagueCardLines). No championship-seat or credit-to-enter wording.
  const leagueInfo = (q) => {
    const lines = onlineLeagueCardLines(q);
    if (!lines) return null;
    return (
      <div className="online-league-line" style={{ marginTop: 6, fontSize: '0.78rem', color: '#cfe0ff', lineHeight: 1.45, display: 'flex', flexDirection: 'column', gap: 3, overflowWrap: 'anywhere' }}>
        {lines.entry && <div style={{ color: '#6abaff', fontWeight: 700 }}>{lines.entry}</div>}
        {lines.points && <div>{lines.points}</div>}
        {lines.prize && <div style={{ color: '#ffd24a', fontWeight: 700 }}>🏆 {lines.prize}</div>}
      </div>
    );
  };
  // The league's standings in the player app (only with the server's leagueId;
  // the bridged URL is built at the tap, see openLeagueStandings).
  const standingsLink = (q) => (isLeagueItem(q) && q.leagueId ? (
    <button
      className="online-league-standings"
      onClick={(e) => { e.stopPropagation(); openLeagueStandings(q.leagueId); }}
      style={{ background: 'transparent', border: 'none', color: '#6abaff', fontWeight: 700, fontSize: '0.78rem', cursor: 'pointer', padding: '6px 0', minHeight: 32 }}
    >
      Online League standings →
    </button>
  ) : null);

  // 2026-11-02 (owner: stream the qualifiers) — next to Register: the event
  // may be streamed (the owner's approved rules line (1), word for word, the
  // same line as content/qualifierRules.js) and his "Show me as Player on broadcasts"
  // toggle (signed in only; the server's value, never a guess: the toggle shows
  // once the server has answered, so an older server without the opt-out
  // shows the notice alone). Blue + gold, never red. Not on a finished /
  // cancelled event. Taps never open the detail window under it.
  const broadcastNotice = (q) => {
    if (qualifierSignupState(q, now) === 'finished') return null;
    // 2026-11-21 (owner: the Online League) — league nights are never broadcast
    // (poker-server isBroadcastableQualifier): no streaming notice, no opt-out.
    if (isLeagueItem(q)) return null;
    const shown = optOutPending !== null ? optOutPending : optOut === true;
    return (
      <div
        className="qualifier-broadcast-notice"
        onClick={(e) => e.stopPropagation()}
        style={{ ...noteStyle('blue'), textAlign: 'left', marginTop: 8, display: 'flex', flexDirection: 'column', gap: 6 }}
      >
        <div>📺 {QUALIFIER_BROADCAST_NOTICE_TEXT}</div>
        {owner != null && (optOut !== null || optOutPending !== null) && (
          <label className="qualifier-broadcast-optout" style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: optOutPending !== null ? 'default' : 'pointer', color: '#ffd24a', fontWeight: 700, minHeight: 32 }}>
            <input
              type="checkbox"
              checked={shown}
              disabled={optOutPending !== null}
              onChange={(e) => toggleBroadcastOptOut(e.target.checked)}
              style={{ width: 18, height: 18, accentColor: '#ffd24a', flexShrink: 0 }}
            />
            <span>{BROADCAST_OPT_OUT_LABEL}{optOutPending !== null ? ' …' : ''}</span>
          </label>
        )}
        {owner != null && optOut === true && optOutPending === null && (
          <div className="qualifier-broadcast-optout-on" style={{ color: '#cfe0ff' }}>{BROADCAST_OPTED_OUT_TEXT}</div>
        )}
        {optOutMsg && <div className="qualifier-broadcast-optout-msg" role="status" style={{ color: '#ffd24a' }}>{optOutMsg}</div>}
      </div>
    );
  };

  // 2026-11-25 (owner) — the card's lists: "Registered (N)" (the server's
  // public names, in registration order; only when it sends registrantNames)
  // and "Results" (the finish-order list of the running event, else the latest
  // finished one: qualifierResultsTournamentId), opened in the lobby's bracket
  // window. Neither opens the detail window under it. Blue + gold.
  const listsRow = (q) => {
    const resultsId = typeof onOpenResults === 'function' ? qualifierResultsTournamentId(q, now) : null;
    if (!Array.isArray(q.registrantNames) && !resultsId) return null;
    return (
      <div className="tl-lists-row qualifier-lists-row" onClick={(e) => e.stopPropagation()}>
        <RegisteredToggle names={q.registrantNames} />
        {resultsId && (
          // "Last results" when the server points an upcoming card at its last finished event.
          // (opts = { results: true, last }: "Last results" names that earlier event in the window.)
          <ResultsButton tournamentId={resultsId} ownTournamentId={q.tournamentId} onOpen={(id, opts) => onOpenResults(id, q.name, opts)} />
        )}
      </div>
    );
  };

  // Dashboard modal
  const dashboardNode = (() => {
    if (!openDashboard) return null;
    const q = list.find((x) => x.qualifierId === openDashboard);
    if (!q) return null;
    const qs = qualStatus?.[q.type];
    return (
      <QualifierDashboard
        qualifier={q}
        now={now}
        isRegistered={isRegistered(q)}
        isQualified={qualifierIsQualified(q, qs)}
        action={renderAction(q, true)}
        onClose={() => setOpenDashboard(null)}
        onlineLeagueCredit={onlineLeagueGivesWeeklyCredit(list)}
      />
    );
  })();

  if (home) {
    // 2026-10-22 (owner) — the home page's qualifier card: one event, its
    // start in Denver time, its seat package, where it stands (late entry
    // until the server's lateRegUntil) and his own credits / re-entries.
    // 2026-11-21 (owner: "show whichever qualifier/league event is SOONEST") —
    // featuredQualifier already picks it once league nights are listed: the
    // Mon-Sat league night, the Sunday weekly from Saturday night. ONE card,
    // ONE mount (the module state above is shared).
    const q = featured;
    if (!q) return null;
    const league = isLeagueItem(q);
    const free = qualifierEntryIsFree(q);
    const state = qualifierSignupState(q, now);
    const live = state === 'running' || state === 'late';
    const color = TYPE_COLORS[q.type] || '#ffd24a';
    const status = qualifierHomeStatus(q, now);
    const seatsLine = league ? null : seatsForTopText(q.seatsForTop, q.seatPackage);
    const qs = qualStatus?.[q.type];
    const credits = qualLoaded ? qualifierCreditsHeld(q, qs) : (Number.isInteger(q.creditsHeld) ? q.creditsHeld : null);
    const youText = (qualLoaded || free) ? qualifierHomeYouText(q, {
      state, registered: isRegistered(q), credits,
      reentries: free ? leagueReentriesLeft(q) : qualifierReentriesAvailable(q, credits), qualified: qualifierIsQualified(q, qs),
    }) : null;
    const held = qualifierTablesHeld(q, now);
    // 2026-12-06 — while it runs: "11 left of 12 players" (server playersLeft), else "N registered".
    const playersLine = qualifierPlayersLine(q, now);
    const eyebrow = held ? 'Tables are open' : (league
      ? (live ? 'Online League live now' : (state === 'finished' ? 'Latest Online League game' : 'Next Online League game'))
      : (live ? 'Qualifier live now' : (state === 'finished' ? 'Latest qualifier' : 'Next online qualifier')));
    return (
      <>
        {regMsgNode}
        <div className="home-qualifier-card" onClick={() => setOpenDashboard(q.qualifierId)} style={{
          background: 'linear-gradient(135deg, rgba(12,28,72,0.96), rgba(20,30,70,0.78))',
          border: `1px solid ${live ? 'rgba(106,186,255,0.6)' : 'rgba(255,210,74,0.45)'}`,
          borderRadius: 14, padding: '14px', marginBottom: 14, cursor: 'pointer', minWidth: 0,
          boxSizing: 'border-box', boxShadow: '0 6px 22px rgba(0,0,0,0.35)',
        }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 6 }}>
            <span style={{ fontSize: '0.66rem', fontWeight: 800, letterSpacing: '0.08em', textTransform: 'uppercase', color: live ? '#6abaff' : '#ffd24a' }}>{eyebrow}</span>
            <span style={{ fontSize: '0.62rem', fontWeight: 700, padding: '2px 8px', borderRadius: 20, background: `${color}22`, color, border: `1px solid ${color}55`, textTransform: 'uppercase', flexShrink: 0 }}>{q.typeLabel}</span>
          </div>
          <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
            <span style={{ fontSize: '1.6rem', lineHeight: 1 }}>{TYPE_ICONS[q.type] || '🏆'}</span>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontWeight: 800, fontSize: '1.02rem', color: '#fff', overflowWrap: 'anywhere' }}>{q.name}</div>
              <div style={{ color: '#cfe0ff', fontSize: '0.8rem', marginTop: 2 }}>
                {q.scheduledAt != null ? formatDenverWhen(q.scheduledAt) : 'Start time not announced yet'}
              </div>
            </div>
            {!live && state !== 'finished' && q.scheduledAt != null && q.scheduledAt > now && (
              <div style={{ textAlign: 'right', flexShrink: 0 }}>
                <div style={{ color, fontWeight: 800, fontSize: '0.9rem' }}>{formatCountdown(q.scheduledAt, now)}</div>
                <div style={{ color: '#8298c4', fontSize: '0.66rem' }}>until start</div>
              </div>
            )}
          </div>
          <div className="home-qualifier-status" style={{ marginTop: 8, fontSize: '0.82rem', fontWeight: 700, color: live ? '#6abaff' : (state === 'finished' || state === 'closed' ? '#9fb4d8' : '#ffd24a') }}>
            ⏱ {status.text}
          </div>
          {seatsLine && (
            <div style={{ marginTop: 4, fontSize: '0.78rem', color: '#ffd24a', lineHeight: 1.4 }}>🎟 {seatsLine}</div>
          )}
          {league && leagueInfo(q)}
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 4, fontSize: '0.76rem', color: '#9fb4d8' }}>
            <span className={playersLine.left ? 'qualifier-players-left' : undefined}>👥 <strong style={{ color: '#fff' }}>{playersLine.count}</strong>{playersLine.text}</span>
            {youText && <span className="home-qualifier-you" style={{ color: '#cfe0ff', fontWeight: 600 }}>{youText}</span>}
          </div>
          {listsRow(q)}
          <div style={{ marginTop: 10 }}>{renderAction(q, true)}</div>
          {broadcastNotice(q)}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
            <span style={{ color: '#8298c4', fontSize: '0.7rem' }}>Tap for details</span>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
              {rulesLink(q, league ? 'Online League Rules' : 'Rules')}
              {standingsLink(q)}
              {onSeeAll && (
                <button className="home-qualifier-all" onClick={(e) => { e.stopPropagation(); onSeeAll(); }} style={{ background: 'transparent', border: 'none', color: '#6abaff', fontWeight: 700, fontSize: '0.78rem', cursor: 'pointer', padding: '6px 0', minHeight: 32 }}>
                  All qualifiers →
                </button>
              )}
            </div>
          </div>
        </div>
        {dashboardNode}
        {rulesNode}
      </>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {regMsgNode}

      <div className="qualifier-status-counts" style={{ display: 'flex', gap: 8, flexWrap: 'wrap', fontSize: '0.75rem', color: '#9fb4d8' }}>
        <span>{counts.upcoming} upcoming</span>
        <span>·</span>
        <span style={{ color: counts.live ? '#6abaff' : '#9fb4d8' }}>{counts.live} live</span>
        {counts.finished > 0 && <><span>·</span><span>{counts.finished} finished</span></>}
      </div>

      {/* Batch 5b: redeem a promo entry code for a qualifier credit. */}
      <div style={{ background: 'linear-gradient(135deg, rgba(10,10,20,0.9), rgba(20,30,70,0.6))', border: '1px solid rgba(255,210,74,0.25)', borderRadius: 12, padding: '12px 14px' }}>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <input
            value={redeemCode}
            onChange={(e) => setRedeemCode(e.target.value.toUpperCase())}
            onKeyDown={(e) => { if (e.key === 'Enter') handleRedeem(); }}
            placeholder="Enter entry code"
            maxLength={8}
            style={{ flex: 1, minWidth: 0, padding: '8px 10px', borderRadius: 8, fontSize: '0.85rem', letterSpacing: '0.12em', textTransform: 'uppercase', background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.14)', color: '#fff', outline: 'none' }}
          />
          <button onClick={handleRedeem} disabled={redeeming || !redeemCode.trim()} style={{
            padding: '8px 16px', borderRadius: 8, fontSize: '0.82rem', fontWeight: 700, whiteSpace: 'nowrap',
            border: 'none', cursor: redeeming || !redeemCode.trim() ? 'default' : 'pointer',
            background: redeeming || !redeemCode.trim() ? 'rgba(255,255,255,0.1)' : 'linear-gradient(135deg,#ffd24a,#e6b422)',
            color: redeeming || !redeemCode.trim() ? '#8298c4' : '#0a1628',
          }}>{redeeming ? 'Redeeming…' : 'Redeem'}</button>
        </div>
        {redeemMsg && (
          <div style={{ marginTop: 8, fontSize: '0.78rem', fontWeight: 600, color: redeemMsg.ok ? '#ffd24a' : '#cfe0ff' }}>
            {redeemMsg.text}
          </div>
        )}
      </div>

      {list.map((q) => {
        const color = TYPE_COLORS[q.type] || '#ffd24a';
        const state = qualifierSignupState(q, now);
        const live = state === 'running' || state === 'late';
        const qs = qualStatus?.[q.type];
        // 2026-11-21 — a league night pays no championship seats.
        const league = isLeagueItem(q);
        const seatsLine = league ? null : seatsForTopText(q.seatsForTop, q.seatPackage);
        const held = qualifierTablesHeld(q, now);
        const breaksLine = qualifierBreaksText(q.structure);
        // 2026-12-06 — "11 left of 12 players" while it runs; the late-entry window under the
        // newer server's early close ("open until at least 1:00 PM MT", then "... or 10 players left").
        const playersLine = qualifierPlayersLine(q, now);
        const lateTail = state === 'late' && !held ? qualifierLateWindowTail(q, now) : null;
        // 2026-12-06 (owner: "Also need a switch to open registration without restarting the
        // server") — held open by the director's switch: "Late entry reopened - open until 3:00 PM MT".
        const lateReopened = state === 'late' && !held ? qualifierLateReopenedText(q, now) : null;
        return (
          <div key={q.qualifierId} className="qualifier-card" onClick={() => setOpenDashboard(q.qualifierId)} style={{
            background: 'linear-gradient(135deg, rgba(10,10,20,0.95), rgba(20,30,70,0.7))',
            border: `1px solid ${live ? 'rgba(106,186,255,0.45)' : color + '33'}`,
            borderRadius: 14, padding: '16px', cursor: 'pointer', minWidth: 0,
          }}>
            {/* Header */}
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10, marginBottom: 10 }}>
              <span style={{ fontSize: '1.6rem', lineHeight: 1 }}>{TYPE_ICONS[q.type] || '🏆'}</span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  <span style={{ fontWeight: 700, fontSize: '0.98rem', color: '#fff' }}>{q.name}</span>
                  <span style={{ fontSize: '0.62rem', fontWeight: 700, padding: '2px 8px', borderRadius: 20, background: `${color}22`, color, border: `1px solid ${color}55`, textTransform: 'uppercase' }}>{q.typeLabel}</span>
                  {live && <span style={{ fontSize: '0.62rem', fontWeight: 700, padding: '2px 8px', borderRadius: 20, background: 'rgba(106,186,255,0.15)', color: '#6abaff', border: '1px solid rgba(106,186,255,0.4)', textTransform: 'uppercase' }}>Live</span>}
                </div>
                <div style={{ color: '#9fb4d8', fontSize: '0.76rem', marginTop: 2 }}>
                  {q.scheduledAt != null ? formatWhen(q.scheduledAt) : 'Start time not announced yet'}
                </div>
              </div>
              <div style={{ textAlign: 'right', flexShrink: 0 }}>
                {!live && state !== 'finished' && q.scheduledAt != null && q.scheduledAt > now && (
                  <>
                    <div style={{ color, fontWeight: 700, fontSize: '0.85rem' }}>{formatCountdown(q.scheduledAt, now)}</div>
                    <div style={{ color: '#8298c4', fontSize: '0.68rem' }}>until start</div>
                  </>
                )}
                {live && <div style={{ color: '#6abaff', fontWeight: 700, fontSize: '0.82rem' }}>{held ? 'Tables open' : 'In Progress'}</div>}
                {state === 'finished' && <div style={{ color: '#9fb4d8', fontWeight: 700, fontSize: '0.82rem' }}>{q.cancelled ? 'Cancelled' : 'Finished'}</div>}
              </div>
            </div>

            {/* Stats row — server numbers only */}
            <div style={{ display: 'flex', gap: 12, marginBottom: 12, fontSize: '0.76rem', color: '#9fb4d8', flexWrap: 'wrap' }}>
              <span className={playersLine.left ? 'qualifier-players-left' : undefined}>👥 <strong style={{ color: '#fff' }}>{playersLine.count}</strong>{playersLine.text}</span>
              {q.structure?.startingStack && <span>🎰 Stack: <strong style={{ color: '#fff' }}>{q.structure.startingStack.toLocaleString()}</strong></span>}
              {breaksLine && <span className="qualifier-breaks-line">☕ {breaksLine}</span>}
              {seatsLine && <span style={{ color: '#ffd24a' }}>🎟 {seatsLine}</span>}
              {qs && qs.qualified && !live && state !== 'finished' && (
                <span style={{ color: '#ffd24a' }}>✓ {qs.credits} credit{qs.credits === 1 ? '' : 's'}</span>
              )}
              {state === 'open' && q.signupClosesAt != null && (
                <span style={{ color: '#ffd24a' }}>⏱ Signup closes in {formatCountdown(q.signupClosesAt, now)}</span>
              )}
              {held && (
                <span className="qualifier-hold-status" style={{ color: '#ffd24a' }}>⏱ {qualifierTablesOpenStatusText(q)}</span>
              )}
              {lateReopened ? (
                <span className="qualifier-late-reopened" style={{ color: '#6abaff' }}>⏱ {lateReopened}</span>
              ) : lateTail ? (
                <span className="qualifier-late-window" style={{ color: '#6abaff' }}>⏱ Late registration{lateTail}</span>
              ) : state === 'late' && !held && q.lateRegUntil != null && (
                <span style={{ color: '#6abaff' }}>⏱ Late registration until {formatDenverTime(q.lateRegUntil)}</span>
              )}
            </div>

            {listsRow(q)}

            {/* 2026-11-21 (owner: the Online League) — a league night: free entry,
                its lines, rules + standings, instead of HOW TO QUALIFY (no credit). */}
            {league ? (
            <div className="online-league-about" style={{ marginBottom: 12, padding: '10px 12px', borderRadius: 8, background: 'rgba(90,140,230,0.06)', border: '1px solid rgba(90,140,230,0.18)', fontSize: '0.76rem', color: '#9fb4d8', lineHeight: 1.5 }}>
              <div style={{ color: '#cfe0ff', fontWeight: 700, marginBottom: 4, fontSize: '0.7rem', letterSpacing: '0.05em' }}>🃏 ONLINE LEAGUE</div>
              {leagueInfo(q)}
              <div style={{ marginTop: 8, display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                {rulesLink(q, 'Online League Rules')}
                {standingsLink(q)}
              </div>
            </div>
            ) : (
            /* How to qualify — the official guidelines. */
            <div style={{ marginBottom: 12, padding: '10px 12px', borderRadius: 8, background: 'rgba(90,140,230,0.06)', border: '1px solid rgba(90,140,230,0.18)', fontSize: '0.76rem', color: '#9fb4d8', lineHeight: 1.5 }}>
              <div style={{ color: '#cfe0ff', fontWeight: 700, marginBottom: 4, fontSize: '0.7rem', letterSpacing: '0.05em' }}>📋 HOW TO QUALIFY</div>
              {/* 2026-11-21 (owner: "Do not show the monthly qualifiers") — while
                  MONTHLY_QUALIFIERS_SHOWN is false the weekly line ends at the seats
                  ("... at Bally's Blackhawk.") with no "advance to the Monthly Major";
                  set the flag true and both original lines come back. */}
              {MONTHLY_QUALIFIERS_SHOWN && q.type === 'monthly' ? (
                <>Three ways in: <strong style={{ color: '#fff' }}>top 10%</strong> of any Weekly online qualifier · <strong style={{ color: '#fff' }}>top 20%</strong> of each league's leaderboard (auto-added on the 1st) · <strong style={{ color: '#fff' }}>top 20%</strong> of your venue's average attendance.{seatsLine ? ` ${seatsLine} at Bally's Blackhawk.` : ''}</>
              ) : MONTHLY_QUALIFIERS_SHOWN ? (
                <>Finish <strong style={{ color: '#fff' }}>top 5 in any live game</strong> at any venue to earn a credit and an entry here.{seatsLine ? ` ${seatsLine} at Bally's Blackhawk;` : ''} the top 10% advance to the Monthly Major.</>
              ) : (
                <>Finish <strong style={{ color: '#fff' }}>top 5 in any live game</strong> at any venue to earn a credit and an entry here.{seatsLine ? ` ${seatsLine} at Bally's Blackhawk.` : ''}</>
              )}
              {/* 2026-11-21 repair round 2 — the Online League's top 5 each night also
                  earn the weekly credit (owner): named while a league night gives it. */}
              {q.type === 'weekly' && onlineLeagueGivesWeeklyCredit(list) && (
                <div className="online-league-credit-route" style={{ marginTop: 6 }}>{ONLINE_LEAGUE_WEEKLY_ROUTE_TEXT}</div>
              )}
              {qualifierHasWeeklyRules(q) && <div style={{ marginTop: 8 }}>{rulesLink(q, 'Weekly Qualifier Rules')}</div>}
            </div>
            )}

            {renderAction(q)}
            {broadcastNotice(q)}
          </div>
        );
      })}

      {dashboardNode}
      {rulesNode}
    </div>
  );
}
