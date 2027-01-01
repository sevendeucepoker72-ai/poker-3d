/**
 * Getting the connection back at once (2027-01-01, league audit of five nights;
 * owner: "Fix all"). Pure: no imports, so tests/broadcast/reconnectNow.test.mjs
 * runs it against the real socket.io-client.
 *
 * Two things cost a player his turn:
 *
 * 1. THE WAIT. After a drop socket.io tries again after a pause that grows with
 *    every miss (it grew to 20 s). `socket.connect()` does NOTHING while that
 *    pause runs, so "the phone is awake again" / "the network is back" / the
 *    Retry button all sat it out: measured 3 to 20 s, a fresh try answers at
 *    once. `reconnectNow` starts that fresh try, on the SAME socket instance
 *    (every game listener is bound to it: forceReconnectSameInstance).
 *
 * 2. CONNECTED BUT DEAD. A phone that slept or changed networks often still
 *    shows an open connection: nothing arrives, nothing is sent, and the engine
 *    only gives up 65 s after the last ping. In those five nights 36 turns ran
 *    out on such a connection. `createAliveCheck` finds out in about 4 s: when
 *    the app comes back to the front, after a tap the server always answers
 *    (fold / call / I'm back), and when nothing at all was heard for 24 s (a
 *    live connection carries a ping every 20 s).
 */

/** A try that began less than this ago is as good as a new one: it is left alone. */
export const TRY_GRACE_MS = 3_000;
/** Longest pause between two tries (it grew to 20 s). 60 tries keep the whole effort at about 5 minutes. */
export const RECONNECT_DELAY_MAX_MS = 5_000;
export const RECONNECT_ATTEMPTS = 60;
/** Nothing at all heard for this long on a connection that carries a ping every 20 s: ask. */
export const QUIET_MS = 24_000;
/** No answer in this long: the connection is dead. */
export const ANSWER_MS = 4_000;
/** Heard only this soon after the question: it may have been waiting in the phone, so it is asked once more. */
export const FIRST_MOMENT_MS = 300;

const tries = new WeakMap(); // Manager -> { at: when the try on the wire began, opened: this page had a connection, beforeTry }

/**
 * Once per socket, right after `io(...)`: remembers when each try began.
 * `beforeTry` runs before every try, socket.io's own ('reconnect_attempt') and
 * a fresh one of ours (the caller refreshes the handshake's sign-in token there).
 */
export function watchTries(sock, { beforeTry = null, now = Date.now } = {}) {
  const mgr = sock && sock.io;
  if (!mgr || typeof mgr.on !== 'function' || tries.has(mgr)) return;
  const t = { at: now(), opened: false, beforeTry };
  tries.set(mgr, t);
  mgr.on('reconnect_attempt', () => { t.at = now(); prepare(t); });
  mgr.on('open', () => { t.opened = true; });
}
function prepare(t) {
  try { if (t && t.beforeTry) t.beforeTry(); } catch { /* the try still runs */ }
}

/**
 * Connect now. 'fresh' = a new try began; 'on_the_wire' = one that only just
 * began (or the page's very first, which may take long on a slow phone) goes on;
 * 'connected' / 'none' = nothing to do. With `evenIfConnected` a connection that
 * is known to be dead is dropped first.
 */
export function reconnectNow(sock, { evenIfConnected = false, now = Date.now } = {}) {
  if (!sock) return 'none';
  if (sock.connected && !evenIfConnected) return 'connected';
  const mgr = sock.io;
  const state = mgr && mgr._readyState;
  if (typeof state !== 'string') { sock.connect(); return 'fresh'; } // another client version: as before
  const t = tries.get(mgr);
  if (!sock.connected && (state === 'opening' || state === 'open')
      && t && (!t.opened || now() - t.at < TRY_GRACE_MS)) return 'on_the_wire';
  prepare(t);
  if (t) t.at = now();
  // disconnect() ends the pause (or the stale try) and resets it; connect() opens at once.
  // What was emitted meanwhile stays buffered and goes out on 'connect'.
  sock.disconnect();
  sock.connect();
  return 'fresh';
}

/**
 * "Connected" but dead. `ask()` sends a question the server always answers and
 * returns true, or returns false when there is nothing to ask for (no table on
 * screen). `dead()` is called when neither the answer nor anything else arrived.
 *   opened(engine)  on every 'connect': follow this connection's packets
 *   check()         the app came to the front / the network is back: ask now
 *   sent()          something the server always answers just went out: no answer
 *                   to it means the same
 *   tick()          every few seconds: ask when it has been quiet too long
 */
export function createAliveCheck({
  ask, dead, connected, visible, now = Date.now, later = setTimeout, quietMs = QUIET_MS, answerMs = ANSWER_MS,
}) {
  let engine = null;
  let heardAt = 0;
  let asked = null;
  const heard = () => { heardAt = now(); };

  function opened(next) {
    asked = null;
    heardAt = now();
    if (!next || next === engine) return;
    try { if (engine && engine.off) engine.off('packet', heard); } catch { /* ignore */ }
    engine = next;
    try { engine.on('packet', heard); } catch { engine = null; }
  }

  function wait(mine) {
    asked = mine;
    // The short second wait lets an answer that already arrived be read first
    // (a busy page can run the timer before it).
    later(() => later(() => judge(mine), 250), answerMs);
  }

  function judge(mine) {
    if (asked !== mine) return;
    asked = null;
    if (engine !== mine.engine || !connected() || !visible()) return;  // (hidden: asked again when he is back)
    if (now() - mine.at > answerMs + 2_000) { check(); return; }       // the page itself was asleep: ask again
    if (heardAt < mine.at) { dead(); return; }
    // Heard, but only in the first moment: a phone that wakes up first reads what
    // was still waiting in it. Asked once more; a live connection answers that too.
    if (!mine.again && heardAt - mine.at < FIRST_MOMENT_MS) check(true);
  }

  function check(again = false) {
    if (asked || !engine || !connected() || !visible()) return false;
    const mine = { at: now(), engine, again };
    let sending = false;
    try { sending = ask() === true; } catch { sending = false; }
    if (!sending) return false;
    wait(mine);
    return true;
  }

  function sent() {
    if (engine && connected()) wait({ at: now(), engine, again: false });
  }

  function tick() {
    if (!asked && engine && connected() && visible() && now() - heardAt >= quietMs) check();
  }

  return { opened, check, sent, tick };
}
