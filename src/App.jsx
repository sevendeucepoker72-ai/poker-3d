import { useEffect, useState, useRef, useCallback, Component, lazy, Suspense } from 'react';
import { useGameStore, clearOtherAccountOidcFromTicketTab, setKeepTableScreenProbe } from './store/gameStore';
import { useTableStore, forgetSitOutPreference, rememberSitOutPreference, SIT_OUT_PREF_KEY, isLiveSeatState, perTableSessionReset } from './store/tableStore';
// Gameplay audit C3 (2026-10-21) — navigation / reconnect / join-leave rules.
import {
  isOtherTableReply, bootRestoreShowsTable, newHandWipesYourCards, resyncPayloadOf, seatHintOf, wasSeatedOf,
  SEAT_RELEASED_TEXT, seatVacatedText, leftTableIdOf, challengeAutoJoinAllowed, clubChallengeNoticeText,
  CHALLENGE_JOIN_WINDOW_MS, tablesEndedByRefusal, mainTableIdOf,
  TABLE_GONE_TEXT, TABLE_GONE_CHIPS_TEXT, tableGoneCreditsChips,
} from './utils/tableFlows';
import { runTableBack, consumeProgrammaticBack } from './services/tableBack';
import { useTimerStore, serverNow } from './store/timerStore';
import { getAuthToken, setAuthToken, clearAuthToken, setOAuthItem, bearerForThisTab } from './services/tokenStorage';
import { runSocketLogin, isCredentialDead, isDefinitiveLoginFailure } from './services/socketAuth';
// 2026-10-07 — game suspension + guest play OFF: server play refusals (C5).
import {
  reportPlayRefusal, playRefusalCode, playRefusalText, refusalNeedsSignIn,
  startAccountSignIn, GUEST_DISABLED,
} from './services/playRefusal';
import PlayRefusalNotice from './components/ui/PlayRefusalNotice';
// 2026-12-11 (discipline step 5) — chat refusals ('chat_restricted'), the
// account-notice card and the Code of Conduct sheet. Each shows only when the
// server / master sends its field: an older one shows today's screens.
import { reportChatRefusal } from './services/chatRefusal';
import ChatRefusalNotice from './components/ui/ChatRefusalNotice';
import AccountNoticeCard from './components/ui/AccountNoticeCard';
import OnlineConductSheet from './components/ui/OnlineConductSheet';
import { useAccountNoticeStore } from './store/accountNoticeStore';
import { reauthSocket, fenceDroppedSignIn } from './services/socketReauth';
// 2026-10-09 — resumable ticket sessions (R1), guest carry-over (R2) and
// "Create a free account" (R3).
import {
  saveTicketResume, readResumeRecordForBoot, readResumeRecordForUser, clearResumeRecord,
  setTabSession, markTicketSignIn, RESUME_INVALID, RESUME_EVENT,
  masterIdFromLoginResult, resumeRecordMasterId, getTabSession,
} from './services/sessionResume';
import { stashGuestCredential, oidcSubject, deviceHoldsOtherOidcSignIn, getHttpBearer } from './services/tokenStorage';
// 2026-10-10 (S3) — a bridged link kept to THIS tab (the browser holds
// another account's sign-in): the boot reads / wipes only the tab's own copies.
import {
  getOAuthItem, isTabScopedSignIn, tabScopedMasterUserId, endTabScopedSignIn,
  wipeStoredSignInAfterRevokedRefresh,
} from './services/tokenStorage';
// 2026-10-10 — P4: the stored-credential boot sign-in waits for a deep-link
// ticket; P7: a ticket tab follows only its own account's sign-out.
import {
  createDeepLinkBootGate, storedSignInWouldSwitchUser, deepLinkFailureText,
  settleBridgeHandoff, deepLinkScreenState, DEEP_LINK_SCREEN_PENDING,
} from './services/deepLinkBootGate';
// 2026-10-10 (S2) — a LIVE tournament seat the player left stays in play
// (absent); the lobby offers "Return to tournament".
// Round 2 (the fixed S2 protocol P-a..P-e): 'tournamentSeatKept' feeds the
// away list, Return = 'returnToTournamentSeat' (services/tournamentReturn),
// late frames of a left table are ignored (services/leftTables).
// Round 3 (P-c' / P-e'): an unanswered Return keeps the seat offered; an away
// seat's bust is a toast + banner line, never a switch or a blanked table.
// Round 6 (P-c'' / P-h'): the latest connection wins a Return — the tab that
// loses the seat is told 'tournamentSeatTakenOver' (toast + Return banner);
// an entrant outside the tournament's rooms is told it finished with
// 'tournamentFinishedForEntrant' (toast + banner line, never the overlay).
import {
  noteTournamentSeat, noteTournamentTableMove, noteGameStateForTournament,
  noteTournamentSeatReturned, noteTournamentOver, noteTournamentSeatKept,
  noteAwaySeatMoved, hasAwaySeatAt, noteSeatRestoredInBackground, clearSeatRestored,
  useTournamentSeatStore, eliminationShownElsewhere, awaySeatOfTournament,
  tournamentFinishedText, noteSeatProtocolServer, noteAwaySeatSitOutWarning,
} from './store/tournamentSeatStore';
// 2026-11-26 (owner orders 2026-11-25, FIX 2) — the sit-out limit's words (pure).
import {
  TOURNAMENT_SIT_OUT_WARNING_EVENT, SIT_OUT_WARNING_TITLE, sitOutWarningText, timeoutSitOutText,
  sitOutLimitEnforcedAt, satOutRemovedHands, satOutRemovedNoShow, satOutRemovedOwnLine, satOutRemovedElsewhereText,
  satOutRemovedRoomText, finishedForEntrantRemovalLine,
} from './utils/tournamentSitOut';
import { TournamentReturnBanner, SeatRestoredBanner } from './components/ui/TournamentSeatNotice';
import {
  handleReturnToTournamentResult, RETURN_TO_TOURNAMENT_RESULT_EVENT,
  TOURNAMENT_SEAT_TAKEN_OVER_EVENT, TOURNAMENT_SEAT_TAKEN_OVER_TEXT,
} from './services/tournamentReturn';
import {
  isTableLeft, noteIgnoredLeftTableFrame, leftTableMergeBase, clearTableLeft,
  forgetLeftTable, resetLeftTables, markTableLeft,
} from './services/leftTables';
// R2 (K3, 2026-10-11) — tournament registrations (C2), the career result on
// the lobby (APPUI-24), a club challenge that opens its table (APPUI-53), the
// qualifier result line (C3) and the admin maintenance flag (APPUI-34).
import { installTournamentRegistry, tournamentCancelledText, useTournamentRegistrationStore } from './store/tournamentRegistrationStore';
import CareerResultNotice from './components/career/CareerResultNotice';
import { followJoinToTable } from './services/joinFollow';
// Sit & Go fix-all F7 — the Game Over line + his own place and prize (pure, probed).
import { finishOverlay, finishFrameOwnResult, prizeSuffix, tournamentResultFrom, frameIsOfTournament, finishShownAs } from './utils/tournamentFinish';
// 2026-12-27 — a notice that gives a tournament hand away waits for its winner
// (or, a bust and the finish, until the hand has been on screen).
import { holdUntilResult, holdUntilWindowEnd, afterSeen } from './store/shownTableStore';
import { whenLastHandClosed } from './components/replay/lastHandScreen';
const notifyWithResult = (n) => holdUntilResult(() => useProgressStore.getState().addNotification(n));
const notifyAfterHand = (n) => holdUntilWindowEnd(() => useProgressStore.getState().addNotification(n));
// Sit & Go fix-all C2 — live hand records carry their table's kind (tournament hands are not wallet results).
import { recordKindStamp } from './utils/handLog';
// 2026-10-22 — the tournament clock's receipt stamp (the HUD's local tick) and
// the blind-up / break / pause / resume toasts.
import {
  stampTournamentClockReceipt, blindLevelUpText, tournamentPausedToastText, TOURNAMENT_RESUMED_TOAST,
} from './utils/tournamentClock';
import { useTournamentClockStore } from './store/tournamentClockStore';
// 2026-10-23 (owner: "Turn all off") — a qualifier's tournament id: no help tools at its tables.
import { noteQualifierTournamentId, isHelpToolsOffRefusal } from './utils/qualifierHelpTools';
// 2026-11-21 (owner: "Do not show the monthly qualifiers") - a notice never names one.
import { monthlyQualifierHidden } from './utils/monthlyQualifiers';
// 2026-12-06 review fix (C3) - the no-show notice writes the late-entry time on the
// Denver clock ("2:00 PM MT"), as the qualifier card does. qualifierList is already
// a static import of this entry (utils/tournamentFinish imports it): no new chunk.
import { formatDenverTime } from './utils/qualifierList';
// 2026-12-06 (owner: "Also need a switch to open registration without restarting the
// server") — every serverAnnouncement with a message is shown, any kind (the late-entry
// switch's 'late_reg_reopened' included): the pure rule, tested in Node.
import { serverAnnouncementNotification } from './utils/serverAnnouncement';
import { noteMaintenanceMode, noteServerConnected } from './services/serverFlags';
import { shouldApplyRemoteSignOut, noteIgnoredRemoteSignOut } from './services/crossTabSignOut';
import { maybeOfferGuestCarryOver, resetGuestCarryOver } from './services/guestCarryOver';
import GuestCarryOverPrompt from './components/ui/GuestCarryOverPrompt';
import CreateAccountLink from './components/ui/CreateAccountLink';
// 2026-08-17 P2 — STATIC, deliberately. This was `await import('./services/
// bridge')` inside the boot-auth IIFE, and the comment there claimed the
// Promise.race below covered "a dynamic-import stall". It could not: the import
// was awaited BEFORE the race was constructed, so a stalled module fetch hung
// the whole boot sequence with the deadline not yet armed.
//
// And the fetch was real. Rollup reports INEFFECTIVE_DYNAMIC_IMPORT for this
// module (PlayerAppPushBanner.jsx already imports it statically, so the code
// itself lives in the eager main chunk) — but it still emitted a separate
// 115-byte re-export facade, `assets/bridge-*.js`, which index.html does NOT
// modulepreload. So the dynamic import bought zero code-splitting and cost one
// uncached, un-preloaded, blocking network round-trip on the critical path of
// every bridged sign-in. On the flaky mobile uplinks that dominate this outage,
// a stall there produced ZERO auto-login attempts — the exact outcome this work
// exists to eliminate.
//
// Static import removes the round-trip and the failure mode outright, at no
// byte cost (the module was already in the main chunk). Keep it static.
import { consumeBridgeIfPresent, BRIDGE_EXCHANGE_TIMEOUT_MS } from './services/bridge';
import FriendlyErrorFallback from './components/ui/FriendlyErrorFallback';
// 2026-10-11 (.online fix round 1 — APPUI-23): real reload, failed-chunk
// recovery, URL parameter clean-up, and a validated ?replay= link.
import {
  reloadApp, isAppReloadPending, isChunkLoadError, reloadForChunkFailureCaughtByBoundary,
  removeUrlParams,
} from './services/appReload';
import { parseSharedReplayParam } from './utils/replayPayload';

// Root ErrorBoundary (2026-04-22 audit fixes).
// Previously this wrapped ONLY GameHUD and rendered the raw stack into the
// DOM, which (a) left everything outside GameHUD unprotected, and (b)
// leaked implementation detail to end users. The boundary now wraps the
// full App tree at the default export site, and renders
// FriendlyErrorFallback. The stack is still logged to console for devs.
//
// 2026-10-11 (APPUI-23): Reload is a REAL page reload (reloadApp, which also
// drops a ?replay= link). The old soft reset (setState) re-rendered the same
// broken tree: a failed lazy chunk is cached by React.lazy and re-throws, and
// a crashing replay link crashed again — the player could never get out.
// A chunk that failed to load reloads the page by itself, once (appReload
// guard); the screen then says "Updating…". Reporting: createRoot's
// onCaughtError (main.jsx -> services/errorReporting.js), not here.
class ErrorBoundary extends Component {
  constructor(props) { super(props); this.state = { error: null, updating: false }; }
  static getDerivedStateFromError(error) {
    return { error, updating: isAppReloadPending() || isChunkLoadError(error) };
  }
  componentDidCatch(error, _info) {
    // eslint-disable-next-line no-console
    console.error('[ErrorBoundary] caught:', error && error.stack ? error.stack : error);
    if (isAppReloadPending()) return;
    if (!reloadForChunkFailureCaughtByBoundary(error) && this.state.updating) {
      // Not reloading after all (it already did once a moment ago): the plain
      // error screen with its Reload button.
      this.setState({ updating: false });
    }
  }
  render() {
    if (this.state.error) {
      return (
        <FriendlyErrorFallback
          updating={this.state.updating}
          onReload={() => reloadApp('error-screen')}
        />
      );
    }
    return this.props.children;
  }
}
import { useProgressStore, dailyLoginClaimable } from './store/progressStore';
import { noteFriendRequestCountFrame, noteFriendsListForBadge } from './store/friendRequestStore';
import { displayNameProblem, requestDisplayName } from './utils/displayNameRules';
import { masterIdForMe, meRequestInit, mePatchFrom, standingFrom } from './utils/meRefresh';
import { fetchWithTimeout } from './utils/fetchWithTimeout';
import { profileReturnPath } from './utils/profileTarget';
import { profileNamePatch } from './utils/staffRename';
import { connectToServer, forceReconnect, getSocket, subscribeConnectionStatus, setResyncHint, setSeatHint } from './services/socketService';
import { initPersistence, syncToServer, installBeforeUnloadSync, restoreClientDataFromServer, applyServerPreferences, markClientDataRestoreSettled, clientDataRestoreSettled } from './services/persistenceService';
import { formatReward, purchaseResultText, itemName, setServerShopCatalog } from './utils/economyCatalog';
import LoadingScreen from './components/ui/LoadingScreen';
import LoginScreen from './components/ui/LoginScreen';
// 2026-05-04 unified-push phase 3 — cross-site notification banner.
import PlayerAppPushBanner from './components/PlayerAppPushBanner';
import AuthCallback from './components/ui/AuthCallback';
// 2026-05-07 — SilentCallback + trySilentLogin retired. iframe-based silent
// SSO is broken in modern Chrome regardless of cookie config (CHIPS partition
// keys for iframe contexts are scoped to embedding site, not auth-server).
// Cross-site SSO now relies on top-level redirect from LoginScreen, which
// works because top-level navigation to auth-server makes its cookies
// first-party for the duration of the redirect.
// 2026-07-06 P2 auth fix — RefreshTokenRevokedError no longer imported here:
// the steady-state refresh timer (the only consumer) moved to
// services/authScheduler.js; refreshAccessToken is still used by the BOOT
// auto-login path below.
import { isAuthCallback as checkIsAuthCallback, refreshAccessToken, detectInAppBrowser } from './services/authService';
import { logAuthEvent } from './services/authEvents';
import { startAuthCrossTabListener } from './services/authCrossTab';
// Heavy screens loaded lazily — only when the user first navigates to them
const Lobby = lazy(() => import('./components/ui/Lobby'));
const StreamOverlayView = lazy(() => import('./components/ui/StreamOverlayView'));
const AvatarCustomizer = lazy(() => import('./components/ui/AvatarCustomizer'));
const GameScene = lazy(() => import('./components/scene/GameScene'));
const GameHUD = lazy(() => import('./components/game/GameHUD'));
const CareerMode = lazy(() => import('./components/career/CareerMode'));
import AchievementPopup from './components/ui/AchievementPopup';
import LevelUpPopup from './components/ui/LevelUpPopup';
import MissionsPanel from './components/ui/MissionsPanel';
import SpinReveal from './components/ui/SpinReveal';
import MultiTableTabs from './components/game/MultiTableTabs';
// R1 (2026-10-11, C1) — table screen: a table-level error boundary (a bad frame
// replaces only the table view, never the whole app) and a reconnect banner;
// per-hand state keys are cleared when a delta starts a new hand.
import TableErrorBoundary from './components/game/TableErrorBoundary';
import TableReconnectBanner from './components/game/TableReconnectBanner';
import { clearStalePerHandKeys, sanitizeHandHistory, sanitizeShownCards, viewerHoleCardsOf } from './utils/tablePayload';
import { recordVariantFromTable } from './utils/handLog';
// R3 (contract I1) — a friend's table invite keeps how to enter that table.
import { tableInviteFields } from './utils/tableInvite';
import PlayerNotes from './components/ui/PlayerNotes';
import BottomNav from './components/ui/BottomNav';
import PWAInstallPrompt from './components/ui/PWAInstallPrompt';
import { setOnOpenPlayerNotes } from './components/scene/PokerTable2D';
import KeyboardShortcuts from './components/ui/KeyboardShortcuts';
import Tutorial from './components/ui/Tutorial';
// R2 (APPUI-32) — LAZY: only a ?replay= link renders it from here. A static
// import put it (and, through the overlay manual chunk, ~95KB gz of shared
// modules) on the sign-in path as a serial chunk waterfall.
const HandReplayViewer = lazy(() => import('./components/replay/HandReplayViewer'));
// 2026-11-02 (lead spec C6) — the broadcast producer panel: staff only, LAZY
// (its chunk carries the broadcast Stage + scenes for the program monitor).
const ProducerPanel = lazy(() => import('./components/producer/ProducerPanel'));
import { API_BASE } from './config';
import { checkSubscriptionHealth, isPushSupported, notify } from './hooks/usePushNotifications';
import './components/ui/Transitions.css';

// R2 (S1) — why the server closed the table on screen (`tableClosed.reason`).
const TABLE_CLOSED_TEXT = {
  private_table_idle: 'This private table closed after everyone left.',
  quick_game_over: 'The game is over and its table has closed.',
  tournament_finished: 'The tournament is over and its table has closed.',
  // Gameplay audit F147 / F155 (2026-10-21).
  admin_force_close: 'This table was closed by an administrator.',
  // C3 fix-up (F155) — neutral: a spectator, a tournament / Spin & Go seat
  // (stacks the shutdown flush does not cash) and a table gone for another
  // reason get no chips claim; a seated cash-kind seat gets TABLE_GONE_CHIPS_TEXT.
  table_gone: TABLE_GONE_TEXT,
};

// Gameplay audit F140 (2026-10-21) — the store's sign-in keeps the table
// screen while this socket holds a live seat there (gameStore cannot import
// the table store).
setKeepTableScreenProbe(() => {
  const ts = useTableStore.getState();
  return isLiveSeatState(ts.gameState) && !ts.isSpectating;
});

/**
 * Decode a ?replay=... URL param into a history object (returns null on failure).
 * 2026-10-11 (APPUI-23): the payload is validated and normalized
 * (utils/replayPayload). An invalid link is removed from the address bar and
 * ignored — the app boots normally instead of crashing on every load.
 */
function parseReplayParam() {
  try {
    const param = new URLSearchParams(window.location.search).get('replay');
    if (param === null) return null;
    const history = parseSharedReplayParam(param);
    if (!history) {
      console.warn('[replay] ignored an invalid ?replay= link');
      removeUrlParams(['replay']);
    }
    return history;
  } catch {
    return null;
  }
}

/**
 * PWA shortcut action from manifest (e.g. ?action=quickplay).
 * 2026-10-11 (APPUI-12): only the manifest's own shortcuts are actions; any
 * other value is dropped from the URL. App consumes the action exactly once
 * (consumePwaAction) and removes it from the URL then.
 */
const PWA_SHORTCUT_ACTIONS = new Set(['quickplay', 'spingo']);
function getPWAAction() {
  try {
    const action = new URLSearchParams(window.location.search).get('action');
    if (action === null) return null;
    if (PWA_SHORTCUT_ACTIONS.has(action)) return action;
    removeUrlParams(['action']);
    return null;
  } catch {
    return null;
  }
}

/**
 * 2026-11-02 (lead spec C6) — ?producer=1 opens the broadcast producer panel
 * over the lobby once signed in. Consumed EXACTLY ONCE: read at mount and
 * removed from the address bar at once (a reload never reopens it). The panel
 * shows "Staff only." to a non-admin and the server re-checks every call.
 */
function parseProducerParam() {
  try {
    const p = new URLSearchParams(window.location.search);
    if (!p.has('producer')) return false;
    const on = p.get('producer') === '1';
    removeUrlParams(['producer']);
    return on;
  } catch {
    return false;
  }
}

/** OBS browser-source overlay: ?overlay=<tableId>&delay=<sec>&theme=<name> */
function parseOverlayParam() {
  try {
    const p = new URLSearchParams(window.location.search);
    const tableId = p.get('overlay');
    if (!tableId) return null;
    return { tableId, delaySec: Math.max(0, Number(p.get('delay')) || 0), theme: p.get('theme') || 'sapphire' };
  } catch (_) {
    return null;
  }
}

/**
 * Deep-link from player app (americanpub.poker). Two shapes:
 *   1. Waitlist hand-off: ?context=waitlist&gameId=...&position=...&venue=...&startTime=...&token=...
 *      App auto-auths and joins Beginner's Table with waitlist banner.
 *   2. General "Play Online": ?token=...
 *      App auto-auths only; user lands on the normal lobby signed in.
 * Returns null when neither applies.
 */
function parseDeepLinkContext() {
  try {
    const params = new URLSearchParams(window.location.search);
    const token = params.get('token');
    if (!token) return null;

    const ctx = (params.get('context') === 'waitlist')
      ? {
          source: 'waitlist',
          token,
          gameId: params.get('gameId') || null,
          position: Number(params.get('position')) || null,
          venue: params.get('venue') || null,
          startTime: params.get('startTime') || null,
        }
      : { source: 'general', token };

    // Scrub the token + context params from the URL bar immediately so the
    // ticket doesn't sit in window.location / history / referrer / page title.
    // The parsed context stays in React state.
    try {
      const cleanPath = window.location.pathname + window.location.hash;
      window.history.replaceState({}, document.title, cleanPath || '/');
    } catch { /* ignore */ }

    return ctx;
  } catch (_) {
    return null;
  }
}

// Username chooser — shown after first phone login
function ChooseUsernameScreen() {
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = () => {
    if (loading) return;
    // Mirror the server-side rule (authManager.setDisplayName + the C8.2
    // phone-like / reserved refusals) so users get immediate feedback instead
    // of a round-trip rejection. Server is still the real gate — never trust
    // this check alone. 2026-11-26 (ON-9) — one shared rule
    // (utils/displayNameRules.js), incl. "no phone-like names" (such a name
    // was accepted and then shown to everyone else as "Player").
    const problem = displayNameProblem(name);
    if (problem) { setError(problem.text); return; }
    setLoading(true);
    setError('');
    const socket = getSocket();
    if (!socket) { setError('Not connected'); setLoading(false); return; }
    // ON-9 — settles once: the answer, or after 10 s "The game server did not
    // answer — try again." (the button used to spin forever).
    requestDisplayName(socket, name, { fallback: 'Failed to set name' }).then((r) => {
      setLoading(false);
      if (r.success) {
        useGameStore.getState().setPlayerName(r.displayName);
        // ON-8 / ON-9 (C8.1) — he has a name now: the lobby is the lobby
        // again (setScreen sends a needs-a-name account back here).
        useGameStore.setState({ needsUsername: false });
        useGameStore.getState().setScreen('lobby');
      } else {
        setError(r.text);
      }
    });
  };

  return (
    <div style={{ position: 'fixed', inset: 0, background: '#0a1628', display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: 'system-ui' }}>
      <div style={{ width: 'min(360px, calc(100vw - 32px))', padding: 32, background: '#111827', borderRadius: 16, border: '1px solid rgba(120, 160, 255,0.2)' }}>
        <h2 style={{ color: '#ffd24a', margin: '0 0 8px', textAlign: 'center' }}>Choose Your Name</h2>
        <p style={{ color: '#888', fontSize: '0.85rem', textAlign: 'center', margin: '0 0 24px' }}>
          This is how other players will see you at the table.
        </p>
        <input
          type="text" value={name} onChange={e => setName(e.target.value)}
          onKeyDown={e => e.key === 'Enter' && handleSubmit()}
          placeholder="Enter display name" maxLength={20} autoFocus
          aria-label="Enter display name"
          style={{
            width: '100%', padding: '14px 16px', borderRadius: 10, fontSize: '1rem',
            background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(120, 160, 255,0.3)',
            color: '#fff', outline: 'none', boxSizing: 'border-box',
          }}
        />
        {/* R3 (K2-4) — the error line is blue, not red (as LoginScreen's hints). */}
        {error && <div style={{ color: '#93C5FD', fontSize: '0.8rem', marginTop: 8 }}>{error}</div>}
        <button onClick={handleSubmit} disabled={loading} style={{
          width: '100%', padding: '14px', marginTop: 16, borderRadius: 10,
          background: 'linear-gradient(135deg, #ffd24a, #ffd24abb)',
          color: '#0a0a1a', border: 'none', cursor: 'pointer',
          fontWeight: 700, fontSize: '1rem', opacity: loading ? 0.6 : 1,
        }}>
          {loading ? 'Setting...' : 'Continue'}
        </button>
      </div>
    </div>
  );
}

// Thin fallback shown while a lazy chunk loads
function ChunkLoader() {
  return <div style={{ position:'fixed', inset:0, background:'#050c20', display:'flex', alignItems:'center', justifyContent:'center', color:'#aaaaaa', fontFamily:'system-ui', fontSize:'0.9rem' }}>Loading…</div>;
}

function App() {
  const screen = useGameStore((s) => s.screen);
  const isLoggedIn = useGameStore((s) => s.isLoggedIn);
  const [connStatus, setConnStatus] = useState('disconnected');
  const [loading, setLoading] = useState(true);
  const [loadingExiting, setLoadingExiting] = useState(false);
  // OAuth2 callback detection
  //
  // 2026-10-06 — resettable. This used to be a mount-only latch with no
  // setter, so <AuthCallback/> stayed on screen until a full page load. HEAD's
  // only way out was AuthCallback's always-firing 25s timer that reloaded to
  // '/'; once the socket login was routed through runSocketLogin (which clears
  // its watchdog on success) a SUCCESSFUL sign-in sat on "Signing in..."
  // forever. AuthCallback now calls handleAuthCallbackExit when it is done.
  const [isOAuthCallback, setIsOAuthCallback] = useState(() => checkIsAuthCallback());
  // Set when the callback exits signed in (or with a definitive refusal), so
  // the boot auto-login effect — which re-runs when isOAuthCallback flips to
  // false — does not start a second, redundant login on the same socket.
  const skipBootAutoLoginRef = useRef(false);
  const handleAuthCallbackExit = ({ signedIn = false, notice = null, returnTo = null } = {}) => {
    console.warn('[auth-callback-exit]', signedIn ? 'signed-in' : (notice ? 'refused' : 'to-login'));
    if (signedIn || notice) skipBootAutoLoginRef.current = true;
    if (notice) {
      try { useGameStore.setState({ sessionExpiredNotice: notice }); } catch { /* best-effort */ }
    }
    // 2026-11-26 (ON-16) — back to the shared profile link the sign-in started
    // from (`/?profile=<id>` only; the lobby opens it), else '/'.
    try { window.history.replaceState({}, '', profileReturnPath(returnTo) || '/'); } catch { /* ignore */ }
    setIsOAuthCallback(false);
  };
  // Shared replay link — show viewer without requiring login
  const [sharedReplay] = useState(() => parseReplayParam());
  const [overlayConfig] = useState(() => parseOverlayParam());
  // 2026-11-02 (lead spec C6) — the producer panel (Lobby admin bar, or ?producer=1 once).
  const [producerOpen, setProducerOpen] = useState(() => parseProducerParam());
  const openProducer = useCallback(() => setProducerOpen(true), []);
  const closeProducer = useCallback(() => setProducerOpen(false), []);
  // PWA shortcut action — auto-trigger after login
  // 2026-10-11 (APPUI-12) — consumed EXACTLY ONCE per launch. It used to be a
  // mount-time constant passed to every Lobby mount, so each Back to Lobby
  // auto-joined another Quick Play / Spin & Go. The Lobby asks
  // consumePwaAction() before acting (a ref makes a second ask return false);
  // consuming clears it and removes ?action= from the URL (a reload never
  // replays it).
  const [pwaAction, setPwaAction] = useState(() => getPWAAction());
  const pwaActionConsumedRef = useRef(false);
  const consumePwaAction = useCallback((how = 'used') => {
    if (pwaActionConsumedRef.current) return false;
    pwaActionConsumedRef.current = true;
    removeUrlParams(['action']);
    setPwaAction(null);
    console.warn('[pwa] shortcut action consumed:', how);
    return true;
  }, []);
  // Deep-link from player app (americanpub.poker). Either a waitlist hand-off
  // (auto-seat at Beginner's + banner) or a general play ticket (auth-only).
  const [deepLinkContext] = useState(() => parseDeepLinkContext());
  const waitlistContext = deepLinkContext?.source === 'waitlist' ? deepLinkContext : null;
  // 2026-10-10 (P4) — the deep link's ticket is this boot's authoritative
  // credential: the stored-credential sign-in (resume / refresh / legacy)
  // waits for its answer and runs only if it FAILS (never after a success,
  // never on its own after a refusal). services/deepLinkBootGate.js.
  const deepLinkBootGateRef = useRef(null);
  if (!deepLinkBootGateRef.current) deepLinkBootGateRef.current = createDeepLinkBootGate(!!deepLinkContext);
  const [deepLinkTimedOut, setDeepLinkTimedOut] = useState(false);
  // 2026-10-07 — the deep-link ticket was REFUSED as a play refusal
  // ({code, message}: player_suspended / login_required / guest_disabled).
  // Shown verbatim instead of the generic "Connection timed out" screen.
  const [deepLinkRefusal, setDeepLinkRefusal] = useState(null);
  const [deepLinkSignInError, setDeepLinkSignInError] = useState(null);
  // 2026-10-10 (Q4) — the deep link has been CONSUMED: its ticket signed this
  // tab in, or the server answered it with a final failure, or the tab got
  // signed in some other way. From then on the deep-link screen is never
  // rendered again on this page load: a later Sign Out (which on a shared
  // browser no longer navigates to /session/end) lands on LoginScreen, not on
  // an endless "Signing you in…" spinner. Never a reload instead — a reload
  // would boot the browser's stored sign-in (possibly ANOTHER account). A
  // play REFUSAL is not consumed (its own screen stays up), nor is a timeout
  // (no answer yet: Retry / Sign in manually stay).
  const [deepLinkConsumed, setDeepLinkConsumed] = useState(false);
  useEffect(() => {
    if (deepLinkContext && isLoggedIn && !deepLinkConsumed) setDeepLinkConsumed(true);
  }, [deepLinkContext, isLoggedIn, deepLinkConsumed]);
  // 2026-07-06 audit P2 — a #bridge_id_token in the URL at mount means we
  // arrived via cross-site SSO and the bridge consumer (below) is about to
  // exchange it + socket-auth. Show a spinner instead of a LoginScreen flash
  // until that resolves. Cleared by the bridge IIFE on completion (ok/fail) and
  // as a safety net when isLoggedIn flips true.
  const [bridgePending, setBridgePending] = useState(() => {
    try { return new URLSearchParams((window.location.hash || '').replace(/^#/, '')).has('bridge_id_token'); }
    catch { return false; }
  });
  const [showSpinReveal, setShowSpinReveal] = useState(false);
  const [spinMultiplier, setSpinMultiplier] = useState(2);
  const [quickGameResult, setQuickGameResult] = useState(null);
  const [notesPlayer, setNotesPlayer] = useState(null);
  // Active nav tab — persisted in sessionStorage so a screen transition
  // (lobby → table → lobby) or a tab-close-and-reopen doesn't reset the user
  // to "home". Bounded to known tabs; unknown values fall back to 'home'.
  const [activeNavTab, setActiveNavTab] = useState(() => {
    try {
      const saved = sessionStorage.getItem('poker_active_nav_tab');
      // R2 (APPUI P3) — the Social tab's id is 'social' (the list said
      // 'friends', so a reload on Social always reopened Home).
      const KNOWN = new Set(['home', 'play', 'social', 'shop', 'profile']);
      return KNOWN.has(saved) ? saved : 'home';
    } catch { return 'home'; }
  });
  useEffect(() => {
    try { sessionStorage.setItem('poker_active_nav_tab', activeNavTab); } catch { /* ignore */ }
  }, [activeNavTab]);

  // 2026-07-06 audit P2 — clear the bridge-handoff spinner on login success,
  // and cap it at 26s (just past the bridge socket-auth 25s timeout) so a
  // failed/stalled handoff falls through to LoginScreen instead of hanging.
  useEffect(() => {
    if (!bridgePending) return undefined;
    if (isLoggedIn) { setBridgePending(false); return undefined; }
    const t = setTimeout(() => setBridgePending(false), 26000);
    return () => clearTimeout(t);
  }, [bridgePending, isLoggedIn]);

  // Gameplay audit F138 (2026-10-21) — a seat restore ('reconnectedToTable')
  // that arrived BEFORE the boot sign-in's loginResult (the server restores
  // first, then answers the login): login() put the player in the lobby while
  // his seat kept playing (auto-folded, blinded). The restore is remembered
  // here and the table opens the moment the sign-in lands (zustand subscribe:
  // synchronous, so the lobby never mounts — a home-screen shortcut cannot
  // fire first). Cleared on every sign-in edge, a disconnect, and by age.
  const pendingBootRestoreRef = useRef(null);
  useEffect(() => {
    const unsub = useGameStore.subscribe((st, prev) => {
      if (!prev || st.isLoggedIn === prev.isLoggedIn) return;
      const pending = pendingBootRestoreRef.current;
      pendingBootRestoreRef.current = null;
      if (!st.isLoggedIn || !pending) return;
      const ts = useTableStore.getState();
      if (bootRestoreShowsTable(pending, { screen: st.screen, gameState: ts.gameState, isSpectating: ts.isSpectating })) {
        try { console.warn('[seat-restore] restored before the sign-in answered: opening the table'); } catch { /* ignore */ }
        useGameStore.getState().setScreen('table');
      }
    });
    return unsub;
  }, []);

  // Gameplay audit F155 (2026-10-21) — the resume resync ('requestState' on
  // visibility) names the table on screen and whether he sat there.
  useEffect(() => {
    setResyncHint(() => resyncPayloadOf(useTableStore.getState(), useGameStore.getState().screen));
    setSeatHint(() => seatHintOf(useTableStore.getState(), useGameStore.getState().screen));
    return () => { setResyncHint(null); setSeatHint(null); };
  }, []);

  // Transition state
  const [displayedScreen, setDisplayedScreen] = useState(screen);
  const [transitionClass, setTransitionClass] = useState('');
  const prevScreenRef = useRef(screen);

  // PWA audit #5: Android back-button handling. In an installed PWA the
  // hardware/gesture back button normally EXITS the app — which is
  // jarring mid-hand. Push a synthetic history entry on table entry,
  // then intercept popstate to show a leave-confirm toast instead of
  // letting the navigation proceed. On lobby back press, the app
  // exits normally (expected behaviour).
  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (screen !== 'table') return;
    // Push a guard entry so back pops *this* synthetic one instead of
    // exiting the PWA's history stack.
    const guard = { __pokerGuard: true, at: Date.now() };
    try { window.history.pushState(guard, ''); } catch { /* ignore */ }
    const onPopState = () => {
      // Gameplay audit F139 (2026-10-21) — Back means what "Back to Lobby"
      // means: GameHUD's handler (the tournament leave dialog, the Spin & Go
      // forfeit confirm, the mid-hand confirm, then leaveTable /
      // stopSpectating). It used to switch the screen only: the seat was
      // never left and was dealt in, blinded and auto-folded while he
      // believed he had left. A modal's own history.back() is not his Back.
      if (consumeProgrammaticBack()) {
        try { if (!(window.history.state && window.history.state.__pokerGuard)) window.history.pushState(guard, ''); } catch { /* ignore */ }
        return;
      }
      const res = runTableBack();
      try { console.warn('[back-button] the table Back runs Back to Lobby:', res); } catch { /* ignore */ }
      if (res === 'none') {
        // No table view mounted (the table error card): to the lobby, the
        // seat kept — as that card's own Lobby button does.
        useGameStore.getState().setScreen?.('lobby');
        return;
      }
      // Still on the table (a confirm was cancelled / the tournament dialog
      // is up): re-push the guard so the next back press is still caught.
      if (res !== 'left') { try { window.history.pushState(guard, ''); } catch { /* ignore */ } }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [screen]);

  // S2 round 2 — the "back in your seat" banner belongs to the avatar
  // customizer visit it was shown in; leaving the customizer ends it.
  useEffect(() => {
    if (screen !== 'customizer') { try { clearSeatRestored(); } catch { /* ignore */ } }
  }, [screen]);

  // Handle screen transitions
  useEffect(() => {
    const prevScreen = prevScreenRef.current;
    prevScreenRef.current = screen;

    if (prevScreen === screen) return;

    // Determine transition direction
    const goingToTable = screen === 'table' && (prevScreen === 'lobby' || !prevScreen);
    const goingToLobby = screen === 'lobby' && prevScreen === 'table';

    if (goingToTable) {
      setTransitionClass('slide-in-right');
      setDisplayedScreen(screen);
    } else if (goingToLobby) {
      setTransitionClass('slide-in-left');
      setDisplayedScreen(screen);
    } else {
      setTransitionClass('');
      setDisplayedScreen(screen);
    }

    // Clear transition class after animation
    const timer = setTimeout(() => setTransitionClass(''), 300);
    return () => clearTimeout(timer);
  }, [screen]);

  // 2026-10-11 (APPUI-12) — a shortcut launch that lands on a table first (a
  // restored seat) drops its action unused: a later Back to Lobby must never
  // auto-join.
  useEffect(() => {
    if (pwaAction && screen === 'table') consumePwaAction('superseded by a table');
  }, [pwaAction, screen, consumePwaAction]);

  // Handle bottom nav tab changes
  const handleNavTabChange = (tabId) => {
    setActiveNavTab(tabId);
  };

  // A short brand splash, then fade out. R2 (APPUI P3): it held every launch
  // for 2.2s behind made-up "Connecting / Fetching tables" stages.
  useEffect(() => {
    const exitTimer = setTimeout(() => setLoadingExiting(true), 450);
    const doneTimer = setTimeout(() => setLoading(false), 950);
    return () => { clearTimeout(exitTimer); clearTimeout(doneTimer); };
  }, []);

  // Wire up player notes callback from 3D scene
  useEffect(() => {
    // ON-10 — the seat's { name, publicId } (a plain name from an older caller):
    // notes are keyed by the public id when the seat has one.
    // 2026-12-11 (player discipline step 7) — `report`: the table on screen when
    // the seat was tapped (tableId / tournamentId / handNumber, snapshotted now)
    // for PlayerNotes' "Report player" (shown only when poker-server says on).
    setOnOpenPlayerNotes((subject) => {
      const gs = useTableStore.getState().gameState;
      const report = gs && typeof gs === 'object'
        ? { tableId: gs.tableId ?? null, tournamentId: gs.tournamentId ?? null, handNumber: gs.handNumber ?? null }
        : null;
      setNotesPlayer(
        subject && typeof subject === 'object'
          ? { name: subject.name, publicId: subject.publicId || null, report }
          : (subject ? { name: subject, publicId: null, report } : null),
      );
    });
    return () => setOnOpenPlayerNotes(null);
  }, []);

  // 2026-05-12 — CLAUDE.md Pattern B self-heal port from player-web.
  // Refresh `userRoles`, `isVip`, `vipLevel`, `vipExpiration` from
  // GET /users/:id/me on mount and on every tab-resume, merging into
  // useGameStore. This auto-heals stale-session fields underneath the
  // user without requiring sign-out + back-in (e.g. admin grants the
  // user `dealer`, or extends VIP — that change must reach this tab).
  //
  // Storage note: poker-3d uses a zustand store (useGameStore), NOT a
  // localStorage `pokerSession` blob like player-web. So the merge
  // target is `mergeServerUserFields` on the store; there is no
  // localStorage rewrite step here.
  //
  // The log tags `[dealer-auto-heal]` and `[vip-auto-heal]` are the
  // canonical-features anchors for this feature — Terser preserves
  // string literals, so the deploy guard greps the built bundle for
  // these exact tags.
  useEffect(() => {
    const userId = useGameStore.getState().userId;
    if (!isLoggedIn || !userId) {
      // 2026-12-11 (discipline step 5) — signed out: no account card / Code
      // sheet of the previous account stays up.
      try { useAccountNoticeStore.getState().clear(); } catch { /* best-effort */ }
      return;
    }

    // Async import to avoid pulling sessionLifecycle into the App
    // bundle's eager chunk; it's a tiny module but the dynamic import
    // matches the rest of the App.jsx lazy-load pattern.
    let cancelled = false;
    let removeOnResume = null;

    const refreshUserRolesFromMe = async () => {
      try {
        // R2 (APPUI-27) — the master API's `:id` is the MASTER user id: the
        // OIDC subject of this tab's own bearer. It used to send poker-
        // server's LOCAL id (useGameStore.userId), which names a different
        // master account — this tab merged THAT account's roles / VIP. No
        // provable master id (e.g. a Play Online tab without its own OIDC
        // sign-in) → no refresh; the server stays the authority either way.
        // 2026-11-26 (ON-14, contract online C14) — this never ran: master
        // ids are uuids, and the old `/^\d+$/` check refused every one. Any
        // uuid spelling is accepted now (utils/meRefresh.js).
        let masterId = null;
        let bearer = null;
        try {
          bearer = getHttpBearer();
          masterId = masterIdForMe(oidcSubject(bearer));
        } catch { masterId = null; }
        const init = masterId ? meRequestInit(bearer) : null;
        if (!masterId || !init) {
          // 2026-12-11 (step 5) — no own bearer: no account card / daily Code
          // sheet (a refusal-opened sheet stays; it says where to accept).
          try { useAccountNoticeStore.getState().setStanding(null, null); } catch { /* best-effort */ }
          return;
        }
        // ON-14 — sent WITH this tab's own bearer (a JWT access token, else
        // the JWT id_token; a ticket tab only its own account's): with
        // REQUIRE_AUTH_ENFORCE=1 the master API refuses an anonymous /me, so
        // the old unauthenticated call could never work. The SELF answer
        // also carries email / phone / suspension: only roles / isVip /
        // vipLevel / vipExpiration are kept (mePatchFrom). Any non-2xx ->
        // nothing merged.
        const resp = await fetchWithTimeout(
          `${API_BASE}/users/${encodeURIComponent(masterId)}/me`,
          init,
          8000,
        );
        if (cancelled || !resp.ok) return;
        const body = await resp.json().catch(() => null);
        const patch = mePatchFrom(body);
        // 2026-12-11 (discipline step 5, P5-SPEC.md item 11) — the SELF answer's
        // `standing` (discipline step 2): ONLY {unreadCount, latestTitle,
        // conductAcceptRequired, conductVersion, onlineConductSheet} are kept
        // (standingFrom), for the account-notice card and the Code of Conduct
        // sheet (memory only). The DAILY sheet opens only on the step-5
        // master's onlineConductSheet === true (its ONLINE_CONDUCT_SHEET switch,
        // unset until the owner approves the wording), never on the LIVE
        // conductAcceptRequired alone (store/accountNoticeStore.js).
        // Handed over before the roles early-return below: a body with no
        // roles / VIP change still carries it. No `standing` = nothing shown.
        try { useAccountNoticeStore.getState().setStanding(standingFrom(body), masterId); } catch { /* best-effort */ }
        if (!Object.keys(patch).length) return;

        const before = useGameStore.getState();
        useGameStore.getState().mergeServerUserFields(patch);
        const after = useGameStore.getState();

        // Log tags only when the value actually changed — keeps the
        // console quiet on no-op refreshes while still surfacing real
        // self-heal events for incident triage.
        if (patch.userRoles && before.userRoles !== after.userRoles) {
          try { console.debug('[dealer-auto-heal] userRoles merged from /me'); } catch {}
        }
        if (patch.isVip !== undefined && before.isVip !== after.isVip) {
          try { console.debug('[vip-auto-heal] isVip merged from /me'); } catch {}
        }
      } catch {
        // Swallow — reactive 401 paths (api fetches, socket reconnect)
        // catch real auth failures. This refresh is best-effort.
      }
    };

    // Self-heal a drifted push subscription (browser has a sub the server
    // lost). Fire-and-forget on mount + resume; only when push is supported and
    // already permitted, so it never prompts. 'resynced' needs no user action.
    const healPushSubscription = () => {
      try {
        if (isPushSupported() && typeof Notification !== 'undefined' && Notification.permission === 'granted') {
          checkSubscriptionHealth(userId).catch(() => {});
        }
      } catch { /* best-effort */ }
    };

    // Local nudge when a daily bonus is claimable and the tab is backgrounded.
    // Reads the existing client daily-claim state (progress.lastLoginClaimDate)
    // — no new server field. notify.dailyBonus self-guards on permission.
    const notifyDailyBonusIfClaimable = () => {
      try {
        if (typeof document === 'undefined' || document.visibilityState !== 'hidden') return;
        // R2 (APPUI-36) — the server's Denver claim date, not the UTC date.
        if (dailyLoginClaimable(useProgressStore.getState().progress)) {
          notify.dailyBonus();
        }
      } catch { /* best-effort */ }
    };

    // Fire once on mount.
    refreshUserRolesFromMe();
    healPushSubscription();

    // Re-fire on every tab-resume. sessionLifecycle.onResume returns an
    // unsubscriber.
    import('./services/sessionLifecycle.js').then((mod) => {
      if (cancelled) return;
      if (typeof mod.onResume === 'function') {
        removeOnResume = mod.onResume(() => {
          refreshUserRolesFromMe();
          healPushSubscription();
          notifyDailyBonusIfClaimable();
        });
      }
    }).catch(() => {});

    return () => {
      cancelled = true;
      try { if (typeof removeOnResume === 'function') removeOnResume(); } catch {}
    };
  }, [isLoggedIn]);

  // Install persistence: flush to server on tab close + sync every 30s
  useEffect(() => {
    const cleanupBeforeUnload = installBeforeUnloadSync();
    const interval = setInterval(syncToServer, 30_000);
    return () => {
      clearInterval(interval);
      if (typeof cleanupBeforeUnload === 'function') cleanupBeforeUnload();
    };
  }, []);

  // Track connection status for UI banner
  useEffect(() => {
    const unsubscribe = subscribeConnectionStatus((status) => setConnStatus(status));
    return unsubscribe;
  }, []);

  // 2026-10-09 — guest carry-over (contract R2). After any successful sign-in
  // (and on reconnect), if this device still holds a retired guest account's
  // token, ask the server what it holds and offer ONE "Bring over your guest
  // progress?" prompt. services/guestCarryOver.js decides whether to show
  // anything (it never claims without the player's tap). Signing out hides it.
  const carryUserId = useGameStore((s) => s.userId);
  useEffect(() => {
    if (!isLoggedIn) { resetGuestCarryOver(); return; }
    if (connStatus !== 'connected') return;
    maybeOfferGuestCarryOver().catch(() => {});
  }, [isLoggedIn, carryUserId, connStatus]);

  // Connect to server on mount and wire up event listeners
  useEffect(() => {
    // 2026-11-02 (owner: stream the qualifiers) — the ?overlay= OBS browser
    // source (StreamOverlayView) opens and watches its own socket: none of the
    // player app's listeners (sounds, toasts, seat restore, re-auth on connect)
    // run there, and its connectToServer no longer races this one (a second
    // connectToServer on a socket still connecting replaced it, dropping the
    // first one's listeners). `overlayConfig` never changes after mount.
    if (overlayConfig) return undefined;
    const socket = connectToServer();
    const emoteTimeouts = new Set();
    const quickGameTimeouts = new Set();
    const finishCloseTimers = new Set(); // cancels (afterSeen)
    // Round 6 — one toast per elimination (player + place) and per finished
    // tournament, whichever copy (room broadcast / direct notice) comes first.
    const ELIMINATION_TOAST_DEDUPE_MS = 10_000;
    const recentEliminationToasts = new Map(); // `${playerId}|${position}` -> at
    // Sit & Go fix-all C2 — one tournament's chip result into the in-memory
    // list (utils/tournamentFinish: the prize from the frame, the entry fee
    // from the frame or that tournament's lobby item; unknown stays unknown).
    const noteOwnTournamentResult = (frame) => {
      try {
        const id = frame && frame.tournamentId != null ? String(frame.tournamentId) : null;
        if (!id) return;
        const item = useTournamentRegistrationStore.getState().tournaments.find((t) => String(t.tournamentId) === id) || null;
        const r = tournamentResultFrom(frame, item);
        if (r) useProgressStore.getState().noteTournamentResult(r);
      } catch { /* best-effort */ }
    };
    const finishedToasts = new Map(); // tournamentId -> at
    const claimFinishedToast = (tid) => {
      if (!tid) return true;
      const now = Date.now();
      for (const [k, at] of finishedToasts) { if (now - at > 60_000) finishedToasts.delete(k); }
      if (finishedToasts.has(tid)) return false;
      finishedToasts.set(tid, now);
      return true;
    };
    // Round 7 (Z9) — HIS tournament ending is ONE event, one toast: the
    // finished toast (P-h' 'tournamentFinishedForEntrant', or the room's
    // 'tournamentFinished' off screen) and his OWN elimination notice for the
    // same tournament within the dedupe window (an away runner-up gets both,
    // the finished one first) are not toasted twice.
    const ownEndToasts = new Map(); // tournamentId -> at
    const claimOwnEndToast = (tid) => {
      if (!tid) return true;
      const now = Date.now();
      for (const [k, at] of ownEndToasts) { if (now - at > ELIMINATION_TOAST_DEDUPE_MS) ownEndToasts.delete(k); }
      if (ownEndToasts.has(tid)) {
        try { console.warn('[tournament-seat] one toast per event: his tournament end was already toasted', { tournamentId: tid }); } catch { /* ignore */ }
        return false;
      }
      ownEndToasts.set(tid, now);
      return true;
    };

    // SINGLE 'connect' handler — previously we registered two separate
    // listeners for this event (one setting connected state, one doing
    // oauthLogin + syncTableState). Having two listeners means both
    // fire on every reconnect, so oauthLogin ran twice per reconnect.
    // Merged 2026-04-22 per audit finding #15.
    //
    // Capture handler refs so the effect cleanup below can call
    // `socket.off('connect', handleConnect)` with the specific fn. Calling
    // `socket.off('connect')` with no second arg tears down EVERY listener
    // for that event, including the service-level status + pending-action
    // flush handlers registered inside socketService.js.
    const handleConnect = () => {
      useTableStore.getState().setConnected(true);
      // R2 (APPUI-34) — a new connection: maintenance OFF until announced.
      try { noteServerConnected(); } catch { /* ignore */ }

      // Re-authenticate on every socket connect (initial + reconnect). Railway
      // restarts, brief network drops, and phone-locks all produce a new socket
      // id on the server, so the authSessions entry for the old id is gone —
      // we have to redo the handshake or any in-game action we emit next will
      // be rejected as unauthenticated. Uses the stored OAuth access token.
      //
      // Use tokenStorage so both localStorage (keep-signed-in) and
      // sessionStorage (tab-only) variants are checked on reconnect.
      // 2026-10-09 — a ticket session may hold only its resume token
      // (services/sessionResume.js; bound to this tab's user); reauthSocket
      // presents it.
      const st = useGameStore.getState();
      if (!getAuthToken() && !readResumeRecordForUser(st.userId)) return;
      if (!st.isLoggedIn) return;
      // 2026-10-07 review fix — this used to be a fire-and-forget
      // `socket.emit('oauthLogin', { accessToken: token })`: no refresh first
      // (access tokens live 15 min, so a phone asleep longer reconnected with
      // an expired one) and nobody listened for the answer, so a rejected
      // token left the socket signed out for the rest of the page's life —
      // and, with guest play off, every play attempt refused login_required.
      // reauthSocket refreshes first when the token is expired / near expiry,
      // sends oauthLogin requestId-scoped, waits for loginResult, and retries
      // once with a forced refresh if the server rejects the token itself.
      const reauth = reauthSocket(socket, { reason: 'connect' });

      // PWA audit #2 + #11: after (re)connecting, if the user was
      // previously on a table, explicitly request a fresh game-state
      // sync. The server's reservedSeats restore path kicks in from
      // the oauthLogin handler, but this extra emit guarantees the
      // client has the current hand + seat occupancy + turn state,
      // protecting against the "resume to a stale table view" bug.
      // 2026-10-07 — sent once the re-auth above has ANSWERED (it was a fixed
      // 350ms "so oauthLogin completes first", which no longer holds now that
      // an expired token is refreshed before oauthLogin is sent). The server
      // answers syncTableState from the socket's seat session, which only the
      // oauthLogin seat restore creates — sent earlier, it gets a spectator
      // view. A superseded re-auth means a newer connection is doing its own.
      // Gameplay audit F155 (2026-10-21) — and whether this socket SAT there
      // (read now, before the re-auth answers): a newer server re-attaches a
      // socket whose seat is gone as a spectator (+ 'seatReleased'), and
      // closes a table that is gone ('tableClosed' table_gone), instead of a
      // frozen snapshot / nothing.
      const ts = useTableStore.getState();
      if (ts.gameState?.tableId || ts.currentTableId) {
        const tableId = ts.gameState?.tableId || ts.currentTableId;
        const wasSeated = wasSeatedOf(ts);
        reauth.then((r) => {
          if (r?.reason === 'superseded' || !socket.connected) return;
          try { socket.emit('syncTableState', { tableId, wasSeated }); } catch { /* best-effort resync */ }
        });
      }
    };
    const handleDisconnect = () => {
      useTableStore.getState().setConnected(false);
      // F138 — a restore seen on the dead connection is not this one's.
      pendingBootRestoreRef.current = null;
      // S2 round 2 — the server-side socket is gone: no late frame of a table
      // it left can follow, and the next socket starts a fresh delta baseline.
      try { resetLeftTables(); } catch { /* ignore */ }
    };
    socket.on('connect', handleConnect);
    socket.on('disconnect', handleDisconnect);

    // Handle both full state and delta patches from the server
    socket.on('gameState', (data) => {
      // R2 (P3) — the server's clock, for the turn rings + insurance countdown.
      if (data && typeof data === 'object' && typeof data._serverTs === 'number') {
        try { useTimerStore.getState().noteServerTs(data._serverTs); } catch { /* ignore */ }
      }
      const ts = useTableStore.getState();
      let state;
      if (data && typeof data === 'object' && 'full' in data) {
        // New delta-aware protocol
        if (data.full) {
          // Full state replacement
          state = data.state;
        } else {
          // Partial delta merge contract:
          //   - delta[key] = <value>  → set prev[key] to <value>
          //   - delta[key] = null     → CLEAR prev[key] (set to null). Use
          //                             null explicitly; JSON.stringify drops
          //                             `undefined` on the wire, so the server
          //                             can't clear a field any other way.
          //   - key absent from delta → prev[key] unchanged (standard spread)
          //
          // The raw `{...prev, ...data.delta}` spread is already mostly
          // correct (null overwrites to null, undefined to undefined). This
          // block hardens one edge case: if a downstream consumer treats
          // `null` as "missing" but we want "explicitly cleared", the
          // contract above is now documented and enforced below.
          // 2026-04-22 audit fix: key `prev` on the delta's tableId. The old
          // code read the currently-displayed gameState regardless of target,
          // so a delta for table B would merge against table A's state when
          // the player had A selected — corrupting B's cached state in the
          // activeTables map. Fall back to the top-level gameState only when
          // the delta carries no tableId (legacy single-table path).
          const deltaTableId = data.delta?.tableId;
          // S2 round 2 (V3) — a table this socket left has no activeTables
          // entry any more; its last merged state is kept as the merge base
          // (the server's delta baseline is per socket, so a rejoin of the
          // same table arrives as a delta against what it last sent).
          const prev = deltaTableId
            ? (ts.activeTables.get(deltaTableId)?.gameState ?? leftTableMergeBase(deltaTableId) ?? null)
            : ts.gameState;
          state = prev ? { ...prev, ...data.delta } : { ...data.delta };
          // Clear stale per-hand state whenever the hand changes, regardless of
          // whether the delta itself includes fresh values (they'll arrive in a
          // subsequent message). Prevents old cards / a stale handResult leaking
          // into a new hand.
          // 2026-07-06 FIX: this guarded on `handId`, but the server never sends
          // handId — it sends `handNumber`. So this whole block was DEAD CODE:
          // `handResult` never cleared and lingered into every subsequent hand,
          // which (via `&& !gameState.handResult`) permanently hid the
          // between-turns pre-action pills after the first showdown, and left
          // stale winner banners/cards. Compare `handNumber` so it actually runs.
          if (data.delta?.handNumber != null && data.delta.handNumber !== prev?.handNumber) {
            // Gameplay audit G174 (2026-10-21) — an absent yourCards means
            // "unchanged": the server leaves it out when the new hand dealt
            // him the SAME two cards, and the old wipe hid them (and his
            // action bar) for the whole hand. Wiped only on a cross-table merge.
            if (newHandWipesYourCards(data.delta, prev)) state.yourCards = [];
            if (!data.delta.selectedDiscards) state.selectedDiscards = [];
            if (!data.delta.handResult) state.handResult = null;
            // R1 (TABLEUI-7, contract #5) — the previous hand's chop banner,
            // pot breakdown, training panel and insurance quote never carry
            // into a new hand (null = cleared, like a server null).
            clearStalePerHandKeys(state, data.delta);
          }
        }
      } else {
        // Legacy full-state format (backwards compatibility)
        state = data;
      }
      // 2026-10-22 — a tournamentClock this frame brought gets its local
      // receipt time (skew = receipt - its serverNow; the HUD's level clock
      // ticks from it). A delta without one keeps the earlier stamped object.
      try { stampTournamentClockReceipt(state); } catch { /* best-effort */ }

      // 2026-07-07 gap-fill [5] — multi-table routing. A snapshot for a table
      // that is NOT the one currently on screen must ONLY refresh that table's
      // activeTables cache; it must never clobber the displayed table's
      // gameState / seat / spectator chrome. Before gap [5] only the primary
      // table broadcast, so this was latent; now every background multi-table
      // pane broadcasts a full snapshot each tick (server broadcastGameState),
      // which would otherwise flicker the on-screen table to the wrong data and
      // point the action bar at the wrong seat. currentTableId is null for a
      // normal single-table player, so this guard is a no-op for them.
      const stId = state?.tableId;
      // S2 round 2 (V3) — a late frame for a table this socket LEFT (queued
      // by the server before it processed the leave) never puts the player
      // back there: kept only as that table's merge base, until a
      // reconnectedToTable / join for it arrives (services/leftTables).
      if (stId && isTableLeft(stId)) {
        noteIgnoredLeftTableFrame(stId, state);
        return;
      }
      if (stId) forgetLeftTable(stId);
      if (stId && ts.currentTableId && stId !== ts.currentTableId) {
        ts.updateActiveTable(stId, state);
        return;
      }

      ts.setGameState(state);
      ts.setMySeat(state?.yourSeat ?? -1);
      // 2026-10-10 (S2) — a server that marks tournament tables
      // (isTournament / tournamentId) keeps the tournament-seat memory exact.
      try { noteGameStateForTournament(state); } catch { /* best-effort */ }
      // Round 7 (Z12) — the Sit Out button follows the server's per-session
      // `sittingOut` (broadcastGameState stamps it on every frame of this
      // socket's seat). A DELTA carries it only when it changed: authoritative.
      // A FULL frame's `true` is too; its `false` is not (the forced resyncs —
      // requestState, syncTableState — send getGameStateForPlayer's default
      // false), so a restore's false comes from 'reconnectedToTable' instead.
      // Single-table mode only (the flag is the main seat's).
      try {
        if (!ts.currentTableId && state && Number(state.yourSeat) >= 0 && !state.isSpectator) {
          const isDelta = !!data && typeof data === 'object' && 'full' in data && !data.full;
          let v;
          if (isDelta) { if (data.delta && typeof data.delta.sittingOut === 'boolean') v = data.delta.sittingOut; }
          else if (state.sittingOut === true) v = true;
          if (typeof v === 'boolean' && useTableStore.getState().sittingOut !== v) useTableStore.getState().setSittingOut(v);
        }
      } catch { /* best-effort */ }

      // Handle spectator mode.
      // 2026-04-22 audit fix: unconditionally mirror the server flag so
      // transitions OFF (sit down, claim a seat) actually flip the local
      // UI back to player mode. Previously this only latched true, which
      // left the UI stuck in spectator chrome after the server already
      // considered the socket a seated player.
      ts.setIsSpectating(!!state?.isSpectator);

      // Handle training data from server
      if (state?.trainingData) {
        ts.setTrainingData(state.trainingData);
      } else if (state !== null) {
        ts.setTrainingData(null);
      }

      // Update multi-table state if applicable
      if (state?.tableId) {
        ts.updateActiveTable(state.tableId, state);
      }
    });

    socket.on('tableList', (tables) => useTableStore.getState().setTables(tables));

    // R2 (C2) — tournament registrations live in ONE store hydrated from the
    // server's list (registered / entryId per socket), wherever the player is;
    // a cancelled tournament is said with its refund.
    const stopTournamentRegistry = installTournamentRegistry(socket, {
      onCancelled: (notice) => {
        useProgressStore.getState().addNotification({ type: 'mission', title: 'Tournament cancelled', message: tournamentCancelledText(notice) });
      },
    });
    // R2 review (K3-5) — a qualifier the player registered for was cancelled
    // (too few players / taken off the schedule): say so, and that the
    // qualifier credit it used came back.
    // R3 (S1-6, contract Q1) — a game-server restart releases every upcoming
    // qualifier registration (reason 'server_restart'): he must register again.
    const handleQualifierCancelled = (d) => {
      const credit = d?.creditRefunded ? ' Your qualifier credit was refunded.' : '';
      // 2026-11-21 (owner: the Online League) — a league night's notice (the
      // server adds kind 'league') is titled and worded as the Online League;
      // it used no credit (creditRefunded is false), so no credit sentence.
      const league = d?.kind === 'league';
      if (d?.reason === 'server_restart') {
        useProgressStore.getState().addNotification({ type: 'mission', title: league ? 'Online League cancelled' : 'Qualifier cancelled', message: `Your ${league ? 'Online League' : 'qualifier'} registration was cancelled because the game server restarted — please register again.${credit}` });
        return;
      }
      // 2026-10-20 (owner: no-shows removed + refunded at the start) — told at
      // the next sign-in: the event went ahead without this player.
      if (d?.reason === 'absent_at_start') {
        // 2026-11-21 (owner: "Do not show the monthly qualifiers") - a MONTHLY
        // event (by its name: this notice carries no type) is not named, and its
        // late entry is not offered: it is not listed in Qualifiers while hidden.
        // The released entry and the refund are still said.
        const hiddenMonthly = monthlyQualifierHidden(d);
        const name = hiddenMonthly ? 'A qualifier you registered for' : (d?.qualifierName || (league ? 'The Online League game' : 'The qualifier'));
        const until = d?.lateRegUntil ? new Date(d.lateRegUntil) : null;
        // 2026-12-06 (owner: late entry closes from 1:00 PM at the last seat
        // place) - a qualifier's late entry can close before lateRegUntil, so
        // its time is "at the latest"; a league night closes only at its time.
        // Review fix (C3) - the time on the Denver clock with "MT" (formatDenverTime,
        // as the qualifier card writes it), never the device's own time zone.
        const late = !hiddenMonthly && d?.lateRegOpen && until && !Number.isNaN(until.getTime())
          ? ` Late registration is open until ${formatDenverTime(until.getTime())}${league ? '' : ' at the latest'} — enter again from Qualifiers if a seat is free.`
          : '';
        useProgressStore.getState().addNotification({ type: 'mission', title: league ? 'Online League started without you' : 'Qualifier started without you', message: `${name} started while you were offline, so your entry was released.${credit}${late}` });
        return;
      }
      const why = d?.reason === 'removed_from_schedule' ? 'it was taken off the schedule' : 'not enough players registered';
      useProgressStore.getState().addNotification({ type: 'mission', title: league ? 'Online League cancelled' : 'Qualifier cancelled', message: `${league ? 'An Online League game' : 'A qualifier'} you registered for was cancelled — ${why}.${credit}` });
    };
    socket.on('qualifierCancelled', handleQualifierCancelled);

    // 2026-10-07 — a play refusal (suspended / no account) can answer ANY play
    // path, including ones with no spinner of their own (club-challenge
    // auto-join, joinAdditionalTable, career start, rebuy, tournament register).
    // Those used to reach only this console.error, so the player saw nothing.
    // Route them to the shared PlayRefusalNotice; everything else logs as before.
    // Gameplay audit F143 (2026-10-21) — a join refused AFTER the server left
    // the player's old table in that same request names it (`leftTableId`):
    // that seat is gone, so its view goes too (it froze: no frame follows),
    // and the table screen falls back to the lobby when nothing is left.
    // C3 fix-up (F143) — that leave (handlePlayerLeave) also ended every EXTRA
    // multi-table seat of the socket: those go too (they used to become the
    // shown table — frozen, every tap 'Not at a table').
    const handleLeftTableRefusal = (err) => {
      const left = leftTableIdOf(err);
      if (!left) return;
      let ended = [left];
      try { ended = tablesEndedByRefusal(err, useTableStore.getState().activeTables); } catch { ended = [left]; }
      for (const id of ended) {
        try { useTableStore.getState().forgetTableSession(id); } catch { /* best-effort */ }
      }
      try {
        const g = useGameStore.getState();
        if (g.screen === 'table' && !useTableStore.getState().gameState) g.setScreen('lobby');
      } catch { /* ignore */ }
    };
    socket.on('error', (err) => {
      // 2026-10-24 — a help tool refused at a qualifier table (an old tab / a race; the
      // tools are hidden there): quiet, never a toast or a console error.
      if (isHelpToolsOffRefusal(err)) return;
      handleLeftTableRefusal(err);
      // 2026-12-11 (discipline step 5) — club chat / table chat / coach whisper
      // refused 'chat_restricted': the shared ChatRefusalNotice says so (once;
      // reportPlayRefusal also answers true for it, so the screens' own error
      // listeners never repeat it).
      if (reportChatRefusal(err)) return;
      if (reportPlayRefusal(err)) return;
      console.error('Server error:', err);
    });
    // joinByInviteCode answers on 'joinError' rather than 'error'.
    const handleJoinErrorRefusal = (err) => { handleLeftTableRefusal(err); reportPlayRefusal(err); };
    socket.on('joinError', handleJoinErrorRefusal);

    socket.on('handStarted', (state) => {
      useTableStore.getState().setGameState(state);
      useTableStore.getState().setMySeat(state?.yourSeat ?? -1);
    });

    socket.on('chatMessage', (msg) => {
      useTableStore.getState().addChatMessage(msg);
    });

    // Training mode toggle acknowledgment
    // Gameplay audit F156 — a reply for another table (multi-table) is not
    // the table on screen's; an older server's reply (no tableId) is.
    socket.on('trainingToggled', (data) => {
      const ts = useTableStore.getState();
      if (isOtherTableReply(data, ts.gameState?.tableId)) return;
      ts.setTrainingEnabled(data.enabled);
    });

    // Sit out toggle acknowledgment
    // Gameplay audit F87 / F156 (2026-10-21) — multi-table: the reply names
    // its table; that table's state takes the value (the Sit Out button reads
    // the shown table's own flag there), the store flag only for the table on
    // screen. Single-table mode / an older server: as before.
    // C3 fix-up (F87) — multi-table: a reply for the MAIN seat (the one a
    // reload restores) also updates the remembered Sit Out (GameHUD mirrors it
    // in single-table mode only, so it went stale here).
    // C3 fix-up (F156) — a reply WITHOUT tableId in multi-table mode is an
    // older server's: it toggled the MAIN seat whatever table is on screen.
    // That table's state takes the value (its tab / its view show it), and
    // when another table is on screen a line says where it applied (the
    // button there reads its own table and did not change).
    socket.on('sitOutToggled', (data) => {
      if (!data || typeof data !== 'object') return;
      // 2026-10-26 (owner: a timeout sits a tournament player out "until they
      // tap I'm Back") — the server sat him out because his clock ran out: say
      // why (the tournament "Sitting out ... I'm back" banner follows the seat).
      // 2026-11-26 (owner FIX 2: nobody sits out more than N hands in a row) —
      // the toast adds the limit only when that table's server enforces it
      // (its gameState carries `mySitOutLimit`; an older server never sends
      // it: today's text, word for word).
      // 2026-12-31 (owner: "gone for 20 straight hands", the Online League
      // only; every other tournament 30) — N is the server's: the payload's
      // handsLimit, else THAT table's mySitOutLimit.handsLimit, else 30 (an
      // older server). Never a number written here.
      // Review fix 2026-11-26 — while 7:00 PM MT is what decides about an
      // Online League entrant (the server says so; for whom: the contract in
      // utils/tournamentSitOut.js) no number is told: the payload's
      // protectedUntil / noShowDue pick the first-hour / no-show wording; a
      // server from before those fields: THAT table's
      // mySitOutLimit.protectedUntil (never another table's count).
      if (data.reason === 'timeout' && data.sittingOut === true) {
        try {
          let limitOn = false;
          let tableSitOutLimit = null;
          try {
            const tsT = useTableStore.getState();
            const entry = data.tableId != null ? tsT.activeTables.get(data.tableId) : null;
            limitOn = sitOutLimitEnforcedAt(entry && entry.gameState) || sitOutLimitEnforcedAt(tsT.gameState);
            const onScreen = tsT.gameState
              && (data.tableId == null || String(tsT.gameState.tableId) === String(data.tableId)) ? tsT.gameState : null;
            const own = (entry && entry.gameState) || onScreen;
            tableSitOutLimit = own ? own.mySitOutLimit : null;
          } catch { limitOn = false; tableSitOutLimit = null; }
          let now = Date.now();
          try { now = serverNow(); } catch { /* the local clock */ }
          useProgressStore.getState().addNotification({
            type: 'system', title: 'Sitting out',
            // "Your time ran out, so you're sitting out. Tap I'm back to play again." (+ the limit / first-hour / no-show sentence)
            message: timeoutSitOutText(limitOn, data, tableSitOutLimit, now),
          });
        } catch { /* best-effort */ }
      }
      const ts = useTableStore.getState();
      if (ts.currentTableId != null) {
        let mainId = null;
        try { mainId = mainTableIdOf(ts); } catch { mainId = null; }
        const value = data.sittingOut === true;
        if (data.tableId != null) {
          try { ts.patchTableState(data.tableId, { sittingOut: value }); } catch { /* best-effort */ }
          if (!isOtherTableReply(data, ts.gameState?.tableId)) ts.setSittingOut(data.sittingOut);
          if (mainId != null && String(mainId) === String(data.tableId)) rememberSitOutPreference(value);
          return;
        }
        if (mainId != null) {
          const mainEntry = ts.activeTables.get(mainId);
          const was = !!(mainEntry && mainEntry.gameState && mainEntry.gameState.sittingOut === true);
          try { ts.patchTableState(mainId, { sittingOut: value }); } catch { /* best-effort */ }
          rememberSitOutPreference(value);
          if (String(ts.gameState?.tableId) !== String(mainId) && was !== value) {
            const name = (mainEntry && mainEntry.gameState && mainEntry.gameState.tableName) || 'your first table';
            try { console.warn('[sit-out] an older server applied Sit Out to the main seat, not the table on screen'); } catch { /* ignore */ }
            useProgressStore.getState().addNotification({
              type: 'system', title: 'Sit Out',
              message: value ? `You are sitting out at ${name}.` : `You are playing again at ${name}.`,
            });
          }
          if (String(ts.gameState?.tableId) === String(mainId)) ts.setSittingOut(data.sittingOut);
          return;
        }
      }
      ts.setSittingOut(data.sittingOut);
    });

    // 2026-11-26 (owner orders 2026-11-25, FIX 2) — poker-server warns ONCE
    // per sit-out streak, when a tournament entry has sat out 3 hands in a
    // row ('tournamentSitOutWarning' {tournamentId, tableId, handsSatOut,
    // handsLimit, handsLeft, protectedUntil, message}) on every live socket of
    // that entrant: a 'system' toast titled "Sitting out" (never a 'warn'
    // toast), and, for a seat this tab is AWAY from, a line on the lobby's
    // Return banner (the toast fades at 5 s). At the table the sit-out note
    // keeps the live count (gameState.mySitOutLimit, GameHUD). An older
    // server never sends it.
    const handleTournamentSitOutWarning = (data) => {
      if (!data || typeof data !== 'object') return;
      let now = Date.now();
      try { now = serverNow(); } catch { /* the local clock */ }
      const message = sitOutWarningText(data, now);
      if (!message) return;
      try { noteAwaySeatSitOutWarning(data, now); } catch { /* best-effort */ }
      try {
        useProgressStore.getState().addNotification({ type: 'system', title: SIT_OUT_WARNING_TITLE, message });
      } catch { /* best-effort */ }
    };
    socket.on(TOURNAMENT_SIT_OUT_WARNING_EVENT, handleTournamentSitOutWarning);

    // Spin & Go reveal
    socket.on('spinReveal', (data) => {
      setSpinMultiplier(data.multiplier);
      setShowSpinReveal(true);
    });

    // Quick game over
    socket.on('quickGameOver', (data) => {
      setQuickGameResult(data);
      // (2026-12-27: the 5 s start when no Last Hand screen covers it)
      const wait = whenLastHandClosed(() => {
        const t = setTimeout(() => {
          quickGameTimeouts.delete(t);
          setQuickGameResult(null);
        }, 5000);
        quickGameTimeouts.add(t);
      });
      if (wait) finishCloseTimers.add(wait);
    });

    // Quick game started notification
    socket.on('quickGameStarted', (data) => {
      // Game mode info
    });

    // Career game started
    socket.on('careerGameStarted', (data) => {
      // Career game started
    });

    // Progression events — also restore client-only data on first load
    socket.on('playerProgress', (progress) => {
      if (!progress || typeof progress !== 'object') return;
      // R2 — a different account in this tab starts with empty local logs.
      try { useProgressStore.getState().noteAccount(useGameStore.getState().userId); } catch { /* ignore */ }
      useProgressStore.getState().setProgress(progress);
      initPersistence(progress);
      // 2026-06-10 audit (Pattern B self-heal for the wallet): keep the
      // lobby wallet (useGameStore.chips) live. It was stamped once at
      // oauthLogin from userData.chips and never refreshed, so any post-
      // login balance change — daily reward, buy-in refund, stand-up
      // cash-out, admin grant — didn't show until the user signed out and
      // back in. The lobby reads useGameStore.chips first (see Lobby.jsx
      // chipCount precedence), so syncing it here fixes every reader.
      //
      // progress.chips on this payload is the server's authoritative
      // in-memory balance: poker-server only emits playerProgress AFTER
      // hydrateFromDB (index.ts hydrateAndPushProgress / sendProgressToPlayer
      // → getClientProgress.chips), so it's always the real DB value, not
      // the client-side 5000 default the original Lobby precedence guarded
      // against. We only sync when it's a finite number so a malformed
      // partial can't zero the wallet. NOTE: master-API /users/:id/me does
      // NOT return chips — poker-server's socket is the only live wallet
      // source for .online, which is why this lives here and not in
      // App.jsx's refreshUserRolesFromMe.
      if (progress && Number.isFinite(progress.chips)) {
        try { useGameStore.getState().setChips(progress.chips); } catch {}
      }
      // First playerProgress after login → pull durable state (inventory, BP claims, prefs…)
      if (!socket.__durableFetched) {
        socket.__durableFetched = true;
        socket.emit('getDurableState', { seasonId: 'season_1_the_river' });
        // R2 (APPUI-26) — the saved settings + player notes (users.stats
        // clientData) come back with the account's own row: they used to be
        // written on every change and never read back on another device.
        socket.emit('loadProgress', {});
        // R2 (C7) — the server's price list (an older server does not answer).
        socket.emit('getShopCatalog');
      } else if (!clientDataRestoreSettled()) {
        // Sweep2 p3d-app-3 — client-data sync waits for the account's blob
        // (persistenceService). Its answer never came on this socket (lost to
        // a reconnect, or another sign-in on it since): ask again.
        socket.emit('loadProgress', {});
      }
    });

    // R2 (APPUI-26) — the account row (loadProgress): restore clientData
    // (settings, notes, bet sizes…) the first time this tab sees it.
    const onProgressLoaded = (result) => {
      try {
        const stats = result?.userData?.stats;
        const blob = stats && typeof stats === 'object' ? stats.clientData : null;
        if (blob && typeof blob === 'object') restoreClientDataFromServer(blob);
      } catch { /* best-effort */ }
      // Sweep2 p3d-app-3 — ANY answer (a blob, none, or a failure) lets the
      // client-data sync start: never blocked for good.
      markClientDataRestoreSettled();
    };
    socket.on('progressLoaded', onProgressLoaded);
    const onShopCatalog = (payload) => {
      try { setServerShopCatalog(payload); } catch { /* ignore */ }
    };
    socket.on('shopCatalog', onShopCatalog);

    // Full durable-state snapshot (inventory + BP claims + customization + prefs + stars)
    socket.on('durableState', (payload) => {
      useProgressStore.getState().setDurableState(payload || {});
      // R2 (APPUI-26) — settings / notes saved on another device (S3 may send
      // them here; the loadProgress answer above covers an older server).
      if (payload?.clientData && typeof payload.clientData === 'object') {
        try { restoreClientDataFromServer(payload.clientData); } catch { /* best-effort */ }
      }
      // Sweep2 p3d-app-3 — only a blob settles the client-data sync here
      // (restoreClientDataFromServer above marks it). A null clientData does
      // NOT: the server sends null both when the account has none AND when
      // its DB read failed, and this answer often beats loadProgress's. "Has
      // none" is left to the progressLoaded answer (a DB error there sends
      // nothing, so the next playerProgress asks again).
      if (payload?.preferences && typeof payload.preferences === 'object') {
        try { applyServerPreferences(payload.preferences); } catch { /* best-effort */ }
      }
      // Also hydrate the avatar store from server customization so the user's
      // look follows them across devices.
      const c = payload?.customization;
      if (c && Object.keys(c).length > 0) {
        const current = useGameStore.getState().avatar;
        useGameStore.setState({ avatar: { ...current, ...c, faceShape: { ...(current.faceShape || {}), ...(c.faceShape || {}) } } });
      }
      // Hydrate tableStore.handHistories from the DB-backed list so the
      // "🃏 Last Hand" rail button is available IMMEDIATELY after login
      // instead of waiting for the user to finish another hand.
      // Server returns newest-first; tableStore keys newest as last
      // element, so reverse + slice to the last 20 (matches
      // addHandHistory's cap). Filter malformed records (no players
      // array) so old pre-migration rows don't crash the replay viewer.
      const hh = Array.isArray(payload?.handHistory) ? payload.handHistory : [];
      const usable = hh.map(sanitizeHandHistory).filter((h) => h && Array.isArray(h.players) && h.players.length > 0);
      if (usable.length > 0) {
        const oldestFirst = usable.slice().reverse().slice(-20);
        useTableStore.setState({ handHistories: oldestFirst });
      }
      // R2 (APPUI-15) — the lobby's own hand log (kept after leaving a table).
      try { useProgressStore.getState().hydrateHandLog(usable); } catch { /* best-effort */ }
      // Sit & Go fix-all C2 — his tournament results, when a server sends them (in memory only).
      try { if (Array.isArray(payload?.tournamentResults)) useProgressStore.getState().hydrateTournamentResults(payload.tournamentResults); } catch { /* best-effort */ }
    });

    // Partial inventory update after buy/equip
    socket.on('inventoryUpdated', (payload) => {
      useProgressStore.getState().setInventory(payload?.inventory || []);
    });

    // R2 (APPUI P3) — every toast carries its own title (AchievementPopup used
    // to call EVERY non-achievement toast "Mission Complete!").
    socket.on('achievementUnlocked', (data) => {
      notifyWithResult({
        type: 'achievement',
        kind: 'achievement_unlocked',
        title: 'Achievement Unlocked!',
        message: `${String(data?.name ?? 'Achievement')} - ${String(data?.description ?? '')}`,
        reward: data?.reward,
      });
    });

    socket.on('levelUp', (data) => {
      holdUntilResult(() => useProgressStore.getState().setLevelUpData(data));
    });

    socket.on('missionComplete', (data) => {
      notifyWithResult({
        type: 'mission',
        kind: 'mission_complete',
        title: 'Mission Complete!',
        message: `${String(data?.description ?? 'Daily mission')} — claim it in Daily Missions.`,
        reward: data?.reward,
      });
    });

    socket.on('dailyBonusClaimed', (data) => {
      useProgressStore.getState().addNotification({
        type: 'reward',
        title: 'Daily Bonus',
        message: `Daily Bonus (Day ${Number(data?.streak) || 1})`,
        reward: { chips: data?.chips || 0, xp: 0, stars: data?.stars || 0 },
      });
    });

    // R2 (C6) — the server paid a claimed mission (the claim itself was sent
    // by MissionsPanel; the balance arrives in the playerProgress that follows).
    socket.on('missionClaimed', (data) => {
      useProgressStore.getState().addNotification({
        type: 'reward',
        title: 'Mission Reward',
        message: `Mission reward collected: ${formatReward(data?.reward)}.`,
      });
    });

    // R2 (APPUI-38) — the server banked a scratch card (every 20 hands). The
    // count arrives in playerProgress (C5); an older server only tells us, so
    // re-read the durable state for the count.
    const onScratchCardEarned = () => {
      notifyWithResult({
        type: 'reward',
        title: 'Scratch Card',
        message: 'You earned a scratch card! Reveal it in the Shop.',
      });
      try { socket.emit('getDurableState', { seasonId: 'season_1_the_river' }); } catch { /* ignore */ }
    };
    socket.on('scratchCardEarned', onScratchCardEarned);

    // R2 (C9) — the month-end season award paid this account (top 3 by chips
    // won): chips + a season badge. The balance and the badge arrive in the
    // playerProgress that follows.
    const onSeasonRewardAwarded = (data) => {
      const place = Number(data?.place);
      const chips = Math.max(0, Math.round(Number(data?.chips) || 0));
      const badge = typeof data?.badge === 'string' && data.badge ? itemName('badge', data.badge) : null;
      const placeText = place === 1 ? '1st' : place === 2 ? '2nd' : place === 3 ? '3rd' : (Number.isInteger(place) && place > 0 ? `#${place}` : 'in the top 3');
      const paid = [chips > 0 ? `${chips.toLocaleString()} chips` : null, badge ? `the ${badge} badge` : null].filter(Boolean).join(' and ');
      useProgressStore.getState().addNotification({
        type: 'reward',
        kind: 'season_reward',
        title: 'Season Reward',
        message: `You finished ${placeText} last season${paid ? ` — ${paid} added to your account` : ''}!`,
      });
    };
    socket.on('seasonRewardAwarded', onSeasonRewardAwarded);

    // Batch 5 (2026-07-01): admin broadcast / maintenance / kick / table-close.
    // These make the AdminDashboard actions visible to players.
    // 2026-12-06 — the qualifier late-entry notices ride here too ('late_reg_closed',
    // 'late_reg_reopened'): no kind is filtered out (utils/serverAnnouncement).
    socket.on('serverAnnouncement', (data) => {
      const notice = serverAnnouncementNotification(data);
      if (notice) notifyWithResult(notice); // (2026-12-27: a bust can close late entry)
    });
    socket.on('maintenanceMode', (data) => {
      try { noteMaintenanceMode(!!data?.enabled); } catch { /* ignore */ }
      if (data?.enabled) useProgressStore.getState().addNotification({ type: 'system', title: 'Maintenance', message: 'Server maintenance in progress — play may be briefly interrupted.' });
    });
    // C3 fix-up (F147) — a BACKGROUND table this tab sat at (an extra
    // multi-table seat, a cached entry) that closes is said too, titled with
    // its name (it used to vanish with no word; the old admin listener always
    // said it). F155 — the 'table_gone' line names chips only for a seated
    // cash-kind seat (tableGoneCreditsChips), read before closeTable drops it.
    const handleTableClosed = (data) => {
      if (!data || data.tableId == null) return;
      let held = null;
      try {
        const tsBefore = useTableStore.getState();
        if (tsBefore.gameState && String(tsBefore.gameState.tableId) === String(data.tableId)) held = tsBefore.gameState;
        else if (tsBefore.activeTables) tsBefore.activeTables.forEach((e, k) => { if (!held && String(k) === String(data.tableId)) held = (e && e.gameState) || null; });
      } catch { held = null; }
      let res = { shown: false, removed: false, heldSeat: false };
      try { res = useTableStore.getState().closeTable(data.tableId) || res; } catch { /* best-effort */ }
      if (!res.shown && !(res.removed && res.heldSeat)) return;
      let message = TABLE_CLOSED_TEXT[data.reason] || 'This table has closed.';
      if (data.reason === 'table_gone' && tableGoneCreditsChips(held, !!res.heldSeat)) message = TABLE_GONE_CHIPS_TEXT;
      const name = held && typeof held.tableName === 'string' && held.tableName.trim() ? held.tableName.trim() : '';
      useProgressStore.getState().addNotification({
        type: 'system', title: !res.shown && name ? `Table closed — ${name}` : 'Table closed',
        message,
      });
      if (!res.shown) return;
      try {
        const gs = useGameStore.getState();
        if (gs.screen === 'table' && !useTableStore.getState().gameState) gs.setScreen('lobby');
      } catch { /* ignore */ }
    };
    // Gameplay audit F147 (2026-10-21) — an admin force-close ends the view
    // like any closed table (closeTable, then the lobby when nothing else is
    // left); it used to be a toast over a frozen table. A newer server also
    // sends 'tableClosed' {reason:'admin_force_close'}: that second close
    // finds nothing held, so there is one notice.
    const handleTableClosedByAdmin = (d) => handleTableClosed({ tableId: d?.tableId, reason: 'admin_force_close' });
    socket.on('tableClosedByAdmin', handleTableClosedByAdmin);
    // R2 (S1) — `tableClosed { tableId, reason }`: the server removed a table
    // (private_table_idle / quick_game_over / tournament_finished). Whatever
    // this tab held of it goes (tableStore.closeTable) and, when it was the
    // table on screen with no other seat to show, back to the lobby with a
    // short line — never a frozen table. (A quick game's / tournament's result
    // overlay is app-level and stays up over the lobby.)
    socket.on('tableClosed', handleTableClosed);
    // Gameplay audit F88 (2026-10-21) — `seatVacated { tableId, seatIndex,
    // reason }`: the server ENDED this socket's seat (the same table was
    // opened on another socket of the account — 'joined_new_seat' — or a stale
    // session was cleared after the hand — 'left_after_hand') and took it out
    // of the room; no frame follows. The view goes (it froze with live-looking
    // buttons), with a line. Only a table this socket was SEATED at
    // (forgetTableSession); the tournament-seat memory is never touched.
    const handleSeatVacated = (d) => {
      if (!d || d.tableId == null) return;
      let forgot = false;
      try { forgot = useTableStore.getState().forgetTableSession(d.tableId); } catch { /* best-effort */ }
      if (!forgot) return;
      try { console.warn('[seat] seatVacated: the server ended this window seat', { reason: d.reason }); } catch { /* ignore */ }
      useProgressStore.getState().addNotification({ type: 'system', title: 'Table', message: seatVacatedText(d.reason) });
      try {
        const g = useGameStore.getState();
        if (g.screen === 'table' && !useTableStore.getState().gameState) g.setScreen('lobby');
      } catch { /* ignore */ }
    };
    socket.on('seatVacated', handleSeatVacated);
    // Gameplay audit F155 (2026-10-21) — after a resync, a newer server tells
    // a socket whose seat was released while it was away (it now watches the
    // table: the gameState it sent says isSpectator, 'spectating' follows).
    const handleSeatReleased = (d) => {
      if (!d || d.tableId == null) return;
      useProgressStore.getState().addNotification({ type: 'system', title: 'Seat released', message: SEAT_RELEASED_TEXT });
    };
    socket.on('seatReleased', handleSeatReleased);
    socket.on('kickedByAdmin', (data) => {
      // The server disconnects this socket right after; just surface why.
      useProgressStore.getState().addNotification({ type: 'system', title: 'Removed', message: data?.reason || 'You were removed by an administrator.' });
    });
    // Batch 5c: staking payout — a player you backed cashed in a tournament.
    const handleStakingPayout = (data) => {
      notifyAfterHand({
        type: 'reward',
        title: 'Staking Payout',
        message: `Staking payout${data?.sellerName ? ` from ${data.sellerName}` : ''}!`,
        reward: { chips: data?.amount || 0, xp: 0, stars: 0 },
      });
    };
    socket.on('stakingPayout', handleStakingPayout);
    // R2 review (K3-3) — the escrow came back (the player busted before the
    // money, did not play, unregistered, or the tournament was cancelled).
    const STAKE_REFUND_WHY = {
      not_in_the_money: 'the player finished outside the money',
      tournament_cancelled_stalled: 'the tournament was cancelled',
      server_restart: 'the tournament was cancelled',
    };
    const handleStakeRefunded = (data) => {
      const n = Number(data?.amount) || 0;
      const why = STAKE_REFUND_WHY[String(data?.reason || '')] || 'the stake did not go ahead';
      notifyAfterHand({
        type: 'system',
        title: 'Stake refunded',
        message: `${n > 0 ? `🪙 ${n.toLocaleString()} came back from escrow` : 'Your stake came back from escrow'} — ${why}.`,
      });
    };
    socket.on('stakeRefunded', handleStakeRefunded);
    // ON-4 — the "Manage Friends" badge count (registered below).
    const handleFriendRequestsPending = (data) => { noteFriendRequestCountFrame(data); };
    const handleFriendsListForBadge = (data) => { noteFriendsListForBadge(data); };
    // 2026-11-26 (names C-16 / C-17; DEC-2 a, DEC-3 a) — the game server
    // changed this account's name (the website name it follows, or a staff
    // rename): show it now, not at the next sign-in. A valid name also ends a
    // waiting choose-a-name prompt (utils/staffRename.profileNamePatch).
    const handleProfileNameUpdated = (data) => {
      const patch = profileNamePatch(data);
      if (!patch) return;
      try {
        if (!useGameStore.getState().isLoggedIn) return;
        useGameStore.getState().setPlayerName(patch.playerName);
        if (patch.needsUsername === false) useGameStore.setState({ needsUsername: false });
      } catch { /* best-effort: the next sign-in carries the name */ }
    };
    socket.on('profileNameUpdated', handleProfileNameUpdated);

    // 2026-07-05 completeness fix — surface server events that were EMITTED but
    // had no client listener, so they fired into the void: tournament bounty,
    // table rebalance/break, friend + table invites, and shop purchase feedback.
    socket.on('bountyAwarded', (data) => {
      notifyWithResult({
        type: 'tournament',
        title: 'Bounty',
        message: `Bounty collected${data?.eliminated ? ` — knocked out ${data.eliminated}` : ''}!`,
        reward: { chips: data?.amount || 0, xp: 0, stars: 0 },
      });
    });
    socket.on('friendRequestReceived', (data) => {
      useProgressStore.getState().addNotification({ type: 'friend', title: 'Friend Request', message: `${String(data?.from || 'Someone')} sent you a friend request.` });
      // 2026-11-26 (ON-4) — the toast also refreshes the "Manage Friends"
      // badge: the server's `pendingCount`, else (an older server) a fresh
      // friends list, whose incoming requests are counted below.
      if (!noteFriendRequestCountFrame({ pendingCount: data?.pendingCount })) {
        try { if (socket.connected) socket.emit('getFriends'); } catch { /* best-effort */ }
      }
    });
    // 2026-11-26 (ON-4, contract online C4) — the number of friend requests
    // waiting for him, sent by the game server after every sign-in, new
    // request, accept and decline; and every friends list (the only source
    // on an older server). Specific handler refs: the lobby and the friends
    // panel register their own 'friendsList' listeners.
    socket.on('friendRequestsPending', handleFriendRequestsPending);
    socket.on('friendsList', handleFriendsListForBadge);
    socket.on('tableInvite', (data) => {
      // Carry the inviter's tableId so the toast can render an actionable "Join"
      // button (handled in AchievementPopup). Falls back to a plain toast when
      // no tableId is present (older senders that didn't include one).
      // R3 (K3-2 / S1-5, contract I1) — also the table's kind and how to enter
      // it (tableKind + inviteCode for a home game, clubId + clubTableId for a
      // club table): Join routes by kind (utils/tableInvite.js).
      useProgressStore.getState().addNotification({
        type: 'friend',
        title: 'Table Invite',
        message: `${String(data?.from || 'A friend')} invited you to their table.`,
        ...tableInviteFields(data),
      });
    });
    socket.on('tableBroken', () => {
      useProgressStore.getState().addNotification({ type: 'tournament', title: 'Table Move', message: 'Your tournament table is combining with another.' });
    });
    socket.on('playerMoved', (data) => {
      const toTable = data?.toTable || data?.tableId;
      const fromTable = data?.fromTable;
      // S2 round 2 (V4) — a 'playerMoved' naming a seat the player is AWAY
      // from (defensive: poker-server announces a moved ABSENT seat with an
      // updated 'tournamentSeatKept', and sends 'playerMoved' only to a
      // session at the old seat): only the Return target changes; this
      // socket has no session at either table, so nothing switches.
      const tsNow = useTableStore.getState();
      const liveAtFrom = !!fromTable && (
        (tsNow.gameState && String(tsNow.gameState.tableId) === String(fromTable) && tsNow.mySeat >= 0)
        || ((tsNow.activeTables.get(fromTable)?.gameState?.yourSeat ?? -1) >= 0 && !isTableLeft(fromTable))
      );
      if (fromTable && !liveAtFrom && hasAwaySeatAt(fromTable)) {
        try { noteAwaySeatMoved({ fromTable, toTable, toSeat: data?.toSeat }); } catch { /* best-effort */ }
        return;
      }
      try { noteTournamentTableMove(toTable, fromTable); } catch { /* best-effort */ }
      if (toTable) { try { clearTableLeft(toTable); } catch { /* ignore */ } }
      // R2 (TABLEUI-14) — the seat left `fromTable`: its cached entry goes (it
      // stayed as a phantom tab) and a late frame of it never flashes back.
      if (fromTable && liveAtFrom && String(fromTable) !== String(toTable)) {
        try { useTableStore.getState().dropActiveTable(fromTable, { ignore: true }); } catch { /* best-effort */ }
      }
      if (toTable) { try { useTableStore.getState().switchActiveTable(toTable); } catch { /* new table state arrives via broadcast */ } }
      useProgressStore.getState().addNotification({
        type: 'mission',
        message: `You've been moved to a new table${data?.toSeat != null ? `, seat ${Number(data.toSeat) + 1}` : ''}.`,
      });
    });
    // R2 (APPUI-38 / C7) — shop results in words: a mystery box names what it
    // rolled ({kind, amount|itemType+itemId}; it used to print "[object
    // Object]"), boosters / VIP / bundles say what they did.
    socket.on('purchaseResult', (data) => {
      const text = purchaseResultText(data);
      if (text) useProgressStore.getState().addNotification({ type: 'purchase', title: data?.success ? 'Shop' : 'Purchase Failed', message: text });
    });

    // Club challenge accepted — the server spawned a heads-up table (stakes =
    // buy-in) and sent this to BOTH participants. Auto-join it here (global, so a
    // participant with the Clubs panel closed still joins). Read live store state.
    // R2 (APPUI-53): the join is FOLLOWED — the table screen opens once the
    // server confirms the seat at that table (it never did: the player stayed
    // in the lobby while the match blinded him out); a refusal is said.
    // Gameplay audit F141 (2026-10-21) — ONLY a socket with no seat anywhere,
    // in the visible tab, auto-joins (the join makes the server leave every
    // seat the socket holds: a Spin & Go entry forfeited, a live cash hand
    // folded, a tournament seat kept absent — with no tap; and every other
    // tab of the account joined too). Anyone else gets a notice with a "Join
    // challenge" button (the leave is confirmed first) for the server's
    // 3-minute join window.
    socket.on('clubChallengeAccepted', (payload) => {
      if (!payload?.tableId) return;
      const gs = useGameStore.getState();
      let visible = true;
      try { visible = typeof document === 'undefined' || document.visibilityState !== 'hidden'; } catch { visible = true; }
      if (!challengeAutoJoinAllowed(useTableStore.getState(), { screen: gs.screen, visible })) {
        try { console.warn('[club-challenge] seated elsewhere or a background tab: a Join challenge notice instead of the auto-join'); } catch { /* ignore */ }
        useProgressStore.getState().addNotification({
          type: 'mission', title: 'Club challenge',
          message: clubChallengeNoticeText(payload.stakes),
          challengeTableId: String(payload.tableId),
          challengeStakes: payload.stakes,
          durationMs: CHALLENGE_JOIN_WINDOW_MS,
        });
        return;
      }
      try {
        followJoinToTable({
          tableId: payload.tableId,
          onFailed: (message) => useProgressStore.getState().addNotification({ type: 'mission', message: `Club challenge: ${message}` }),
        });
        useTableStore.getState().joinTable(payload.tableId, gs.playerName, -1, payload.stakes, gs.avatar);
      } catch { /* ignore */ }
      useProgressStore.getState().addNotification({ type: 'mission', message: 'Club challenge starting — joining your heads-up table!' });
    });

    // All-in insurance (cashout) feedback. Server computes + settles; these are
    // just player-facing confirmations of the guaranteed lock-in and the result.
    // R1 (contract #1) — 'insuranceAccepted' is confirmed at the table by
    // GameHUD (a table toast with the server's validated numbers), no longer
    // as an app-wide "Mission Complete!" popup.
    socket.on('insuranceSettled', (data) => {
      const d = Number(data?.delta) || 0;
      notifyWithResult({
        type: 'mission',
        message: d > 0
          ? `Insurance paid out — protected ${d.toLocaleString()} chips after the bad beat.`
          : `Insurance settled — you kept your locked-in ${(data?.cashout || 0).toLocaleString()} chips.`,
      });
    });

    // Career Mode completion — the server now detects a stage win/loss (nothing
    // used to), so persist career progress to localStorage (survives sessions;
    // was sessionStorage-read-only, never written). CareerMode reads this back.
    socket.on('careerGameComplete', (data) => {
      try {
        const KEY = 'pokerCareerProgress';
        const cur = JSON.parse(localStorage.getItem(KEY) || '{}');
        const vk = `venue_${data?.venue}`;
        const entry = cur[vk] || { stagesCompleted: 0, stars: [0, 0, 0] };
        if (data?.won && data?.stage != null) {
          entry.stagesCompleted = Math.max(entry.stagesCompleted || 0, data.stage + 1);
          if (!Array.isArray(entry.stars)) entry.stars = [0, 0, 0];
          entry.stars[data.stage] = Math.max(entry.stars[data.stage] || 0, data.stars || 0);
        }
        cur[vk] = entry;
        localStorage.setItem(KEY, JSON.stringify(cur));
      } catch { /* ignore */ }
      // R2 (APPUI-24) — the stage is over and the server tears its table down
      // shortly after: this tab's session at it ends NOW (no stale "Return to
      // Table" in the lobby; late frames of that table are ignored — the
      // server's own cleanup settles the stack, nothing is emitted here). The
      // result is shown ON THE LOBBY (CareerResultNotice) — the old overlay
      // lived on the table screen this handler left at once, so it was never
      // seen.
      try {
        const ts = useTableStore.getState();
        const shown = ts.gameState;
        const tid = data?.tableId != null ? String(data.tableId)
          : (shown && shown.tableId != null && Number(shown.yourSeat) >= 0 ? String(shown.tableId) : null);
        if (tid) {
          const cached = ts.activeTables && ts.activeTables.get(tid);
          markTableLeft(tid, (cached && cached.gameState) || shown || null);
          const updates = {};
          if (shown && String(shown.tableId) === tid) {
            // Gameplay audit F150 — its chat / training / emotes end with it.
            Object.assign(updates, { gameState: null, mySeat: -1, isSpectating: false, sittingOut: false, quickGameResult: null, ...perTableSessionReset() });
          }
          if (ts.activeTables && ts.activeTables.has(tid)) {
            const next = new Map(ts.activeTables);
            next.delete(tid);
            updates.activeTables = next;
            if (ts.currentTableId === tid) updates.currentTableId = null;
          }
          if (Object.keys(updates).length) useTableStore.setState(updates);
        }
      } catch { /* best-effort */ }
      setQuickGameResult({
        type: 'career',
        won: !!data?.won,
        venue: Number.isInteger(data?.venue) ? data.venue : null,
        stage: Number.isInteger(data?.stage) ? data.stage : null,
        stars: Number(data?.stars) || 0,
        message: data?.won ? '⭐ Career stage cleared!' : 'Career stage failed — try again.',
      });
      const t = setTimeout(() => { quickGameTimeouts.delete(t); setQuickGameResult(null); }, 15000);
      quickGameTimeouts.add(t);
      useGameStore.getState().setScreen?.('lobby');
    });

    // Hand history from server — kept in memory only (server is source of
    // truth; it broadcasts durableState on reconnect so we rehydrate). No
    // sessionStorage mirror per the "no sessionStorage" policy.
    socket.on('handHistory', (raw) => {
      const history = sanitizeHandHistory(raw); // (the lobby log below takes the same clean record)
      useTableStore.getState().addHandHistory(history);
      // R2 (APPUI-15) — the lobby's own log: the record does not say which
      // seat was his, so stamp the seat he holds at that table now (the
      // server sends this event only to seated sessions), plus the table.
      try {
        if (history && typeof history === 'object' && Array.isArray(history.players)) {
          const ts = useTableStore.getState();
          const gs = ts.gameState;
          // R2 review (K2-6) — multi-table: stamp the seat / table the hand CAME
          // from, never the table on screen. The server names both when it can
          // (tableId, viewerSeat); else the record is the MAIN seat's (the
          // server sends handHistory to main sessions), never an extra table's.
          const histTid = history.tableId != null ? String(history.tableId) : null;
          let src = gs;
          if (histTid) {
            const e = ts.activeTables && typeof ts.activeTables.get === 'function' ? ts.activeTables.get(histTid) : null;
            src = (e && e.gameState) || (gs && String(gs.tableId) === histTid ? gs : null);
          } else if (ts.currentTableId != null && ts.activeTables && typeof ts.activeTables.forEach === 'function') {
            let main = null;
            ts.activeTables.forEach((e) => { if (!main && e && !e.extra && e.gameState) main = e; });
            src = main ? main.gameState : null;
          }
          const seated = src && src.isSpectator !== true && Number.isInteger(src.yourSeat) && src.yourSeat >= 0;
          const yourSeat = Number.isInteger(history.viewerSeat) && history.viewerSeat >= 0 ? history.viewerSeat
            : seated ? src.yourSeat
              : (src === gs && Number.isInteger(ts.mySeat) && ts.mySeat >= 0 ? ts.mySeat : -1);
          // R3 (APPUI-16, contract H1) — his OWN cards for the lobby replay of
          // a hand he folded / won uncontested (the record masks them): the
          // server's viewerHoleCards when sent (an older server: his live
          // cards of that same hand), never anyone else's.
          const viewerHoleCards = viewerHoleCardsOf(history, yourSeat, seated ? src : null);
          // Gameplay audit G180 — an older server's record names no variant:
          // that same table's live one (the lobby replay rates Omaha right).
          const variantOfTable = recordVariantFromTable(history, ts.gameState, ts.activeTables);
          // Sit & Go fix-all C2 — the kind of the table it came from (only the
          // keys the record lacks): a tournament hand stays out of the bankroll.
          if (src && src.isTournament === true && src.tableId != null) {
            try { useProgressStore.getState().noteTournamentTable(src.tableId); } catch { /* best-effort */ }
          }
          const stamped = {
            ...history,
            ...recordKindStamp(history, src),
            ...(variantOfTable ? { variant: variantOfTable } : {}),
            yourSeat,
            viewerSeat: viewerHoleCards ? yourSeat : history.viewerSeat,
            viewerHoleCards: viewerHoleCards || undefined,
            tableId: histTid ?? (src && src.tableId != null ? src.tableId : null),
            // (a newer server names the table itself: kept when no live state does)
            tableName: (src && (src.tableName || src.name)) || (typeof history.tableName === 'string' && history.tableName) || null,
            receivedAt: Date.now(),
          };
          useProgressStore.getState().noteHandRecord(stamped, useGameStore.getState().playerName);
        }
      } catch { /* best-effort */ }
    });
    // 2026-12-27 (Last Hand rebuilt) — a hand shown after the pot was over goes
    // with that hand's record (checked cards only, by its table and number).
    const onShownHand = (data) => {
      const cards = sanitizeShownCards(data && data.cards);
      if (cards) useTableStore.getState().noteShownCards({ tableId: data.tableId, handNumber: data.handNumber, seatIndex: data.seatIndex, cards });
    };
    socket.on('muckedHandRevealed', onShownHand);

    // Provably fair
    // Gameplay audit F162 (2026-10-21) — another table's frame (multi-table:
    // every room this socket is in sends them) is not the table on screen's;
    // a reveal is kept only with the commitment of its own hand.
    // C3 fix-up (F162) — kept PER TABLE (tableStore.deckByTable): the first
    // hand's commitment after a join arrives before that table's first
    // gameState (no table on screen yet) and used to be dropped; it now shows
    // once the table is on screen, and a background table never overwrites
    // the shown one. A frame without tableId (an older server): as before.
    socket.on('deckCommitment', (data) => {
      useTableStore.getState().noteDeckCommitment(data);
    });
    socket.on('deckSeedRevealed', (data) => {
      useTableStore.getState().noteDeckRevelation(data);
    });

    // Staking
    socket.on('stakingUpdated', (data) => {
      useTableStore.getState().setStakingOffers(data.offers || []);
    });

    // Emote events
    socket.on('emote', (data) => {
      const store = useTableStore.getState();
      // Sweep2 p3d-game-gap-1 — multi-table: every joined table's room sends
      // its emotes here; one naming another table than the one on screen is
      // never drawn over it (a frame with no tableId, an older server: as before).
      if (isOtherTableReply(data, store.gameState?.tableId)) return;
      const timestamp = Date.now();
      store.addEmote({ ...data, timestamp });
      // Auto-remove after 2.5 seconds using the same timestamp
      const t = setTimeout(() => {
        emoteTimeouts.delete(t);
        useTableStore.getState().removeEmote(timestamp);
      }, 2500);
      emoteTimeouts.add(t);
    });

    // Table reactions (clap/laugh/cry/shock from EmoteWheel). The server
    // rebroadcasts these with { seatIndex, reactionId, playerName }. Normalize
    // reactionId -> emoteId so it reuses the same addEmote render + auto-expire
    // machinery as 'emote' above (EMOTE_MAP already contains the reaction ids).
    socket.on('tableReaction', (data) => {
      const store = useTableStore.getState();
      // Sweep2 p3d-game-gap-1 — the same table-on-screen rule as 'emote'.
      if (isOtherTableReply(data, store.gameState?.tableId)) return;
      const timestamp = Date.now();
      store.addEmote({ seatIndex: data.seatIndex, emoteId: data.reactionId, playerName: data.playerName, isReaction: true, timestamp });
      const t = setTimeout(() => {
        emoteTimeouts.delete(t);
        useTableStore.getState().removeEmote(timestamp);
      }, 2500);
      emoteTimeouts.add(t);
    });

    // Spectator mode acknowledgment
    socket.on('spectating', (data) => {
      useTableStore.getState().setIsSpectating(true);
    });

    // Theme purchase/equip
    socket.on('themePurchased', (data) => {
      useProgressStore.getState().addNotification({
        type: 'purchase',
        title: 'Shop',
        message: `${itemName('theme', data?.themeId)} table theme is yours — equip it in the Shop.`,
      });
    });
    socket.on('themeEquipped', (data) => {
      // Progress will update via playerProgress
    });

    // Tournament events
    socket.on('tournamentStarted', (data) => {
      // 2026-10-10 (S2) — remember this socket's tournament seat (leaving it
      // keeps it in play; GameHUD + the lobby's "Return to tournament").
      try { noteTournamentSeat({ tournamentId: data?.tournamentId, tableId: data?.tableId, name: data?.name }); } catch { /* best-effort */ }
      if (data?.tableId) { try { clearTableLeft(data.tableId); } catch { /* ignore */ } }
      useGameStore.getState().setScreen('table');
    });
    // Qualifier tournaments start on their own event (QualifierLobby has its
    // own listener — specific handler refs on both sides).
    const handleQualifierTournamentStarted = (data) => {
      // 2026-10-23 — every table of this tournament is a qualifier table (help tools off).
      try { noteQualifierTournamentId(data?.tournamentId); } catch { /* best-effort */ }
      try { noteTournamentSeat({ tournamentId: data?.tournamentId, tableId: data?.tableId, name: 'Qualifier Tournament' }); } catch { /* best-effort */ }
      if (data?.tableId) { try { clearTableLeft(data.tableId); } catch { /* ignore */ } }
      // R2 (S1) — a LATE entrant was seated in a qualifier already running
      // (`lateEntry: true`, its table's state follows): take him to the seat.
      // 2026-10-20 — and every registrant the server SEATED on this socket at
      // the start (`seated: true`). Before, everyone who registered on time
      // stayed in the lobby, dealt in and blinded out, until he found "Return
      // to Table". A registrant kept absent (`seated: false` — this socket
      // plays another table) is not moved.
      if ((data?.lateEntry === true || data?.seated === true) && data?.tableId) {
        try { useGameStore.getState().setScreen('table'); } catch { /* ignore */ }
      }
    };
    socket.on('qualifierTournamentStarted', handleQualifierTournamentStarted);
    // Busted (also while away — an absent seat can blind out): the seat is gone.
    // GameHUD registers its own 'eliminatedToSpectator' handler (specific refs).
    // S2 round 2 (P-e) — a player who sits at ANOTHER table (cash) is never
    // made a spectator of the tournament table: here it is a toast only (and
    // GameHUD keeps his table on screen). Round 3 (P-e'): nor one who WATCHES
    // a table that is provably not this tournament's (a fixed server sends
    // such a socket only the plain 'playerEliminated' notice below).
    const handleEliminatedToSpectator = (data) => {
      // Decided BEFORE the away seat is forgotten below.
      let seatedElsewhere = false;
      try { seatedElsewhere = eliminationShownElsewhere(useTableStore.getState().gameState, data); } catch { /* best-effort */ }
      let known = false;
      try { known = noteTournamentOver({ tournamentId: data?.tournamentId, tableId: data?.tableId, position: data?.position, reason: data?.reason, handsSatOut: data?.handsSatOut, noShow: data?.noShow }); } catch { /* best-effort */ }
      try {
        if (seatedElsewhere) {
          const pos = Number(data?.position);
          // 2026-11-26 (owner FIX 2) — removed for sitting out (reason 'sat_out_limit'): said so.
          const removedHands = satOutRemovedHands(data);
          useProgressStore.getState().addNotification({
            type: 'mission',
            message: removedHands ? satOutRemovedElsewhereText(data?.position, removedHands, satOutRemovedNoShow(data)) : (Number.isFinite(pos) && pos > 0
              ? `Your tournament has ended: you finished in position ${pos}.`
              : 'Your tournament has ended.'),
          });
          try { console.warn('[tournament-seat] eliminated while seated at another table: notice only, no spectator switch', { known }); } catch { /* ignore */ }
        }
      } catch { /* best-effort */ }
    };
    socket.on('eliminatedToSpectator', handleEliminatedToSpectator);
    // S2 round 2 (P-a / P-b) — the server holds this account's tournament seat
    // in play, absent, and this socket has no session at it (a leave from
    // this tab, a server-side leave by a join / quick play / spectate from the
    // lobby, or a sign-in that does not restore a voluntarily left seat): the
    // lobby offers Return to tournament.
    // Round 3: the table is forgotten ONLY if this socket was seated there —
    // a table it WATCHES is never blanked (W2). Round 6: and never ignored
    // (a Watch of his own table right after an Android back is shown).
    const handleTournamentSeatKept = (data) => {
      if (!data || data.tableId == null) return;
      try { noteTournamentSeatKept(data); } catch { /* best-effort */ }
      try { useTableStore.getState().forgetTableSession(data.tableId); } catch { /* best-effort */ }
    };
    socket.on('tournamentSeatKept', handleTournamentSeatKept);
    // Round 6 (P-c'') — another tab / device of this account returned to the
    // tournament seat this socket held (the latest connection wins): this
    // socket's session there ended and it left the table's room. A neutral
    // toast, and the seat becomes an away seat here with the lobby's Return
    // banner (so he can take it back) — never a failure line.
    const handleTournamentSeatTakenOver = (data) => {
      if (!data || data.tableId == null) return;
      const shown = useTableStore.getState().gameState;
      const wasShown = !!shown && String(shown.tableId) === String(data.tableId);
      try { noteTournamentSeatKept(data, 'taken_over'); } catch { /* best-effort */ }
      try { useTableStore.getState().forgetTableSession(data.tableId); } catch { /* best-effort */ }
      useProgressStore.getState().addNotification({ type: 'mission', message: TOURNAMENT_SEAT_TAKEN_OVER_TEXT });
      try {
        // The table screen showed that seat (and nothing else is left to
        // show): to the lobby, where the Return banner is.
        const gs = useGameStore.getState();
        if (wasShown && gs.screen === 'table' && !useTableStore.getState().gameState) gs.setScreen('lobby');
      } catch { /* ignore */ }
    };
    socket.on(TOURNAMENT_SEAT_TAKEN_OVER_EVENT, handleTournamentSeatTakenOver);
    // P-c — the event copy of the returnToTournamentSeat answer (the ack is
    // the other; services/tournamentReturn applies whichever comes first).
    const handleReturnToTournamentResultEvent = (result) => {
      try { handleReturnToTournamentResult(result, 'event'); } catch { /* best-effort */ }
    };
    socket.on(RETURN_TO_TOURNAMENT_RESULT_EVENT, handleReturnToTournamentResultEvent);
    socket.on('blindLevelUp', (data) => {
      useProgressStore.getState().addNotification({
        type: 'mission',
        // 2026-10-22 — "Blind Level Up — Level 4: 150/300 · ante 25" (an
        // older server sends no level: "Blind Level Up: 150/300").
        message: blindLevelUpText(data),
        reward: { chips: 0, xp: 0 },
      });
    });
    // 2026-10-22 — a tournament break / director pause and the resume, as
    // toasts (the table's own banner says it too). The server sends these to
    // the tournament's table rooms; one toast per event (a socket in two of
    // its rooms gets it twice). Specific handler refs: TournamentLobby's TD
    // controls listen to the same events.
    const pauseToastAt = new Map(); // `${event}:${tournamentId}:${reason}` -> at
    const claimPauseToast = (event, data) => {
      const key = `${event}:${data?.tournamentId ?? ''}:${data?.reason ?? ''}`;
      const now = Date.now();
      for (const [k, at] of pauseToastAt) { if (now - at > 3000) pauseToastAt.delete(k); }
      if (pauseToastAt.has(key)) return false;
      pauseToastAt.set(key, now);
      return true;
    };
    const handleTournamentPausedToast = (data) => {
      // Review fix-up — a pause ends an earlier resume mark (the last frame applies).
      try { useTournamentClockStore.getState().noteTournamentPaused(data); } catch { /* best-effort */ }
      const message = tournamentPausedToastText(data);
      if (!message || !claimPauseToast('paused', data)) return;
      useProgressStore.getState().addNotification({ type: 'mission', message });
    };
    const handleTournamentResumedToast = (data) => {
      // Review fix-up — the resume EVENT ends the held table (banner off, Deal
      // now back) even when no gameState follows it (GameHUD: resumedClock).
      try { useTournamentClockStore.getState().noteTournamentResumed(data); } catch { /* best-effort */ }
      if (!claimPauseToast('resumed', data)) return;
      useProgressStore.getState().addNotification({ type: 'mission', message: TOURNAMENT_RESUMED_TOAST });
    };
    socket.on('tournamentPaused', handleTournamentPausedToast);
    socket.on('tournamentResumed', handleTournamentResumedToast);
    socket.on('playerEliminated', (data) => {
      // S2 round 2 (P-e) — the PLAIN elimination notice the server sends this
      // account's sockets when its kept-absent seat busts while the socket is
      // elsewhere carries tournamentId (the table room's broadcast does not):
      // for a seat this tab is away from, it ends that seat (banner line).
      // Round 3 (P-e'): a fixed server sends an away entrant ONLY this — no
      // spectator switch, no room. A toast + the away state cleared; no table
      // is switched, marked, ignored or blanked here.
      // Round 6 — one elimination, one toast: an away entrant watching his
      // own table can get the room's broadcast AND the direct notice for the
      // same bust (same player, same place); the second copy is not toasted.
      // Round 7 (Z9) — an away runner-up: the P-h' finished toast came first
      // (the final bust finishes the tournament inside the elimination), so
      // his own notice is not toasted again (claimOwnEndToast); and a notice
      // about HIMSELF is never the third-person "<name> eliminated" line.
      const elimKey = `${data?.playerId ?? data?.playerName ?? ''}|${data?.position ?? ''}`;
      const now = Date.now();
      for (const [k, at] of recentEliminationToasts) { if (now - at > ELIMINATION_TOAST_DEDUPE_MS) recentEliminationToasts.delete(k); }
      const repeat = recentEliminationToasts.has(elimKey);
      recentEliminationToasts.set(elimKey, now);
      const tid = data && data.tournamentId != null ? String(data.tournamentId) : null;
      const awayOf = tid ? awaySeatOfTournament(tid) : null;
      const pos = Number(data?.position);
      // 2026-11-26 (owner FIX 2) — a removal for sitting out (reason
      // 'sat_out_limit', placed exactly like a bust) says why; any other
      // notice (or an older server's) keeps today's words.
      const removedHands = satOutRemovedHands(data);
      // Sit & Go fix-all F7 / F12 — a paid place carries its prize (the direct
      // notice and the sign-in notice, `atSignIn`); the room's copy has none.
      const ownLine = (name) => (removedHands
        ? `${satOutRemovedOwnLine(name, data?.position, removedHands, undefined, satOutRemovedNoShow(data))}${prizeSuffix(data?.prize)}`
        : (Number.isFinite(pos) && pos > 0
          ? `${name || 'Your tournament'}: you finished in position ${pos}.${prizeSuffix(data?.prize)}`
          : `${name || 'Your tournament'}: your tournament has ended.`));
      // Sit & Go fix-all C2 — his own bust (direct / sign-in notice): his chip result.
      if (tid && (awayOf || !repeat) && data?.handForHand !== true) {
        const me = String(useGameStore.getState().playerName || '').trim().toLowerCase();
        const aboutMe = data?.atSignIn === true || !!awayOf || (!!me && String(data?.playerName || '').trim().toLowerCase() === me);
        if (aboutMe) noteOwnTournamentResult({ tournamentId: tid, place: data?.position, prize: data?.prize });
      }
      if (awayOf) {
        try { noteTournamentOver({ tournamentId: data.tournamentId, position: data.position, reason: data.reason, handsSatOut: data.handsSatOut, noShow: data.noShow }); } catch { /* best-effort */ }
        if (repeat || !claimOwnEndToast(tid)) return;
        notifyAfterHand({ type: 'achievement', message: ownLine(awayOf.name), reward: { chips: 0, xp: 0 } });
        return;
      }
      if (repeat) return;
      // Z9 — the DIRECT notice (it carries tournamentId; the room's copy never
      // does) goes only to this account's sockets: it is about HIM, with no
      // away seat left on this tab (the finished notice just ended it, or
      // another tab held it).
      if (tid) {
        if (!claimOwnEndToast(tid)) return;
        notifyAfterHand({ type: 'achievement', message: ownLine(null), reward: { chips: 0, xp: 0 } });
        return;
      }
      // Z9 — the room's copy about HIS busted seat at the table on screen.
      let ownSeated = false;
      let ownTid = null;
      try {
        const gsNow = useTableStore.getState().gameState;
        const mine = gsNow && !gsNow.isSpectator && Number(gsNow.yourSeat) >= 0 && Array.isArray(gsNow.seats) ? gsNow.seats[gsNow.yourSeat] : null;
        const sameIdentity = mine && mine.playerId != null && data?.playerId != null
          ? String(mine.playerId) === String(data.playerId)
          : !!mine && !!mine.playerName && mine.playerName === data?.playerName;
        ownSeated = !!mine && sameIdentity && (mine.eliminated === true || mine.chipCount === 0);
        ownTid = ownSeated && gsNow.tournamentId != null ? String(gsNow.tournamentId) : null;
      } catch { /* best-effort */ }
      if (ownSeated) {
        if (!claimOwnEndToast(ownTid)) return;
        notifyAfterHand({
          type: 'achievement',
          message: removedHands
            ? satOutRemovedRoomText(null, data?.position, true)
            : (Number.isFinite(pos) && pos > 0 ? `You were eliminated (${pos}${getOrdinal(pos)})` : 'You were eliminated'),
          reward: { chips: 0, xp: 0 },
        });
        return;
      }
      notifyAfterHand({
        type: 'achievement',
        message: removedHands
          ? satOutRemovedRoomText(data.playerName, data.position)
          : `${data.playerName} eliminated (${data.position}${getOrdinal(data.position)})`,
        reward: { chips: 0, xp: 0 },
      });
    });
    // Round 6 (P-h') — the finished notice for ONE entrant, sent to his
    // sockets outside the tournament's table rooms {tournamentId, position,
    // prize?, tournamentName}: a toast + the lobby banner line, never the
    // full-screen Game Over overlay (that is the room's 'tournamentFinished',
    // for the table on screen). One toast per tournament.
    const handleTournamentFinishedForEntrant = (data) => {
      try { noteSeatProtocolServer(); } catch { /* ignore */ } // Z10 — a server that keeps seats
      const tid = data && data.tournamentId != null ? String(data.tournamentId) : null;
      const awayOf = tid ? awaySeatOfTournament(tid) : null;
      const pos = Number(data?.position);
      const place = Number.isInteger(pos) && pos > 0 ? pos : null;
      // Review fix (2026-11-26, owner FIX 2) — removed for sitting out while
      // away and told at sign-in after the tournament finished (reason
      // 'sat_out_limit' + handsSatOut, noShow?): the lobby line and the toast
      // say why, in the 'playerEliminated' notice's words; a finish reads as today.
      try { noteTournamentOver({ tournamentId: tid, finished: true, position: place, reason: data?.reason, handsSatOut: data?.handsSatOut, noShow: data?.noShow }); } catch { /* best-effort */ }
      // Sit & Go fix-all C2 — his chip result (prize - entry fee) for the bankroll graph.
      if (tid) noteOwnTournamentResult({ tournamentId: tid, place, prize: data?.prize, tournamentName: data?.tournamentName });
      if (!claimFinishedToast(tid)) return;
      const prize = Number(data?.prize);
      const hasPrize = Number.isFinite(prize) && prize > 0;
      // Z9 — his own end was already toasted (his elimination came first): only
      // a PRIZE is still news, so a notice with a prize is always shown (review).
      if (!claimOwnEndToast(tid) && !hasPrize) return;
      const name = awayOf ? awayOf.name : (typeof data?.tournamentName === 'string' ? data.tournamentName : null);
      const removedLine = finishedForEntrantRemovalLine(data, name);
      useProgressStore.getState().addNotification({
        type: 'achievement',
        message: (removedLine || tournamentFinishedText(name, place)) + prizeSuffix(prize),
        reward: { chips: 0, xp: 0 },
      });
    };
    socket.on('tournamentFinishedForEntrant', handleTournamentFinishedForEntrant);
    socket.on('tournamentFinished', (data) => {
      // The ROOM broadcast (unchanged on the server; P-h' moved the
      // per-entrant copy to 'tournamentFinishedForEntrant').
      const tid = data && data.tournamentId != null ? String(data.tournamentId) : null;
      const awayOf = tid ? awaySeatOfTournament(tid) : null;
      // His place: his row in results (TournamentManager sends userId).
      // Sit & Go fix-all F7 / F19 — the per-socket `myResult {place, prize}`
      // first (the frame keeps userId on his own row only), else that row.
      // Review fix-up: a QUALIFIER frame keeps cf892eb's rule (his row by
      // account id only - finishFrameOwnResult): no new qualifier toast.
      let myPlace = null;
      let myPrize = null;
      try {
        const own = finishFrameOwnResult(data, useGameStore.getState().userId);
        if (own) { myPlace = own.place; myPrize = own.prize; }
      } catch { /* best-effort */ }
      // Sit & Go fix-all C2 — his chip result (never a qualifier's: tournamentResultFrom).
      if (tid && myPlace) noteOwnTournamentResult({ ...data, place: myPlace, prize: myPrize });
      // (Z8: `room` — it may end the LIVE seat on screen; an away seat only by its tournament.)
      try { noteTournamentOver({ tournamentId: data?.tournamentId, finished: true, position: myPlace, room: true }); } catch { /* best-effort */ }
      // The overlay is for the table on screen. A table the server marks
      // (P-d) as NOT this tournament's (another table this socket also plays)
      // gets a toast instead (an older server's gameState has no such marks:
      // overlay as before).
      const shownIsThis = frameIsOfTournament(useTableStore.getState().gameState, tid);
      if (!shownIsThis) {
        if ((awayOf || myPlace) && claimFinishedToast(tid) && claimOwnEndToast(tid)) {
          notifyAfterHand({
            type: 'achievement',
            message: tournamentFinishedText(awayOf ? awayOf.name : (data?.tournamentName || null), myPlace) + prizeSuffix(myPrize),
            reward: { chips: 0, xp: 0 },
          });
        }
        return;
      }
      claimFinishedToast(tid);
      // Show results via quick game result overlay
      if (data.results && data.results.length > 0) {
        const winner = data.results.find((r) => r.position === 1);
        // R2 (C3 / TOURNEY-13) — a qualifier pays SEATS: the player's own
        // place + "won a championship seat" (never "wins 0 chips").
        // Sit & Go fix-all F7 — at a chip tournament every finisher also sees
        // his own place and prize ("You finished 2nd - +270 chips").
        const overlay = finishOverlay(data, useGameStore.getState().userId);
        // 2026-12-27 — not over the winning hand: when that hand has been on
        // screen. It always comes (holdUntilWindowEnd), once; if he is not at
        // that table any more by then, as a toast. The 8 s count only while
        // the tab is in front. Nor under the Last Hand screen, which covers it:
        // it comes when he closes that.
        holdUntilWindowEnd(() => {
          const wait = whenLastHandClosed(() => {
            const as = finishShownAs({
              onTableScreen: useGameStore.getState().screen === 'table',
              gameState: useTableStore.getState().gameState,
              tournamentId: tid,
            });
            if (as === 'toast') {
              useProgressStore.getState().addNotification({
                type: 'achievement',
                message: overlay.ownLine ? `${overlay.message} ${overlay.ownLine}` : overlay.message,
                reward: { chips: 0, xp: 0 },
              });
              return;
            }
            const result = {
              type: 'tournament',
              winner: winner?.playerName || 'Unknown',
              message: overlay.message,
              ownLine: overlay.ownLine,
            };
            setQuickGameResult(result);
            const cancel = afterSeen(8000, () => {
              finishCloseTimers.delete(cancel);
              setQuickGameResult((r) => (r === result ? null : r));
            });
            finishCloseTimers.add(cancel);
          });
          if (wait) finishCloseTimers.add(wait);
        });
      }
    });

    // Multi-table events
    socket.on('additionalTableJoined', (data) => {
      if (data?.tableId) { try { clearTableLeft(data.tableId); } catch { /* ignore */ } }
      const store = useTableStore.getState();
      // R2 (TABLEUI-14) — marked as an EXTRA seat (kept, tabbed, left on Back).
      store.updateActiveTable(data.tableId, data.gameState, { extra: true });
      // (`store` is the snapshot from before the join: single-table mode →
      // the view moves to the new table, as before.)
      if (!store.currentTableId) {
        store.switchActiveTable(data.tableId);
      }
    });

    return () => {
      // `socket.off(event)` without a second arg removes ALL listeners for
      // that event (socket.io v4 semantics). For 'connect' / 'disconnect'
      // we MUST pass the specific handler ref, because socketService.js
      // registers its own status + pending-action-flush listeners on those
      // events — a bare `socket.off('connect')` would silently kill them
      // and break the connection banner + action queue after this effect
      // re-ran. For game-event listeners below, bare off() is fine since
      // only this effect registers those.
      socket.off('connect', handleConnect);
      socket.off('disconnect', handleDisconnect);
      socket.off('gameState');
      socket.off('tableList');
      stopTournamentRegistry();
      socket.off('qualifierCancelled', handleQualifierCancelled);
      socket.off('error');
      // Specific handler ref: CreateTableModal / Lobby register their own
      // 'joinError' listeners, which a bare off('joinError') would remove.
      socket.off('joinError', handleJoinErrorRefusal);
      socket.off('handStarted');
      socket.off('chatMessage');
      socket.off('trainingToggled');
      socket.off('sitOutToggled');
      socket.off(TOURNAMENT_SIT_OUT_WARNING_EVENT, handleTournamentSitOutWarning);
      socket.off('spinReveal');
      socket.off('quickGameOver');
      socket.off('quickGameStarted');
      socket.off('careerGameStarted');
      socket.off('careerGameComplete');
      socket.off('clubChallengeAccepted');
      socket.off('insuranceAccepted');
      socket.off('insuranceSettled');
      socket.off('bountyAwarded');
      socket.off('friendRequestReceived');
      socket.off('friendRequestsPending', handleFriendRequestsPending);
      socket.off('friendsList', handleFriendsListForBadge);
      socket.off('profileNameUpdated', handleProfileNameUpdated);
      socket.off('tableInvite');
      socket.off('tableBroken');
      socket.off('playerMoved');
      socket.off('purchaseResult');
      socket.off('playerProgress');
      socket.off('achievementUnlocked');
      socket.off('levelUp');
      socket.off('missionComplete');
      socket.off('dailyBonusClaimed');
      socket.off('missionClaimed');
      socket.off('progressLoaded', onProgressLoaded);
      socket.off('shopCatalog', onShopCatalog);
      socket.off('scratchCardEarned', onScratchCardEarned);
      socket.off('seasonRewardAwarded', onSeasonRewardAwarded);
      socket.off('handHistory');
      socket.off('muckedHandRevealed', onShownHand);
      socket.off('durableState');
      socket.off('inventoryUpdated');
      socket.off('deckCommitment');
      socket.off('deckSeedRevealed');
      socket.off('stakingUpdated');
      socket.off('emote');
      socket.off('tableReaction');
      socket.off('spectating');
      socket.off('themePurchased');
      socket.off('themeEquipped');
      socket.off('tournamentStarted');
      socket.off('qualifierTournamentStarted', handleQualifierTournamentStarted);
      socket.off('tableClosed', handleTableClosed);
      socket.off('tableClosedByAdmin', handleTableClosedByAdmin);
      socket.off('seatVacated', handleSeatVacated);
      socket.off('seatReleased', handleSeatReleased);
      socket.off('stakingPayout', handleStakingPayout);
      socket.off('stakeRefunded', handleStakeRefunded);
      socket.off('eliminatedToSpectator', handleEliminatedToSpectator);
      socket.off('tournamentSeatKept', handleTournamentSeatKept);
      socket.off(TOURNAMENT_SEAT_TAKEN_OVER_EVENT, handleTournamentSeatTakenOver);
      socket.off(RETURN_TO_TOURNAMENT_RESULT_EVENT, handleReturnToTournamentResultEvent);
      socket.off('blindLevelUp');
      socket.off('tournamentPaused', handleTournamentPausedToast);
      socket.off('tournamentResumed', handleTournamentResumedToast);
      socket.off('playerEliminated');
      socket.off('tournamentFinishedForEntrant', handleTournamentFinishedForEntrant);
      socket.off('tournamentFinished');
      socket.off('additionalTableJoined');
      // Clear any pending timeouts from inside listeners to prevent leaks
      emoteTimeouts.forEach(clearTimeout); emoteTimeouts.clear();
      quickGameTimeouts.forEach(clearTimeout); quickGameTimeouts.clear();
      finishCloseTimers.forEach((cancel) => cancel()); finishCloseTimers.clear();
    };
  }, [overlayConfig]);

  // Auto-login: try OAuth refresh token first, then legacy token
  useEffect(() => {
    // 2026-11-02 — never in ?overlay= mode: the OBS overlay is login-free. A
    // browser holding the streamer's sign-in used to sign the overlay's socket
    // in as him (a seat restore could move his seat session to it, and its
    // 'spectate' then left that seat), and his own player view could reach
    // the stream. The overlay only ever watches as an anonymous spectator.
    if (overlayConfig) return;
    // Skip auto-login if we're handling an OAuth callback
    if (isOAuthCallback) return;
    // ...or if that callback already signed this tab in (it re-runs this
    // effect by resetting isOAuthCallback — see handleAuthCallbackExit).
    if (skipBootAutoLoginRef.current) return;

    let cancelled = false;
    let cancelBridgeLogin = null;
    let cancelResumeLogin = null;
    let cancelRefreshLogin = null;
    let cancelLegacyLogin = null;
    let localAutoLoginStarted = false;
    const socket = getSocket();
    if (!socket) return;

    // 2026-08-17 — the wholesale credential wipe that used to run on ANY
    // socket-auth failure is GONE from the login paths. Two narrower rules
    // replace it:
    //   • the refresh path deletes tokens only on a NON-transient token-endpoint
    //     rejection (the catch below), never on a network blip;
    //   • the legacy path deletes ONLY the legacy token, and only when
    //     socketAuth.isCredentialDead says the server actually rejected that
    //     token (tryLegacyAutoLogin below).
    // A socket-auth failure on its own is not evidence any credential is dead.

    // 2026-08-17 — SEQUENCE the boot auth flows instead of racing them.
    //
    // A bridged arrival used to start the bridge exchange AND (synchronously,
    // milliseconds earlier) the local refresh / stale-token auto-login, all on
    // the same socket. That is what produced two `oauthLogin`/`tokenLogin`
    // emits inside the same tick — visible in the auth-server log as two
    // introspections 5ms apart, one of a dead token and one of the fresh
    // bridge token. When a #bridge_id_token is present the bridge is the
    // authoritative credential, so the local paths now WAIT and only run if the
    // bridge doesn't produce a session. requestId scoping (socketAuth.js) is
    // the belt; this is the braces.
    const hasBridgeHandoff = (() => {
      try { return new URLSearchParams((window.location.hash || '').replace(/^#/, '')).has('bridge_id_token'); }
      catch { return false; }
    })();

    // 2026-05-07 — Bridge-token boot consumer. If we arrived via a link
    // from another American Pub Poker site, the URL fragment contains
    // bridge_id_token=<jwt>. Exchange it for our own tokens, then run the
    // normal socket-side oauthLogin flow. If no bridge token, this is a
    // no-op (consumeBridgeIfPresent returns reason='no-bridge').
    (async () => {
      try {
        // 2026-08-17 P1 — RACE the exchange against a deadline.
        //
        // Sequencing the boot flows made startLocalAutoLogin() reachable ONLY
        // from inside this IIFE, behind this await. bridge.js now aborts its
        // own fetch, but this second deadline is deliberate belt-and-braces:
        // if the promise never settles for ANY reason (a browser that ignores
        // the abort signal, a suspended tab resuming mid-fetch), the
        // refresh-token and legacy paths would never run and the user would
        // reach LoginScreen having attempted NOTHING — while holding a valid
        // 180-day refresh token. Pre-sequencing, the parallel refresh path
        // would simply have signed them in.
        //
        // NOTE — an earlier revision of this comment also claimed the race
        // covered "a dynamic-import stall". It never did (the import was
        // awaited before the race was built) and it no longer needs to: the
        // bridge module is now a STATIC import at the top of this file. See
        // that import for the measurement that forced the change.
        //
        // +1500ms over the fetch's own budget so the inner abort normally wins
        // and we get its specific reason; this only fires if that fails.
        const TIMEOUT = Symbol('bridge-exchange-timeout');
        let raceTimer = null;
        const result = await Promise.race([
          consumeBridgeIfPresent(),
          new Promise((resolve) => {
            raceTimer = setTimeout(() => resolve(TIMEOUT), (BRIDGE_EXCHANGE_TIMEOUT_MS || 20000) + 1500);
          }),
        ]).finally(() => { if (raceTimer) clearTimeout(raceTimer); });
        // 2026-10-10 (S3) — the hand-off answered (its tokens are placed —
        // tab-scoped or not — or it failed / timed out): authScheduler's
        // bridge hold ends (main.jsx noteBridgeHandoffInUrl).
        try { settleBridgeHandoff(); } catch { /* ignore */ }
        if (cancelled) return;
        if (result === TIMEOUT) {
          try { logAuthEvent('login_failed', { reason: 'bridge_exchange_timeout' }); } catch {}
          setBridgePending(false);
          startLocalAutoLogin();
          return;
        }
        // 2026-07-06 audit P2 — token exchange resolved (ok or not). If it
        // failed (no bridge / exchange error), drop the spinner NOW so the user
        // falls straight to LoginScreen instead of waiting. On success we keep
        // the spinner until oauthLogin flips isLoggedIn (handleResult below), so
        // the lobby only appears once the socket is actually authenticated.
        if (!result?.ok) {
          // bridge.js's own AbortController deadline normally wins the race
          // above, so log its timeout under the same reason — otherwise the
          // deadline firing would be invisible on the Auth Health dashboard.
          if (result?.reason === 'timeout') {
            try { logAuthEvent('login_failed', { reason: 'bridge_exchange_timeout', via: 'abort' }); } catch {}
          }
          setBridgePending(false);
          startLocalAutoLogin();
          return;
        }
        // Tokens are now persisted. Drive the same socket-side oauthLogin
        // flow the refresh path uses (extracted as runOauthLoginViaSocket).
        const tokens = result.tokens;
        if (!tokens?.access_token) { setBridgePending(false); startLocalAutoLogin(); return; }
        // 2026-08-17 OUTAGE FIX. Three things changed here, all forced by live
        // evidence that this branch was firing on results that weren't ours and
        // then destroying valid credentials:
        //
        //  (a) runSocketLogin tags the emit with a requestId and ignores any
        //      loginResult carrying someone else's — the stale-token
        //      `tokenLogin` this app fires CONCURRENTLY on the same socket
        //      (tryLegacyAutoLogin, below) can no longer be mistaken for the
        //      bridge's own answer. See services/socketAuth.js.
        //  (b) a socket-auth failure NO LONGER calls clearStoredTokens(). The
        //      auth-server minted these tokens seconds ago; they are valid for
        //      the master API and for a retry. poker-server declining to seat
        //      the socket is not evidence the credential is dead, and wiping it
        //      is what forced a full re-authentication (and, for one user, a
        //      global sign-out that killed their americanpub.poker session too).
        //  (c) we resolve the spinner IMMEDIATELY and say what happened,
        //      instead of leaving bridgePending true and burning the blanket
        //      26s watchdog before showing a bare LoginScreen.
        //
        //  (d) 2026-08-17 P1 — and it now RECOVERS. Setting bridgePending=false
        //      plus a notice was still "we hold valid credentials and refuse to
        //      use them": a user with a live 180-day refresh token who hit any
        //      bridge hiccup was dropped on the login screen with those tokens
        //      retained and unused. Every non-definitive failure now falls
        //      through to startLocalAutoLogin(), which is exactly what would
        //      have signed them in before the flows were sequenced.
        //
        // DEFINITIVE vs RECOVERABLE, and why the list is this short:
        //   Definitive = "this credential is dead, retrying with a DIFFERENT
        //   stored credential is pointless AND the user must act". Only the
        //   token endpoint's `invalid_grant` / `token_revoked` prove that, and
        //   they arrive on the refresh path (authService's
        //   RefreshTokenRevokedError), never on a socket loginResult. See
        //   services/socketAuth.js:isCredentialDead — the single definition
        //   both call sites share.
        //   `identity_conflict` is added here as definitive for a different
        //   reason: it is a deliberate server-side REFUSAL (the local row
        //   belongs to another master account), so retrying with any other
        //   credential this browser holds cannot help and would only produce a
        //   second confusing failure. The user needs support, not a retry.
        // Everything else — maintenance, user_upsert_failed, a Railway blip, an
        // unlabelled fault, a timeout — is recoverable: try the local paths.
        const finishBridge = (noticeKey, detail, { recover = true } = {}) => {
          try { logAuthEvent('login_failed', detail); } catch {}
          setBridgePending(false);
          try {
            useGameStore.setState({ sessionExpiredNotice: noticeKey });
          } catch { /* notice is best-effort */ }
          // Deferred a tick so the notice/state above lands first and a
          // synchronous re-entry can't race setBridgePending.
          if (recover) setTimeout(() => { if (!cancelled) startLocalAutoLogin(); }, 0);
        };
        cancelBridgeLogin = runSocketLogin({
          socket,
          event: 'oauthLogin',
          payload: { accessToken: tokens.access_token },
          label: 'bridge',
          // 25s covers worst-case Railway cold start (websocket upgrade can
          // take 5–8s on a cold edge POP) + introspection + /me.
          timeoutMs: 25000,
          isCancelled: () => cancelled,
          onResult: (r) => {
            if (r?.success && r.userData) {
              try { logAuthEvent('login_success', { via: 'bridge' }); } catch {}
              // 2026-10-09 (R1 / D1) — the tab is now in this OIDC session,
              // which re-authenticates with its own refresh flow: a ticket
              // session's resume record must not resume over it next boot.
              clearResumeRecord();
              // 2026-10-10 (S3) — the bridged account's master id rides on the
              // tab marker (a tab-scoped sign-in is told apart by it).
              setTabSession('oidc', r.userData.id, { masterUserId: result.masterUserId || null });
              useGameStore.getState().oauthLogin(tokens, r.userData);
              return;
            }
            // Carry the server's own reason through to telemetry. Discarding
            // it is why this outage was undiagnosable for weeks: the row said
            // "bridge_socket_auth_failed" and nothing else, while the server
            // knew exactly which branch it took.
            const definitive = isDefinitiveLoginFailure(r);
            finishBridge(
              definitive
                // 2026-10-07 — a play refusal (player_suspended) carries the
                // owner's own sentence: show it verbatim, not the
                // identity_conflict text.
                ? (playRefusalText(r) || 'This account could not be matched securely. Please contact support.')
                : 'We could not connect you to the game server. Please try signing in again.',
              {
                reason: 'bridge_socket_auth_failed',
                code: String(r?.code || 'unlabelled').slice(0, 64),
                error: String(r?.error || '').slice(0, 200),
              },
              { recover: !definitive }
            );
          },
          onTimeout: () => {
            finishBridge(
              'The game server did not respond. Please try signing in again.',
              { reason: 'bridge_socket_timeout' }
            );
          },
        });
      } catch {
        // Silent failure — fall through to the normal boot path.
        try { settleBridgeHandoff(); } catch { /* ignore */ }
        setBridgePending(false);
        startLocalAutoLogin();
      }
    })();

    // The local (non-bridge) boot paths: refresh-token first, legacy token
    // second. Runs immediately on a normal load; on a bridged arrival it is
    // deferred until the bridge handoff resolves without a session.
    function startLocalAutoLogin() {
      if (cancelled || localAutoLoginStarted) return;
      // 2026-10-10 (P4) — a "Play Online" / waitlist deep link is being
      // answered on this socket: the browser's STORED sign-in (on a shared
      // browser, possibly ANOTHER account's) must not race it. It waits; the
      // deep-link flow runs it only if the ticket fails (deepLinkBootGate).
      // Covers both callers — the plain boot and the bridge fallback.
      if (deepLinkBootGateRef.current.requestStoredSignIn(startLocalAutoLogin) !== 'run') return;
      localAutoLoginStarted = true;

      // Attempt OAuth refresh token flow — check localStorage first
      // (keep-signed-in) then sessionStorage fallback.
      // 2026-10-10 (S3) — through getOAuthItem (same localStorage-first read):
      // a reloaded tab-scoped tab boots on ITS OWN refresh token, never the
      // browser's stored one (another account's).
      const oauthRefresh = (() => {
        try { return getOAuthItem('poker_oauth_refresh'); }
        catch { return null; }
      })();

      // 2026-10-09 (contract R1) — resumable ticket session. A player who came
      // in through the player app's "Play Online" ticket holds no refresh
      // token; the ticket itself was burned on first use, so a reload (iOS
      // PWA resume is often one) used to land them on the login screen. The
      // resume token poker-server issued with that login signs them back in.
      // Only ticket sessions have one (D1). It goes FIRST — the device's
      // latest sign-in was that ticket session (any OIDC / legacy sign-in
      // since then clears the record) — but only when no fresh deep-link
      // ticket is being presented right now (that ticket is the authoritative
      // credential, like the bridge). A non-definitive failure falls through
      // to the refresh-token / legacy paths exactly as before.
      // 2026-10-10 (F5) — the record is THIS TAB's (sessionStorage), and it is
      // never used while this browser holds a stored OIDC sign-in that is not
      // provably the same account (readResumeRecordForBoot drops it): the tab
      // then boots through the refresh token as before resume tokens existed,
      // instead of socket = A while HTTP / token refresh = B.
      const resumeRec = deepLinkContext ? null : readResumeRecordForBoot();
      if (resumeRec) {
        tryResumeAutoLogin(resumeRec, () => runRefreshOrLegacy(oauthRefresh));
        return;
      }
      runRefreshOrLegacy(oauthRefresh);
    }

    // 2026-10-09 — resumeSession at boot (see startLocalAutoLogin). Answers
    // on loginResult in authWithTicket's success shape, with a fresh token.
    function tryResumeAutoLogin(rec, fallback) {
      let fellBack = false;
      const fallBack = () => {
        if (fellBack || cancelled) return;
        fellBack = true;
        fallback();
      };
      cancelResumeLogin = runSocketLogin({
        socket,
        event: RESUME_EVENT,
        payload: { resumeToken: rec.token },
        label: 'boot-resume',
        timeoutMs: 15000,
        // Never blind re-send (the server may treat the token as single-use);
        // a timeout falls back to the other boot paths instead of waiting.
        reemitOnReconnect: false,
        armWatchdogOnEmit: true,
        keepListeningAfterTimeout: false,
        isCancelled: () => cancelled,
        onResult: (r) => {
          if (r?.success && r.userData) {
            saveTicketResume(r, { keepIfMissing: true, expectUserId: rec.userId });
            // F5 — the ticket tab remembers WHICH account it is (master id from
            // the server-signed resume token) so it never sends or adopts
            // another account's stored OIDC tokens; its store keeps only a
            // token of its own account (bearerForThisTab), never B's.
            setTabSession('ticket', r.userData.id, {
              masterUserId: masterIdFromLoginResult(r) || resumeRecordMasterId(rec),
            });
            useGameStore.getState().login(r.userData, bearerForThisTab(getAuthToken()) || null);
            clearOtherAccountOidcFromTicketTab();
            return;
          }
          if (r?.code === RESUME_INVALID) clearResumeRecord();
          try {
            logAuthEvent('login_failed', {
              reason: 'boot_resume_failed',
              code: String(r?.code || 'unlabelled').slice(0, 64),
              error: String(r?.error || '').slice(0, 200),
            });
          } catch { /* telemetry is best-effort */ }
          if (isDefinitiveLoginFailure(r)) {
            const notice = playRefusalText(r) || 'This account could not be matched securely. Please contact support.';
            try { useGameStore.setState({ sessionExpiredNotice: notice }); } catch { /* notice is best-effort */ }
            return;
          }
          fallBack();
        },
        onTimeout: () => {
          try { logAuthEvent('login_failed', { reason: 'boot_resume_timeout' }); } catch { /* telemetry is best-effort */ }
          fallBack();
        },
      });
    }

    // 2026-10-10 (P4) — a STORED-credential sign-in (refresh token / legacy
    // token: on a shared browser possibly ANOTHER account's) answered while
    // this tab is already signed in as a DIFFERENT user. Not adopted — no
    // record clear, no tab marker, no store login, so one tab never shows two
    // accounts. The server has just bound THIS socket to that other account,
    // so the tab signs its socket back in with its OWN session (reauthSocket:
    // a ticket tab presents its resume record). Returns true when dropped.
    // 2026-10-10 — `dropped` names the credentials that just signed the
    // socket in as the OTHER account (its access / refresh / id token, or its
    // legacy token). In a tab that is not a ticket tab the browser's stored
    // keys may now BE those credentials (the refresh path wrote them before
    // its oauthLogin), so they are fenced off for this tab's re-auth
    // (socketReauth.fenceDroppedSignIn): it presents only the tab's own
    // credentials. If the tab cannot re-sign its socket in with its own
    // session, the socket is cycled — the server ends the other account's
    // binding (its seat, if one was restored, goes to that account's reserve
    // path) and the fresh connection stays signed out rather than being the
    // other account. Never left bound to the other account.
    function dropStoredSignInForOtherUser(result, label, dropped = {}) {
      const st = useGameStore.getState();
      if (!storedSignInWouldSwitchUser(st, result?.userData)) return false;
      try { console.warn('[auth] boot sign-in of another account dropped: this tab is already signed in', { via: label }); } catch { /* ignore */ }
      try {
        const tokens = [
          dropped.accessToken, dropped.refreshToken, dropped.rotatedRefreshToken, dropped.idToken, dropped.legacyToken,
        ].filter(Boolean);
        const subjects = [oidcSubject(dropped.idToken), oidcSubject(dropped.accessToken)].filter(Boolean);
        fenceDroppedSignIn(st.userId, { tokens, subjects });
      } catch { /* the re-auth still runs */ }
      try {
        const live = getSocket() || socket;
        if (live) {
          reauthSocket(live, { reason: 'stored_sign_in_dropped' }).then((r) => {
            if (r?.ok || r?.reason === 'superseded' || !live.connected) return;
            try { console.warn('[auth] socket cycled: it could not be re-signed-in as this tab after another account\'s sign-in was dropped', { reason: r?.reason }); } catch { /* ignore */ }
            try { live.disconnect(); live.connect(); } catch { /* ignore */ }
          });
        }
      } catch { /* the next reconnect re-authenticates the tab's own session */ }
      return true;
    }

    // The refresh-token path, then the legacy token (both unchanged; split
    // out of startLocalAutoLogin 2026-10-09 so the resume path can fall
    // through to them).
    function runRefreshOrLegacy(oauthRefresh) {
      if (cancelled) return;
      if (!oauthRefresh) {
        // 2026-05-07 — iframe-based silent SSO retired (broken in modern Chrome
        // CHIPS semantics). Cross-site SSO now flows through LoginScreen + a
        // top-level redirect to /authorize when the user clicks "Sign In". If
        // the auth-server SSO cookie is alive, the redirect auto-bounces back
        // with a code; otherwise the password form shows.
        // (S3 — a tab-scoped marker without its refresh token is a dead
        // tab-scoped sign-in: it ends; the browser's stored sign-in — another
        // account's — is never booted into this tab from here.)
        if (isTabScopedSignIn()) { endTabScopedSignIn('no_refresh_token'); return; }
        tryLegacyAutoLogin();
        return;
      }

      refreshAccessToken(oauthRefresh)
        .then((rawTokens) => {
          if (cancelled) return;
          // 2026-07-06 audit P1 — refreshAccessToken can resolve to a peer-tab
          // object that (pre-fix) carried no refresh_token/id_token when another
          // tab won the cross-tab refresh race. Guard against writing undefined
          // over the persisted credential: only overwrite refresh/id when the
          // resolved value is truthy, and merge the existing value into the
          // object handed to oauthLogin (mirrors authScheduler's `|| existing`).
          // Belt-and-suspenders to the source fix in _readPeerRefreshedTokens.
          const existingId = (() => {
            try { return getOAuthItem('poker_oauth_id_token') || ''; } // S3: this tab's own copy in a tab-scoped tab
            catch { return ''; }
          })();
          const tokens = {
            access_token: rawTokens.access_token,
            refresh_token: rawTokens.refresh_token || oauthRefresh,
            id_token: rawTokens.id_token || existingId,
            expires_in: rawTokens.expires_in,
          };
          // Use tokenStorage so the access token respects "Keep me signed in".
          setAuthToken(tokens.access_token);
          // 2026-08-17 LOGIN-4 — these three used to be raw setItem on the
          // keep-signed-in store, which WROTE one store without SWEEPING the
          // other. The read path (getOAuthItem / App.jsx:1184) prefers
          // localStorage, so a session-only login left the PREVIOUS user's
          // persistent refresh token in place and the next boot on a shared
          // venue laptop signed in as them. setOAuthItem writes one store and
          // removes the key from the other, so exactly one copy can exist.
          if (rawTokens.refresh_token) setOAuthItem('poker_oauth_refresh', rawTokens.refresh_token);
          if (rawTokens.id_token) setOAuthItem('poker_oauth_id_token', rawTokens.id_token);
          if (rawTokens.expires_in != null) {
            setOAuthItem('poker_token_expiry', String(Date.now() + Number(rawTokens.expires_in) * 1000));
          }

          // 2026-08-17 — requestId-scoped (see services/socketAuth.js): this
          // flow can run at the same instant as the bridge handoff and the
          // legacy tokenLogin on the SAME socket, and previously accepted
          // whichever loginResult landed first regardless of owner.
          //
          // The failure branch no longer calls clearStoredTokens(). The
          // refresh we JUST completed proves the credential is alive; a socket
          // rejection from poker-server does not disprove it. The old code
          // deleted a working session on any server-side hiccup.
          cancelRefreshLogin = runSocketLogin({
            socket,
            event: 'oauthLogin',
            payload: { accessToken: tokens.access_token },
            label: 'boot-refresh',
            // 25s watchdog: worst-case Railway cold start (websocket upgrade
            // 5–8s on a cold edge POP) plus introspect + /me.
            timeoutMs: 25000,
            isCancelled: () => cancelled,
            onResult: (result) => {
              if (result?.success && result.userData) {
                // 2026-10-10 (P4) — never adopted while this tab is already
                // signed in as a DIFFERENT user (one tab = one account).
                if (dropStoredSignInForOtherUser(result, 'boot-refresh', {
                  // the refresh response itself (never the merged existing id_token)
                  accessToken: rawTokens.access_token, refreshToken: oauthRefresh,
                  rotatedRefreshToken: rawTokens.refresh_token, idToken: rawTokens.id_token,
                })) return;
                // 2026-10-09 (R1 / D1) — the tab is now in this OIDC session:
                // a ticket session's resume record must not resume over it.
                clearResumeRecord();
                // S3 — a reloaded tab-scoped tab keeps its account's master id.
                setTabSession('oidc', result.userData.id, { masterUserId: isTabScopedSignIn() ? tabScopedMasterUserId() : null });
                useGameStore.getState().oauthLogin(tokens, result.userData);
                return;
              }
              try {
                logAuthEvent('login_failed', {
                  reason: 'boot_refresh_socket_auth_failed',
                  code: String(result?.code || 'unlabelled').slice(0, 64),
                  error: String(result?.error || '').slice(0, 200),
                });
              } catch {}
              // 2026-10-07 — if the server refused this sign-in as a play
              // refusal, say so on the login screen (verbatim) instead of
              // leaving the player there with no explanation.
              const refusalNotice = playRefusalText(result);
              if (refusalNotice) {
                try { useGameStore.setState({ sessionExpiredNotice: refusalNotice }); } catch { /* notice is best-effort */ }
              }
            },
            onTimeout: () => {
              try { logAuthEvent('login_failed', { reason: 'boot_refresh_socket_timeout' }); } catch {}
            },
          });
        })
        .catch((err) => {
          if (cancelled) return;
          // PWA audit #3: iOS Safari / PWA Storage Access API evicts
          // localStorage after ~7 days of no app interaction. When the
          // user comes back, the refresh token we saved is gone AND the
          // call fails silently. Previously this path tried a legacy
          // auto-login which also has no valid token — so the UI got
          // stuck on "Signing in…" forever.
          //
          // 2026-08-17 LOGIN-6 — but this catch used to take NO argument and
          // wipe the session for ANY rejection, including
          // RefreshTokenTransientError (a 12s fetch timeout on bar wifi, a DNS
          // blip, being offline). Twelve seconds of bad signal permanently
          // destroyed a 180-day "keep me signed in" session that was never
          // revoked. Only a DEFINITIVE invalid_grant justifies deleting it.
          const transient = err?.name === 'RefreshTokenTransientError'
            || err?.transient === true
            || /network|timeout|abort|failed to fetch/i.test(String(err?.message || ''));
          if (transient) {
            try { logAuthEvent('refresh_transient', { reason: 'boot_refresh', keptSession: true }); } catch {}
            // Leave every token in place and fall through to the legacy path,
            // which will simply do nothing if there is no legacy token. The
            // next boot (or authScheduler's retry) picks the session back up.
            // (S3 — a tab-scoped sign-in has no legacy token: skipped.)
            if (!isTabScopedSignIn()) tryLegacyAutoLogin();
            return;
          }
          // 2026-10-10 (S3) — in a tab-scoped tab only the tab's own copies go
          // (the browser's stored sign-in is another account's); otherwise
          // exactly the old wipe of both stores.
          let wiped = { tabScoped: false };
          try { wiped = wipeStoredSignInAfterRevokedRefresh(); } catch { /* ignore */ }
          // 2026-10-09 (R1) — the session was revoked (signed out elsewhere,
          // admin-revoked): a resume record must not sign this device back in.
          try { clearResumeRecord(); } catch { /* never block the wipe */ }
          // A tab-scoped sign-in has no legacy token: what getAuthToken would
          // read now is the browser's (another account's) — never presented.
          if (wiped.tabScoped) return;
          tryLegacyAutoLogin();
        });
    }

    // Legacy token auto-login (existing HS256 JWT).
    // tokenStorage.getAuthToken reads localStorage (persistent) first,
    // then sessionStorage fallback — so "Keep me signed in" actually
    // works across browser restarts.
    function tryLegacyAutoLogin() {
      const savedToken = getAuthToken();
      if (!savedToken) return;

      // 2026-08-17 — THIS is the flow that broke the bridge handoff.
      //
      // On a returning player's phone a stale `poker_auth_token` is almost
      // always present, so this fires on EVERY boot — including the boot that
      // is simultaneously consuming a #bridge_id_token. The server answers a
      // dead token with `loginResult{success:false}` in ~15ms while the bridge's
      // own oauthLogin is still doing introspection + DB work, and (pre-fix)
      // every `loginResult` listener on the socket received it. The bridge
      // treated this rejection as its own and wiped its freshly-minted tokens.
      //
      // Two changes: requestId scoping so this result reaches only this flow,
      // and a failure path that clears ONLY the legacy token it just proved
      // dead — never the OAuth credentials, which it knows nothing about.
      //
      // 2026-08-17 P3 — "proved dead" is now enforced, not assumed. This is the
      // ONE remaining place in the boot path that discards a credential, so it
      // is where isCredentialDead belongs (it previously existed, tested codes
      // the server never sends, and was called from nowhere). A blanket drop
      // here threw the token away on `maintenance`, `rate_limited`,
      // `user_upsert_failed` (a Railway Postgres blip) and `handler_exception`
      // — none of which the server even evaluated the token for.
      // 2026-10-09 — a legacy token is usually a retired "Play as Guest"
      // credential: the only key to that guest's chips + progress. Set it
      // aside before discarding it (tokenStorage.stashGuestCredential keeps
      // ONLY a GuestNNNN token — a pre-OIDC account's legacy token is simply
      // dropped) so the American Pub Poker account the player signs in with
      // can be offered the one-time carry-over. poker-server verifies it then:
      // an EXPIRED but correctly signed guest token is still accepted for the
      // carry-over (contract R2 — expiry is waived there, never for login).
      const dropLegacyTokenOnly = () => {
        try { stashGuestCredential(savedToken); } catch { /* never block the drop */ }
        try { clearAuthToken(); } catch { /* ignore */ }
      };

      cancelLegacyLogin = runSocketLogin({
        socket,
        event: 'tokenLogin',
        payload: { token: savedToken },
        label: 'legacy',
        // 10s — legacy token auto-login only needs the server to look up a
        // local JWT + hit the DB, no Master API calls. 5s was too aggressive
        // under Railway cold start (3–4s before the socket emit is accepted).
        timeoutMs: 10000,
        // 2026-10-06 — the 10s starts at the EMIT, as it did in HEAD (the
        // timer lived inside doLogin). Armed at call time it was spent while a
        // cold socket was still connecting, and the timeout's cleanup removed
        // the pending connect-emit, so the legacy login was never sent.
        armWatchdogOnEmit: true,
        isCancelled: () => cancelled,
        onResult: (result) => {
          if (result?.success && result.userData) {
            // 2026-10-10 (P4) — same rule as the refresh path: never adopted
            // while this tab is already signed in as a different user.
            if (dropStoredSignInForOtherUser(result, 'legacy', { legacyToken: savedToken, accessToken: result.token })) return;
            // Re-persist the refreshed token using the user's stored
            // keep-signed-in preference. Preserves localStorage placement.
            setAuthToken(result.token);
            // 2026-10-09 (R1 / D1) — the tab is now in this legacy session
            // (never resumable): drop any ticket session's resume record.
            clearResumeRecord();
            setTabSession('legacy', result.userData.id);
            useGameStore.getState().login(result.userData, result.token);
            return;
          }
          if (isCredentialDead(result)) dropLegacyTokenOnly();
          // 2026-10-07 — guest play is OFF. A legacy token here is most often a
          // pre-2026-10-07 "Play as Guest" credential; if the server refuses it
          // as one (guest_disabled) it can never be used again, so drop it.
          // Either way, show the server's text on the login screen, whose only
          // button is the American Pub Poker sign-in.
          const refusalCode = playRefusalCode(result);
          if (refusalCode) {
            if (refusalCode === GUEST_DISABLED) dropLegacyTokenOnly();
            try { useGameStore.setState({ sessionExpiredNotice: playRefusalText(result) }); } catch { /* notice is best-effort */ }
          }
        },
        // A watchdog expiry proves nothing about the token — the server may
        // never have answered (Railway cold start, socket churn). Keep it; the
        // next boot re-tries. Dropping on timeout cost returning players their
        // legacy session over a single cold start.
        onTimeout: () => {},
      });
    }

    // On a bridged arrival the local paths are deferred — the bridge IIFE
    // above calls startLocalAutoLogin() only if the handoff fails to produce a
    // session, so the two never race on the same socket. 2026-10-10 (P4): on a
    // deep-linked arrival startLocalAutoLogin itself defers to the ticket
    // (deepLinkBootGate) — whichever of these two calls it.
    if (!hasBridgeHandoff) startLocalAutoLogin();

    return () => {
      cancelled = true;
      deepLinkBootGateRef.current.withdraw(startLocalAutoLogin);
      if (cancelBridgeLogin) cancelBridgeLogin();
      if (cancelResumeLogin) cancelResumeLogin();
      if (cancelRefreshLogin) cancelRefreshLogin();
      if (cancelLegacyLogin) cancelLegacyLogin();
    };
  }, [isOAuthCallback, overlayConfig]);

  // Handle seat reconnection after token login.
  // Server now force-emits a full gameState on reconnect (see emitGameState
  // with forceFullState=true in poker-server), so we no longer rely on the
  // broadcast delta catching us up. This handler jumps the user straight to
  // the table screen so they don't have to manually re-navigate after the
  // server restored their seat — critical on mobile where a phone lock /
  // network blip is the most common reconnect cause.
  useEffect(() => {
    const socket = getSocket();
    if (!socket) return;

    const handleReconnected = (data) => {
      console.log('[App] Reconnected to reserved seat', data);
      // S2 round 2 — the socket is at this table again: its frames count
      // (this event comes BEFORE the server's forced full gameState).
      if (data?.tableId != null) { try { clearTableLeft(data.tableId); } catch { /* ignore */ } }
      // 2026-10-10 (S2) — back in a seat: a tournament seat the player had
      // stepped away from is his live seat again (the lobby banner goes).
      // V4: while a Return is in flight ANY restore is that return (a
      // rebalance may have moved the seat to another table while he was away).
      let wasReturning = false;
      try { wasReturning = !!useTournamentSeatStore.getState().returning; } catch { /* ignore */ }
      // Round 7 (Z12) — the Sit Out button follows the server after a seat
      // restore (a stale "Sitting Out" tapped would sit him OUT). An explicit
      // Return also forgets the remembered Sit Out, so GameHUD does not
      // replay it — he came back to play.
      // Gameplay audit F87 (2026-10-21) — a newer server KEEPS a chosen Sit Out
      // on a cash seat across the restore and says so (`sittingOut`). An
      // older one always restores NOT sitting out: a remembered Sit Out (this
      // tab, not a Return) is sent again right away — an in-page reconnect
      // never re-mounts GameHUD, so its replay never ran and he was dealt in.
      try {
        const tsNow = useTableStore.getState();
        if (typeof data?.sittingOut === 'boolean') {
          if (tsNow.sittingOut !== data.sittingOut) tsNow.setSittingOut(data.sittingOut);
          // C3 fix-up (F87) — the remembered Sit Out takes the server's
          // explicit value (it used to be kept): on a cold boot GameHUD's
          // mount replay reads it BEFORE its mirror rewrites it, and a stale
          // '1' sat out a seat the server restored playing (every
          // tournament reservation; a cash seat he had sat back in).
          if (wasReturning) forgetSitOutPreference();
          else rememberSitOutPreference(data.sittingOut);
        } else {
          let pref = null;
          try { pref = sessionStorage.getItem(SIT_OUT_PREF_KEY); } catch { pref = null; }
          if (tsNow.sittingOut) {
            tsNow.setSittingOut(false);
            try { console.warn('[sit-out] seat restored: Sit Out follows the server (not sitting out)', { returning: wasReturning }); } catch { /* ignore */ }
          }
          if (wasReturning) forgetSitOutPreference();
          else if (pref === '1') {
            // (No tableId: a restore is the main seat. The older server
            // toggles not-sitting-out -> sitting out and answers sitOutToggled.)
            try { const s = getSocket(); if (s && s.connected) s.emit('sitOut', { sittingOut: true }); } catch { /* ignore */ }
            useTableStore.getState().setSittingOut(true);
            try { console.warn('[sit-out] seat restored: his Sit Out sent again'); } catch { /* ignore */ }
          }
        }
      } catch { /* best-effort */ }
      try { noteTournamentSeatReturned(data); } catch { /* best-effort */ }
      try {
        const store = useGameStore.getState();
        if (store.isLoggedIn) {
          // Minor (round 2) — a BACKGROUND restore (a reconnect, not the
          // player's own Return) never pulls him out of the avatar
          // customizer: a banner there offers the table instead.
          if (store.screen === 'customizer' && !wasReturning) {
            noteSeatRestoredInBackground(data);
            return;
          }
          store.setScreen('table');
        } else {
          // F138 — not signed in yet (a cold boot: the server restores the
          // seat before it answers the sign-in): open the table once it lands.
          pendingBootRestoreRef.current = { tableId: data?.tableId ?? null, seatIndex: data?.seatIndex ?? null, at: Date.now() };
        }
      } catch { /* ignore */ }
    };

    socket.on('reconnectedToTable', handleReconnected);
    return () => socket.off('reconnectedToTable', handleReconnected);
  }, []);

  // Cross-tab logout propagation — if another tab clears the auth token
  // or refresh token (or writes the explicit logout marker), drop the
  // session here too. Lifecycle stays tied to having an active OAuth
  // session (keyed on oauthTokenExpiry), matching the old combined effect.
  //
  // 2026-07-06 P2 auth fix — the steady-state OAuth refresh timer that used
  // to live in this effect is GONE. It duplicated services/authScheduler.js
  // (both proactively refreshed 5 min before expiry) with a DIVERGENT
  // failure policy: this one force-logged-out after a single 30s retry, so
  // a ~60s network blip at the refresh boundary logged a seated player out
  // mid-hand despite a perfectly valid session — and which scheduler fired
  // first was a race. authScheduler.js (started at module load in main.jsx)
  // is now the ONLY proactive refresher: transient failures retry forever
  // and never log out; a genuinely revoked refresh token dispatches
  // 'poker:session-expired' (handled in main.jsx → single gameStore.logout
  // teardown incl. socket disconnect + login-screen notice).
  // NOTE: the BOOT-time refresh + socket oauthLogin path (auto-login effect
  // above, refreshAccessToken → oauthLogin emit) is intentionally unchanged
  // — only the steady-state re-scheduler + its force-logout were removed.
  // Everything the removed timer wrote (poker_auth_token via setAuthToken,
  // poker_oauth_refresh, poker_token_expiry, store authToken via setAuth)
  // is also written by authScheduler + authService.refreshAccessToken.
  useEffect(() => {
    const expiry = useGameStore.getState().oauthTokenExpiry;
    if (!expiry) return;

    const stopCrossTab = startAuthCrossTabListener((info) => {
      try {
        const s = useGameStore.getState();
        // 2026-10-10 (P7) — a "Play Online" ticket tab whose store keeps its
        // own account's OIDC tokens (so this listener runs there) follows
        // only a sign-out that names ITS account; a stored-token key being
        // removed or an older bundle's marker names nobody. Every other tab:
        // unchanged.
        // 2026-10-10 — a "keep me signed in" OFF tab (credentials only in its
        // own sessionStorage) follows only its own account's sign-out, and
        // never a localStorage token-key removal (crossTabSignOut).
        const remote = { type: 'logout', userId: info?.userId ?? null };
        if (!shouldApplyRemoteSignOut(remote, s.userId, {
          ownCredentials: [s.oauthRefreshToken, s.authToken],
          deviceKeyRemoved: info?.source === 'token-key',
        })) {
          noteIgnoredRemoteSignOut(remote, info?.source || 'storage');
          return;
        }
        // 2026-07-02 Finding #4 — peer-tab logout: clear LOCAL state only. The
        // tab that initiated the logout already redirected to /session/end and
        // performed the global logout, so this peer must NOT redirect too
        // (skipRedirect), else every open tab bounces through /session/end.
        if (typeof s.logout === 'function' && s.isLoggedIn) s.logout({ skipRedirect: true });
      } catch (err) {
        console.error('[App] cross-tab logout handler threw:', err);
      }
    });

    return stopCrossTab;
  }, [useGameStore((s) => s.oauthTokenExpiry)]);

  // Deep-link from player app. If it's a waitlist hand-off, emit
  // joinWithWaitlistContext so the server auto-seats the player at Beginner's
  // Table with the banner. If it's a general play ticket, emit authWithTicket
  // so the server just authenticates and drops the user into the normal lobby.
  //
  // CRITICAL: we also listen for `loginResult` from the server and complete
  // the login via useGameStore. Without this listener the deep-link spinner
  // stays forever because the store never transitions to isLoggedIn=true.
  const didEmitDeepLinkRef = useRef(false);
  // 2026-08-17 P1 — the Retry button (in the timed-out deep-link screen) needs
  // to restart the SAME flow. It used to get away with a bare
  // `socket.emit('authWithTicket')` because the old raw `loginResult` listener
  // stayed registered forever; runSocketLogin correctly tears its listener down
  // when the flow resolves, so Retry now re-runs the whole flow through here.
  const deepLinkRetryRef = useRef(null);
  useEffect(() => {
    if (!deepLinkContext) return;
    const socket = getSocket();
    if (!socket) return;

    let cancelled = false;
    let cancelFlow = null;
    let flowSocket = null;
    // Gameplay audit F140 — the follower that opens the table once the
    // waitlist ticket's seat shows (cancelled with the flow).
    let cancelWaitlistFollow = null;
    // True once a timeout notice was shown for the current attempt, so a late
    // success can be recorded as such (the timeout already logged a failure).
    let timeoutReported = false;

    // 2026-08-17 P1 — routed through runSocketLogin. This was the LAST
    // unconverted `loginResult` producer/consumer pair, and it broke in BOTH
    // directions on a returning player's phone, where the boot flows run on the
    // same socket milliseconds apart:
    //   • inbound — a stale legacy token's ~15ms rejection was consumed here as
    //     the ticket's answer, so the user was told their link had failed while
    //     the ticket auth was still in flight;
    //   • outbound — this flow's un-attributed result was ACCEPTED by the
    //     back-compat rule in socketAuth.js and acted on by the legacy/bridge
    //     flows.
    // Because that back-compat rule accepts un-echoed frames by design, an
    // unconverted emitter is a PERMANENT hole, not a transitional one — which
    // is why poker-server's authWithTicket now echoes requestId and carries a
    // `code` on every branch.
    const startDeepLinkAuth = () => {
      if (cancelled) return;
      if (cancelFlow) { cancelFlow(); cancelFlow = null; }
      didEmitDeepLinkRef.current = true;
      timeoutReported = false;
      const isWaitlist = deepLinkContext.source === 'waitlist';
      // Use the CURRENT socket instance: socketService.forceReconnect() can
      // replace it after socket.io's reconnect loop gives up, and a flow bound
      // to the dead instance could never emit.
      flowSocket = getSocket() || socket;
      cancelFlow = runSocketLogin({
        socket: flowSocket,
        // auth-only tickets can fire before isLoggedIn (that's the point);
        // waitlist tickets also include auth, so the same rule applies.
        event: isWaitlist ? 'joinWithWaitlistContext' : 'authWithTicket',
        payload: isWaitlist
          ? {
              token: deepLinkContext.token,
              context: {
                source: 'waitlist',
                gameId: deepLinkContext.gameId,
                position: deepLinkContext.position,
                venue: deepLinkContext.venue,
                startTime: deepLinkContext.startTime,
              },
            }
          : { token: deepLinkContext.token },
        label: isWaitlist ? 'waitlist' : 'ticket',
        // Fail-safe: if loginResult never comes back within 15s OF THE EMIT,
        // surface a retry affordance so the user isn't staring at a
        // forever-spinner.
        timeoutMs: 15000,
        // ONE-SHOT credential. Both server handlers call markTicketUsed(), so a
        // reconnect re-emit is answered `ticket_replayed` — it would convert a
        // recoverable socket blip into a permanent "request a new link".
        reemitOnReconnect: false,
        // 2026-10-06 review fixes (explicit here; they are also the one-shot
        // defaults in socketAuth.js):
        //  - the 15s starts when the ticket is actually EMITTED. Armed at call
        //    time, a slow first connect used up the budget and the timeout's
        //    cleanup dropped the pending emit, so the ticket was never sent.
        //  - the timeout is a NOTICE, not a teardown. The server burns the
        //    ticket on receipt, so the ORIGINAL request is the only one that
        //    can still succeed; we keep listening for its requestId and accept
        //    a late success underneath the Retry screen.
        armWatchdogOnEmit: true,
        keepListeningAfterTimeout: true,
        // Socket still not connected after 20s (socket.io's own per-attempt
        // connect timeout): show the Retry screen, but keep the emit pending
        // so the ticket still goes out the moment the socket connects.
        connectStallMs: 20000,
        isCancelled: () => cancelled,
        onResult: (result) => {
          if (result?.success && result.userData) {
            // 2026-10-10 (P4) — the ticket signed this tab in: the browser's
            // stored sign-in (deferred behind it) never runs on this load.
            // First, so nothing below can leave it waiting to run.
            deepLinkBootGateRef.current.ticketSignedIn();
            // 2026-10-10 (Q4) — consumed: never the deep-link screen again on
            // this page load (a later Sign Out shows LoginScreen).
            setDeepLinkConsumed(true);
            const ticketMasterId = masterIdFromLoginResult(result);
            // 2026-10-10 (S3) — this tab's earlier tab-scoped sign-in of a
            // DIFFERENT account (the same tab opened another account's link)
            // ends: one tab, one account; its copies never resurrect on a reload.
            try {
              if (isTabScopedSignIn() && tabScopedMasterUserId() !== ticketMasterId) endTabScopedSignIn('replaced_by_ticket');
            } catch { /* ignore */ }
            // The tab is already this same account's OIDC session (a bridged
            // hand-off answered first): its access token stays its credential;
            // the burned ticket is not written over it.
            const curTab = getTabSession();
            const sameOidcTab = !!(curTab && curTab.kind === 'oidc' && curTab.userId === String(result.userData.id));
            // (Also when this tab's tab-scoped sign-in — S3 — is this same
            // account, even if its oauthLogin has not answered yet: the tab's
            // own OIDC access token copy is never replaced by the ticket.)
            let sameAccountTabScoped = false;
            try { sameAccountTabScoped = !!(ticketMasterId && isTabScopedSignIn() && tabScopedMasterUserId() === ticketMasterId); } catch { sameAccountTabScoped = false; }
            try {
              if (result.token && !sameOidcTab && !sameAccountTabScoped) {
                // 2026-10-10 — the (burned) Play Online ticket is THIS tab's
                // credential. On a browser whose stored sign-in is another (or
                // an unprovable) account's it goes in this tab's sessionStorage
                // only — never over that account's device-wide
                // poker_auth_token (and so this tab's Sign Out can remove it
                // without touching that sign-in). Otherwise unchanged.
                if (deviceHoldsOtherOidcSignIn(ticketMasterId)) {
                  sessionStorage.setItem('poker_auth_token', result.token);
                } else {
                  setAuthToken(result.token);
                }
              }
              sessionStorage.setItem('poker_keep_signed_in', '1');
            } catch {}
            if (timeoutReported) {
              // The timeout already wrote a login_failed row for this attempt;
              // record that it actually succeeded so the dashboard can net it out.
              try {
                logAuthEvent('login_success', {
                  via: isWaitlist ? 'waitlist_ticket' : 'ticket',
                  late: 'ticket_late_success',
                });
              } catch {}
            }
            setDeepLinkTimedOut(false);
            setDeepLinkRefusal(null);
            // 2026-10-09 (contract R1) — the ticket is one-shot; poker-server
            // now also returns a 12h resumeToken so a socket reconnect (and a
            // reload) can re-authenticate this session silently instead of
            // telling the player to sign in. See services/sessionResume.js.
            // The tab is marked a TICKET session only when a record was
            // actually stored for this user; a result without one (a waitlist
            // link riding this tab's own OIDC sign-in, an admin row) keeps the
            // tab's same-user OIDC marker or takes the pre-R1 re-auth path —
            // never another account's (markTicketSignIn). A tab that is
            // already the same user's OIDC session stays 'oidc' (T6).
            // 2026-10-10 (F5) — the record goes in THIS tab's sessionStorage
            // only; the ticket tab keeps its master id (from the server-signed
            // resume token) so it never sends or adopts another account's
            // stored OIDC tokens; and if the boot's refresh sign-in of ANOTHER
            // account answered before this ticket, that account's tokens are
            // dropped from this tab's state (the device copy is left alone).
            const resumeStored = saveTicketResume(result);
            const tabKind = markTicketSignIn(result.userData.id, resumeStored, {
              masterUserId: ticketMasterId,
            });
            useGameStore.getState().login(result.userData, sameOidcTab ? (useGameStore.getState().authToken || result.token) : result.token);
            if (tabKind === 'ticket') clearOtherAccountOidcFromTicketTab();
            // Gameplay audit F140 (2026-10-21) — the waitlist ticket SEATED him
            // (buy-in taken, a hand dealt; the seated gameState follows this
            // answer): open that table. login() used to leave him in the
            // lobby while the seat was blinded and auto-folded. A newer server
            // names the seat (`seatedAt`); an older one: the next fresh seat.
            if (isWaitlist && !result.userData.needsUsername) {
              if (cancelWaitlistFollow) { try { cancelWaitlistFollow(); } catch { /* ignore */ } cancelWaitlistFollow = null; }
              const at = result.seatedAt && typeof result.seatedAt === 'object' && result.seatedAt.tableId != null ? result.seatedAt : null;
              const tsNow = useTableStore.getState();
              const shownSeat = tsNow.gameState && !tsNow.isSpectating && tsNow.gameState.isSpectator !== true ? tsNow.gameState : null;
              if (at && shownSeat && String(shownSeat.tableId) === String(at.tableId) && Number(shownSeat.yourSeat) === Number(at.seatIndex)) {
                try { console.warn('[waitlist] seated -> table'); } catch { /* ignore */ }
                useGameStore.getState().setScreen('table');
              } else {
                cancelWaitlistFollow = followJoinToTable({
                  tableId: at ? at.tableId : null,
                  timeoutMs: 12000,
                  // (Its default timeout text names the Clubs panel: nothing
                  // to say here — the lobby's waitlist banner offers the table.)
                  onFailed: null,
                  onJoined: () => { try { console.warn('[waitlist] seated -> table'); } catch { /* ignore */ } },
                });
              }
            }
            return;
          }
          // Surface the actual server reason (ticket_replayed / ticket_invalid /
          // ticket_verify_failed …) so the spinner stops and the user gets a
          // sensible "Sign in manually" path instead of an infinite retry loop.
          console.error('[deep-link] ticket auth failed:', result?.code || 'unlabelled', result?.error);
          try {
            logAuthEvent('login_failed', {
              reason: isWaitlist ? 'waitlist_ticket_auth_failed' : 'deeplink_ticket_auth_failed',
              code: String(result?.code || 'unlabelled').slice(0, 64),
              error: String(result?.error || '').slice(0, 200),
            });
          } catch {}
          // 2026-10-07 — a play refusal is a definite answer, not a timeout:
          // show the server's text verbatim (and, for login_required /
          // guest_disabled, the normal sign-in action) instead of
          // "Connection timed out".
          const refusalCode = playRefusalCode(result);
          if (refusalCode) {
            setDeepLinkRefusal({ code: refusalCode, message: playRefusalText(result) });
            setDeepLinkTimedOut(false);
            // 2026-10-10 (P4) — refused: the refusal screen stays up; its
            // Continue reloads into the normal boot (stored sign-in) on the
            // player's own tap, never automatically.
            deepLinkBootGateRef.current.ticketRefused();
            return;
          }
          // 2026-10-10 — an ANSWERED failure is not a timeout: show what the
          // server said (e.g. account_mismatch's "Sign out, then open the link
          // again") on the login screen instead of "Connection timed out" — a
          // Retry could only come back ticket_replayed. The deep link is
          // consumed (Q4); the login screen carries the notice until a sign-in
          // clears it.
          setDeepLinkTimedOut(false);
          try {
            // (Not over a tab that is already signed in — e.g. a bridge
            // hand-off that succeeded first: the notice would linger for its
            // next login screen.)
            if (!useGameStore.getState().isLoggedIn) {
              useGameStore.setState({ sessionExpiredNotice: deepLinkFailureText(result) });
            }
          } catch { /* notice is best-effort */ }
          setDeepLinkConsumed(true);
          // 2026-10-10 (P4) — any other answer is final (the server burned the
          // ticket on receipt): now, and only now, the browser's stored
          // sign-in runs, as it would have on a load without a deep link.
          deepLinkBootGateRef.current.ticketFailed();
        },
        onTimeout: (info) => {
          const phase = info?.phase === 'connect' ? 'connect' : 'result';
          console.warn(
            phase === 'connect'
              ? '[deep-link] socket not connected yet — ticket still queued, will send on connect'
              : '[deep-link] loginResult not received yet — still listening for the original request'
          );
          // One row per attempt: re-armed notices after a Retry are not new failures.
          if (!timeoutReported) {
            timeoutReported = true;
            try {
              logAuthEvent('login_failed', {
                reason: isWaitlist ? 'waitlist_ticket_timeout' : 'deeplink_ticket_timeout',
                phase,
                keptListening: true,
              });
            } catch {}
          }
          setDeepLinkTimedOut(true);
        },
      });
    };

    // Retry (timed-out screen). NEVER re-emit a ticket that is already on the
    // wire and may still be answered — the server burned it on receipt, so a
    // second emit can only come back `ticket_replayed`, and it would race the
    // original's success. runSocketLogin.retry() keeps waiting on the SAME
    // request ('waiting') unless that request can no longer succeed
    // ('restart': it settled, or its connection dropped after the emit so the
    // answer went to a dead socket). Only then is a fresh attempt started.
    const retryDeepLinkAuth = () => {
      if (cancelled) return;
      const live = getSocket();
      const sameSocket = !live || live === flowSocket;
      const outcome = (cancelFlow && typeof cancelFlow.retry === 'function' && sameSocket)
        ? cancelFlow.retry()
        : 'restart';
      if (outcome === 'waiting') return;
      startDeepLinkAuth();
    };

    deepLinkRetryRef.current = retryDeepLinkAuth;
    if (!didEmitDeepLinkRef.current) startDeepLinkAuth();

    return () => {
      cancelled = true;
      if (cancelFlow) cancelFlow();
      if (cancelWaitlistFollow) { try { cancelWaitlistFollow(); } catch { /* ignore */ } cancelWaitlistFollow = null; }
      deepLinkRetryRef.current = null;
    };
    // 2026-05-05 — was `[deepLinkContext, connStatus]`. The connStatus
    // dep caused this effect to re-run on every socket reconnect, and
    // the cleanup briefly removed the loginResult listener between runs.
    // If the server's loginResult arrived during that gap (very common
    // because authWithTicket completes within ms of `connect`, which is
    // exactly when connStatus flips to 'connected' and triggers the
    // re-run), the event was emitted to a listener that had already set
    // `cancelled = true`, then handed off to a new listener that had
    // never fired authWithTicket. Result: spinner stuck forever, no
    // timeout (because the cleanup also clears the timer between runs).
    // Mount-only deps keep the listener alive across reconnects;
    // runSocketLogin's own 'connect' registration handles the timing of
    // the initial emit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deepLinkContext]);

  const handleSpinComplete = () => {
    setShowSpinReveal(false);
  };

  // OAuth2 callback — intercept before any other screen
  if (isOAuthCallback) {
    return <AuthCallback onExit={handleAuthCallbackExit} />;
  }

  // OBS browser-source overlay (?overlay=<tableId>) — a clean, transparent,
  // login-free broadcast graphic of the live table. Intercept before auth.
  if (overlayConfig) {
    return (
      <Suspense fallback={null}>
        <StreamOverlayView tableId={overlayConfig.tableId} delaySec={overlayConfig.delaySec} theme={overlayConfig.theme} />
      </Suspense>
    );
  }

  // Shared replay link — show viewer without any auth requirement
  if (sharedReplay) {
    return (
      <Suspense fallback={<ChunkLoader />}>
        <HandReplayViewer
          history={sharedReplay}
          onClose={() => { window.history.replaceState(null, '', window.location.pathname); window.location.reload(); }}
        />
      </Suspense>
    );
  }

  if (loading) {
    return <LoadingScreen exiting={loadingExiting} />;
  }

  if (displayedScreen === 'login') {
    // 2026-07-06 audit P2 — cross-site SSO bridge handoff in progress. The
    // bridge consumer is exchanging #bridge_id_token + authenticating the
    // socket; show a spinner (not LoginScreen) until it resolves, mirroring the
    // deep-link ticket path so there is no login flash.
    if (bridgePending && !isLoggedIn) {
      return (
        <div style={{
          position: 'fixed', inset: 0,
          background: 'linear-gradient(135deg,#0a0a1a,#1a1a3e 60%,#0d0d2b)',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          color: '#e0e0e0', fontFamily: 'system-ui',
        }}>
          <div style={{ textAlign: 'center' }}>
            <div style={{
              width: 40, height: 40, margin: '0 auto 16px',
              border: '3px solid rgba(255,210,74,0.3)', borderTopColor: '#ffd24a',
              borderRadius: '50%', animation: 'dl-spin 0.8s linear infinite',
            }} />
            <h2 style={{ color: '#fcd34d', margin: 0, fontSize: 22 }}>Signing you in…</h2>
            <p style={{ opacity: 0.7, marginTop: 12, fontSize: 14 }}>
              Connecting your American Pub Poker session.
            </p>
          </div>
          <style>{`@keyframes dl-spin { to { transform: rotate(360deg); } }`}</style>
        </div>
      );
    }
    // Deep-link from marketing/player app: we have a signed ticket in the URL
    // and are actively authenticating via authWithTicket. Show a spinner
    // instead of the login screen — making users "sign in again" here is
    // exactly the bug we're avoiding.
    // 2026-10-10 (Q4) — only until the deep link is consumed (see
    // deepLinkConsumed): after that this tab is an ordinary one, and a
    // signed-out tab shows LoginScreen.
    // (Lock: deepLinkBootGate.deepLinkScreenState — its two literals are in
    // canonical-features.txt, so reverting this guard aborts the deploy.)
    if (deepLinkScreenState(!!deepLinkContext, deepLinkConsumed) === DEEP_LINK_SCREEN_PENDING) {
      // Only consulted when a refusal offers Sign In (see the button below).
      const deepLinkInApp = deepLinkRefusal ? detectInAppBrowser() : { inApp: false, app: null };
      return (
        <div style={{
          position: 'fixed', inset: 0,
          background: 'linear-gradient(135deg,#0a0a1a,#1a1a3e 60%,#0d0d2b)',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          color: '#e0e0e0', fontFamily: 'system-ui',
        }}>
          <div style={{
            padding: 32, background: 'rgba(22,33,62,0.95)', borderRadius: 16,
            textAlign: 'center', maxWidth: 360,
          }}>
            {deepLinkRefusal ? (
              // 2026-10-07 — play refusal (suspended / no account): the
              // server's text verbatim, blue + gold. Sign-in is offered only
              // when an account is what's missing.
              <div className="deeplink-refusal" role="alert">
                <h2 style={{ color: '#ffd24a', margin: 0, fontSize: 19, lineHeight: 1.4 }}>
                  {deepLinkRefusal.message}
                </h2>
                {deepLinkSignInError && (
                  <p style={{ color: '#cfe0ff', marginTop: 10, fontSize: 13, lineHeight: 1.4 }}>
                    {deepLinkSignInError}
                  </p>
                )}
                {/* 2026-10-07 — same in-app-browser guard as LoginScreen's
                    Sign In: OAuth can't keep a session inside FB/IG/TikTok
                    webviews, so say how to open the page in a real browser
                    and disable the button instead of a redirect that fails. */}
                {refusalNeedsSignIn(deepLinkRefusal.code) && deepLinkInApp.inApp && (
                  <p className="deeplink-inapp-notice" style={{ color: '#cfe0ff', marginTop: 10, fontSize: 13, lineHeight: 1.4 }}>
                    You're inside the {deepLinkInApp.app} app. Tap the <strong>•••</strong> menu and choose <strong>Open in Safari</strong> or <strong>Open in Chrome</strong> — sign-in won't keep your session in the in-app browser.
                  </p>
                )}
                <div style={{ display: 'flex', gap: 10, justifyContent: 'center', flexWrap: 'wrap', marginTop: 18 }}>
                  {refusalNeedsSignIn(deepLinkRefusal.code) && (
                    <button
                      onClick={() => {
                        if (deepLinkInApp.inApp) return;
                        setDeepLinkSignInError(null);
                        startAccountSignIn().catch((e) => {
                          setDeepLinkSignInError(String(e?.message || e || 'Sign-in failed'));
                        });
                      }}
                      disabled={deepLinkInApp.inApp}
                      title={deepLinkInApp.inApp ? 'Open this page in your full browser to sign in' : undefined}
                      style={{
                        padding: '10px 18px', borderRadius: 8, border: 'none',
                        cursor: deepLinkInApp.inApp ? 'default' : 'pointer',
                        opacity: deepLinkInApp.inApp ? 0.6 : 1,
                        background: 'linear-gradient(135deg,#ffd24a,#e6b422)', color: '#0a1628', fontWeight: 700,
                      }}
                    >
                      Sign In with American Pub Poker
                    </button>
                  )}
                  {/* 2026-10-09 (contract R3) — no account yet: create one.
                      Same in-app-browser guard as Sign In. */}
                  {refusalNeedsSignIn(deepLinkRefusal.code) && (
                    <CreateAccountLink inApp={deepLinkInApp.inApp} style={{ borderRadius: 8, padding: '10px 18px' }} />
                  )}
                  <button
                    onClick={() => {
                      // Drop the deep-link context and fall through to the
                      // normal boot (stored session → lobby, else login screen).
                      window.location.replace('/');
                    }}
                    style={{
                      padding: '10px 18px', borderRadius: 8, cursor: 'pointer',
                      background: 'transparent', color: '#cfe0ff',
                      border: '1px solid rgba(120,160,255,0.45)',
                    }}
                  >
                    Continue
                  </button>
                </div>
              </div>
            ) : deepLinkTimedOut ? (
              <>
                <div style={{ fontSize: 40, marginBottom: 8 }}>⏱️</div>
                <h2 style={{ color: '#fcd34d', margin: 0, fontSize: 20 }}>Connection timed out</h2>
                <p style={{ opacity: 0.75, marginTop: 10, fontSize: 14, lineHeight: 1.4 }}>
                  We didn't hear back from the server. Your ticket may have expired or your
                  network is unstable. Try again, or sign in normally below.
                </p>
                <div style={{ display: 'flex', gap: 10, justifyContent: 'center', marginTop: 18 }}>
                  <button
                    onClick={() => {
                      setDeepLinkTimedOut(false);
                      // 2026-08-17 — route Retry through the real flow instead
                      // of firing a bare `authWithTicket` emit (which had nobody
                      // listening once runSocketLogin tore its listener down).
                      // 2026-10-06 — and never re-send a ticket that is already
                      // on the wire: retryDeepLinkAuth keeps waiting on the
                      // ORIGINAL request (fresh 15s, late success accepted) and
                      // only starts a new attempt when that request can no
                      // longer be answered (settled, or its socket dropped).
                      const socket = getSocket();
                      if (socket && !socket.connected) forceReconnect();
                      if (deepLinkRetryRef.current) deepLinkRetryRef.current();
                    }}
                    style={{
                      padding: '10px 18px', borderRadius: 8, border: 'none', cursor: 'pointer',
                      background: 'linear-gradient(135deg,#B388FF,#7C3AED)', color: '#fff', fontWeight: 700,
                    }}
                  >
                    Retry
                  </button>
                  <button
                    onClick={() => {
                      // Drop the deep-link context and fall through to normal login
                      window.location.replace('/');
                    }}
                    style={{
                      padding: '10px 18px', borderRadius: 8, cursor: 'pointer',
                      background: 'transparent', color: '#aaa',
                      border: '1px solid rgba(255,255,255,0.2)',
                    }}
                  >
                    Sign in manually
                  </button>
                </div>
              </>
            ) : (
              <>
                <div style={{
                  width: 40, height: 40, margin: '0 auto 16px',
                  // Gold (was red, 2026-10-10 — no red in the UI).
                  border: '3px solid rgba(255,210,74,0.3)', borderTopColor: '#ffd24a',
                  borderRadius: '50%', animation: 'dl-spin 0.8s linear infinite',
                }} />
                <h2 style={{ color: '#fcd34d', margin: 0, fontSize: 22 }}>Signing you in…</h2>
                <p style={{ opacity: 0.7, marginTop: 12, fontSize: 14 }}>
                  Connecting your American Pub Poker session.
                </p>
              </>
            )}
            <style>{`@keyframes dl-spin { to { transform: rotate(360deg); } }`}</style>
          </div>
        </div>
      );
    }
    return <LoginScreen />;
  }

  if (displayedScreen === 'chooseUsername') {
    return <ChooseUsernameScreen />;
  }

  if (displayedScreen === 'customizer') {
    return (
      <Suspense fallback={<ChunkLoader />}>
        <AvatarCustomizer />
        {/* S2 round 2 — a seat restored in the background while here. */}
        <SeatRestoredBanner />
        {/* Round 6 — the customizer's "Return to tournament" refused by the
            C5 play gate (player_suspended / login_required) says so HERE. */}
        <PlayRefusalNotice />
        <ChatRefusalNotice />
        <AchievementPopup />
        <LevelUpPopup />
        <KeyboardShortcuts />
        <Tutorial />
      </Suspense>
    );
  }

  if (displayedScreen === 'career') {
    return (
      <Suspense fallback={<ChunkLoader />}>
        <CareerMode />
        <PlayRefusalNotice />
        <ChatRefusalNotice />
        <AchievementPopup />
        <LevelUpPopup />
        <KeyboardShortcuts />
        <Tutorial />
      </Suspense>
    );
  }

  if (displayedScreen === 'table') {
    return (
      // 2026-07-05 mobile audit fix: 100dvh (not 100vh) so the game screen — and
      // critically the bottom action bar — is laid out against the VISIBLE viewport
      // on mobile browsers, instead of the URL-bar-inflated 100vh that pushed the
      // fold/call/raise bar below the fold.
      <div className={`screen-transition ${transitionClass}`} style={{ position: 'relative', width: '100vw', height: '100dvh' }}>
        <MultiTableTabs />
        {/* R1 (TABLEUI-4 / APPUI-29) — the player-app push banner is LOBBY
            ONLY: here it sat fixed bottom-right at z 9000 over the action bar
            of new players. R1 (TABLEUI-12) — reconnect status for the table. */}
        <TableReconnectBanner />
        {/* R1 (AUTH-6) — a render error in the table view (a bad seat / frame)
            replaces only the table view with "Table display error — tap to
            reload table"; the root boundary (FriendlyErrorFallback) stays the
            backstop for everything else. */}
        <TableErrorBoundary>
          <Suspense fallback={<ChunkLoader />}><GameScene /></Suspense>
          <Suspense fallback={null}><GameHUD /></Suspense>
        </TableErrorBoundary>
        {/* 2026-10-07 — server play refusals (rebuy, career start, extra
            table, club challenge) shown verbatim; see services/playRefusal. */}
        <PlayRefusalNotice />
        {/* 2026-12-11 (step 5) — table chat / coach whisper refusals land here. */}
        <ChatRefusalNotice />
        <AchievementPopup />
        <LevelUpPopup />
        <MissionsPanel />

        {/* Player Notes popup */}
        {notesPlayer && (
          <PlayerNotes
            playerName={notesPlayer.name}
            publicId={notesPlayer.publicId}
            reportContext={notesPlayer.report}
            onClose={() => setNotesPlayer(null)}
          />
        )}

        {/* Spin & Go reveal overlay */}
        {showSpinReveal && (
          <SpinReveal multiplier={spinMultiplier} onComplete={handleSpinComplete} />
        )}

        <KeyboardShortcuts />
        <Tutorial />

        {/* Quick game result overlay */}
        {quickGameResult && (
          <div style={{
            position: 'fixed',
            inset: 0,
            zIndex: 900,
            background: 'rgba(0,0,0,0.75)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}>
            <div style={{
              background: 'linear-gradient(135deg, #081434, #0c1a44)',
              border: '2px solid #ffd24a',
              borderRadius: '20px',
              padding: '40px 50px',
              textAlign: 'center',
              color: '#ffffff',
              animation: 'spin-overlay-in 0.3s ease-out',
            }}>
              <div style={{ fontSize: '1.5rem', fontWeight: 700, color: '#ffd24a', marginBottom: '12px' }}>
                Game Over
              </div>
              <div style={{ fontSize: '1.1rem', marginBottom: '8px' }}>
                {quickGameResult.message}
              </div>
              {quickGameResult.ownLine && (
                <div className="game-over-own-result" style={{ fontSize: '1.05rem', fontWeight: 700, color: '#ffd24a', marginBottom: '8px' }}>
                  {quickGameResult.ownLine}
                </div>
              )}
              {quickGameResult.multiplier && (
                <div style={{ fontSize: '0.9rem', color: '#ffd24a' }}>
                  Multiplier: {quickGameResult.multiplier}x
                </div>
              )}
              <button
                onClick={() => setQuickGameResult(null)}
                style={{
                  marginTop: '20px',
                  padding: '8px 24px',
                  border: '1px solid #ffd24a',
                  borderRadius: '8px',
                  background: 'transparent',
                  color: '#ffd24a',
                  fontSize: '0.9rem',
                  cursor: 'pointer',
                }}
              >
                Continue
              </button>
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className={`screen-transition ${transitionClass}`}>
      {(connStatus === 'disconnected' || connStatus === 'error') && (
        // PWA audit #7: bumped size + added a bottom mirror so the
        // indicator is unmissable during live play. Top banner catches
        // desktop/landscape; bottom pill is thumb-reachable on mobile
        // portrait where the top of the screen is a dead zone.
        <>
          <div style={{
            position: 'fixed', top: 0, left: 0, right: 0, zIndex: 99999,
            pointerEvents: 'none',
            display: 'flex', justifyContent: 'center',
            paddingTop: 'max(env(safe-area-inset-top, 0px), 6px)',
          }}>
            <div style={{
              pointerEvents: 'auto',
              // R2 (APPUI P3) — blue + gold, never red / orange (owner preference).
              background: connStatus === 'error' ? 'rgba(12,28,72,0.97)' : 'rgba(29,78,216,0.97)',
              border: '1px solid rgba(255,210,74,0.6)', borderTop: 'none',
              color: '#fff', fontSize: '0.92rem', fontWeight: 700,
              padding: '10px 18px', letterSpacing: '0.03em',
              borderRadius: '0 0 12px 12px',
              maxWidth: 'min(92vw, 560px)',
              boxShadow: '0 4px 20px rgba(0,0,0,0.55), 0 0 0 1px rgba(255,255,255,0.1)',
              animation: 'connWarnPulse 1.5s ease-in-out infinite alternate',
            }}>
              {connStatus === 'error' ? '⚠ Connection error — retrying…' : '⚠ Reconnecting to server…'}
            </div>
          </div>
          <div style={{
            position: 'fixed', bottom: 'calc(env(safe-area-inset-bottom, 0px) + 110px)',
            left: '50%', transform: 'translateX(-50%)',
            zIndex: 99999, pointerEvents: 'none',
          }}>
            <div style={{
              background: connStatus === 'error' ? 'rgba(12,28,72,0.95)' : 'rgba(29,78,216,0.95)',
              border: '1px solid rgba(255,210,74,0.6)',
              color: '#fff', fontSize: '0.78rem', fontWeight: 700,
              padding: '6px 14px', borderRadius: '999px',
              boxShadow: '0 2px 10px rgba(0,0,0,0.5)',
              whiteSpace: 'nowrap',
            }}>
              ● Offline — reconnecting
            </div>
          </div>
          <style>{`@keyframes connWarnPulse { from { filter: brightness(0.92) } to { filter: brightness(1.15) } }`}</style>
        </>
      )}
      <Suspense fallback={<ChunkLoader />}>
        <Lobby activeTab={activeNavTab} onTabChange={handleNavTabChange} pwaAction={pwaAction} onPwaActionConsumed={consumePwaAction} waitlistContext={waitlistContext} onOpenProducer={openProducer} />
      </Suspense>
      {/* 2026-11-02 (lead spec C6) — the broadcast producer panel, over the
          lobby (staff only; the panel itself says "Staff only." otherwise). */}
      {producerOpen && (
        <Suspense fallback={<ChunkLoader />}>
          <ProducerPanel onClose={closeProducer} />
        </Suspense>
      )}
      {/* R2 (APPUI-24) — a Career Mode stage result lands HERE (the career
          table is gone by now). */}
      {quickGameResult?.type === 'career' && (
        <CareerResultNotice
          result={quickGameResult}
          onClose={() => setQuickGameResult(null)}
          onOpenCareer={() => { setQuickGameResult(null); useGameStore.getState().setScreen('career'); }}
        />
      )}
      {/* 2026-10-07 — server play refusals (suspended / no account) from any
          lobby path, shown verbatim with the sign-in action when needed. */}
      <PlayRefusalNotice />
      {/* 2026-12-11 (discipline step 5) — club chat refusals land here; the
          account-notice card and the Code of Conduct sheet are LOBBY ONLY
          (never over a live table), each shown only when the master's /me
          `standing` or a poker-server refusal asks for it. */}
      <ChatRefusalNotice />
      <AccountNoticeCard />
      <OnlineConductSheet />
      {/* 2026-10-10 (S2) — "Return to tournament" while the player is away
          from a LIVE tournament seat (kept in play, absent). */}
      <TournamentReturnBanner />
      {/* 2026-10-09 — one-time guest progress carry-over offer (after an
          account sign-in on a device that still holds a guest session).
          LOBBY ONLY: never drawn over a live table (the table / career
          screens don't render it; the multi-table overlay hides it). An
          offer that arrives while seated waits here for the lobby. */}
      <GuestCarryOverPrompt />
      <AchievementPopup />
      <LevelUpPopup />
      <BottomNav activeTab={activeNavTab} onTabChange={handleNavTabChange} />
      <KeyboardShortcuts />
      <Tutorial />
      <PWAInstallPrompt />
      {/* 2026-05-04 unified-push phase 3 — banner inviting online-poker players
          to set up tournament alerts in the league player app
          (americanpub.poker); .online has no push of its own by design.
          R1 (TABLEUI-4) — lobby only (never drawn over a table), above the
          bottom nav and the sticky Quick Play bar. */}
      <PlayerAppPushBanner />
    </div>
  );
}

function getOrdinal(n) {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return s[(v - 20) % 10] || s[v] || s[0];
}

// Root-level wrapping (2026-04-22 audit fixes). The ErrorBoundary sits
// OUTSIDE App so that any crash in any screen (lobby, login, table,
// avatar, replay viewer) renders the FriendlyErrorFallback rather than
// a white screen. Kept as a default export so main.jsx does not need
// to change.
export default function RootApp() {
  return (
    <ErrorBoundary name="root">
      <App />
    </ErrorBoundary>
  );
}
