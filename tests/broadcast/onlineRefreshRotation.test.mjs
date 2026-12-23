// 2026-12-22 (platform sweep 2) - p3d-app-1, the .online sign-in: a second
// .online tab rotates the SHARED refresh token (its boot, scheduler or
// reconnect refresh); the first tab later re-presented its stale in-memory
// copy, got invalid_grant past the auth-server's 10 s rotation grace, and
// signed every tab out. The in-lock "a sibling rotated it" guard read
// player-web's key names ('oauth_refresh_token', ...), which .online never
// writes, so it never ran. It reads the .online keys now, and only takes the
// stored token when the stored sign-in is provably the same account (never
// another account's sign-in on a shared browser). refreshNow (tab resume) now
// applies its answer too, so the store never keeps a consumed token.
// node:test, no dependency; loads the REAL authService + authScheduler (the
// gameStore import is redirected to a tiny fake store; `import.meta.env` is
// the build's, so it reads as an empty object here).
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

const SRC_DIR = new URL('../../src/', import.meta.url);
const FAKE_STORE_URL = `data:text/javascript,${encodeURIComponent('export const useGameStore = globalThis.__fakeGameStore;')}`;
registerHooks({
  resolve(specifier, context, next) {
    if (/\/store\/gameStore(\.js)?$/.test(specifier) && String(context.parentURL || '').startsWith(SRC_DIR.href)) {
      return { url: FAKE_STORE_URL, shortCircuit: true };
    }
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
globalThis.window = {
  localStorage: local,
  sessionStorage: session,
  location: { origin: 'https://americanpubpoker.online', href: 'https://americanpubpoker.online/', pathname: '/', search: '', hash: '' },
  addEventListener() {},
  removeEventListener() {},
  dispatchEvent() { return true; },
};
globalThis.localStorage = local;
globalThis.sessionStorage = session;
globalThis.document = { hidden: false, addEventListener() {}, removeEventListener() {} };
const storeState = {};
globalThis.__fakeGameStore = {
  getState: () => storeState,
  setState: (p) => { Object.assign(storeState, typeof p === 'function' ? p(storeState) : p); },
};

const AS = await import(new URL('services/authService.js', SRC_DIR).href);
const SCH = await import(new URL('services/authScheduler.js', SRC_DIR).href);

const b64url = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const idTokenFor = (sub) => `${b64url({ alg: 'RS256', typ: 'JWT' })}.${b64url({ sub })}.sig`;
const UID = '0b1c2d3e-4f50-4617-8899-aabbccddeeff'; // the tab's account (fake)
const OTHER = '9a8b7c6d-5e4f-4321-8765-0fedcba98765'; // another account on a shared browser (fake)
const MIN = 60 * 1000;

let posts = [];
let answer = null;
globalThis.fetch = async (url, init = {}) => {
  if (String(url).endsWith('/token')) {
    posts.push(Object.fromEntries(new URLSearchParams(String(init.body))));
    return { ok: true, status: 200, json: async () => answer };
  }
  return { ok: true, status: 200, json: async () => ({}) };
};

// The browser's stored sign-in (keep me signed in: localStorage).
function storeSignIn({ rt, at, expiresAt, sub }) {
  local.setItem('poker_oauth_refresh', rt);
  local.setItem('poker_oauth_access', at);
  local.setItem('poker_token_expiry', String(expiresAt));
  local.setItem('poker_oauth_id_token', idTokenFor(sub));
}

beforeEach(() => {
  local.clear();
  session.clear();
  for (const k of Object.keys(storeState)) delete storeState[k];
  posts = [];
  answer = { access_token: 'at-new', refresh_token: 'rt-new', id_token: idTokenFor(UID), expires_in: 900 };
});

test('a sibling rotated it, its access token still fresh: the stored tokens, no network call', async () => {
  storeSignIn({ rt: 'rt-2', at: 'at-2', expiresAt: Date.now() + 10 * MIN, sub: UID });
  const out = await AS.refreshAccessToken('rt-1', { masterUserId: UID });
  assert.equal(posts.length, 0, 'the consumed rt-1 is never re-presented');
  assert.equal(out.refresh_token, 'rt-2');
  assert.equal(out.access_token, 'at-2');
  assert.ok(out.expires_in > 9 * 60 && out.expires_in <= 10 * 60);
  assert.equal(local.getItem('poker_auth_token'), 'at-2', 'the primary bearer follows');
});

test('a sibling rotated it, its access token near expiry: refreshes with the STORED token', async () => {
  storeSignIn({ rt: 'rt-2', at: 'at-2', expiresAt: Date.now() - MIN, sub: UID });
  const out = await AS.refreshAccessToken('rt-1', { masterUserId: UID });
  assert.equal(posts.length, 1);
  assert.equal(posts[0].refresh_token, 'rt-2');
  assert.equal(out.refresh_token, 'rt-new');
  assert.equal(local.getItem('poker_oauth_refresh'), 'rt-new');
});

test("another account's stored sign-in is never taken: the handed token is used, as before", async () => {
  storeSignIn({ rt: 'rt-other', at: 'at-other', expiresAt: Date.now() + 10 * MIN, sub: OTHER });
  await AS.refreshAccessToken('rt-1', { masterUserId: UID });
  assert.equal(posts.length, 1);
  assert.equal(posts[0].refresh_token, 'rt-1');
});

test('no account to compare (an unknown caller): the handed token is used, as before', async () => {
  storeSignIn({ rt: 'rt-2', at: 'at-2', expiresAt: Date.now() + 10 * MIN, sub: UID });
  await AS.refreshAccessToken('rt-1');
  assert.equal(posts.length, 1);
  assert.equal(posts[0].refresh_token, 'rt-1');
});

test('the boot (handed token = the stored one): a normal refresh', async () => {
  storeSignIn({ rt: 'rt-1', at: 'at-1', expiresAt: Date.now() + 10 * MIN, sub: UID });
  const out = await AS.refreshAccessToken('rt-1');
  assert.equal(posts.length, 1);
  assert.equal(posts[0].refresh_token, 'rt-1');
  assert.equal(out.refresh_token, 'rt-new');
});

test('refreshNow (tab resume) applies its answer: the store holds the rotated token', async () => {
  storeSignIn({ rt: 'rt-1', at: 'at-1', expiresAt: Date.now() + 2 * MIN, sub: UID });
  Object.assign(storeState, { oauthRefreshToken: 'rt-1', oauthIdToken: idTokenFor(UID), oauthAccessToken: 'at-1' });
  const out = await SCH.refreshNow();
  assert.equal(out.refresh_token, 'rt-new');
  assert.equal(storeState.oauthRefreshToken, 'rt-new', 'never the consumed rt-1');
  assert.equal(storeState.oauthAccessToken, 'at-new');
  assert.equal(local.getItem('poker_oauth_refresh'), 'rt-new');
});

test('two tabs: B rotated first, A (stale store copy) refreshes with the stored token and keeps it', async () => {
  // tab B's rotation is in the browser; tab A's store still holds rt-1
  storeSignIn({ rt: 'rt-2', at: 'at-2', expiresAt: Date.now() - MIN, sub: UID });
  Object.assign(storeState, { oauthRefreshToken: 'rt-1', oauthIdToken: idTokenFor(UID), oauthAccessToken: 'at-1' });
  await SCH.refreshNow();
  assert.equal(posts.length, 1);
  assert.equal(posts[0].refresh_token, 'rt-2', 'A presents B\'s rotated token, never its consumed rt-1');
  assert.equal(storeState.oauthRefreshToken, 'rt-new');
});
