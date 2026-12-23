// 2026-12-22 (platform sweep 2) - p3d-app-2, .online push: the push status
// path takes the MASTER id from the bearer's subject, and master ids are
// uuids. The old digits-only check (`/^\d+$/`, the same bug ON-14 fixed in
// refreshUserRolesFromMe) made it null for every signed-in player: the status
// always read "off" without asking the server (Settings could never turn push
// off), and every mount / resume re-subscribed, forcing push_enabled back on.
// node:test, no dependency; loads the REAL hook module (`import.meta.env` is
// the build's, so it reads as an empty object here) + a static guard.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';

const SRC_DIR = new URL('../../src/', import.meta.url);
registerHooks({
  resolve(specifier, context, next) {
    try {
      return next(specifier, context);
    } catch (err) {
      if (/^\.\.?\//.test(specifier) && !/\.[cm]?jsx?$/.test(specifier)) return next(`${specifier}.js`, context);
      throw err;
    }
  },
  load(url, context, next) {
    const out = next(url, context);
    if (url.startsWith(SRC_DIR.href) && out && out.source != null) {
      const src = String(out.source);
      if (src.includes('import.meta.env')) return { ...out, source: src.replaceAll('import.meta.env', '({})'), shortCircuit: true };
    }
    return out;
  },
});

const memStore = () => {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { m.set(k, String(v)); },
    removeItem: (k) => { m.delete(k); },
    clear: () => { m.clear(); },
  };
};
const local = memStore();
const session = memStore();
const NotificationStub = { permission: 'granted' };
globalThis.window = {
  localStorage: local,
  sessionStorage: session,
  location: { origin: 'https://americanpubpoker.online', href: 'https://americanpubpoker.online/', pathname: '/', search: '', hash: '' },
  PushManager: {},
  Notification: NotificationStub,
  addEventListener() {},
  removeEventListener() {},
};
globalThis.localStorage = local;
globalThis.sessionStorage = session;
globalThis.Notification = NotificationStub;
let browserSub = null;
Object.defineProperty(globalThis.navigator, 'serviceWorker', {
  configurable: true,
  value: { ready: Promise.resolve({ pushManager: { getSubscription: async () => browserSub } }) },
});

const P = await import(new URL('hooks/usePushNotifications.js', SRC_DIR).href);

const b64url = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const idTokenFor = (sub) => `${b64url({ alg: 'RS256', typ: 'JWT' })}.${b64url({ sub })}.sig`;
const UID = '0b1c2d3e-4f50-4617-8899-aabbccddeeff'; // fake master id

let calls = [];
let status = { push_enabled: true, has_subscription: true };
globalThis.fetch = async (url, init = {}) => {
  calls.push({ url: String(url), method: init.method || 'GET', auth: init.headers && init.headers.Authorization });
  if (String(url).includes('/notifications/push-status/')) return { ok: true, status: 200, json: async () => status };
  return { ok: true, status: 200, json: async () => ({ success: true }) };
};

beforeEach(() => {
  local.clear();
  session.clear();
  calls = [];
  browserSub = null;
  status = { push_enabled: true, has_subscription: true };
  // an OIDC sign-in: an opaque access token + the JWT id_token (the bearer)
  local.setItem('poker_auth_token', 'opaque-access-token');
  local.setItem('poker_oauth_id_token', idTokenFor(UID));
});

test('masterUserIdForPush: the uuid subject of the bearer; never a non-uuid', () => {
  assert.equal(P.masterUserIdForPush(), UID);
  local.setItem('poker_oauth_id_token', idTokenFor('12345'));
  assert.equal(P.masterUserIdForPush(), null, 'not a master id');
  local.removeItem('poker_oauth_id_token');
  assert.equal(P.masterUserIdForPush(), null, 'no JWT bearer');
});

test('getPushStatus asks the server with the uuid and returns its answer', async () => {
  status = { push_enabled: false, has_subscription: true };
  const s = await P.getPushStatus('42');
  assert.deepEqual(s, { push_enabled: false, has_subscription: true });
  assert.equal(calls.length, 1);
  assert.ok(calls[0].url.endsWith(`/notifications/push-status/${UID}?origin=online`), calls[0].url);
  assert.equal(calls[0].auth, `Bearer ${idTokenFor(UID)}`);
});

test('checkSubscriptionHealth: the server already has it -> healthy, no re-subscribe POST', async () => {
  browserSub = { toJSON: () => ({ endpoint: 'https://push.example.invalid/x' }) };
  const r = await P.checkSubscriptionHealth('42');
  assert.equal(r.status, 'healthy');
  assert.equal(calls.filter((c) => c.method === 'POST').length, 0, 'push_enabled is never forced back on');
});

test('checkSubscriptionHealth: the server really lacks it -> one silent re-sync', async () => {
  browserSub = { toJSON: () => ({ endpoint: 'https://push.example.invalid/x' }) };
  status = { push_enabled: false, has_subscription: false };
  const r = await P.checkSubscriptionHealth('42');
  assert.equal(r.status, 'resynced');
  assert.equal(calls.filter((c) => c.method === 'POST' && c.url.endsWith('/notifications/push-subscribe')).length, 1);
});

test('static: the digits-only master id check is gone from the push hook', () => {
  const src = fs.readFileSync(new URL('hooks/usePushNotifications.js', SRC_DIR), 'utf8');
  assert.ok(!src.includes("sub && /^\\d+$/.test(sub)"));
  assert.ok(src.includes('return masterIdForMe(oidcSubject(getHttpBearer()));'));
});
