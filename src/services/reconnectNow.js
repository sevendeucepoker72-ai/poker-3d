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
 *    (fold / call / I'm back), and when nothing at all was heard for a while:
 *    6 s while a hand is played at his table (a turn is only 20 s long), else
 *    24 s (a live connection carries a ping every 20 s).
 *    A living line must never be cut for being slow: the wait is three of its
 *    own round trips, and whoever asks can say "not yet" (`notYet`).
 */

/** A try that began less than this ago is as good as a new one: it is left alone. */
export const TRY_GRACE_MS = 3_000;
/** Longest pause between two tries (it grew to 20 s). 60 tries keep the whole effort at about 5 minutes. */
export const RECONNECT_DELAY_MAX_MS = 5_000;
export const RECONNECT_ATTEMPTS = 60;
/** Nothing at all heard for this long on a connection that carries a ping every 20 s: ask. */
export const QUIET_MS = 24_000;
/** The same while a hand is being played at his table, or cards come within half a minute: his turn may have begun on the other side. */
export const QUIET_IN_HAND_MS = 6_000;
/** No answer in this long: the connection is dead. On a slow line three of its round trips, at most ANSWER_MAX_MS. */
export const ANSWER_MS = 4_000;
export const ANSWER_MAX_MS = 12_000;
/** Heard only this soon after the question: it may have been waiting in the phone (a slow one reads for a second or more), so it is asked once more. */
export const FIRST_MOMENT_MS = 2_000;

/**
 * The question: "let me into a room that does not exist". socket.io itself refuses it at once
 * ("Invalid namespace", some 50 bytes), on every version of the server and before any game code,
 * so the answer moves nothing in this app. (The table's state, asked for while the result of a
 * hand was up, ran its banner, its confetti and his hand count a second time; the table list is
 * 10 KB.) A namespace with this name must never exist on the server.
 */
export const QUESTION = '0/are-you-there,';
export function askServer(sock) {
  const engine = sock && sock.io && sock.io.engine;
  if (!engine || typeof engine.write !== 'function') return false; // another client version: nothing asked, nothing cut
  engine.write(QUESTION);
  return true;
}

/** While the sign of life of a new connection is on its way: look this often whether the page itself runs. */
const BEAT_MS = 100;

const tries = new WeakMap(); // Manager -> { at: when the try on the wire began (or last got an answer), opened: this page had a connection, beforeTry, ran / beatAt / beats: see roundTripOf }

/**
 * Once per socket, right after `io(...)`: remembers when each try began.
 * `beforeTry` runs before every try, socket.io's own ('reconnect_attempt') and
 * a fresh one of ours (the caller refreshes the handshake's sign-in token there).
 */
export function watchTries(sock, { beforeTry = null, now = Date.now, later = setTimeout } = {}) {
  const mgr = sock && sock.io;
  if (!mgr || typeof mgr.on !== 'function' || tries.has(mgr)) return;
  const t = { at: now(), opened: false, beforeTry, ran: 0, beatAt: 0, beats: null };
  tries.set(mgr, t);
  mgr.on('reconnect_attempt', () => { t.at = now(); prepare(t); });
  // (the server just answered on this try: it gets its TRY_GRACE_MS from here)
  mgr.on('open', () => {
    t.opened = true;
    t.at = now();
    t.beatAt = t.at;
    t.ran = 0;
    const mine = { left: ANSWER_MAX_MS / BEAT_MS };
    t.beats = mine;
    const beat = () => {
      if (t.beats !== mine) return;
      countBeat(t, now());
      if ((mine.left -= 1) > 0) later(beat, BEAT_MS);
    };
    later(beat, BEAT_MS);
  });
}
function countBeat(t, at) {
  t.ran += Math.min(Math.max(0, at - t.beatAt), 3 * BEAT_MS);
  t.beatAt = at;
}
/**
 * In 'connect': how long this line takes there and back (the engine was open, then the server's
 * word came). Only time in which the page really ran: a phone that is busy drawing its first
 * screen reads that word a second or two late, which says nothing about the line.
 */
export function roundTripOf(sock, now = Date.now) {
  const t = sock && sock.io ? tries.get(sock.io) : null;
  if (!t || !t.beats) return 0;
  countBeat(t, now());
  t.beats = null;
  return t.ran;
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
  if (t) t.at = now();
  // disconnect() ends the pause (or the stale try) and resets it; connect() opens at once.
  // What was emitted meanwhile stays buffered and goes out on 'connect'.
  sock.disconnect();
  prepare(t); // (after the 'disconnect' listeners: what the page learns there belongs into the handshake)
  sock.connect();
  return 'fresh';
}

/**
 * "Connected" but dead. `ask()` sends a question the server always answers (askServer) and
 * returns true (false = nothing to ask with). `dead()` is called when neither the
 * answer nor anything else arrived.
 *   opened(engine, roundTripMs)  on every 'connect': follow this connection's packets
 *   check()   the app came to the front / the network is back: ask now
 *   sent()    something the server always answers just went out: no answer to it means the same
 *   tick()    every few seconds: ask when it has been quiet too long (`quietMs()`)
 * `notYet(silentMs, waitMs)` true = do not cut it yet, ask again (silent since the first unanswered question).
 */
export function createAliveCheck({
  ask, dead, connected, visible, notYet = () => false, now = Date.now, later = setTimeout,
  quietMs = () => QUIET_MS, answerMs = ANSWER_MS,
}) {
  let engine = null;
  let heardAt = 0;
  let asked = null;
  let silentFrom = 0;
  let waitMs = answerMs;
  const heard = () => { heardAt = now(); silentFrom = 0; };

  function opened(next, roundTripMs = 0) {
    asked = null;
    heard();
    waitMs = Math.max(answerMs, Math.min(3 * roundTripMs, ANSWER_MAX_MS));
    if (!next || next === engine) return;
    try { if (engine && engine.off) engine.off('packet', heard); } catch { /* ignore */ }
    engine = next;
    try { engine.on('packet', heard); } catch { engine = null; }
  }

  function wait(again) {
    const mine = { at: now(), engine, again, waitMs };
    asked = mine;
    if (!silentFrom) silentFrom = mine.at;
    // The short second wait lets an answer that already arrived be read first
    // (a busy page can run the timer before it).
    later(() => later(() => judge(mine), 250), waitMs);
  }

  function judge(mine) {
    // (He taps again because nothing happens: a later question never ends the wait of an earlier one.)
    if (asked === mine) asked = null;
    if (engine !== mine.engine || !connected() || !visible()) return;  // (hidden: asked again when he is back)
    if (now() - mine.at > mine.waitMs + 2_000) { check(); return; }    // the page itself was asleep: ask again
    if (heardAt < mine.at) {
      if (notYet(now() - silentFrom, mine.waitMs)) check(mine.again);
      else dead();
      return;
    }
    // Heard, but only in the first moment: a phone that wakes up first reads what
    // was still waiting in it. Asked once more; a live connection answers that too.
    if (!mine.again && heardAt - mine.at < FIRST_MOMENT_MS) check(true);
  }

  function check(again = false) {
    if (asked || !engine || !connected() || !visible()) return false;
    let sending = false;
    try { sending = ask() === true; } catch { sending = false; }
    if (!sending) return false;
    wait(again);
    return true;
  }

  function sent() {
    if (engine && connected()) wait(false);
  }

  function tick() {
    if (!asked && engine && connected() && visible() && now() - heardAt >= quietMs()) check();
  }

  return { opened, check, sent, tick };
}
