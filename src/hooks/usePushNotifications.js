/**
 * usePushNotifications — PWA push notification hook for americanpubpoker.online.
 * Full server-backed enrollment flow: permission → VAPID fetch → subscribe →
 * POST to master API. Mirrors the player-app pwa.js pattern so both apps share
 * the same backend and VAPID key.
 */

import { getHttpBearer, isTicketTabWithoutOwnBearer, oidcSubject } from '../services/tokenStorage';
import { masterIdForMe } from '../utils/meRefresh';

/**
 * 2026-10-11 (.online R2 — APPUI-27). The master API's push endpoints know
 * the caller from the bearer's subject (the MASTER user id); a body `userId`
 * that differs is refused 403 "Identity mismatch". The callers pass the
 * poker-server LOCAL id (a different number), so "Turn on" always failed.
 * Now: no `userId` in a body (the server takes the bearer's), the status path
 * uses the bearer's subject, and unsubscribe names this browser's endpoint +
 * origin so it never removes the player app's subscription on other devices.
 */
// Sweep2 p3d-app-2 (2026-12-22) — master ids are uuids: the old digits-only
// test (`/^\d+$/`, the same bug ON-14 fixed in refreshUserRolesFromMe) made
// this null for every signed-in player, so the status always read "off"
// (Settings could never turn push off) and every resume re-subscribed,
// forcing push_enabled back on. The shared uuid check (utils/meRefresh).
export function masterUserIdForPush() {
  try {
    return masterIdForMe(oidcSubject(getHttpBearer()));
  } catch {
    return null;
  }
}
import { fetchWithTimeout } from '../utils/fetchWithTimeout';
import { API_BASE as MASTER_API } from '../config';

// Per-call timeout for master-API notification endpoints. 10s is generous
// for VAPID key fetch / subscribe POST; stalled mobile networks previously
// hung these indefinitely, blocking the permission UI and queued work.
const PUSH_FETCH_TIMEOUT_MS = 10000;


/**
 * Build request headers with an optional Bearer token pulled from
 * tokenStorage. The master API gates `/notifications/*` endpoints behind
 * auth for any per-user operation (subscribe / status / unsubscribe), so
 * calls without the header would 401 and silently disable push on the
 * device. Fetch per-call so mid-session login updates are picked up.
 */
function authHeaders(extra = {}) {
  const headers = { ...extra };
  const token = getHttpBearer();
  if (token) headers.Authorization = `Bearer ${token}`;
  return headers;
}

/**
 * 2026-10-10 (F5) — true in a "Play Online" ticket tab that holds no sign-in
 * of its OWN account on this browser (getHttpBearer never lends it another
 * account's stored token). Push enrollment is per account and the browser's
 * push subscription is shared by everyone on this browser, so there every
 * per-user push call is skipped — no permission prompt, no subscribe /
 * unsubscribe / resync, no server call — instead of being sent without the
 * caller's identity (or touching another account's subscription).
 */
export function pushNeedsAccountSignIn() {
  try { return isTicketTabWithoutOwnBearer(); } catch { return false; }
}
let _warnedPushSkipped = false;
function skippedForTicketTab() {
  if (!pushNeedsAccountSignIn()) return false;
  if (!_warnedPushSkipped) {
    _warnedPushSkipped = true;
    try { console.warn('[push] skipped: this Play Online tab has no sign-in of its own account on this browser'); } catch { /* ignore */ }
  }
  return true;
}

function urlB64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  return Uint8Array.from([...rawData].map((c) => c.charCodeAt(0)));
}

export function isPushSupported() {
  return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
}

/** iOS Safari only allows push inside an installed PWA. */
export function isIosNonStandalone() {
  const ua = navigator.userAgent || '';
  const isIos = /iPad|iPhone|iPod/.test(ua);
  const standalone =
    window.navigator.standalone === true ||
    window.matchMedia?.('(display-mode: standalone)').matches;
  return isIos && !standalone;
}

// 2026-05-05 round-9 audit P1: detect in-app webviews (Instagram, Facebook,
// Gmail, TikTok). Push subscribe silently fails inside these contexts —
// without detection, a user opening the QR-flow link in those apps gets a
// broken "Turn on" button.
export function isInAppWebview() {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  return /(Instagram|FBAN|FBAV|FB_IAB|FB4A|GSA\/|musical_ly|BytedanceWebview|Twitter|Line\/|MicroMessenger|Snapchat)/.test(ua);
}

export function isNonSafariIosBrowser() {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  if (!/(?:iPhone|iPad|iPod) OS \d+/.test(ua)) return false;
  return /(CriOS|FxiOS|EdgiOS|OPiOS|YaBrowser|MQQBrowser)/.test(ua) || isInAppWebview();
}

/**
 * Granular support status. Returns: 'unsupported', 'unsupported_browser',
 * 'ios_needs_install', 'ios_too_old', 'permission_denied', 'supported'.
 */
export function getPushSupportStatus() {
  const ua = typeof navigator !== 'undefined' ? (navigator.userAgent || '') : '';
  const iosM = ua.match(/(?:iPhone|iPad|iPod) OS (\d+)[_.](\d+)/);
  if (iosM) {
    const major = parseInt(iosM[1], 10);
    const minor = parseInt(iosM[2], 10);
    if (major < 16 || (major === 16 && minor < 4)) return 'ios_too_old';
  }
  if (!isPushSupported()) return 'unsupported';
  if (isNonSafariIosBrowser()) return 'unsupported_browser';
  if (isIosNonStandalone()) return 'ios_needs_install';
  if (Notification.permission === 'denied') return 'permission_denied';
  return 'supported';
}

export async function requestPushPermission() {
  if (!('Notification' in window)) return 'unsupported';
  if (Notification.permission === 'granted') return 'granted';
  if (Notification.permission === 'denied') return 'denied';
  if (isNonSafariIosBrowser()) return 'unsupported_browser';
  return await Notification.requestPermission();
}

/**
 * Enable push notifications for the given user. Returns true on success.
 * Fetches VAPID key from master API, subscribes via the service worker, and
 * POSTs the subscription to the master API so the server can send pushes.
 */
export async function subscribeToPush(userId) {
  try {
    if (!isPushSupported() || !userId) return false;
    if (skippedForTicketTab()) return false;
    if (!getHttpBearer()) return false; // the master API needs his sign-in
    const permission = await requestPushPermission();
    if (permission !== 'granted') return false;

    const reg = await navigator.serviceWorker.ready;

    const keyRes = await fetchWithTimeout(`${MASTER_API}/notifications/vapid-key`, {
      headers: authHeaders(),
    }, PUSH_FETCH_TIMEOUT_MS);
    if (!keyRes.ok) return false;
    const { publicKey } = await keyRes.json();
    if (!publicKey) return false;

    const subscription = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlB64ToUint8Array(publicKey),
    });

    // 2026-05-05 round-9 audit P2 fix: explicitly tag origin='online' so the
    // server stores the canonical short code instead of falling back to header
    // mapping (host americanpubpoker.online → 'online').
    // R2 (APPUI-27) — no body userId: the server enrolls the bearer's account.
    const res = await fetchWithTimeout(`${MASTER_API}/notifications/push-subscribe`, {
      method: 'POST',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({
        subscription: subscription.toJSON(),
        origin: 'online',
      }),
    }, PUSH_FETCH_TIMEOUT_MS);
    return res.ok;
  } catch (e) {
    console.error('[push] subscribe failed:', e);
    return false;
  }
}

/** Disable push notifications for the given user. */
export async function unsubscribeFromPush(userId) {
  try {
    if (!('serviceWorker' in navigator)) return false;
    if (skippedForTicketTab()) return false;
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    const endpoint = sub ? sub.endpoint : null;
    if (sub) await sub.unsubscribe();
    // R2 (APPUI-27) — scoped to THIS browser's subscription (endpoint) and
    // .online (origin): a bare call removes every device's subscription,
    // the player app's included. No body userId (the bearer's account).
    if (userId && getHttpBearer()) {
      await fetchWithTimeout(`${MASTER_API}/notifications/push-unsubscribe`, {
        method: 'POST',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(endpoint ? { endpoint, origin: 'online' } : { origin: 'online' }),
      }, PUSH_FETCH_TIMEOUT_MS);
    }
    return true;
  } catch (e) {
    console.error('[push] unsubscribe failed:', e);
    return false;
  }
}

/** Current enable/subscription state from the server. */
export async function getPushStatus(userId) {
  if (!userId) return { push_enabled: false, has_subscription: false };
  if (skippedForTicketTab()) return { push_enabled: false, has_subscription: false };
  // R2 (APPUI-27) — the path names the MASTER id (the bearer's subject), and
  // only .online's own subscriptions count (?origin=online).
  const masterId = masterUserIdForPush();
  if (!masterId) return { push_enabled: false, has_subscription: false };
  try {
    const res = await fetchWithTimeout(`${MASTER_API}/notifications/push-status/${encodeURIComponent(masterId)}?origin=online`, {
      headers: authHeaders(),
    }, PUSH_FETCH_TIMEOUT_MS);
    if (!res.ok) return { push_enabled: false, has_subscription: false };
    return await res.json();
  } catch {
    return { push_enabled: false, has_subscription: false };
  }
}

/**
 * Compare browser push subscription against the server's record. Returns a
 * status string so callers can decide whether to show a re-enable banner.
 */
export async function checkSubscriptionHealth(userId) {
  if (!userId) return { status: 'unsupported' };
  if (!isPushSupported()) return { status: 'unsupported' };
  if (skippedForTicketTab()) return { status: 'needs_account_sign_in' };
  if (Notification.permission === 'denied') return { status: 'not_permitted' };

  try {
    const reg = await navigator.serviceWorker.ready;
    const browserSub = await reg.pushManager.getSubscription();
    const backend = await getPushStatus(userId);
    const backendHas = !!(backend && (backend.has_subscription || backend.push_enabled));

    if (!browserSub && !backendHas) return { status: 'no_subscription' };

    // Silent re-sync when the browser has a sub but the server doesn't.
    if (browserSub && !backendHas) {
      try {
        const res = await fetchWithTimeout(`${MASTER_API}/notifications/push-subscribe`, {
          method: 'POST',
          headers: authHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify({
            subscription: browserSub.toJSON(),
            origin: 'online',
          }),
        }, PUSH_FETCH_TIMEOUT_MS);
        if (res.ok) return { status: 'resynced' };
      } catch (e) {
        console.warn('[push] resync failed:', e);
      }
      return { status: 'error' };
    }

    if (!browserSub && backendHas) return { status: 'needs_resubscribe' };
    return { status: 'healthy' };
  } catch (e) {
    console.warn('[push] checkSubscriptionHealth failed:', e);
    return { status: 'error' };
  }
}

/**
 * 2026-10-28 - true only when this browser can show a local notification now:
 * a service worker, a Notification API, and permission granted. iOS Safari /
 * Chrome iOS / Firefox iOS tabs (not an installed PWA) and some Android
 * WebViews have a service worker but NO window.Notification, and the bare
 * `Notification.permission` read threw a ReferenceError there. notify.yourTurn
 * runs in a GameHUD effect while the page is hidden, so that throw replaced
 * the table view with "Table display error - tap to reload table" on the
 * player's own turn (auth_events: 21 "[render] Can't find variable:
 * Notification" / "Notification is not defined", 18 of them during the 10-25
 * qualifier). Never throws.
 */
export function localNotificationsAllowed() {
  try {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return false;
    if (typeof window === 'undefined' || !('Notification' in window)) return false;
    if (typeof Notification === 'undefined') return false;
    return Notification.permission === 'granted';
  } catch {
    return false;
  }
}

/**
 * Fire a local (non-server) notification immediately.
 * 2026-10-28 - best-effort: never throws (localNotificationsAllowed) and never
 * leaves a rejected promise (showNotification rejects when permission was
 * revoked after the check).
 */
export function showLocalNotification(title, body, url = '/') {
  try {
    if (!localNotificationsAllowed()) return;
    navigator.serviceWorker.ready.then((reg) => reg.showNotification(title, {
      body,
      icon: '/poker-icon-192.svg',
      badge: '/poker-icon-192.svg',
      tag: 'poker-' + Date.now(),
      data: { url },
      vibrate: [200, 100, 200],
    })).catch((e) => {
      try { console.warn('[push] local notification not shown:', e && e.message); } catch { /* ignore */ }
    });
  } catch { /* a local notification is best-effort */ }
}

export function scheduleNotification(title, body, delayMs, url = '/') {
  // 2026-10-28 - same guard (this read the bare global too).
  if (!localNotificationsAllowed()) return;
  setTimeout(() => showLocalNotification(title, body, url), delayMs);
}

export const notify = {
  yourTurn: () => showLocalNotification('Your Turn!', "It's your turn to act — don't timeout!", '/'),
  tournamentStart: (name) =>
    showLocalNotification('Tournament Starting!', `${name} is about to begin. Get to your seat!`, '/'),
  dailyBonus: () =>
    showLocalNotification('Daily Bonus Ready! 🎁', 'Claim your free chips — come back to the table.', '/'),
  friendOnline: (name) =>
    showLocalNotification(`${name} is online`, 'Your friend just logged in and is looking for a game.', '/'),
  sessionEnd: (net) =>
    showLocalNotification(
      net >= 0 ? `+${net.toLocaleString()} chips! 🎉` : 'Session ended',
      net >= 0 ? 'Great session! Your recap is ready.' : 'Tough session. Review your recap for insights.',
      '/'
    ),
};
