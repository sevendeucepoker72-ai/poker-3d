import { useState, useEffect, useRef, useMemo, useCallback, lazy, Suspense } from 'react';
import { useGameStore } from '../../store/gameStore';
import { useTableStore } from '../../store/tableStore';
import { useProgressStore, serverWinRate, vipPassActive, equippedIdFor, dailyLoginClaimable } from '../../store/progressStore';
import ProgressBar from './ProgressBar';
import MissionsPanel, { missionIcon } from './MissionsPanel';
import { formatCountdown, nextDenverMidnightMs, denverDateKey } from '../../utils/denverTime';
import { PROFILE_BGS } from '../../utils/economyCatalog';
import { ownHandResult } from '../../utils/handLog';
// 2026-11-25 — a finished event's Results are asked once (pure rule, probed).
import { standingsNeedPolling, bracketLoading } from '../../utils/tournamentLists';
import { lifetimeAchievementRows, sortAchievementRows } from '../../utils/achievementCatalog';
import StatsPanel from './StatsPanel';
import BattlePass from './BattlePass';
import ShopTab from './ShopTab';
import RankBadge, { getRankInfo, getNextRankInfo, RANK_TIERS } from './RankBadge';
import CreateTableModal from './CreateTableModal';
import TournamentLobby from './TournamentLobby';
import QualifierLobby from './QualifierLobby';
import Leaderboard, { BadgeIcons } from './Leaderboard';
import FriendSystem from './FriendSystem';
import UnlocksPanel from './UnlocksPanel';
import VIPPanel from './VIPPanel';
import LoginRewards from './LoginRewards';
import ThemeToggle from './ThemeToggle';
import NotificationCenter from './NotificationCenter';
import SettingsPanel from './SettingsPanel';
// Modal-only panels — deferred via lazy() + Suspense so the initial Lobby
// chunk drops ~200 KB worth of code the user rarely opens. Each is
// rendered behind a `show*` boolean that's false on mount.
const EquityCalculator    = lazy(() => import('./EquityCalculator'));
const HandRangeChart      = lazy(() => import('../game/HandRangeChart'));
const LeakFinder          = lazy(() => import('./LeakFinder'));
const BankrollGraph       = lazy(() => import('./BankrollGraph'));
const HandQuiz            = lazy(() => import('./HandQuiz'));
const AdvancedAnalytics   = lazy(() => import('./AdvancedAnalytics'));
const StakingMarketplace  = lazy(() => import('./StakingMarketplace'));
const TournamentBracket   = lazy(() => import('./TournamentBracket'));
const TournamentDirector  = lazy(() => import('./TournamentDirector'));
const HandHistoryImporter = lazy(() => import('./HandHistoryImporter'));
const SocialBracket       = lazy(() => import('./SocialBracket'));
const BankrollAI          = lazy(() => import('./BankrollAI'));
const NFTBadges           = lazy(() => import('./NFTBadges'));
const AdminDashboard      = lazy(() => import('./AdminDashboard'));
const ExportData          = lazy(() => import('./ExportData'));
const HandReplayViewer    = lazy(() => import('../replay/HandReplayViewer'));
// Kept eager — rendered in the default lobby view, not gated behind a modal.
import ClubsPanel from './ClubsPanel';
import SpinWheel, { spinSeenToday, markSpinSeenToday } from './SpinWheel';
import ScratchCards from './ScratchCards';
import MultiTableView from './MultiTableView';
import PlayerProfile from './PlayerProfile';
import SeatPicker from './SeatPicker';
import { getSocket } from '../../services/socketService';
import { reportPlayRefusal, runPlayFlow, GAME_SERVER_UNREACHABLE_TEXT } from '../../services/playRefusal';
import { openLiveTableOverlay } from '../../store/liveTableOverlayStore';
// R2 (C1, 2026-10-11) — the server's cash-table list: real seats / phase /
// pot, family filters, contiguous stakes, joinable-only Best Match.
import {
  VARIANT_FILTERS, STAKES_FILTERS, SEATS_FILTERS, variantFamily,
  matchesVariantFilter, matchesStakesFilter, matchesSeatsFilter,
  normalizeTableList, pickBestMatch, pickFeaturedTable, seatDots, phaseLabel,
  isTableFull, canAffordTable, TABLE_NOT_JOINABLE_TEXT,
} from '../../utils/tableList';
import { useTournamentRegistrationStore } from '../../store/tournamentRegistrationStore';
// 2026-10-10 (round 3) — the join-error toast stacks below the fixed
// "Return to tournament" banner (the banner reports its bottom edge in the
// tournament-seat store field `bannerBottom`; TournamentSeatNotice.jsx).
import { useTournamentSeatStore } from '../../store/tournamentSeatStore';
import { PlayerAvatar } from '../../hooks/useAvatar';
import { useBackButtonClose } from '../../hooks/useBackButtonClose';
import { ownMasterAvatarRef } from '../../utils/avatarService';
// 2026-11-26 (ON-4) — incoming friend requests + the "Manage Friends" badge.
import {
  acceptedFriends, incomingFriendRequests, friendRequestsHeading, friendRequestsBadgeText, friendRowName,
} from '../../utils/friendRequests';
import { useFriendRequestStore, friendRequestCountFor } from '../../store/friendRequestStore';
import { profileTargetOf, profileTargetFromParam } from '../../utils/profileTarget';
// R3 (contract I1) — which seated table a friend can be invited to; refusals in words.
import { inviteTableIdOf, isSeatedAt, inviteErrorText, INVITE_KIND_HINT } from '../../utils/tableInvite';
import { quickGameCostText } from '../../utils/tableFlows';
import './Lobby.css';

// Variant badge colour by game FAMILY (every server variant id has one; no red).
const VARIANT_FAMILY_COLORS = {
  holdem: '#2E9E6B',
  omaha: '#C98A12',
  'short-deck': '#2563EB',
  draw: '#7C3AED',
  stud: '#0E8F8A',
  other: '#475569',
};

// R2 (APPUI-49) — achievements are the server's (utils/achievementCatalog);
// the lobby's own list used ids the server never awards.

const VIP_TIERS = [
  { name: 'Bronze', minXP: 0, color: '#CD7F32', xpRate: '1x' },
  { name: 'Silver', minXP: 1000, color: '#C0C0C0', xpRate: '1.5x' },
  { name: 'Gold', minXP: 5000, color: '#FFD700', xpRate: '2x' },
  { name: 'Platinum', minXP: 20000, color: '#B388FF', xpRate: '3x' },
];

function getVIPTier(xp) {
  for (let i = VIP_TIERS.length - 1; i >= 0; i--) {
    if (xp >= VIP_TIERS[i].minXP) return VIP_TIERS[i];
  }
  return VIP_TIERS[0];
}

// ─── Animated counter hook ───
function useAnimatedCounter(target, duration = 700) {
  const [display, setDisplay] = useState(target);
  const prevRef = useRef(target);
  useEffect(() => {
    const start = prevRef.current;
    const diff = target - start;
    if (Math.abs(diff) < 2) { setDisplay(target); prevRef.current = target; return; }
    const startTime = performance.now();
    let frame;
    const step = (now) => {
      const t = Math.min((now - startTime) / duration, 1);
      const eased = 1 - Math.pow(1 - t, 3);
      setDisplay(Math.round(start + diff * eased));
      if (t < 1) { frame = requestAnimationFrame(step); }
      else { prevRef.current = target; }
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [target, duration]);
  return display;
}

// ─── Featured Table Banner ───
// R2 (C1, APPUI-39) — only from REAL live data: a server that lists phase / pot
// / seats (pickFeaturedTable); no table qualifies → no banner (it used to show
// "Pre-Flop" and a 0 pot for any table the old list could not describe).
function FeaturedTableBanner({ tables, onSpectate }) {
  const featured = useMemo(() => pickFeaturedTable(tables), [tables]);
  if (!featured) return null;

  const names = (featured.seats || []).filter((s) => s.occupied).map((s) => s.name || '?');
  const phase = phaseLabel(featured.phase);
  const cards = featured.communityCards || [];

  return (
    <div className="featured-table-banner">
      <div className="ftb-top">
        <span className="ftb-label">🔥 FEATURED TABLE</span>
        {phase && <span className="ftb-phase">{phase}</span>}
      </div>
      <div className="ftb-name">{featured.tableName}</div>
      <div className="ftb-meta">
        {featured.pot !== null && <span className="ftb-meta-item">💰 {featured.pot.toLocaleString()} pot</span>}
        <span className="ftb-meta-item">👥 {featured.seatsTaken}/{featured.maxSeats}</span>
        <span className="ftb-meta-item">🃏 {featured.smallBlind}/{featured.bigBlind} blinds</span>
      </div>
      <div className="ftb-bottom">
        {cards.length > 0 && (
          <div className="ftb-cards">
            {cards.map((c, i) => <span key={i} className="ftb-card">{c}</span>)}
          </div>
        )}
        <div className="ftb-avatars">
          {names.slice(0, 6).map((n, i) => (
            <div key={i} className="ftb-avatar" title={n}>{n.charAt(0).toUpperCase()}</div>
          ))}
          {names.length > 6 && <div className="ftb-avatar ftb-avatar--more">+{names.length - 6}</div>}
        </div>
        <button className="ftb-spectate-btn" onClick={() => onSpectate(featured.tableId)}>👁 Spectate</button>
      </div>
    </div>
  );
}

// R2 (C7) — the equipped profile background as the profile banner's style.
function profileBannerStyle(progress) {
  const id = equippedIdFor(progress, 'profile_bg');
  const bg = id && id !== 'default' ? PROFILE_BGS.find((b) => b.id === id)?.bg : null;
  return bg ? { background: bg } : undefined;
}

// ─── Mission Strip ───
// 2026-10-11 (R2, C6 / APPUI-3) — the server's missions (playerProgress
// .missions); tapping any of them opens the Missions panel, where they are
// claimed. No placeholder missions: before the server answers it says so.
function missionRewardShort(r) {
  if (!r) return '';
  if (r.chips > 0) return `+${r.chips >= 1000 ? `${(r.chips / 1000).toFixed(r.chips % 1000 ? 1 : 0)}k` : r.chips}`;
  if (r.stars > 0) return `+${r.stars}⭐`;
  if (r.xp > 0) return `+${r.xp} XP`;
  return '';
}

function MissionStrip({ missions, onOpenMissions }) {
  const timeStr = formatCountdown(nextDenverMidnightMs());
  const list = Array.isArray(missions) ? missions.slice(0, 3) : null;
  const ready = (list || []).filter((m) => m.completed && !m.claimed).length;

  return (
    <div className="mission-strip">
      <button type="button" className="mission-strip-header mission-strip-open" onClick={onOpenMissions}>
        <span className="mission-strip-title">📋 Daily Missions{ready > 0 ? ` · ${ready} to claim` : ''}</span>
        <span className="mission-strip-refresh">New in {timeStr}</span>
      </button>
      <div className="mission-strip-scroll">
        {list === null && (
          <div className="mission-chip mission-chip--loading" onClick={onOpenMissions}>
            <span className="mission-chip-icon">🎯</span>
            <div className="mission-chip-body"><div className="mission-chip-name">Loading today's missions…</div></div>
          </div>
        )}
        {(list || []).map((m) => {
          const pct = Math.min(100, (m.progress / Math.max(1, m.target)) * 100);
          const claimable = m.completed && !m.claimed;
          return (
            <div
              key={m.id}
              role="button"
              tabIndex={0}
              className={`mission-chip ${m.completed ? 'mission-chip--done' : ''} ${claimable ? 'mission-chip--claimable' : ''} ${m.claimed ? 'mission-chip--claimed' : ''}`}
              onClick={onOpenMissions}
              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpenMissions(); } }}
            >
              <span className="mission-chip-icon">{missionIcon(m)}</span>
              <div className="mission-chip-body">
                <div className="mission-chip-name">{m.description}</div>
                <div className="mission-chip-bar-track">
                  <div className="mission-chip-bar-fill" style={{ width: `${pct}%` }} />
                </div>
                <div className="mission-chip-prog">{m.claimed ? 'Claimed' : claimable ? 'Tap to claim' : `${m.progress}/${m.target}`}</div>
              </div>
              <div className="mission-chip-xp">{missionRewardShort(m.reward)}</div>
              {m.completed && <div className="mission-chip-check">✓</div>}
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ─── Sparkline SVG ───
function Sparkline({ data, width = 120, height = 36, color = '#ffd24a' }) {
  if (!data || data.length < 2) return null;
  const min = Math.min(...data), max = Math.max(...data);
  const range = max - min || 1;
  const pts = data.map((v, i) => {
    const x = (i / (data.length - 1)) * width;
    const y = height - ((v - min) / range) * (height - 4) - 2;
    return `${x},${y}`;
  }).join(' ');
  const last = data[data.length - 1];
  const isUp = last >= data[0];
  const lineColor = isUp ? '#4ADE80' : '#60A5FA';
  const fillId = `sf${Math.random().toString(36).slice(2,6)}`;
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} style={{ overflow: 'visible' }}>
      <defs>
        <linearGradient id={fillId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={lineColor} stopOpacity="0.25" />
          <stop offset="100%" stopColor={lineColor} stopOpacity="0" />
        </linearGradient>
      </defs>
      <polyline points={pts} fill="none" stroke={lineColor} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx={parseFloat(pts.split(' ').pop().split(',')[0])} cy={parseFloat(pts.split(' ').pop().split(',')[1])} r="2.5" fill={lineColor} />
    </svg>
  );
}

// ─── Progress Ring (SVG arc around avatar) ───
function ProgressRing({ pct, size = 56, stroke = 3, color = '#ffd24a', children }) {
  const r = (size - stroke) / 2;
  const circ = 2 * Math.PI * r;
  const dash = (pct / 100) * circ;
  return (
    <div style={{ position: 'relative', width: size, height: size, flexShrink: 0 }}>
      <svg width={size} height={size} style={{ position: 'absolute', top: 0, left: 0, transform: 'rotate(-90deg)' }}>
        <circle cx={size/2} cy={size/2} r={r} fill="none" stroke="rgba(255,255,255,0.06)" strokeWidth={stroke} />
        <circle cx={size/2} cy={size/2} r={r} fill="none" stroke={color} strokeWidth={stroke}
          strokeDasharray={`${dash} ${circ}`} strokeLinecap="round"
          style={{ transition: 'stroke-dasharray 0.6s ease' }} />
      </svg>
      <div style={{ position: 'absolute', inset: stroke + 2, borderRadius: '50%', overflow: 'hidden', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        {children}
      </div>
    </div>
  );
}

// ─── Swipeable Card Deck ───
function SwipeCards({ cards }) {
  const [idx, setIdx] = useState(0);
  const startX = useRef(null);
  const onStart = (clientX) => { startX.current = clientX; };
  const onEnd = (clientX) => {
    if (startX.current === null) return;
    const dx = clientX - startX.current;
    if (Math.abs(dx) > 40) setIdx(i => dx < 0 ? Math.min(i + 1, cards.length - 1) : Math.max(i - 1, 0));
    startX.current = null;
  };
  return (
    <div className="swipe-cards-wrap"
      onMouseDown={e => onStart(e.clientX)}
      onMouseUp={e => onEnd(e.clientX)}
      onTouchStart={e => onStart(e.touches[0].clientX)}
      onTouchEnd={e => onEnd(e.changedTouches[0].clientX)}
    >
      <div className="swipe-cards-track" style={{ transform: `translateX(${-idx * 100}%)` }}>
        {cards.map((card, i) => (
          <div key={i} className="swipe-card-slide">{card}</div>
        ))}
      </div>
      {cards.length > 1 && (
        <div className="swipe-dots">
          {cards.map((_, i) => (
            <button key={i} className={`swipe-dot ${i === idx ? 'active' : ''}`} onClick={() => setIdx(i)} />
          ))}
        </div>
      )}
    </div>
  );
}

// ─── Smart Table Recommendation ───
// 2026-11-26 (ON-5) — no Join button depends on a typed name any more (a
// cleared lobby name box used to disable every one of them with no hint; the
// game server seats a signed-in player under his account name anyway).
function RecommendCard({ tables, playerChips, connected, onJoin }) {
  // R2 (C1) — joinable tables only: never a full one, never one the wallet
  // cannot cover (pickBestMatch).
  const rec = useMemo(() => pickBestMatch(tables, playerChips), [tables, playerChips]);

  if (!rec) return null;
  const open = rec.maxSeats - rec.seatsTaken;
  return (
    <div className="recommend-card">
      <div className="recommend-card-label">💡 Recommended for you</div>
      <div className="recommend-card-body">
        <div className="recommend-card-info">
          <div className="recommend-card-name">{rec.tableName}</div>
          <div className="recommend-card-sub">{rec.smallBlind}/{rec.bigBlind} blinds · {open} seat{open !== 1 ? 's' : ''} open · {(rec.minBuyIn || 0).toLocaleString()} min</div>
        </div>
        <button className="recommend-card-btn" onClick={() => onJoin(rec)} disabled={!connected}>
          Join →
        </button>
      </div>
    </div>
  );
}

// ─── Section Header Component ───
function SectionHeader({ children }) {
  return (
    <div className="lobby-section-header">
      <h2 className="lobby-section-title">{children}</h2>
      <div className="lobby-section-divider" />
    </div>
  );
}

// ─── Inline Friends List (simplified, non-overlay) ───
function InlineFriendsList({ onOpenProfile }) {
  // 2026-06-18 Phase 3b — real friends from poker-server (was sessionStorage mock).
  const [friends, setFriends] = useState([]);
  // 2026-11-26 (ON-4, contract online C4) — requests TO him ('pending_in'
  // rows), shown with Accept / Decline. They used to be dropped here, so a
  // request was never seen (0 friendships ever completed).
  const [requests, setRequests] = useState([]);
  const [answering, setAnswering] = useState({}); // userId -> 'accept' | 'decline'
  const answerTimersRef = useRef(new Map());
  const [inviteSent, setInviteSent] = useState(null);
  // R3 (contract I1) — the server's refusal of an invite sent from here.
  const [inviteNotice, setInviteNotice] = useState(null);
  const pendingInviteRef = useRef(null); // { userId } of an invite sent here in the last 10s
  // R2 (APPUI-47) — an invite names the table he is SEATED at (never a
  // spectated or stale one); with no seat there is nothing to invite to, so
  // Invite is not offered (it used to send an invite with no table).
  // R3 (K3-2 / CLUBS-5, contract I1) — and only a cash table, his home game or
  // a club table: an invite to a tournament / quick game could never be joined.
  const inviteTableId = useTableStore((s) => inviteTableIdOf(s.gameState, s.isSpectating));
  const seatedSomewhere = useTableStore((s) => isSeatedAt(s.gameState, s.isSpectating));

  useEffect(() => {
    const s = getSocket();
    if (!s) return undefined;
    const onList = (d) => {
      const list = Array.isArray(d?.friends) ? d.friends : [];
      setFriends(acceptedFriends(list));
      setRequests(incomingFriendRequests(list));
      // a fresh list is the answer to every Accept / Decline in flight
      for (const id of answerTimersRef.current.values()) clearTimeout(id);
      answerTimersRef.current.clear();
      setAnswering({});
    };
    const onChanged = () => { if (s.connected) s.emit('getFriends'); };
    // R3 (contract I1) — an invite refused by the server (not seated there,
    // not a joinable table, not a friend, too many, friend offline) is said
    // here, for an invite this list sent in the last few seconds.
    const onFriendError = (d) => {
      const text = inviteErrorText(d);
      const p = pendingInviteRef.current;
      if (!text || !p) return;
      pendingInviteRef.current = null;
      setInviteSent(null);
      setInviteNotice(text);
    };
    s.on('friendsList', onList);
    s.on('friendsChanged', onChanged);
    s.on('friendError', onFriendError);
    if (s.connected) s.emit('getFriends');
    const t = setTimeout(() => { if (s.connected) s.emit('getFriends'); }, 600);
    const answerTimers = answerTimersRef.current;
    return () => {
      clearTimeout(t);
      for (const id of answerTimers.values()) clearTimeout(id);
      answerTimers.clear();
      s.off('friendsList', onList); s.off('friendsChanged', onChanged); s.off('friendError', onFriendError);
    };
  }, []);

  // ON-4 — Accept = acceptFriendRequest, Decline = removeFriend (the existing
  // server paths). The server answers with friendsChanged → a fresh list; with
  // no answer in 10 s the buttons come back and the list is asked for again.
  const answerRequest = (req, accept) => {
    const s = getSocket();
    if (!s?.connected) { setInviteNotice('Not connected — try again in a moment.'); return; }
    const id = req.userId;
    setAnswering((a) => ({ ...a, [id]: accept ? 'accept' : 'decline' }));
    s.emit(accept ? 'acceptFriendRequest' : 'removeFriend', { userId: id });
    const timers = answerTimersRef.current;
    if (timers.has(id)) clearTimeout(timers.get(id));
    timers.set(id, setTimeout(() => {
      timers.delete(id);
      setAnswering((a) => { const next = { ...a }; delete next[id]; return next; });
      const sock = getSocket();
      if (sock?.connected) sock.emit('getFriends');
    }, 10000));
  };
  useEffect(() => {
    if (!inviteNotice) return undefined;
    const t = setTimeout(() => setInviteNotice(null), 6000);
    return () => clearTimeout(t);
  }, [inviteNotice]);

  const statusColors = { online: '#27e0a0', 'in-game': '#ffd24a', offline: '#8298c4' };
  const statusLabels = { online: 'Online', 'in-game': 'In Game', offline: 'Offline' };
  const order = { online: 0, 'in-game': 1, offline: 2 };
  const sortedFriends = [...friends].sort((a, b) => (order[a.presence] ?? 3) - (order[b.presence] ?? 3));
  const onlineCount = friends.filter((f) => f.presence === 'online' || f.presence === 'in-game').length;
  const friendName = friendRowName;

  const handleInvite = (friend) => {
    if (!inviteTableId) return;
    const s = getSocket();
    if (s?.connected) s.emit('inviteFriendToTable', { userId: friend.userId, tableId: inviteTableId });
    const pending = { userId: friend.userId };
    pendingInviteRef.current = pending;
    setTimeout(() => { if (pendingInviteRef.current === pending) pendingInviteRef.current = null; }, 10000);
    setInviteNotice(null);
    setInviteSent(friend.userId);
    setTimeout(() => setInviteSent(null), 2000);
  };

  return (
    <div className="inline-friends-list">
      {requests.length > 0 && (
        <div className="inline-friend-requests" role="group" aria-label={friendRequestsHeading(requests.length)}>
          <div className="inline-friend-requests-title">{friendRequestsHeading(requests.length)}</div>
          {requests.map((req) => {
            const name = friendName(req);
            const target = onOpenProfile ? profileTargetOf(req, name) : null;
            const busy = answering[req.userId];
            return (
              <div key={`req-${req.userId}`} className="inline-friend-card inline-friend-request-card">
                <div className="inline-friend-avatar" style={{ borderColor: '#ffd24a' }}>
                  {name.charAt(0).toUpperCase()}
                </div>
                <div
                  className={`inline-friend-info ${target ? 'inline-friend-info--link' : ''}`}
                  onClick={target ? () => onOpenProfile(target) : undefined}
                >
                  <div className="inline-friend-name">{name}</div>
                  <div className="inline-friend-status inline-friend-request-note">Wants to be your friend</div>
                </div>
                <button
                  type="button"
                  className="inline-friend-accept-btn"
                  onClick={() => answerRequest(req, true)}
                  disabled={!!busy}
                >
                  {busy === 'accept' ? 'Accepting…' : 'Accept'}
                </button>
                <button
                  type="button"
                  className="inline-friend-decline-btn"
                  onClick={() => answerRequest(req, false)}
                  disabled={!!busy}
                >
                  {busy === 'decline' ? 'Declining…' : 'Decline'}
                </button>
              </div>
            );
          })}
        </div>
      )}
      <div className="inline-friends-header">
        <span className="inline-friends-online-count">{onlineCount} / {friends.length} online</span>
      </div>
      {sortedFriends.length === 0 && requests.length === 0 && (
        <div style={{ padding: 8, color: '#8298c4', fontSize: '0.8rem', textAlign: 'center' }}>
          No friends yet — add some in the Friends panel.
        </div>
      )}
      {sortedFriends.length > 0 && !inviteTableId && onlineCount > 0 && (
        <div className="inline-friends-hint">{seatedSomewhere ? INVITE_KIND_HINT : 'Sit at a table to invite online friends to it.'}</div>
      )}
      {inviteNotice && (
        <div className="inline-friends-hint inline-friends-invite-refused" role="alert">{inviteNotice}</div>
      )}
      {sortedFriends.map((friend) => {
        const name = friendName(friend);
        const target = onOpenProfile ? profileTargetOf(friend, name) : null;
        return (
        <div key={friend.userId} className="inline-friend-card">
          <div className="inline-friend-avatar" style={{ borderColor: statusColors[friend.presence] }}>
            {name.charAt(0).toUpperCase()}
            <span className="inline-friend-dot" style={{ background: statusColors[friend.presence] }} />
          </div>
          <div
            className={`inline-friend-info ${target ? 'inline-friend-info--link' : ''}`}
            onClick={target ? () => onOpenProfile(target) : undefined}
          >
            <div className="inline-friend-name">{name}</div>
            <div className="inline-friend-status" style={{ color: statusColors[friend.presence] }}>
              {statusLabels[friend.presence]}
            </div>
          </div>
          {friend.presence === 'online' && inviteTableId && (
            <button
              className="inline-friend-invite-btn"
              onClick={() => handleInvite(friend)}
              disabled={inviteSent === friend.userId}
              title="Invite to the table you are seated at"
            >
              {inviteSent === friend.userId ? 'Sent!' : 'Invite'}
            </button>
          )}
          {friend.presence === 'in-game' && (
            <span style={{ fontSize: '0.65rem', color: '#ffd24a' }}>Playing…</span>
          )}
        </div>
        );
      })}
    </div>
  );
}

// ─── Inline Leaderboard (simplified, non-overlay) ───
function InlineLeaderboard({ onOpenProfile }) {
  const [entries, setEntries] = useState(null);
  // 2026-06-18 Phase 3b — real leaderboard from poker-server (was MOCK_NAMES).
  // R2 (APPUI-50 / addendum) — only the ALL-TIME answer is shown here (the
  // full board's Weekly / Daily / Season answers arrive on the same event and
  // used to replace it under an all-time look), "you" is the server's isYou.
  useEffect(() => {
    const s = getSocket();
    if (!s) return undefined;
    const onData = (d) => { if (d && d.period === 'alltime') setEntries(Array.isArray(d.entries) ? d.entries : []); };
    s.on('leaderboardData', onData);
    if (s.connected) s.emit('getLeaderboard', { period: 'alltime' });
    const t = setTimeout(() => { if (s.connected) s.emit('getLeaderboard', { period: 'alltime' }); }, 600);
    return () => { clearTimeout(t); s.off('leaderboardData', onData); };
  }, []);

  const getRankIcon = (rank) => {
    if (rank === 1) return '\u{1F947}';
    if (rank === 2) return '\u{1F948}';
    if (rank === 3) return '\u{1F949}';
    return `#${rank}`;
  };

  const data = (entries || []).slice(0, 8).map((e, i) => {
    const name = String(e.displayName ?? e.username ?? 'Player');
    return {
      name,
      chips: Number(e.chips) || 0,
      rank: Number(e.rank) || i + 1,
      isYou: e.isYou === true,
      // R2 — the row's opaque public id (or his own row): opens that profile exactly.
      target: profileTargetOf(e, name),
      badges: e.badges,
      // 2026-11-26 (PIC-4) — the row account's master user id when the game
      // server sends one (absent on an older server = initials, no lookup).
      avatarRef: typeof e.avatarRef === 'string' ? e.avatarRef : null,
    };
  });

  return (
    <div className="inline-leaderboard">
      <div className="inline-lb-caption">All-time · ranked by chip balance</div>
      {entries === null && (
        <div className="inline-lb-row" style={{ opacity: 0.6, justifyContent: 'center' }}>Loading leaderboard…</div>
      )}
      {entries !== null && data.length === 0 && (
        <div className="inline-lb-row" style={{ opacity: 0.6, justifyContent: 'center' }}>No ranked players yet.</div>
      )}
      {data.map((entry) => {
        const canOpen = typeof onOpenProfile === 'function' && entry.target != null;
        return (
          <div
            key={`${entry.rank}-${entry.name}`}
            className={`inline-lb-row ${entry.isYou ? 'inline-lb-row-current' : ''} ${entry.rank <= 3 ? 'inline-lb-row-top' : ''} ${canOpen ? 'inline-lb-row-link' : ''}`}
            onClick={canOpen ? () => onOpenProfile(entry.target) : undefined}
          >
            <span className="inline-lb-rank">{getRankIcon(entry.rank)}</span>
            <PlayerAvatar avatarRef={entry.avatarRef} name={entry.name} size={24} style={{ flexShrink: 0 }} />
            <span className="inline-lb-name">{entry.name}{entry.isYou ? ' (you)' : ''}<BadgeIcons badges={entry.badges} /></span>
            <span className="inline-lb-chips">{entry.chips.toLocaleString()}</span>
          </div>
        );
      })}
    </div>
  );
}

// ─── Quick Games Grid (reusable) ───
// Gameplay audit F151 (2026-10-21) — each card states what Play takes from the
// wallet (the server's buy-ins; a Spin & Go entry is a fee, its prize a
// multiple of it). Nothing on the cards said it before.
function QuickGamesGrid({ connected, onHeadsUp, onSpinGo, onAllIn }) {
  return (
    <div className="quick-games-grid">
      <div className="quick-game-card quick-game-headsup">
        <div className="quick-game-icon">&#9889;</div>
        <div className="quick-game-info">
          <h3>Heads-Up Snap</h3>
          <p>1v1 | 5 min | Fast blinds</p>
          <p className="quick-game-cost">{quickGameCostText('headsUp')}</p>
        </div>
        <button
          className="btn-quick-game"
          onClick={onHeadsUp}
          disabled={!connected}
        >
          Play
        </button>
      </div>
      <div className="quick-game-card quick-game-spin">
        <div className="quick-game-icon">&#127920;</div>
        <div className="quick-game-info">
          <h3>Spin & Go</h3>
          <p>3 players | Random prize up to 25x</p>
          <p className="quick-game-cost">{quickGameCostText('spinGo')}</p>
        </div>
        <button
          className="btn-quick-game"
          onClick={onSpinGo}
          disabled={!connected}
        >
          Play
        </button>
      </div>
      <div className="quick-game-card quick-game-allin">
        <div className="quick-game-icon">&#128165;</div>
        <div className="quick-game-info">
          <h3>All-In or Fold</h3>
          <p>Shove or fold | Fast & fun</p>
          <p className="quick-game-cost">{quickGameCostText('allInOrFold')}</p>
        </div>
        <button
          className="btn-quick-game"
          onClick={onAllIn}
          disabled={!connected}
        >
          Play
        </button>
      </div>
    </div>
  );
}

/// ─── Table List with Filters ───
// R2 (C1, 2026-10-11 — APPUI-39 / APPUI-41 / TOURNEY-11): rows are the
// server's joinable public cash tables (normalized in utils/tableList): real
// seat dots, phase and pot when the server sends them; variant chips by game
// FAMILY (omaha-5/6, seven-stud, stud hi-lo, badugi, pineapple... all land in
// one), contiguous stakes / seat bands, and a Best Match that is always
// joinable (an open seat the wallet can cover).
const TABLE_PAGE_SIZE = 20;

function TableListSection({ tables, connected, variantFilter, setVariantFilter, searchText, setSearchText, stakesFilter, setStakesFilter, seatsFilter, setSeatsFilter, onJoinTable, onWatch, playerChips }) {
  const [hoveredTableId, setHoveredTableId] = useState(null);
  const [visibleCount, setVisibleCount] = useState(TABLE_PAGE_SIZE);
  const [sortBy, setSortBy] = useState('players'); // 'players' | 'pot' | 'blinds'
  const [sortDir, setSortDir] = useState('desc');

  const toggleSort = (key) => {
    if (sortBy === key) setSortDir(d => d === 'desc' ? 'asc' : 'desc');
    else { setSortBy(key); setSortDir('desc'); }
  };

  // Reset visible count when filters change
  useEffect(() => { setVisibleCount(TABLE_PAGE_SIZE); }, [variantFilter, stakesFilter, seatsFilter, searchText, sortBy, sortDir]);

  // Best match for the player's stack — joinable tables only.
  const recommendedTable = useMemo(() => pickBestMatch(tables, playerChips), [playerChips, tables]);
  // The 'Mixed & Other' chip only when a listed table needs it.
  const variantChips = useMemo(() => {
    const hasOther = tables.some((t) => variantFamily(t.variant) === 'other');
    return VARIANT_FILTERS.filter((f) => f.key !== 'other' || hasOther || variantFilter === 'other');
  }, [tables, variantFilter]);
  const hasPots = useMemo(() => tables.some((t) => t.pot !== null), [tables]);

  // Memoize filtering — only recomputes when tables or filter values change
  const filteredTables = useMemo(() => tables.filter((t) => {
    if (!matchesVariantFilter(t.variant, variantFilter)) return false;
    if (searchText.trim()) {
      const name = (t.tableName || '').toLowerCase();
      if (!name.includes(searchText.trim().toLowerCase())) return false;
    }
    if (!matchesStakesFilter(t.bigBlind, stakesFilter)) return false;
    if (!matchesSeatsFilter(t.maxSeats, seatsFilter)) return false;
    return true;
  }), [tables, variantFilter, searchText, stakesFilter, seatsFilter]);

  // Sort
  const sortedTables = useMemo(() => {
    const copy = [...filteredTables];
    copy.sort((a, b) => {
      let va, vb;
      if (sortBy === 'players') { va = a.seatsTaken || 0; vb = b.seatsTaken || 0; }
      else if (sortBy === 'pot') { va = a.pot || 0; vb = b.pot || 0; }
      else { va = a.bigBlind || 0; vb = b.bigBlind || 0; }
      return sortDir === 'desc' ? vb - va : va - vb;
    });
    return copy;
  }, [filteredTables, sortBy, sortDir]);

  // Only render the first N tables — "Show more" loads the next page
  const visibleTables = sortedTables.slice(0, visibleCount);
  const hasMore = visibleCount < filteredTables.length;
  const filtersOn = variantFilter !== 'all' || stakesFilter !== 'all' || seatsFilter !== 'all' || !!searchText.trim();
  const sortKeys = hasPots ? [['players', '👥'], ['pot', '💰'], ['blinds', '🃏']] : [['players', '👥'], ['blinds', '🃏']];

  return (
    <div className="table-list">
      <div className="table-filters">
        <div className="table-filters-row">
          <input
            type="text"
            className="table-search-input"
            placeholder="Search tables..."
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
          />
          <select className="table-filter-select" aria-label="Stakes" value={stakesFilter} onChange={(e) => setStakesFilter(e.target.value)}>
            {STAKES_FILTERS.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
          </select>
          <select className="table-filter-select" aria-label="Table size" value={seatsFilter} onChange={(e) => setSeatsFilter(e.target.value)}>
            {SEATS_FILTERS.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
          </select>
        </div>
        <div className="table-filters-tabs">
          {variantChips.map((f) => (
            <button
              key={f.key}
              onClick={() => setVariantFilter(f.key)}
              className={`table-filter-tab ${variantFilter === f.key ? 'active' : ''}`}
            >
              {f.label}
            </button>
          ))}
          <div className="table-sort-group">
            {sortKeys.map(([key, icon]) => (
              <button
                key={key}
                className={`table-sort-btn ${sortBy === key ? 'active' : ''}`}
                onClick={() => toggleSort(key)}
              >
                {icon} {key} {sortBy === key ? (sortDir === 'desc' ? '↓' : '↑') : ''}
              </button>
            ))}
          </div>
        </div>
      </div>

      {!connected && (
        <div className="table-card" style={{ justifyContent: 'center', color: '#8888AA' }}>
          Connecting to server...
        </div>
      )}
      {connected && filteredTables.length === 0 && (
        <div className="table-card table-list-empty" style={{ justifyContent: 'center', color: '#8888AA' }}>
          No tables available{filtersOn ? ' matching your filters' : ''}. Try Quick Play!
          {filtersOn && (
            <button
              type="button"
              className="table-filters-clear"
              onClick={() => { setVariantFilter('all'); setStakesFilter('all'); setSeatsFilter('all'); setSearchText(''); }}
            >
              Clear filters
            </button>
          )}
        </div>
      )}
      {visibleTables.map((table) => {
        const isRecommended = recommendedTable?.tableId === table.tableId;
        const isHovered = hoveredTableId === table.tableId;
        const full = isTableFull(table);
        const affordable = canAffordTable(table, playerChips);
        const family = variantFamily(table.variant);
        const dots = seatDots(table);
        const phase = phaseLabel(table.phase);
        return (
          <div
            key={table.tableId}
            className={`table-card ${isRecommended ? 'table-card--recommended' : ''} table-card--family-${family}`}
            onMouseEnter={() => setHoveredTableId(table.tableId)}
            onMouseLeave={() => setHoveredTableId(null)}
            style={{ position: 'relative' }}
          >
            {isRecommended && (
              <span className="table-recommended-badge">⭐ Best Match</span>
            )}
            <div className="table-info">
              <h3>
                <span className="table-card-name">{table.tableName}</span>
                {table.variantName && (
                  <span className="table-variant-badge" style={{ background: VARIANT_FAMILY_COLORS[family] || VARIANT_FAMILY_COLORS.other }}>
                    {table.variantName}
                  </span>
                )}
              </h3>
              <div className="table-details">
                <span>Blinds: {table.smallBlind}/{table.bigBlind}</span>
                <span>Min Buy: {(table.minBuyIn || 0).toLocaleString()}</span>
                <span>Players: {table.seatsTaken}/{table.maxSeats}</span>
                {table.spectatorCount > 0 && (
                  <span style={{ color: '#9db8ff' }}>Watching: {table.spectatorCount}</span>
                )}
              </div>
              {(phase || table.pot !== null) && (
                <div className="table-live-line">
                  {phase && <span>{phase}</span>}
                  {table.pot !== null && table.pot > 0 && <span>Pot {table.pot.toLocaleString()}</span>}
                </div>
              )}
              {/* Seat dots — real positions when the server lists them, else the count */}
              <div className="table-seat-preview" title={`${table.seatsTaken} of ${table.maxSeats} seats taken`}>
                {dots.map((s) => (
                  <div
                    key={s.index}
                    className={`table-seat-dot ${s.occupied ? 'table-seat-dot--occupied' : ''}`}
                    title={table.seatsKnown ? (s.occupied ? (s.name || `Seat ${s.index + 1} (taken)`) : `Seat ${s.index + 1} (open)`) : undefined}
                  />
                ))}
              </div>
              {/* Hover preview (desktop) — the seated players by seat */}
              {isHovered && table.seatsKnown && (
                <div className="table-hover-preview">
                  <div className="thp-seats-bar">
                    {(table.seats || []).map((s) => (
                      <div key={s.index} className={`thp-seat-slot ${s.occupied ? 'thp-seat-slot--taken' : ''}`} title={s.occupied ? (s.name || 'Taken') : 'Empty'}>
                        {s.occupied && s.name ? s.name.charAt(0).toUpperCase() : ''}
                      </div>
                    ))}
                  </div>
                </div>
              )}
              {!affordable && !full && (
                <div className="table-need-chips">Needs {(table.minBuyIn || 0).toLocaleString()} chips to sit</div>
              )}
            </div>
            <div className="table-card-actions">
              <button
                className="btn-primary"
                onClick={() => onJoinTable(table)}
                disabled={full || !affordable}
              >
                {full ? 'Full' : 'Join'}
              </button>
              <button className="table-watch-btn" onClick={() => onWatch(table.tableId)}>
                Watch
              </button>
            </div>
          </div>
        );
      })}
      {hasMore && (
        <button
          className="table-show-more-btn"
          onClick={() => setVisibleCount(c => c + TABLE_PAGE_SIZE)}
        >
          Show {Math.min(TABLE_PAGE_SIZE, filteredTables.length - visibleCount)} more tables
        </button>
      )}
    </div>
  );
}

// ═══════════════════════════════════════════
// MAIN LOBBY COMPONENT
// ═══════════════════════════════════════════
export default function Lobby({ activeTab = 'home', onTabChange, pwaAction = null, onPwaActionConsumed = null, waitlistContext = null, onOpenProducer = null }) {
  const setScreen = useGameStore((s) => s.setScreen);
  const playerName = useGameStore((s) => s.playerName);
  const chips = useGameStore((s) => s.chips);
  const avatar = useGameStore((s) => s.avatar);

  const logout = useGameStore((s) => s.logout);
  const isLoggedIn = useGameStore((s) => s.isLoggedIn);
  // 2026-10-09 (D1 / T2) — the explicit Sign Out waits (≤2s) for
  // poker-server's 'revokeSignInTokens' acknowledgement before the session is
  // torn down.
  const signingOut = useGameStore((s) => s.signingOut);

  const connected = useTableStore((s) => s.connected);
  const tables = useTableStore((s) => s.tables);
  // R2 (C1) — the server's raw list → the rows the lobby renders (joinable
  // cash tables only; real seats / phase / pot when the server sends them).
  const listTables = useMemo(() => normalizeTableList(tables), [tables]);
  const isAdminUser = useGameStore((s) => !!s.isAdmin);
  const requestTableList = useTableStore((s) => s.requestTableList);
  const joinTable = useTableStore((s) => s.joinTable);
  const quickPlay = useTableStore((s) => s.quickPlay);
  const quickHeadsUp = useTableStore((s) => s.quickHeadsUp);
  const quickSpinGo = useTableStore((s) => s.quickSpinGo);
  const quickAllInOrFold = useTableStore((s) => s.quickAllInOrFold);
  const spectateTable = useTableStore((s) => s.spectateTable);
  const gameState = useTableStore((s) => s.gameState);

  const progress = useProgressStore((s) => s.progress);
  // Authoritative chip balance comes from gameStore, which is set from
  // loginResult.userData.chips (the server's DB view). progressStore's
  // `chips` field has a 5000 default that stays until an explicit server
  // push updates it — so a user with a real 0 balance would see "5,000"
  // and try to join tables they can't afford. Prefer the gameStore value
  // whenever it's defined (0 IS a valid value), only falling back to the
  // progressStore if gameStore hasn't been populated yet.
  const chipCount = (typeof chips === 'number') ? chips : (progress?.chips ?? 0);

  // 2026-11-26 (ON-5) — the lobby shows the ACCOUNT name read-only with a
  // "Change name" button (the profile's real rename, setDisplayName). The two
  // editable "Your name" boxes only changed this tab's local name: others
  // kept seeing the old one (the game server seats a signed-in player under
  // his account name), and clearing a box disabled every Join with no hint.
  // Joins send the account name (the server ignores it for a signed-in socket).
  const accountName = (typeof playerName === 'string' && playerName.trim()) || '';
  const joinName = accountName || 'Player';

  // #1 (audit) — screen transition race guard.
  // Instead of immediately swapping to 'table' the instant we emit a join
  // message, we show a "Joining table…" overlay and wait for gameState to
  // arrive with our seat populated. If 8s pass with no gameState, we give up
  // and surface an error so the user isn't stranded on a blank spinner.
  const [joining, setJoining] = useState(null); // null | { since: number, label: string }
  const [joinError, setJoinError] = useState(null);
  const tournamentBannerUp = useTournamentSeatStore((s) => s.awaySeats.length > 0 || !!s.notice);
  const tournamentBannerBottom = useTournamentSeatStore((s) => s.bannerBottom);
  // "Broke refill" — when the wallet drops below the cheapest cash table's
  // 5,000 min buy-in, the player can claim unlimited +5,000 top-ups to keep
  // playing (server enforces the < 5,000 gate). Drives the banner button.
  const [refilling, setRefilling] = useState(false);
  const [refillToast, setRefillToast] = useState(null); // null | { ok: bool, text }
  const refillTimerRef = useRef(null);
  // 2026-07-06 audit P2 — capture the seat we were ALREADY on (if any) when a
  // join starts. The watchdog below must not transition to 'table' on that
  // stale prior-table payload — only on a genuinely NEW seating. Signature is
  // `${tableId}:${seatIndex}`; null when not currently seated. Works for both
  // targeted joins (join table B) and matchmaking (server picks the table).
  const seatSig = (gs) =>
    (gs?.yourSeat >= 0 && gs?.seats?.[gs.yourSeat]?.playerName)
      ? `${gs.tableId ?? '?'}:${gs.yourSeat}`
      : null;
  // 2026-10-07 — the play-refusal replay (services/playRefusal.js): when a
  // join is refused login_required on a tab that is still signed in (socket
  // reconnected and not re-authenticated yet), the socket is re-authenticated
  // silently and the WHOLE join — spinner and seat watcher included — is run
  // again once via the latest beginJoin. Skipped if the Lobby has unmounted.
  const beginJoinRef = useRef(null);
  const lobbyMountedRef = useRef(false);
  // R2 review (K2-1) — the daily spin, the missions and the login reward
  // reset at Denver midnight, but the server pushes progress only after an
  // action: a lobby left open across midnight kept yesterday's state (a locked
  // wheel, dead missions). Ask for fresh progress just after each Denver
  // midnight, and when the tab comes back on a different Denver day.
  useEffect(() => {
    let timer = null;
    let dayKey = denverDateKey();
    const refresh = () => {
      dayKey = denverDateKey();
      const sock = getSocket();
      try { if (sock?.connected) sock.emit('getProgress'); } catch { /* best-effort */ }
    };
    const arm = () => {
      const wait = Math.max(1000, nextDenverMidnightMs() - Date.now()) + 2000 + Math.floor(Math.random() * 8000);
      timer = setTimeout(() => { refresh(); arm(); }, Math.min(wait, 2147483647));
    };
    const onVisible = () => {
      if (document.visibilityState === 'visible' && denverDateKey() !== dayKey) refresh();
    };
    arm();
    document.addEventListener('visibilitychange', onVisible);
    return () => { clearTimeout(timer); document.removeEventListener('visibilitychange', onVisible); };
  }, []);

  useEffect(() => {
    lobbyMountedRef.current = true;
    return () => { lobbyMountedRef.current = false; };
  }, []);
  // `meta` (R2 C1): { tableId, wantSeat } of a seat-picker join, so a seat
  // taken a moment before ours is SAID (the server seats us elsewhere).
  const beginJoin = (label, action, meta = null) => {
    setJoinError(null);
    setJoining({
      since: Date.now(), label, fromSig: seatSig(gameState),
      tableId: meta && meta.tableId != null ? String(meta.tableId) : null,
      wantSeat: meta && Number.isInteger(meta.wantSeat) && meta.wantSeat >= 0 ? meta.wantSeat : null,
    });
    try {
      runPlayFlow(() => {
        if (lobbyMountedRef.current && beginJoinRef.current) beginJoinRef.current(label, action, meta);
      }, action);
    } catch (e) {
      setJoining(null);
      setJoinError(e?.message || 'Could not start join — try again.');
    }
  };
  useEffect(() => { beginJoinRef.current = beginJoin; });
  // Watch for gameState with our seat — that's the signal that the server
  // has accepted us and play can begin. `gameState.yourSeat >= 0` with a
  // playerName confirms we're actually seated, not just receiving spectator
  // state or a stale previous-table payload.
  useEffect(() => {
    if (!joining) return;
    // 2026-07-06 audit P2 — require a seated signature that DIFFERS from the one
    // captured at join start. Without this, beginning a join while a stale
    // prior-table gameState still shows us seated transitioned instantly to
    // that OLD table, orphaning the new join.
    const sig = seatSig(gameState);
    if (sig && sig !== joining.fromSig) {
      // The picked seat was taken just before ours reached the server: it
      // seated us at another open seat — say so (once, at the table).
      if (joining.wantSeat !== null && joining.tableId && String(gameState.tableId) === joining.tableId
        && Number(gameState.yourSeat) !== joining.wantSeat) {
        try {
          useProgressStore.getState().addNotification({
            type: 'mission',
            message: `Seat ${joining.wantSeat + 1} was taken just before you — you are in seat ${Number(gameState.yourSeat) + 1}.`,
          });
        } catch { /* best-effort */ }
      }
      setJoining(null);
      setJoinError(null);
      setScreen('table');
    }
  }, [joining, gameState, setScreen]);
  useEffect(() => {
    if (!joining) return;
    const id = setTimeout(() => {
      setJoining(null);
      setJoinError('Server didn\'t respond in time. Check your connection and try again.');
    }, 8000);
    return () => clearTimeout(id);
  }, [joining]);

  // Listen for server `error` events while the join spinner is up — if the
  // server rejects the join (insufficient chips, table full, variant
  // mismatch, banned, etc.) surface the REAL message immediately instead of
  // making the user wait 8s for the generic watchdog. joinError is also set
  // from `joinError` events (private-table invite path).
  useEffect(() => {
    if (!joining) return;
    const socket = getSocket();
    if (!socket) return;
    const onServerError = (err) => {
      if (!err) return;
      setJoining(null);
      // 2026-10-07 — a suspension / account-required refusal (codes
      // player_suspended, login_required, guest_disabled) is shown verbatim by
      // the shared PlayRefusalNotice, which also offers sign-in. Don't show it
      // a second time in the banner below.
      if (reportPlayRefusal(err)) { setJoinError(null); return; }
      // R2 (C1) — a table the lobby may not seat anyone at (a quick game,
      // tournament, private or club table an older list still showed): say so
      // and refresh the list. A variant change refreshes it too.
      if (err.code === 'table_not_joinable') {
        setJoinError(TABLE_NOT_JOINABLE_TEXT);
        try { requestTableList(); } catch { /* next poll */ }
        return;
      }
      if (err.code === 'variant_mismatch') { try { requestTableList(); } catch { /* next poll */ } }
      setJoinError(err.message || 'Server rejected the join.');
    };
    socket.on('error', onServerError);
    socket.on('joinError', onServerError);
    return () => {
      socket.off('error', onServerError);
      socket.off('joinError', onServerError);
    };
  }, [joining, requestTableList]);

  // Broke-refill claim. The refilled balance itself arrives via the normal
  // playerProgress → gameStore.chips sync (App.jsx), so we only drive the
  // button state + a small confirmation toast off the `refillResult` ack.
  const handleClaimRefill = () => {
    const socket = getSocket();
    if (!socket) { setRefillToast({ ok: false, text: 'Not connected — try again.' }); return; }
    setRefilling(true);
    setRefillToast(null);
    socket.emit('claimRefill');
    // Safety net: if the socket dropped and no ack returns, re-enable the button.
    if (refillTimerRef.current) clearTimeout(refillTimerRef.current);
    refillTimerRef.current = setTimeout(() => {
      refillTimerRef.current = null;
      setRefilling(false);
      setRefillToast({ ok: false, text: 'Timed out — try again.' });
    }, 8000);
  };
  useEffect(() => {
    const socket = getSocket();
    if (!socket) return;
    const onRefill = (res) => {
      if (refillTimerRef.current) { clearTimeout(refillTimerRef.current); refillTimerRef.current = null; }
      setRefilling(false);
      if (res?.success) {
        setRefillToast({ ok: true, text: `+${(res.added || 5000).toLocaleString()} chips added. Good luck!` });
        setTimeout(() => setRefillToast(null), 3500);
      } else if (res?.error === 'not_broke') {
        // Balance already recovered (a hand paid out / grant landed) — silently clear.
        setRefillToast(null);
        // 2026-10-24 — the server's real balance: the bank shown was stale (a
        // cash-out it never heard about), so the 'Low on chips' banner clears now.
        if (Number.isFinite(Number(res.chips))) useGameStore.getState().setChips(Number(res.chips));
      } else if (res?.error === 'chips_on_table') {
        if (Number.isFinite(Number(res.chips))) useGameStore.getState().setChips(Number(res.chips));
        // R2 (addendum / ECON-19) — the server's own sentence: he still has
        // chips at a table, so the refill is not for him right now.
        setRefillToast({ ok: false, text: typeof res.message === 'string' && res.message ? res.message : 'You still have chips at a table — the refill is only for an empty bankroll.' });
      } else {
        setRefillToast({ ok: false, text: 'Could not add chips — try again.' });
      }
    };
    socket.on('refillResult', onRefill);
    return () => socket.off('refillResult', onRefill);
  }, []);

  // Session tracker — R2 (APPUI-15): "This Session" counts his own LIVE
  // hands (progressStore.session: hands / wins / net from his row of each
  // hand), not the length of the table store's list (cleared when he leaves
  // a table, refilled from the server at sign-in) or wallet swings (buy-ins).
  const session = useProgressStore((s) => s.session);
  const handLog = useProgressStore((s) => s.handLog);
  const sessionHands = session?.hands || 0;
  const sessionNet = session?.net || 0;

  // (R2 — the lobby's own achievement toast is gone: it duplicated the
  // server-driven "Achievement Unlocked!" toast.)

  // Return player detection (last session > 24h ago)
  const [isReturningPlayer] = useState(() => {
    try {
      const last = sessionStorage.getItem('app_poker_last_session');
      if (!last) { sessionStorage.setItem('app_poker_last_session', Date.now().toString()); return false; }
      const diff = Date.now() - parseInt(last, 10);
      sessionStorage.setItem('app_poker_last_session', Date.now().toString());
      return diff > 24 * 60 * 60 * 1000;
    } catch { return false; }
  });
  const [returnBannerDismissed, setReturnBannerDismissed] = useState(false);

  // R2 (APPUI-36) — the daily reward is claimable when the SERVER's Denver
  // claim date (playerProgress.lastLoginClaimDate) is not today's Denver date.
  // (The banner used to read a sessionStorage key nothing wrote, so it showed
  // "Daily Bonus Ready!" for a reward already claimed.)
  const dailyClaimable = dailyLoginClaimable(progress);

  // #8 sticky quick play
  const quickPlayRef = useRef(null);
  const [showStickyPlay, setShowStickyPlay] = useState(false);
  useEffect(() => {
    const el = quickPlayRef.current;
    if (!el) return;
    const obs = new IntersectionObserver(([e]) => setShowStickyPlay(!e.isIntersecting), { threshold: 0 });
    obs.observe(el);
    return () => obs.disconnect();
  }, [activeTab]);

  // #3 — chip count animation
  const chipsPrevRef = useRef(null);
  const [chipsPulse, setChipsPulse] = useState(false);
  useEffect(() => {
    if (chipsPrevRef.current !== null && chipCount > chipsPrevRef.current) {
      setChipsPulse(true);
      setTimeout(() => setChipsPulse(false), 800);
    }
    chipsPrevRef.current = chipCount;
  }, [chipCount]);

  // #1 — activity ticker events
  // Honest generic filler shown ONLY when there's no real recent activity yet —
  // no fabricated player names/amounts (that was the old fake ticker).
  const ACTIVITY_FALLBACK = [
    '♠ Welcome to American Pub Poker',
    '🃏 Join a table to start playing',
    '🏆 Climb the leaderboard for championship seats',
    '🎁 Claim your daily bonus every 24 hours',
  ];
  // Real recent activity streamed from the server (big wins, tournament wins).
  const [liveActivity, setLiveActivity] = useState([]);
  useEffect(() => {
    const socket = getSocket();
    if (!socket) return;
    const onFeed = (feed) => { if (Array.isArray(feed)) setLiveActivity(feed); };
    socket.on('activityFeed', onFeed);
    return () => socket.off('activityFeed', onFeed);
  }, []);
  const activityEvents = liveActivity.length > 0 ? liveActivity : ACTIVITY_FALLBACK;
  const [activityIdx, setActivityIdx] = useState(0);
  const [activityFading, setActivityFading] = useState(false);
  useEffect(() => {
    const timer = setInterval(() => {
      setActivityFading(true);
      setTimeout(() => {
        setActivityIdx(i => (i + 1) % activityEvents.length);
        setActivityFading(false);
      }, 400);
    }, 4000);
    return () => clearInterval(timer);
  }, [activityEvents.length]);

  const [showStats, setShowStats] = useState(false);
  const [showLeaderboard, setShowLeaderboard] = useState(false);
  const [showFriends, setShowFriends] = useState(false);
  const [showUnlocks, setShowUnlocks] = useState(false);
  const [showVIP, setShowVIP] = useState(false);
  const [showBattlePass, setShowBattlePass] = useState(false);
  const [showCreateTable, setShowCreateTable] = useState(false);
  const [showLoginRewards, setShowLoginRewards] = useState(false);
  const [loginRewardsAutoOpened, setLoginRewardsAutoOpened] = useState(false);
  const [variantFilter, setVariantFilter] = useState('all');
  const [searchText, setSearchText] = useState('');
  const [stakesFilter, setStakesFilter] = useState('all');
  const [seatsFilter, setSeatsFilter] = useState('all');
  // The seat picker follows the LIVE list row (by id): a seat taken while it
  // is open turns occupied, a table that left the list says so.
  const [seatPickerTableId, setSeatPickerTableId] = useState(null);
  const [showSettings, setShowSettings] = useState(false);
  const [showEquityCalc, setShowEquityCalc] = useState(false);
  const [showRangeChart, setShowRangeChart] = useState(false);
  const [showHandQuiz, setShowHandQuiz] = useState(false);
  const [showClubs, setShowClubs] = useState(false);
  const [showLeakFinder, setShowLeakFinder] = useState(false);
  const [showBankrollGraph, setShowBankrollGraph] = useState(false);
  const [showSpinWheel, setShowSpinWheel] = useState(false);
  const [showScratchCards, setShowScratchCards] = useState(false);
  // R2 (APPUI-38) — the Shop's "Reveal" opens the scratch panel and scratches
  // one card right away, so the result is shown (it used to emit
  // claimScratchCard with nobody listening).
  const [scratchAutoStart, setScratchAutoStart] = useState(false);
  const [showAdminDashboard, setShowAdminDashboard] = useState(false);
  const [showExportData, setShowExportData] = useState(false);
  const [replayHand, setReplayHand] = useState(null);
  useBackButtonClose(!!replayHand, () => setReplayHand(null)); // Back closes the hand, not the app
  const [showAdvancedAnalytics, setShowAdvancedAnalytics] = useState(false);
  const [showStakingMarketplace, setShowStakingMarketplace] = useState(false);
  // R2 (APPUI-42) — the Live Bracket shows ONE tournament: the one whose card
  // opened it (`tournamentId`), or — from the general button — the player's
  // own running tournament, else the first running one. null request = closed.
  // The server answers `tournamentStandings` (null when it has no such
  // tournament): the bracket then says "No tournament running" (it used to
  // show an empty "Live" bracket).
  // 2026-11-25 (owner: "a list for it to show who busted in each position") —
  // a card's Results control opens the same bracket on its finish-order list
  // (`opts.results`), for a running OR a finished event (a qualifier's
  // `resultsTournamentId` too); a finished answer is not polled again.
  // 2026-11-26 (review round 2) — `bracketAnswered` is a REAL frame only; the
  // 8 s watchdog sets `bracketSlow` (results mode then says it is still
  // loading, never "no longer available": bracketLoading); a null answer for
  // one id stops the 3 s polling (a later real answer starts it again);
  // `last` = opened from "Last results" (the window names that earlier event).
  const [bracketRequest, setBracketRequest] = useState(null); // null | { tournamentId|null, results, last }
  const [bracketTournament, setBracketTournament] = useState(null);
  const [bracketAnswered, setBracketAnswered] = useState(false);
  const [bracketSlow, setBracketSlow] = useState(false);
  const showTournamentBracket = !!bracketRequest;
  // (args: the card's tournament id, its name — unused here — and { results, last }.)
  const openBracket = useCallback((tournamentId = null, _name, opts) => {
    let id = tournamentId != null ? String(tournamentId) : null;
    if (!id) {
      const st = useTournamentRegistrationStore.getState();
      const running = (st.tournaments || []).filter((t) => t.status === 'running');
      const mine = running.find((t) => st.registered[String(t.tournamentId)]);
      id = (mine || running[0])?.tournamentId != null ? String((mine || running[0]).tournamentId) : null;
    }
    setBracketTournament(null);
    setBracketAnswered(false);
    setBracketSlow(false);
    const results = !!(opts && opts.results);
    setBracketRequest({ tournamentId: id, results, last: results && !!opts.last });
  }, []);
  useEffect(() => {
    if (!bracketRequest) { setBracketTournament(null); setBracketAnswered(false); setBracketSlow(false); return undefined; }
    const socket = getSocket();
    if (!socket) { setBracketSlow(true); return undefined; }
    const wanted = bracketRequest.tournamentId;
    let iv = null;
    const fetchStandings = () => socket.emit('getTournamentStandings', wanted ? { tournamentId: wanted } : {});
    const onStandings = (data) => {
      // A frame for another tournament (an older server's default pick, or a
      // late answer of an earlier bracket) is not this bracket's.
      if (data && wanted && String(data.tournamentId) !== wanted) return;
      setBracketTournament(data || null);
      setBracketAnswered(true);
      // A finished event's standings no longer change, and a null answer for
      // one id is not kept: stop asking. A running answer asks again.
      const again = standingsNeedPolling(data, { forId: !!wanted });
      if (!again && iv) { clearInterval(iv); iv = null; }
      else if (again && !iv) iv = setInterval(fetchStandings, 3000);
    };
    socket.on('tournamentStandings', onStandings);
    fetchStandings();
    iv = setInterval(fetchStandings, 3000);
    const answerWatch = setTimeout(() => setBracketSlow(true), 8000);
    return () => { if (iv) clearInterval(iv); clearTimeout(answerWatch); socket.off('tournamentStandings', onStandings); };
  }, [bracketRequest]);
  const [showTournamentDirector, setShowTournamentDirector] = useState(false);
  // Success toast surfaced when the server acks a custom tournament create
  // (`customTournamentCreated { tournamentId, name }`). null | { text }.
  const [tdNotice, setTdNotice] = useState(null);
  // R2 (TOURNEY-15 / APPUI-18) — the TD wizard stays open until the server
  // ANSWERS: resolves on `customTournamentCreated`, rejects with the server's
  // refusal (admin-only handler: 'Access denied', 'Failed to create
  // tournament') or after 15s with no answer. It used to close at once and a
  // refusal reached only the console.
  const handleCreateCustomTournament = useCallback((config) => new Promise((resolve, reject) => {
    const socket = getSocket();
    if (!socket || !socket.connected) { reject(new Error(GAME_SERVER_UNREACHABLE_TEXT)); return; }
    let done = false;
    let timer = null;
    const finish = (fn, arg) => {
      if (done) return;
      done = true;
      socket.off('customTournamentCreated', onOk);
      socket.off('error', onErr);
      clearTimeout(timer);
      fn(arg);
    };
    function onOk(data) { finish(resolve, data); }
    function onErr(err) {
      if (reportPlayRefusal(err)) { finish(reject, new Error('')); return; }
      finish(reject, new Error((err && err.message) || 'Could not create the tournament.'));
    }
    timer = setTimeout(() => finish(reject, new Error(GAME_SERVER_UNREACHABLE_TEXT)), 15000);
    socket.on('customTournamentCreated', onOk);
    socket.on('error', onErr);
    socket.emit('createCustomTournament', { config });
  }), []);
  // Listen for the create ack + refresh the tournament list so the new event
  // shows up immediately.
  useEffect(() => {
    const socket = getSocket();
    if (!socket) return;
    const onCreated = (data) => {
      setTdNotice({ text: `✓ Tournament created: ${data?.name || 'Custom Tournament'}` });
      socket.emit('getTournaments');
      setTimeout(() => setTdNotice(null), 4000);
    };
    socket.on('customTournamentCreated', onCreated);
    return () => socket.off('customTournamentCreated', onCreated);
  }, []);
  const [showHandHistoryImporter, setShowHandHistoryImporter] = useState(false);
  const [showMultiTable, setShowMultiTable] = useState(false);
  // 2026-10-09 (R2) — the multi-table overlay puts live tables on screen: the
  // (lobby-only) guest carry-over prompt waits until it closes, never covers
  // play (store/liveTableOverlayStore.js).
  useEffect(() => (showMultiTable ? openLiveTableOverlay() : undefined), [showMultiTable]);
  const [showSocialBracket, setShowSocialBracket] = useState(
    () => { try { return !!new URLSearchParams(window.location.search).get('bracket'); } catch { return false; } }
  );
  const [showBankrollAI, setShowBankrollAI] = useState(false);
  // R2 (APPUI-14) — the profile on screen: { own: true } (his own, by
  // identity) or { publicId, userId, name } (another player, opened by id).
  const [profileTarget, setProfileTarget] = useState(null);
  const openProfile = useCallback((t) => { if (t) setProfileTarget(t); }, []);
  // A shared `?profile=<public id>` link (or an older `?profile=<user id>`) opens that profile once.
  useEffect(() => {
    try {
      const url = new URL(window.location.href);
      const id = url.searchParams.get('profile');
      if (!id) return;
      url.searchParams.delete('profile');
      window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
      const t = profileTargetFromParam(id);
      if (t) setProfileTarget(t);
    } catch { /* ignore */ }
  }, []);
  const [showNFTBadges, setShowNFTBadges] = useState(false);

  // Player search state
  const [playerSearchQuery, setPlayerSearchQuery] = useState('');
  const [playerSearchResults, setPlayerSearchResults] = useState([]);
  const [playerSearchLoading, setPlayerSearchLoading] = useState(false);
  const [playerSearchError, setPlayerSearchError] = useState(null);
  const playerSearchTimerRef = useRef(null);

  useEffect(() => {
    const socket = getSocket();
    if (!socket) return;
    const handleResults = (payload) => {
      const results = payload && Array.isArray(payload.results) ? payload.results : [];
      setPlayerSearchResults(results);
      setPlayerSearchError(payload && payload.error === 'login_required' ? 'Sign in to search for players.'
        : payload && payload.error === 'rate_limited' ? 'Too many searches — wait a moment.' : null);
      setPlayerSearchLoading(false);
    };
    socket.on('playerSearchResults', handleResults);
    return () => socket.off('playerSearchResults', handleResults);
  }, []);

  const handlePlayerSearch = useCallback((val) => {
    setPlayerSearchQuery(val);
    clearTimeout(playerSearchTimerRef.current);
    if (val.trim().length < 2) { setPlayerSearchResults([]); setPlayerSearchLoading(false); return; }
    setPlayerSearchLoading(true);
    playerSearchTimerRef.current = setTimeout(() => {
      // getSocket() is intentionally called INSIDE the setTimeout so if the
      // socket reconnects between the debounce start and its fire, we use
      // the current module-level socket — not a captured stale reference.
      // Do not hoist `const sock = getSocket()` outside the timer.
      const socket = getSocket();
      socket?.emit('searchPlayers', { query: val.trim() });
    }, 350);
  }, []);

  // Request table list on mount and when connected
  useEffect(() => {
    if (connected) {
      requestTableList();
      const interval = setInterval(requestTableList, 5000);
      return () => clearInterval(interval);
    }
  }, [connected, requestTableList]);

  // Auto-show login rewards if today's reward hasn't been claimed.
  // Respects a per-day "dismissed" flag in sessionStorage so closing the
  // modal without claiming doesn't keep reopening it every time the
  // lobby re-mounts (observed 2026-04-22: modal re-appeared aggressively
  // across navigations). The dismissed flag is sessionStorage-scoped so
  // it resets when the browser closes — by tomorrow the modal will
  // re-prompt (since the date rolls over too).
  // R2 (APPUI-36) — opens once the server has said the reward is claimable
  // (hydrated progress), at most once per lobby visit, and not again on a
  // Denver day he closed it.
  const loginRewardsAutoRef = useRef(false);
  useEffect(() => {
    if (loginRewardsAutoRef.current || !dailyClaimable) return;
    loginRewardsAutoRef.current = true;
    let dismissedToday = false;
    try { dismissedToday = sessionStorage.getItem('app_poker_login_rewards_dismissed') === denverDateKey(); } catch { /* ignore */ }
    if (dismissedToday) return;
    setShowLoginRewards(true);
    setLoginRewardsAutoOpened(true);
  }, [dailyClaimable]);

  // Auto-show the daily spin once per Denver day until he spins (per
  // account on this device — SpinWheel writes the same key), 6s after the
  // lobby shows and never on top of the daily rewards.
  const playerUserId = useGameStore((s) => s.userId);
  // 2026-11-26 (PIC-4) — his own avatar is looked up by HIS master user id
  // (this tab's own sign-in), never by the typed / shown name.
  const ownAvatarRef = useMemo(() => (isLoggedIn && playerUserId != null ? ownMasterAvatarRef() : null), [isLoggedIn, playerUserId]);
  // ON-4 — friend requests waiting for him (this account's count only).
  const friendRequestBadge = useFriendRequestStore((s) => friendRequestsBadgeText(friendRequestCountFor(s, playerUserId)));
  const progressHydrated = progress?.hydrated === true;
  const spinUsedToday = progress?.dailySpinClaimed === true; // C5 (the server's Denver day)
  useEffect(() => {
    if (!progressHydrated || showLoginRewards || spinUsedToday) return undefined;
    if (spinSeenToday(playerUserId)) return undefined;
    const t = setTimeout(() => {
      if (!spinSeenToday(playerUserId)) {
        markSpinSeenToday(playerUserId);
        setShowSpinWheel(true);
      }
    }, 6000);
    return () => clearTimeout(t);
  }, [progressHydrated, showLoginRewards, playerUserId, spinUsedToday]);

  // Listen for bottom nav actions (legacy support)
  useEffect(() => {
    const handler = (e) => {
      const tab = e.detail?.tab;
      if (tab && onTabChange) {
        onTabChange(tab);
      }
    };
    window.addEventListener('bottomNavAction', handler);
    return () => window.removeEventListener('bottomNavAction', handler);
  }, [onTabChange]);

  // The player's usual seat at a table (#14) — highlighted in the picker,
  // never taken without his tap.
  const prefSeatKey = (table) => `app_poker_prefSeat_${table.tableId}`;
  const readPrefSeat = (table) => {
    try {
      const v = sessionStorage.getItem(prefSeatKey(table));
      const n = v === null ? NaN : parseInt(v, 10);
      return Number.isInteger(n) && n >= 0 ? n : null;
    } catch { return null; }
  };

  // R2 (C1 / APPUI-39) — the picker shows the server's REAL occupancy; a
  // table listed without seat positions (an older server) is joined with
  // seatIndex -1 (the server picks an open seat) instead of a picker that
  // would show every seat as open.
  const joinListedTable = (tbl, seatIndex) => {
    beginJoin('Joining table…', () => {
      // expectedVariant: the server refuses (variant_mismatch) instead of
      // seating us at a table whose variant changed since the list was drawn.
      joinTable(tbl.tableId, joinName, seatIndex, tbl.minBuyIn || 1000, avatar, tbl.variant || 'texas-holdem');
    }, { tableId: tbl.tableId, wantSeat: seatIndex });
  };

  const handleJoinTable = (table) => {
    if (!table) return;
    if (!table.seatsKnown) { joinListedTable(table, -1); return; }
    setSeatPickerTableId(table.tableId);
  };

  const handleSeatSelected = (seatIndex) => {
    const tbl = seatPickerTableId ? listTables.find((t) => t.tableId === seatPickerTableId) : null;
    if (!tbl) return;
    if (seatIndex >= 0) {
      try { sessionStorage.setItem(prefSeatKey(tbl), String(seatIndex)); } catch { /* ignore */ }
    }
    setSeatPickerTableId(null);
    joinListedTable(tbl, seatIndex);
  };

  // Auto-trigger PWA shortcut action once connected + name is set
  // 2026-10-11 (APPUI-12) — once per launch: App's consumePwaAction() answers
  // true only the first time (it then clears the action and the ?action= URL
  // parameter), so a later Lobby mount (Back to Lobby) never auto-joins again.
  useEffect(() => {
    if (!pwaAction || !connected) return;
    if (typeof onPwaActionConsumed === 'function' && onPwaActionConsumed('used') === false) return;
    const name = joinName;
    if (pwaAction === 'quickplay') beginJoin('Finding a game…', () => quickPlay(name, avatar));
    else if (pwaAction === 'spingo') beginJoin('Finding a Spin & Go…', () => quickSpinGo(name, avatar));
  }, [pwaAction, connected]); // eslint-disable-line

  const handleQuickPlay = () => {
    beginJoin('Finding a game…', () => quickPlay(joinName, avatar));
  };

  const handleQuickHeadsUp = () => {
    beginJoin('Finding a heads-up match…', () => quickHeadsUp(joinName));
  };

  const handleQuickSpinGo = () => {
    beginJoin('Finding a Spin & Go…', () => quickSpinGo(joinName));
  };

  const handleQuickAllInOrFold = () => {
    beginJoin('Finding an All-In or Fold game…', () => quickAllInOrFold(joinName));
  };

  // ON-5 — "Change name" opens his own profile with the rename open (the real
  // rename: setDisplayName, its rules, its 10 s answer — ON-9).
  const openNameChange = () => setProfileTarget({ own: true, editName: true });

  const handleWatch = (tableId) => {
    // Spectator mode doesn't produce a `yourSeat` so we DO transition directly.
    spectateTable(tableId);
    setScreen('table');
  };

  // 2026-10-11 (APPUI-9) — the server's lifetime handsWon / totalHandsPlayed,
  // never the local hand count (that showed impossible 300%+ win rates).
  const winRate = serverWinRate(progress);
  const handsToday = progress?.handsToday ?? 0;
  const currentStreak = progress?.currentStreak ?? 0;
  const bestHand = progress?.bestHand || 'None yet';
  const biggestPot = progress?.biggestPot ?? 0;
  const currentLevel = progress?.level ?? 1;
  const currentXP = progress?.xp ?? 0;
  const xpToNextLevel = progress?.xpToNextLevel ?? 140;
  const xpPercent = xpToNextLevel > 0 ? Math.min((currentXP / xpToNextLevel) * 100, 100) : 0;
  const starCount = progress?.stars || 0;
  // R2 (APPUI-33) — the XP-rate tier is by cumulative season XP (totalXp),
  // the same number the server applies the perk on (not the per-level xp).
  const seasonXp = Number(progress?.totalXp) || 0;
  const vipTier = getVIPTier(seasonXp);

  // Animated chip counter
  const animatedChips = useAnimatedCounter(chipCount);

  // 7-day sparkline — real data from dailyChipHistory, padded with current chips
  const sparklineData = useMemo(() => {
    const history = progress?.dailyChipHistory || [];
    const points = history.slice(-7).map(h => h.chips);
    // Pad to 7 points if not enough history
    while (points.length < 7) points.unshift(points[0] ?? chipCount ?? 5000);
    return points;
  }, [progress?.dailyChipHistory, chipCount]);

  // Rank info for home tab widget
  const homeRankInfo = useMemo(() => {
    const elo = progress?.elo ?? 500;
    const rankName = progress?.rank ?? 'Silver I';
    const info = getRankInfo(rankName);
    const nextInfo = getNextRankInfo(rankName);
    const currentMin = info.min;
    const nextMin = nextInfo ? nextInfo.min : info.min + 200;
    const pct = nextInfo ? Math.min(100, ((elo - currentMin) / (nextMin - currentMin)) * 100) : 100;
    const eloToNext = nextInfo ? Math.max(0, nextMin - elo) : 0;
    return { elo, rankName, info, nextInfo, pct, eloToNext, rankedWins: progress?.rankedWins ?? 0, rankedLosses: progress?.rankedLosses ?? 0 };
  }, [progress]);

  // Live total players online across all tables
  const totalPlayersOnline = useMemo(() => listTables.reduce((sum, t) => sum + (t.seatsTaken || 0), 0), [listTables]);

  // #8 — resume: player is still seated
  const isSeated = gameState?.yourSeat >= 0 && gameState?.seats?.[gameState.yourSeat]?.playerName;

  // #9 — chip tier for avatar glow
  const chipTier = chipCount >= 1000000 ? 'legendary' : chipCount >= 100000 ? 'gold' : chipCount >= 10000 ? 'silver' : 'bronze';

  // R2 (APPUI-15) — his own result in each of his last hands (newest first).
  const recentOwn = useMemo(() => {
    const out = [];
    for (let i = handLog.length - 1; i >= 0 && out.length < 3; i--) {
      const r = ownHandResult(handLog[i], playerName);
      if (r) out.push({ rec: handLog[i], r });
    }
    return out;
  }, [handLog, playerName]);

  // Achievements
  const unlockedAchievements = progress?.achievements || [];
  const achievementsWithStatus = sortAchievementRows(lifetimeAchievementRows(null, unlockedAchievements)).map((a) => ({
    ...a,
    unlocked: unlockedAchievements.includes(a.id),
  }));

  // ─── Tab Content Renderers ───

  const renderHomeTab = () => {
    // Swipeable card 1: Player card with progress ring + sparkline
    const playerCard = (
      <div className="lobby-player-card lobby-player-card--unified">
        <div className="upc-top">
          {/* Avatar with XP progress ring (upgrade #2) */}
          <ProgressRing pct={xpPercent} size={58} stroke={3} color={homeRankInfo.info.color}>
            <div
              className={`lobby-player-avatar lobby-player-avatar--${chipTier} upc-avatar-inner`}
              style={avatar?.seatColor ? { background: avatar.seatColor } : avatar?.skinTone ? { background: avatar.skinTone } : {}}
            >
              {avatar?.photo
                ? <img src={avatar.photo} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover', borderRadius: '50%', display: 'block' }} />
                : (accountName || 'P').charAt(0).toUpperCase()
              }
            </div>
          </ProgressRing>
          <div className="upc-identity">
            <div className="lobby-account-name-row">
              <span className="lobby-account-name" title="Your name at the tables">{accountName || 'Player'}</span>
              <button type="button" className="lobby-change-name-btn" onClick={openNameChange}>Change name</button>
            </div>
            <div className="upc-level-row">
              <span className="lobby-player-level">Level {currentLevel}</span>
              <span className="upc-xp">{currentXP.toLocaleString()} / {xpToNextLevel.toLocaleString()} XP</span>
            </div>
          </div>
          <div className="upc-resources">
            <span className={`lobby-player-chips ${chipsPulse ? 'lobby-chips--pulse' : ''}`}>🪙 {chipCount.toLocaleString()}</span>
            {starCount > 0 && <span className="lobby-player-stars">⭐ {starCount.toLocaleString()}</span>}
          </div>
        </div>
        <div className="upc-stats">
          <div className="stat-chip"><span className="stat-icon">🎯</span><span className="stat-value">{winRate}%</span><span className="stat-label">Win</span></div>
          <div className="stat-chip"><span className="stat-icon">🤚</span><span className="stat-value">{handsToday}</span><span className="stat-label">Today</span></div>
          <div className="stat-chip"><span className="stat-icon">🔥</span><span className="stat-value">{currentStreak}W</span><span className="stat-label">Streak</span></div>
          {biggestPot > 0 && <div className="stat-chip"><span className="stat-icon">💰</span><span className="stat-value">{biggestPot >= 1000 ? `${(biggestPot/1000).toFixed(1)}k` : biggestPot}</span><span className="stat-label">Best</span></div>}
        </div>
        {/* Sparkline (upgrade #1) */}
        <div className="upc-sparkline">
          <span className="upc-sparkline-label">7-day</span>
          <Sparkline data={sparklineData} width={110} height={32} />
          <span className="upc-sparkline-trend" style={{ color: sparklineData[6] >= sparklineData[0] ? '#4ADE80' : '#60A5FA' }}>
            {sparklineData[6] >= sparklineData[0] ? '▲' : '▼'} {sparklineData[0] > 0 ? Math.abs(Math.round((sparklineData[6] - sparklineData[0]) / sparklineData[0] * 100)) : 0}%
          </span>
        </div>
      </div>
    );

    // Swipeable card 2: Rank ELO card (upgrade #5)
    const rankCard = (
      <div className="lobby-player-card lobby-player-card--unified rank-card">
        <div className="rank-card-header">
          <span style={{ fontSize: '2rem' }}>{homeRankInfo.info.icon}</span>
          <div className="rank-card-title">
            <div style={{ color: homeRankInfo.info.color, fontWeight: 700, fontSize: '1.1rem' }}>{homeRankInfo.rankName}</div>
            <div style={{ color: '#aaaaaa', fontSize: '0.75rem' }}>{homeRankInfo.elo} ELO · {homeRankInfo.rankedWins}W {homeRankInfo.rankedLosses}L</div>
          </div>
          <div className="rank-card-elo">{homeRankInfo.elo}</div>
        </div>
        <div className="rank-card-bar-track">
          <div className="rank-card-bar-fill" style={{ width: `${homeRankInfo.pct}%`, background: `linear-gradient(90deg, ${homeRankInfo.info.color}88, ${homeRankInfo.info.color})` }} />
        </div>
        {homeRankInfo.nextInfo ? (
          <div className="rank-card-next">{homeRankInfo.eloToNext} ELO to <strong style={{ color: homeRankInfo.info.color }}>{homeRankInfo.nextInfo.name}</strong></div>
        ) : (
          <div className="rank-card-next" style={{ color: homeRankInfo.info.color }}>MAX RANK — Champion 🏆</div>
        )}
        {/* Mini sparkline of real ELO history — honest empty state until the
            server populates enough trend data. Padding with the current elo
            would draw a fake flat line, so we only render a sparkline once
            there are >=2 DISTINCT elo values. */}
        <div className="upc-sparkline" style={{ marginTop: 8 }}>
          <span className="upc-sparkline-label">ELO trend</span>
          {(() => {
            const eh = progress?.eloHistory || [];
            const pts = eh.slice(-7).map(h => h.elo).filter(v => typeof v === 'number');
            const distinct = new Set(pts);
            if (distinct.size < 2) {
              return <span className="upc-sparkline-empty">No rank trend yet</span>;
            }
            return <Sparkline data={pts} width={110} height={28} />;
          })()}
        </div>
      </div>
    );

    // Swipeable card 3: Session stats (upgrade #4)
    const sessionCard = (
      <div className="lobby-player-card lobby-player-card--unified session-card">
        <div className="session-card-header">⏱ This Session</div>
        <div className="session-card-stats">
          <div className="session-stat">
            <div className="session-stat-val">{sessionHands}</div>
            <div className="session-stat-label">Hands</div>
          </div>
          <div className="session-stat">
            <div className="session-stat-val" style={{ color: sessionNet >= 0 ? '#4ADE80' : '#93C5FD' }}>
              {sessionNet >= 0 ? '+' : ''}{sessionNet.toLocaleString()}
            </div>
            <div className="session-stat-label">Net chips</div>
          </div>
          <div className="session-stat">
            <div className="session-stat-val">{Math.floor((Date.now() - (session?.startedAt || Date.now())) / 60000)}m</div>
            <div className="session-stat-label">Played</div>
          </div>
        </div>
        {sessionHands === 0 && <div className="session-card-empty">Play a hand to start tracking this session</div>}
      </div>
    );

    return (
    // R2 (APPUI-28) — while the sticky Quick Play bar is up, the tab keeps
    // room below its content for it (it sits ABOVE the bottom nav).
    // (R2 K2 — the lobby's own achievement toast is gone: it duplicated the
    // progress store's titled achievement notification.)
    <div className={`lobby-tab-content lobby-tab-fade lobby-home-layout${showStickyPlay && !isSeated ? ' lobby-home--sticky-play' : ''}`} key="home">
      {/* ── LEFT COLUMN ── */}
      <div className="lobby-home-main">

        {/* 2026-10-22 (owner: "the qualifier should be at the top of the home
            page at .online") — the next / current online qualifier, first on
            the home tab (nothing while none is listed). Only one QualifierLobby
            is mounted at a time: this one (home) or the Play tab's list. */}
        <QualifierLobby variant="home" onSpectate={() => setScreen('table')} onSeeAll={onTabChange ? () => onTabChange('play') : undefined} onOpenResults={openBracket} />

        {/* Return player banner (upgrade #8) */}
        {isReturningPlayer && !returnBannerDismissed && (
          <div className="return-banner">
            <span className="return-banner-icon">👋</span>
            <div className="return-banner-text">
              <div className="return-banner-title">Welcome back, {accountName || 'Player'}!</div>
              <div className="return-banner-sub">You last played over 24h ago · {chipCount.toLocaleString()} chips waiting</div>
            </div>
            <button className="return-banner-dismiss" onClick={() => setReturnBannerDismissed(true)}>✕</button>
          </div>
        )}

        {/* Featured Table Banner */}
        <FeaturedTableBanner tables={listTables} onSpectate={handleWatch} />

        {/* Daily Bonus Banner — R2 (APPUI-36): shown while the server's
            Denver claim date says today's reward is unclaimed. */}
        {dailyClaimable && (
          <div className="daily-bonus-banner" onClick={() => { setShowLoginRewards(true); setLoginRewardsAutoOpened(false); }}>
            <span className="daily-bonus-icon">🎁</span>
            <div className="daily-bonus-text">
              <div className="daily-bonus-title">Daily Bonus Ready!</div>
              <div className="daily-bonus-sub">Tap to claim your reward</div>
            </div>
            <button className="daily-bonus-btn" onClick={(e) => { e.stopPropagation(); setShowLoginRewards(true); setLoginRewardsAutoOpened(false); }}>Claim</button>
          </div>
        )}

        {/* Mission Strip — the server's missions; opens the Missions panel (C6) */}
        <MissionStrip
          missions={progress?.missions ?? null}
          onOpenMissions={() => useProgressStore.getState().setMissionsExpanded(true)}
        />

        {/* Swipeable cards: player / rank / session (upgrades #1 #2 #4 #5 #9) */}
        <SwipeCards cards={[playerCard, rankCard, sessionCard]} />

        {/* Smart recommendation (upgrade #3) */}
        <RecommendCard tables={listTables} playerChips={chipCount} connected={connected} onJoin={handleJoinTable} />

        {/* Hero CTA block */}
        <div className="lobby-cta-block" ref={quickPlayRef}>
          {isSeated ? (
            <button className="btn-resume btn-resume--hero" onClick={() => setScreen('table')}>
              ↩ Return to Table
            </button>
          ) : (
            <button className="btn-quick-play btn-quick-play--hero" onClick={handleQuickPlay} disabled={!connected}>
              ⚡ QUICK PLAY
            </button>
          )}
          <div className="lobby-cta-secondary">
            <button className="btn-accent" onClick={() => setScreen('customizer')}>Customize Avatar</button>
            <button className="btn-career" onClick={() => setScreen('career')}>Career Mode</button>
          </div>
        </div>

        {/* #6 Recent Hands — always visible */}
        <div className="recent-hands-widget">
          <div className="recent-hands-header">
            <span className="recent-hands-title">🕐 Recent Hands</span>
            {recentOwn.length > 0 && (
              <span className="recent-hands-count">{recentOwn.length} shown</span>
            )}
          </div>
          {recentOwn.length > 0 ? (
            <div className="recent-hands-list">
              {recentOwn.map(({ rec, r }, i) => {
                const label = r.won ? (r.handName || 'Won') : r.folded ? 'Folded' : (r.handName || 'Lost');
                // Gameplay audit G165 — an insured hand reads its real result
                // (pot +/- the settlement), not the gross pot it was paid.
                // 2026-12-27 — every hand reads what it did to his stack, the same
                // number the hand's own screen opens with (it said the whole pot:
                // "+16,050" here, "You won 8,300" after the tap).
                const net = typeof r.net === 'number' ? r.net : (r.won ? r.chipsWon : 0);
                const amount = net ? `${net > 0 ? '+' : ''}${net.toLocaleString()}` : '—';
                return (
                  <div key={`${rec.handNumber}-${i}`} className={`recent-hand-item ${r.won ? 'rhi--win' : 'rhi--loss'}`} onClick={() => setReplayHand(rec)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setReplayHand(rec); } }} role="button" tabIndex={0}>
                    <span className="rhi-icon">{r.won ? '🏆' : r.folded ? '🃏' : '📉'}</span>
                    <div className="rhi-info">
                      <span className="rhi-hand">{label}</span>
                      <span className="rhi-table">{rec.tableName || `Hand #${rec.handNumber ?? '—'}`}</span>
                    </div>
                    <span className="rhi-amount" style={{ color: net > 0 ? '#4ADE80' : '#93C5FD' }}>{amount}</span>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="recent-hands-empty">Play a hand to see your history here</div>
          )}
        </div>

        {/* Quick Games */}
        <SectionHeader>Quick Games</SectionHeader>
        <QuickGamesGrid connected={connected} onHeadsUp={handleQuickHeadsUp} onSpinGo={handleQuickSpinGo} onAllIn={handleQuickAllInOrFold} />

        {/* Tournaments */}
        <SectionHeader>Tournaments</SectionHeader>
        <TournamentLobby onOpenBracket={openBracket} />
        <MissionsPanel />
      </div>

      {/* ── RIGHT SIDEBAR (#9) ── */}
      <div className="lobby-home-sidebar">
        <SectionHeader>Leaderboard</SectionHeader>
        <InlineLeaderboard onOpenProfile={openProfile} />
        <SectionHeader>Friends</SectionHeader>
        <InlineFriendsList onOpenProfile={openProfile} />
      </div>

      {/* Sticky Quick Play bar */}
      {showStickyPlay && activeTab === 'home' && !isSeated && (
        <div className="lobby-sticky-play">
          <button className="btn-quick-play btn-quick-play--sticky" onClick={handleQuickPlay} disabled={!connected}>
            ⚡ QUICK PLAY
          </button>
        </div>
      )}
    </div>
    );
  };

  const renderPlayTab = () => (
    <div className="lobby-tab-content lobby-tab-fade" key="play">
      {/* Qualifiers */}
      <SectionHeader>Qualifier Tournaments</SectionHeader>
      <QualifierLobby onSpectate={() => setScreen('table')} onOpenResults={openBracket} />

      {/* Cash Games — #7 two-column grid on wider screens */}
      <SectionHeader>Cash Games</SectionHeader>
      <div className="table-list-grid">
      <TableListSection
        tables={listTables}
        connected={connected}
        variantFilter={variantFilter}
        setVariantFilter={setVariantFilter}
        searchText={searchText}
        setSearchText={setSearchText}
        stakesFilter={stakesFilter}
        setStakesFilter={setStakesFilter}
        seatsFilter={seatsFilter}
        setSeatsFilter={setSeatsFilter}
        onJoinTable={handleJoinTable}
        onWatch={handleWatch}
        playerChips={chipCount}
      />
      </div>

      {/* Quick Games */}
      <SectionHeader>Quick Games</SectionHeader>
      <QuickGamesGrid
        connected={connected}
        onHeadsUp={handleQuickHeadsUp}
        onSpinGo={handleQuickSpinGo}
        onAllIn={handleQuickAllInOrFold}
      />

      {/* Tournaments */}
      <SectionHeader>Tournaments</SectionHeader>
      <TournamentLobby onOpenBracket={openBracket} />
      <div style={{ display: 'flex', gap: '10px', marginTop: '12px', marginBottom: '8px' }}>
        <button
          className="btn-accent"
          style={{ flex: 1, padding: '10px 16px', fontSize: '0.85rem', background: 'linear-gradient(135deg, #3b82f6, #38BDF8)', color: '#0a0a1a' }}
          onClick={() => openBracket(null)}
        >
          🏆 Live Bracket
        </button>
        {/* R2 (TOURNEY-15 / APPUI-18) — the TD Suite creates real tournaments
            and the server lets only admins do that: admins only. */}
        {isAdminUser && (
          <button
            className="btn-accent lobby-td-suite-btn"
            style={{ flex: 1, padding: '10px 16px', fontSize: '0.85rem', background: 'linear-gradient(135deg, #8B5CF6, #7C3AED)', color: '#fff' }}
            onClick={() => setShowTournamentDirector(true)}
          >
            🎬 TD Suite
          </button>
        )}
      </div>
      <button
        className="btn-accent lobby-full-width-btn"
        style={{ marginBottom: '8px', background: 'linear-gradient(135deg, #F59E0B, #D97706)', color: '#0a0a1a', borderColor: 'rgba(245,158,11,0.4)' }}
        onClick={() => setShowStakingMarketplace(true)}
      >
        💼 Staking Marketplace
      </button>
      <button
        className="btn-accent lobby-full-width-btn"
        style={{ marginBottom: '16px', background: 'linear-gradient(135deg, #475569, #334155)', color: '#e2e8f0', borderColor: 'rgba(71,85,105,0.4)' }}
        onClick={() => setShowMultiTable(true)}
      >
        ⊞ Multi-Table View
      </button>

      {/* Create Private Table */}
      <button
        className="btn-accent lobby-full-width-btn"
        style={{ marginTop: '20px', background: 'linear-gradient(135deg, #B388FF, #7C3AED)', color: '#fff', borderColor: 'rgba(179,136,255,0.5)' }}
        onClick={() => setShowCreateTable(true)}
      >
        Create / Join Private Table
      </button>
    </div>
  );

  const renderSocialTab = () => (
    <div className="lobby-tab-content lobby-tab-fade" key="social">
      {/* Clubs */}
      <SectionHeader>Private Clubs</SectionHeader>
      <button
        className="btn-accent lobby-full-width-btn"
        style={{ marginBottom: '24px' }}
        onClick={() => setShowClubs(true)}
      >
        Manage Clubs
      </button>

      {/* Social Bracket Tournaments */}
      <SectionHeader>Friend Tournaments</SectionHeader>
      <button
        className="btn-accent lobby-full-width-btn"
        style={{ marginBottom: '24px', background: 'linear-gradient(135deg, #F59E0B, #FBBF24)', color: '#0a0a1a', borderColor: 'rgba(245,158,11,0.4)' }}
        onClick={() => setShowSocialBracket(true)}
      >
        🏆 Social Bracket Tournaments
      </button>

      {/* Friends */}
      <SectionHeader>Friends</SectionHeader>
      <InlineFriendsList onOpenProfile={openProfile} />
      <button
        className="btn-accent lobby-full-width-btn"
        style={{ marginTop: '8px', marginBottom: '24px' }}
        onClick={() => setShowFriends(true)}
      >
        Manage Friends
        {friendRequestBadge && (
          <span className="friend-requests-badge" title="Friend requests waiting for you">{friendRequestBadge}</span>
        )}
      </button>

      {/* Leaderboard */}
      <SectionHeader>Leaderboard</SectionHeader>
      <InlineLeaderboard onOpenProfile={openProfile} />
      <button
        className="btn-accent lobby-full-width-btn"
        style={{ marginTop: '8px', marginBottom: '24px' }}
        onClick={() => setShowLeaderboard(true)}
      >
        Full Leaderboard
      </button>

      {/* Find Players */}
      <SectionHeader>Find Players</SectionHeader>
      <div className="lobby-placeholder-section">
        <input
          type="text"
          className="table-search-input"
          placeholder="Search players by display name..."
          style={{ width: '100%', marginBottom: '8px' }}
          value={playerSearchQuery}
          onChange={(e) => handlePlayerSearch(e.target.value)}
        />
        {playerSearchLoading && (
          <p style={{ color: '#6b6b8a', fontSize: '0.8rem', margin: 0 }}>Searching…</p>
        )}
        {!playerSearchLoading && playerSearchError && (
          <p style={{ color: '#9fb3d9', fontSize: '0.8rem', margin: 0 }}>{playerSearchError}</p>
        )}
        {!playerSearchLoading && !playerSearchError && playerSearchQuery.length >= 2 && playerSearchResults.length === 0 && (
          <p style={{ color: '#6b6b8a', fontSize: '0.8rem', margin: 0 }}>No players found.</p>
        )}
        {playerSearchResults.length > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            {/* R2 (addendum / APPUI-14) — a public name and a level only
                (never chips); a result with an id (the server's public id)
                opens that profile. */}
            {playerSearchResults.map((p, i) => {
              const name = String(p.displayName ?? p.username ?? 'Player');
              const target = profileTargetOf(p, name);
              const canOpen = target != null;
              return (
                <div
                  key={p.id ?? `${name}-${i}`}
                  className={`player-search-row ${canOpen ? 'player-search-row--link' : ''}`}
                  onClick={canOpen ? () => openProfile(target) : undefined}
                >
                  <span className="player-search-name">{name}</span>
                  <span className="player-search-level">Lv.{Number(p.level) || 1}{canOpen ? ' · View profile' : ''}</span>
                </div>
              );
            })}
          </div>
        )}
        {!playerSearchQuery && (
          <p style={{ color: '#6b6b8a', fontSize: '0.8rem', margin: 0 }}>Type at least 2 characters to search</p>
        )}
      </div>
    </div>
  );

  const renderProfileTab = () => (
    <div className="lobby-tab-content lobby-tab-fade" key="profile">
      {/* Player Info Card with Banner */}
      <div className="lobby-profile-banner-wrap">
        {/* R2 (C7) — the equipped profile background (Shop) is drawn here. */}
        <div className="lobby-profile-banner" style={profileBannerStyle(progress)} />
        <div className="lobby-profile-card lobby-profile-card--with-banner">
          <div className="lobby-profile-avatar lobby-profile-avatar--overlap" style={{ background: 'transparent', overflow: 'hidden' }}>
            <PlayerAvatar avatarRef={ownAvatarRef} name={accountName} size={72} style={{ border: '3px solid #16162e' }} />
          </div>
          <div className="lobby-profile-details">
            {/* ON-5 — his account name, read-only; Change name opens the real rename. */}
            <div className="lobby-profile-name lobby-account-name-row">
              <span className="lobby-account-name lobby-account-name--large" title="Your name at the tables">{accountName || 'Player'}</span>
              <button type="button" className="lobby-change-name-btn" onClick={openNameChange}>Change name</button>
            </div>
            <div className="lobby-profile-level">Level {currentLevel}</div>
            <div className="lobby-profile-xp-bar">
              <div className="lobby-profile-xp-fill" style={{ width: `${xpPercent}%` }} />
            </div>
            <div className="lobby-profile-xp-label">{currentXP.toLocaleString()} / {xpToNextLevel.toLocaleString()} XP</div>
          </div>
          <div className="lobby-profile-resources">
            <span className="lobby-player-chips">🪙 {chipCount.toLocaleString()} chips</span>
            <span className="lobby-player-stars">⭐ {starCount.toLocaleString()} stars</span>
          </div>
        </div>
      </div>

      {/* Quick stats row */}
      <div className="quick-stats-bar" style={{ marginBottom: '20px' }}>
        <div className="stat-chip">
          <span className="stat-icon">&#127919;</span>
          <span className="stat-label">Win Rate:</span>
          <span className="stat-value">{winRate}%</span>
        </div>
        <div className="stat-chip">
          <span className="stat-icon">&#9995;</span>
          <span className="stat-label">Hands:</span>
          <span className="stat-value">{handsToday}</span>
        </div>
        <div className="stat-chip">
          <span className="stat-icon">&#128293;</span>
          <span className="stat-label">Streak:</span>
          <span className="stat-value">{currentStreak}W</span>
        </div>
        <div className="stat-chip">
          <span className="stat-icon">&#127183;</span>
          <span className="stat-label">Best:</span>
          <span className="stat-value">{bestHand}</span>
        </div>
      </div>

      {/* Ranked card */}
      {(() => {
        const elo = progress?.elo ?? 500;
        const rankName = progress?.rank ?? 'Silver I';
        const info = getRankInfo(rankName);
        const nextInfo = getNextRankInfo(rankName);
        const rankedWins = progress?.rankedWins ?? 0;
        const rankedLosses = progress?.rankedLosses ?? 0;
        const peakElo = progress?.peakElo ?? elo;
        const currentMin = info.min;
        const nextMin = nextInfo ? nextInfo.min : info.min + 200;
        const progressPct = nextInfo
          ? Math.min(100, ((elo - currentMin) / (nextMin - currentMin)) * 100)
          : 100;
        return (
          <div style={{
            background: 'rgba(255,255,255,0.03)',
            border: `1px solid ${info.color}33`,
            borderRadius: '12px',
            padding: '16px',
            marginBottom: '16px',
          }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '10px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span style={{ fontSize: '1.6rem' }}>{info.icon}</span>
                <div>
                  <div style={{ color: info.color, fontWeight: 700, fontSize: '1rem' }}>{rankName}</div>
                  <div style={{ color: '#8888AA', fontSize: '0.72rem' }}>
                    {rankedWins}W · {rankedLosses}L · Peak: {peakElo} ELO
                  </div>
                </div>
              </div>
              <div style={{ textAlign: 'right' }}>
                <div style={{ color: info.color, fontWeight: 700, fontSize: '1.2rem' }}>{elo}</div>
                <div style={{ color: '#8888AA', fontSize: '0.65rem' }}>ELO</div>
              </div>
            </div>
            {/* Progress to next rank */}
            {nextInfo && (
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.68rem', color: '#8888AA', marginBottom: '4px' }}>
                  <span>{rankName}</span>
                  <span>{nextInfo.name} ({nextMin} ELO)</span>
                </div>
                <div style={{ height: '6px', background: 'rgba(255,255,255,0.08)', borderRadius: '3px', overflow: 'hidden' }}>
                  <div style={{ height: '100%', width: `${progressPct}%`, background: `linear-gradient(90deg, ${info.color}88, ${info.color})`, borderRadius: '3px', transition: 'width 0.4s' }} />
                </div>
              </div>
            )}
            {!nextInfo && (
              <div style={{ color: info.color, fontSize: '0.78rem', textAlign: 'center' }}>MAX RANK ACHIEVED</div>
            )}
          </div>
        );
      })()}

      {/* My Stats button */}
      <button
        className="btn-accent lobby-full-width-btn"
        style={{ background: 'linear-gradient(135deg, #B388FF, #7C3AED)', color: '#fff', marginBottom: '12px' }}
        onClick={() => setShowStats(true)}
      >
        My Stats
      </button>

      {/* Admin-only: manual restore button. Server rejects non-admins.
          2026-05-19 audit — also hide from the client-side UI if the
          user isn't an admin (UX cleanup). Empirical bug from Chrome
          play test: a guest user (no admin role) was shown this button
          and the "Admin" link in the top-right header. Server enforces
          (returns "Access denied. Admin privileges required.") but a
          guest seeing those affordances is confusing. */}
      {useGameStore.getState().isAdmin && (
        <button
          className="btn-accent lobby-full-width-btn"
          style={{ marginBottom: '12px', background: 'linear-gradient(135deg, #F59E0B, #D97706)', color: '#0a0a1a', fontWeight: 800 }}
          onClick={() => {
            const socket = getSocket();
            if (!socket?.connected) return;
            const handler = (res) => {
              socket.off('adminRestoreBalanceResult', handler);
              if (res?.success) {
                setJoinError(`Restored ${res.chips.toLocaleString()} chips + ${res.stars.toLocaleString()} stars`);
                setTimeout(() => setJoinError(null), 4000);
              } else {
                setJoinError(`Restore failed: ${res?.error || 'unknown'}`);
                setTimeout(() => setJoinError(null), 4000);
              }
            };
            socket.on('adminRestoreBalanceResult', handler);
            socket.emit('adminRestoreBalance');
          }}
        >
          🔁 Restore Missing Balance (Admin)
        </button>
      )}

      {/* Tools section */}
      <SectionHeader>Tools</SectionHeader>
      {(() => {
        const toolBtnStyle = { flex: 1, padding: '12px 16px', fontSize: '0.85rem', background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(120, 160, 255,0.15)', color: '#ccc', borderRadius: 10, cursor: 'pointer', fontWeight: 600, transition: 'all 0.2s' };
        return <>
      <div style={{ display: 'flex', gap: '10px', marginBottom: '10px' }}>
        <button
          className="btn-accent"
          style={toolBtnStyle}
          onClick={() => setShowEquityCalc(true)}
        >
          📊 Equity Calc
        </button>
        <button
          className="btn-accent"
          style={toolBtnStyle}
          onClick={() => setShowRangeChart(true)}
        >
          🎯 Range Chart
        </button>
      </div>
      <div style={{ display: 'flex', gap: '10px', marginBottom: '10px' }}>
        <button
          className="btn-accent"
          style={toolBtnStyle}
          onClick={() => setShowLeakFinder(true)}
        >
          🔍 Leak Finder
        </button>
        <button
          className="btn-accent"
          style={toolBtnStyle}
          onClick={() => setShowBankrollGraph(true)}
        >
          📈 Bankroll Graph
        </button>
      </div>
      <div style={{ display: 'flex', gap: '10px', marginBottom: '10px' }}>
        <button
          className="btn-accent"
          style={toolBtnStyle}
          onClick={() => setShowAdvancedAnalytics(true)}
        >
          📊 Advanced Analytics
        </button>
      </div>
      <div style={{ display: 'flex', gap: '10px', marginBottom: '10px' }}>
        <button
          className="btn-accent"
          style={toolBtnStyle}
          onClick={() => setShowHandHistoryImporter(true)}
        >
          📂 Import Hand History
        </button>
      </div>
      <div style={{ display: 'flex', gap: '10px', marginBottom: '10px' }}>
        <button
          className="btn-accent"
          style={toolBtnStyle}
          onClick={() => setShowBankrollAI(true)}
        >
          💹 Bankroll AI
        </button>
        <button
          className="btn-accent"
          style={toolBtnStyle}
          onClick={() => setShowNFTBadges(true)}
        >
          🏅 Achievement Badges
        </button>
      </div>
      <div style={{ display: 'flex', gap: '10px', marginBottom: '10px' }}>
        <button
          className="btn-accent"
          style={toolBtnStyle}
          onClick={() => setProfileTarget({ own: true })}
        >
          👤 My Profile Page
        </button>
      </div>
      <div style={{ display: 'flex', gap: '10px', marginBottom: '20px' }}>
        <button
          className="btn-accent"
          style={toolBtnStyle}
          onClick={() => setShowExportData(true)}
        >
          📤 Export Data
        </button>
        <button
          className="btn-accent"
          style={toolBtnStyle}
          onClick={() => setShowHandQuiz(true)}
        >
          🧠 Hand Quiz
        </button>
      </div>
      </>; })()}

      {/* Achievements Preview */}
      <SectionHeader>Achievements</SectionHeader>
      <div className="lobby-achievements-grid">
        {achievementsWithStatus.slice(0, 4).map((a) => (
          <div
            key={a.id}
            className={`lobby-achievement-card ${a.unlocked ? 'unlocked' : 'locked'}`}
          >
            <span className="lobby-achievement-icon">{a.icon}</span>
            <span className="lobby-achievement-name">{a.name}</span>
            <span className="lobby-achievement-desc">{a.description}</span>
          </div>
        ))}
      </div>

      {/* VIP Status Inline Card — R2 (APPUI-33 / C8): the XP-rate tier by
          cumulative season XP (totalXp, what the server uses), plus the VIP
          pass state. */}
      <SectionHeader>VIP Status</SectionHeader>
      <div className="lobby-vip-inline-card" style={{ borderLeftColor: vipTier.color }}>
        <div className="lobby-vip-badge" style={{ background: vipTier.color, color: '#0a0a1a' }}>
          {vipTier.name}
        </div>
        <div className="lobby-vip-info">
          <span style={{ color: vipTier.color, fontWeight: 600 }}>{seasonXp.toLocaleString()} season XP</span>
          <span style={{ color: '#9fb3d9', fontSize: '0.8rem' }}>
            {vipTier.xpRate} XP rate · {vipPassActive(progress) ? `VIP pass active (${formatCountdown(progress.vip.expiresAt)} left)` : 'no VIP pass'}
          </span>
        </div>
        <button
          className="btn-accent"
          style={{ padding: '6px 16px', fontSize: '0.8rem' }}
          onClick={() => setShowVIP(true)}
        >
          Details
        </button>
      </div>

      {/* Unlocks & Hand History */}
      <div className="lobby-profile-buttons">
        <button
          className="btn-accent"
          style={{ flex: 1, background: 'linear-gradient(135deg, #22C55E, #16A34A)', color: '#fff', borderColor: 'rgba(34,197,94,0.5)' }}
          onClick={() => setShowUnlocks(true)}
        >
          Unlocks
        </button>
        <button
          className="btn-accent"
          style={{ flex: 1 }}
          onClick={() => {
            // his newest hand (the screen goes back through the others), else one he watched
            const last = recentOwn[0]?.rec || handLog[handLog.length - 1];
            if (!last) { setJoinError('No hands recorded yet — play some hands first.'); setTimeout(() => setJoinError(null), 3500); return; }
            setReplayHand(last);
          }}
        >
          Hand History
        </button>
      </div>
    </div>
  );

  // 2026-10-11 (R2, C7 / C8) — the Shop tab lives in ShopTab.jsx: what each
  // item does, Equip / Unequip from the server's equipped / owned state, two-
  // tap buying, the VIP pass + monthly bonus, boosters, Battle Pass Premium.
  // The dead Theme Shop modal (a second, different price list) is gone.
  const renderShopTab = () => (
    <ShopTab
      progress={progress}
      chipCount={chipCount}
      onOpenBattlePass={() => setShowBattlePass(true)}
      onOpenDailyRewards={() => { setShowLoginRewards(true); setLoginRewardsAutoOpened(false); }}
      onOpenSpin={() => setShowSpinWheel(true)}
      onOpenScratch={(autoStart) => { setScratchAutoStart(!!autoStart); setShowScratchCards(true); }}
      onOpenVip={() => setShowVIP(true)}
    />
  );

  const renderTabContent = () => {
    switch (activeTab) {
      case 'home': return renderHomeTab();
      case 'play': return renderPlayTab();
      case 'social': return renderSocialTab();
      case 'profile': return renderProfileTab();
      case 'shop': return renderShopTab();
      default: return renderHomeTab();
    }
  };

  return (
    <div className="lobby">
      {/* Floating particles */}
      <div className="lobby-particles">
        <span /><span /><span /><span /><span />
        <span /><span /><span /><span /><span />
      </div>

      {/* Join-in-progress overlay — blocks interaction until server confirms
          our seat via a gameState carrying yourSeat, or the 8s watchdog fires. */}
      {joining && (
        <div
          role="status"
          aria-live="polite"
          style={{
            position: 'fixed', inset: 0, zIndex: 3000,
            background: 'rgba(5,8,18,0.72)', backdropFilter: 'blur(4px)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
          }}
        >
          <div style={{
            background: 'linear-gradient(135deg,#0d0d2a,#1a1a4e)',
            padding: '26px 32px', borderRadius: 16, textAlign: 'center',
            border: '1px solid rgba(120, 160, 255,0.3)', color: '#e0e0e0',
            minWidth: 260, boxShadow: '0 10px 40px rgba(0,0,0,0.6)',
          }}>
            <div style={{
              width: 40, height: 40, margin: '0 auto 16px',
              border: '3px solid rgba(120, 160, 255,0.25)', borderTopColor: '#ffd24a',
              borderRadius: '50%', animation: 'lobbyJoinSpin 0.9s linear infinite',
            }} />
            <div style={{ fontWeight: 700, fontSize: 16, color: '#ffd24a' }}>{joining.label}</div>
            <div style={{ opacity: 0.6, fontSize: 12, marginTop: 6 }}>Seating you at the table…</div>
            <style>{`@keyframes lobbyJoinSpin { to { transform: rotate(360deg); } }`}</style>
          </div>
        </div>
      )}

      {/* Join error toast — shown briefly if the server didn't seat us in time.
          2026-10-07: blue + gold, not red (owner preference).
          2026-10-10 (round 3): while the fixed "Return to tournament" banner
          is up it sits BELOW that banner (the bottom edge it reports; 240px
          until it has) and above it in z-order — never drawn under it. */}
      {joinError && !joining && (
        <div
          role="alert"
          className="lobby-join-error-toast"
          style={{
            position: 'fixed',
            top: tournamentBannerUp ? Math.max(80, tournamentBannerBottom > 0 ? tournamentBannerBottom + 10 : 240) : 80,
            left: '50%', transform: 'translateX(-50%)',
            zIndex: tournamentBannerUp ? 10045 : 3100, background: 'linear-gradient(135deg, rgba(12,28,72,0.97), rgba(8,18,48,0.97))',
            color: '#ffd24a',
            padding: '10px 18px', borderRadius: 10, fontSize: 13, maxWidth: 320,
            boxShadow: '0 4px 20px rgba(0,0,0,0.5)',
            border: '1px solid rgba(255,210,74,0.55)',
          }}
          onClick={() => setJoinError(null)}
        >
          ⚠ {joinError} <span style={{ opacity: 0.7, marginLeft: 8 }}>(tap to dismiss)</span>
        </div>
      )}

      {/* Broke-refill banner — appears whenever the wallet can't cover the
          cheapest cash table (5,000 min buy-in). Unlimited free top-ups keep
          a busted player in the game; the server enforces the < 5,000 gate. */}
      {/* R2 (addendum / APPUI P3) — never while he is seated (his chips are on
          the table, so "Out of chips?" was wrong), sits ABOVE the bottom nav
          (safe area included — it used to cover the nav), and shows the
          server's chips_on_table answer when he has chips at another table. */}
      {Number.isFinite(chips) && chips < 5000 && !joining && !isSeated && (
        <div className="lobby-refill-banner">
          <div className="lobby-refill-title">Low on chips</div>
          <div className="lobby-refill-text">
            You have {(chips || 0).toLocaleString()} in your bankroll. Get 5,000 free chips to sit back down — whenever your bankroll runs out.
          </div>
          <button
            className="lobby-refill-btn"
            onClick={handleClaimRefill}
            disabled={refilling}
          >
            {refilling ? 'Adding…' : 'Get 5,000 free chips'}
          </button>
          {refillToast && (
            <div className={`lobby-refill-note ${refillToast.ok ? 'lobby-refill-note--ok' : ''}`}>
              {refillToast.text}
            </div>
          )}
        </div>
      )}

      {/* Waitlist context banner — shown when player deep-linked from player app */}
      {waitlistContext && (
        <div style={{
          padding: '10px 16px',
          background: 'linear-gradient(90deg, #f59e0b, #d97706)',
          color: '#0f172a',
          fontSize: '13px',
          fontWeight: 600,
          textAlign: 'center',
          boxShadow: '0 2px 8px rgba(0,0,0,0.3)',
          position: 'sticky',
          top: 0,
          zIndex: 50,
        }}>
          ⏳ You're {waitlistContext.position ? `#${waitlistContext.position} ` : ''}
          on the waitlist{waitlistContext.venue ? ` for ${waitlistContext.venue}` : ''}
          {waitlistContext.startTime
            ? ` at ${new Date(waitlistContext.startTime).toLocaleString([], { weekday:'short', hour:'numeric', minute:'2-digit' })}`
            : ''}
          {' — '}playing at Beginner's Table while you wait
        </div>
      )}

      {/* Top Bar - always visible */}
      <div className="lobby-top-bar">
        <div className="lobby-top-bar-left">
          <span className="lobby-top-bar-name">{accountName || 'Player'}</span>
          {/* Animated chip counter */}
          <span className={`lobby-top-bar-chips ${chipsPulse ? 'lobby-chips--pulse' : ''}`}>
            🪙 {animatedChips.toLocaleString()}
          </span>
          {/* Live tables + live player count */}
          {listTables.length > 0 && (
            <span className="lobby-live-badge">
              <span className="lobby-live-dot" />
              {listTables.length} live
            </span>
          )}
          {totalPlayersOnline > 0 && (
            <span className="lobby-online-count">👥 {totalPlayersOnline.toLocaleString()} playing</span>
          )}
          {/* Connection status */}
          <span className={`lobby-conn-pill ${connected ? 'lobby-conn-pill--on' : 'lobby-conn-pill--off'}`}>
            <span className={`status-dot ${connected ? 'connected' : 'disconnected'}`} />
            {connected ? 'Online' : 'Offline'}
          </span>
        </div>
        <div className="lobby-top-bar-right">
          <NotificationCenter />
          <ThemeToggle />
          <button
            className="lobby-top-bar-settings"
            onClick={() => setShowSettings(true)}
            title="Settings"
          >
            &#9881;
          </button>
          {/* Admin link only renders for users whose loginResult flagged
              them as admin. Server enforces the actual privilege; this
              just hides the affordance from guest + regular players.
              Empirical bug from Chrome play test: a `Play as Guest`
              account saw the "Admin" link at top-right and a "Restore
              Missing Balance (Admin)" button in the lobby — both went
              to access-denied screens. UX cleanup. 2026-05-19. */}
          {useGameStore.getState().isAdmin && (
            <button
              className="lobby-top-bar-settings"
              onClick={() => setShowAdminDashboard(true)}
              title="Admin"
              style={{ fontSize: '0.7rem', color: '#F97316' }}
            >
              Admin
            </button>
          )}
          {/* 2026-11-02 (lead spec C6) — the broadcast producer panel (App
              mounts it over the lobby). Admins only here; the panel says
              "Staff only." to anyone else and the server re-checks. Gold. */}
          {isAdminUser && typeof onOpenProducer === 'function' && (
            <button
              className="lobby-top-bar-settings lobby-producer-btn"
              onClick={onOpenProducer}
              title="Broadcast producer"
              style={{ fontSize: '0.7rem', color: '#ffd24a' }}
            >
              Producer
            </button>
          )}
          {isLoggedIn && (
            <button
              className="lobby-top-bar-settings"
              onClick={logout}
              disabled={signingOut}
              title="Logout"
              style={signingOut
                /* T9 — "Signing out…" is blue, never red (owner preference); the idle Logout keeps its HEAD colour. */
                ? { fontSize: '0.75rem', color: '#cfe0ff', opacity: 0.75, cursor: 'default' }
                : { fontSize: '0.75rem', color: '#cfe0ff' }}
            >
              {signingOut ? 'Signing out…' : 'Logout'}
            </button>
          )}
        </div>
      </div>

      {/* #1 Activity ticker */}
      <div className="activity-ticker">
        <span className="activity-ticker-live">● LIVE</span>
        <span className={`activity-ticker-text ${activityFading ? 'activity-ticker-text--fade' : ''}`}>
          {activityEvents[activityIdx % activityEvents.length]}
        </span>
      </div>

      {/* Tab Content with fade transitions */}
      {renderTabContent()}

      {/* ─── Overlay components (preserved) ─── */}
      {showStats && <StatsPanel onClose={() => setShowStats(false)} />}
      {showLeaderboard && <Leaderboard onClose={() => setShowLeaderboard(false)} onOpenProfile={(t) => { setShowLeaderboard(false); openProfile(t); }} />}
      {showFriends && <FriendSystem onClose={() => setShowFriends(false)} onOpenProfile={(t) => { setShowFriends(false); openProfile(t); }} />}
      {showUnlocks && <UnlocksPanel onClose={() => setShowUnlocks(false)} />}
      {showVIP && <VIPPanel onClose={() => setShowVIP(false)} />}
      {showBattlePass && <BattlePass onClose={() => setShowBattlePass(false)} />}
      {showCreateTable && (
        <CreateTableModal
          onClose={() => setShowCreateTable(false)}
          playerName={accountName || 'Guest'}
          avatar={avatar}
        />
      )}
      {showSettings && <SettingsPanel onClose={() => setShowSettings(false)} />}
      {showLoginRewards && (
        <LoginRewards
          onClose={() => {
            setShowLoginRewards(false);
            // Remember that we closed the modal TODAY (Denver — the reward's
            // calendar) so the auto-open doesn't re-show it on the next
            // nav/re-mount. Scoped to sessionStorage; tomorrow's date differs.
            try {
              sessionStorage.setItem('app_poker_login_rewards_dismissed', denverDateKey());
            } catch { /* ignore */ }
          }}
          autoOpened={loginRewardsAutoOpened}
        />
      )}
      {seatPickerTableId && (
        <SeatPicker
          table={listTables.find((t) => t.tableId === seatPickerTableId) || null}
          preferredSeat={readPrefSeat({ tableId: seatPickerTableId })}
          onPick={handleSeatSelected}
          onClose={() => setSeatPickerTableId(null)}
        />
      )}
      {/* Lazy-mounted modal panels share a single Suspense boundary so
          their chunks only download when the user opens them. Fallback
          is null — the click triggers the modal open, the chunk loads
          (usually <100ms on warm CDN), and the panel slides in. */}
      <Suspense fallback={null}>
        {showEquityCalc && <EquityCalculator onClose={() => setShowEquityCalc(false)} />}
        {showRangeChart && <HandRangeChart onClose={() => setShowRangeChart(false)} />}
        {showLeakFinder && <LeakFinder onClose={() => setShowLeakFinder(false)} />}
        {showBankrollGraph && <BankrollGraph onClose={() => setShowBankrollGraph(false)} />}
        {showAdminDashboard && <AdminDashboard onClose={() => setShowAdminDashboard(false)} />}
        {showExportData && <ExportData onClose={() => setShowExportData(false)} />}
        {replayHand && <HandReplayViewer history={replayHand} onClose={() => setReplayHand(null)} reportable />}
        {showHandQuiz && <HandQuiz onClose={() => setShowHandQuiz(false)} />}
        {showAdvancedAnalytics && <AdvancedAnalytics progress={progress} handLog={handLog} myName={playerName} onClose={() => setShowAdvancedAnalytics(false)} />}
        {/* 2026-10-09 (D3) — refusal handling passed in (see StakingMarketplace). */}
        {showStakingMarketplace && (
          <StakingMarketplace
            chips={progress?.chips ?? chipCount ?? 0}
            onClose={() => setShowStakingMarketplace(false)}
            onPlayRefusal={reportPlayRefusal}
            runPlayFlow={runPlayFlow}
            unreachableText={GAME_SERVER_UNREACHABLE_TEXT}
          />
        )}
        {showTournamentBracket && <TournamentBracket tournament={bracketTournament} loading={bracketLoading({ results: !!bracketRequest?.results, answered: bracketAnswered, slow: bracketSlow })} slow={bracketSlow} resultsMode={!!bracketRequest?.results} lastResults={!!bracketRequest?.last} onClose={() => setBracketRequest(null)} />}
        {showTournamentDirector && isAdminUser && <TournamentDirector onClose={() => setShowTournamentDirector(false)} onCreateTournament={handleCreateCustomTournament} playerName={playerName} />}
        {showHandHistoryImporter && <HandHistoryImporter onClose={() => setShowHandHistoryImporter(false)} />}
        {/* 2026-10-09 — side-bet refusals: handling passed in (see SocialBracket). */}
        {showSocialBracket && (
          <SocialBracket
            socket={getSocket()}
            onClose={() => setShowSocialBracket(false)}
            onPlayRefusal={reportPlayRefusal}
            runPlayFlow={runPlayFlow}
          />
        )}
        {showBankrollAI && <BankrollAI currentChips={chipCount} onClose={() => setShowBankrollAI(false)} />}
        {showNFTBadges && <NFTBadges socket={getSocket()} unlockedAchievementIds={progress?.achievements || []} onClose={() => setShowNFTBadges(false)} />}
      </Suspense>
      {/* Eagerly-loaded panels that live inside the default Lobby view
          or are opened so frequently that the lazy round-trip wouldn't
          help. */}
      {showClubs && <ClubsPanel onClose={() => setShowClubs(false)} onJoinTable={(label, action) => beginJoin(label, action)} />}
      {showSpinWheel && <SpinWheel onClose={() => setShowSpinWheel(false)} />}
      {showScratchCards && <ScratchCards autoStart={scratchAutoStart} onClose={() => { setShowScratchCards(false); setScratchAutoStart(false); }} />}
      {showMultiTable && <MultiTableView onClose={() => setShowMultiTable(false)} />}
      {profileTarget && <PlayerProfile target={profileTarget} socket={getSocket()} onClose={() => setProfileTarget(null)} onViewReplay={(h) => { setProfileTarget(null); setReplayHand(h); }} />}

      {/* Custom-tournament create confirmation toast (GAP 14). Root-level so it
          shows regardless of which lobby tab is active after the director closes. */}
      {tdNotice && (
        <div
          style={{
            position: 'fixed', bottom: 24, left: '50%', transform: 'translateX(-50%)',
            zIndex: 10000, padding: '10px 18px', borderRadius: 10,
            background: 'linear-gradient(135deg, #8B5CF6, #7C3AED)', color: '#fff',
            fontSize: 14, fontWeight: 600, boxShadow: '0 8px 24px rgba(0,0,0,0.4)',
          }}
          onClick={() => setTdNotice(null)}
        >
          {tdNotice.text}
        </div>
      )}
    </div>
  );
}
