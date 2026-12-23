// 2026-12-22 (platform sweep 2) - p3d-app-3, the .online client data sync:
// the account's saved clientData (player notes, career, settings) arrives one
// round trip AFTER hydration (playerProgress carries none; App asks
// loadProgress). A sync in that window (the 30 s tick, or the phone
// backgrounding the app) sent a fresh tab's EMPTY blob, and the server's
// top-level JSONB merge replaced the account's clientData with it. Nothing
// syncs now until the server has answered (any answer); a sign-out gates the
// next account again; App asks again if the answer never came.
// node:test, no dependency; loads the REAL persistenceService (its socket /
// store / settings imports are redirected to tiny fakes) + static guards.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';

const SRC_DIR = new URL('../../src/', import.meta.url);
const PS_URL = new URL('services/persistenceService.js', SRC_DIR).href;
const fake = (code) => `data:text/javascript,${encodeURIComponent(code)}`;
const FAKES = {
  './socketService': fake('export const getSocket = () => globalThis.__fakeSocket;'),
  '../store/progressStore': fake('export const useProgressStore = { getState: () => globalThis.__fakeProgress };'),
  '../store/gameStore': fake('export const useGameStore = { getState: () => ({ isLoggedIn: true }) };'),
  './settingsPrefs': fake([
    'export const applyServerPreferences = () => {};',
    'export const applySettingsToDocument = () => {};',
    'export const loadSettings = () => ({});',
    "export const SETTINGS_EVENT = 'poker:settings-changed';",
  ].join('\n')),
};
registerHooks({
  resolve(specifier, context, next) {
    if (context.parentURL === PS_URL && FAKES[specifier]) return { url: FAKES[specifier], shortCircuit: true };
    return next(specifier, context);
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
globalThis.sessionStorage = memStore();
globalThis.window = { sessionStorage: globalThis.sessionStorage, dispatchEvent() { return true; }, addEventListener() {}, removeEventListener() {} };
let emits = [];
globalThis.__fakeSocket = { connected: true, emit: (ev, data) => { emits.push({ ev, data }); } };
globalThis.__fakeProgress = { progress: { id: 'p-1', hydrated: true, stats: {} }, setProgress() {} };

const PS = await import(PS_URL);
const saves = () => emits.filter((e) => e.ev === 'saveProgress');

beforeEach(() => {
  emits = [];
  globalThis.sessionStorage.clear();
  PS.resetSyncState();
});

test('hydrated but the account blob has not come back: nothing is sent (never an empty blob)', () => {
  assert.equal(PS.clientDataRestoreSettled(), false);
  PS.syncToServerNow();
  assert.equal(saves().length, 0);
  globalThis.sessionStorage.setItem('app_poker_settings', '{"x":1}');
  PS.syncToServerNow();
  assert.equal(saves().length, 0, 'not even a partial blob');
});

test('after the restore, the merged blob (server notes + local keys) is sent', () => {
  globalThis.sessionStorage.setItem('app_poker_settings', '{"x":1}');
  PS.restoreClientDataFromServer({ app_poker_player_notes: 'Jamie T.: tight', app_poker_settings: '{"x":0}' });
  assert.equal(PS.clientDataRestoreSettled(), true);
  PS.syncToServerNow();
  assert.equal(saves().length, 1);
  assert.deepEqual(saves()[0].data.stats.clientData, {
    app_poker_player_notes: 'Jamie T.: tight',
    app_poker_settings: '{"x":1}', // this tab's newer value is kept
  });
});

test('an answer with no blob (or a failure) settles it too; a sign-out gates the next account again', () => {
  PS.markClientDataRestoreSettled();
  globalThis.sessionStorage.setItem('app_poker_autoDeal', '1');
  PS.syncToServerNow();
  assert.equal(saves().length, 1);
  PS.resetSyncState();
  assert.equal(PS.clientDataRestoreSettled(), false);
  globalThis.sessionStorage.setItem('app_poker_autoDeal', '0');
  PS.syncToServerNow();
  assert.equal(saves().length, 1, 'gated again after the sign-out reset');
});

test('a server that sends stats.clientData with the progress settles it at initPersistence', () => {
  PS.initPersistence({ stats: { clientData: { app_poker_betSizes: '[2,3]' } } });
  assert.equal(PS.clientDataRestoreSettled(), true);
  assert.equal(globalThis.sessionStorage.getItem('app_poker_betSizes'), '[2,3]');
  // the playerProgress the server really sends (no stats) does not settle it
  PS.resetSyncState();
  PS.initPersistence({ chips: 100, hydrated: true });
  assert.equal(PS.clientDataRestoreSettled(), false);
});

test('a null blob (the server read failed, or the account has none) does not settle it', () => {
  PS.restoreClientDataFromServer(null);
  assert.equal(PS.clientDataRestoreSettled(), false);
  PS.syncToServerNow();
  assert.equal(saves().length, 0, 'a fresh tab never sends its empty blob on a null');
});

test('static: App settles on every progressLoaded answer, on a durableState blob only, and asks again', () => {
  const app = fs.readFileSync(new URL('App.jsx', SRC_DIR), 'utf8');
  const onLoaded = app.slice(app.indexOf('const onProgressLoaded = (result) => {'), app.indexOf("socket.on('progressLoaded', onProgressLoaded);"));
  assert.ok(/\} catch \{ \/\* best-effort \*\/ \}[\s\S]*markClientDataRestoreSettled\(\);\s*\};\s*$/.test(onLoaded), 'outside the try: any answer');
  // durableState sends clientData: null on a failed DB read too, so only a
  // real blob (restoreClientDataFromServer, which marks it) may open the gate.
  const onDurable = app.slice(app.indexOf("socket.on('durableState', (payload) => {"), app.indexOf('// Also hydrate the avatar store'));
  assert.ok(onDurable.length > 0);
  assert.ok(/if \(payload\?\.clientData && typeof payload\.clientData === 'object'\) \{\s*try \{ restoreClientDataFromServer\(payload\.clientData\); \}/.test(onDurable));
  assert.ok(!onDurable.includes('markClientDataRestoreSettled('), 'no direct settle on a null clientData');
  assert.ok(!onDurable.includes("'clientData' in payload"));
  assert.ok(/\} else if \(!clientDataRestoreSettled\(\)\) \{[\s\S]{0,400}?socket\.emit\('loadProgress', \{\}\);/.test(app));
  const ps = fs.readFileSync(new URL('services/persistenceService.js', SRC_DIR), 'utf8');
  const doSync = ps.slice(ps.indexOf('function _doSync() {'), ps.indexOf('export function resetSyncState()'));
  assert.ok(doSync.indexOf('if (progress.hydrated !== true) return;') < doSync.indexOf('if (!_clientDataRestoreSettled) return;'));
  assert.ok(doSync.indexOf('if (!_clientDataRestoreSettled) return;') < doSync.indexOf('_lastSyncHash = hash;'), 'gated before the dedupe hash is taken');
});
