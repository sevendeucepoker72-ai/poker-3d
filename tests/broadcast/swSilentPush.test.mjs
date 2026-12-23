// Platform sweep 2 (2026-12-23, x-web-player-other-2; mirrors the player web
// SW fix): public/sw.js must not pass a vibrate pattern with a silent push.
// Chromium throws "Silent notifications must not specify vibration patterns"
// from showNotification, so that push was never shown. A normal push keeps
// its vibrate pattern (the payload's, else [200, 100, 200]).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SRC = fs.readFileSync(path.join(ROOT, 'public/sw.js'), 'utf8');
const ORIGIN = 'https://americanpubpoker.online';

function loadWorker() {
  const handlers = {};
  const shown = [];
  const self = {
    location: { origin: ORIGIN },
    addEventListener: (ev, fn) => { handlers[ev] = fn; },
    registration: {
      showNotification: async (title, options) => {
        // The browser rule the fix is for: a silent notification with a vibrate pattern throws.
        if (options.silent && options.vibrate !== undefined) {
          throw new TypeError('Silent notifications must not specify vibration patterns.');
        }
        shown.push({ title, options });
      },
    },
    clients: { claim: async () => {} },
    skipWaiting: () => {},
  };
  const ctx = vm.createContext({
    self,
    caches: { open: async () => ({}), keys: async () => [], delete: async () => true, match: async () => undefined },
    fetch: async () => ({ ok: true, clone() { return this; } }),
    clients: self.clients,
    URL,
    Response: { error: () => ({ error: true }) },
    console: { info: () => {}, log: () => {}, warn: () => {}, error: () => {} },
    atob,
  });
  vm.runInContext(SRC, ctx, { filename: 'sw.js' });
  return { handlers, shown };
}

async function push(w, payload) {
  let pending = null;
  w.handlers.push({
    data: { json: () => payload, text: () => JSON.stringify(payload) },
    waitUntil: (p) => { pending = p; },
  });
  await pending;
}

test('a silent push is shown, with no vibrate key', async () => {
  const w = loadWorker();
  await push(w, { title: 'Table update', body: 'Jamie T. joined', silent: true, vibrate: [100, 50, 100] });
  assert.equal(w.shown.length, 1);
  const { options } = w.shown[0];
  assert.equal(options.silent, true);
  assert.ok(!('vibrate' in options), 'no vibrate key on a silent notification');
  assert.equal(options.body, 'Jamie T. joined');
});

test('a normal push keeps its vibrate pattern (payload first, else the default)', async () => {
  const w = loadWorker();
  await push(w, { title: 'Your turn', body: 'Action on you' });
  await push(w, { title: 'Your turn', body: 'Action on you', vibrate: [300] });
  assert.equal(w.shown.length, 2);
  assert.equal(w.shown[0].options.silent, false);
  assert.deepEqual(Array.from(w.shown[0].options.vibrate), [200, 100, 200]);
  assert.deepEqual(Array.from(w.shown[1].options.vibrate), [300]);
});
