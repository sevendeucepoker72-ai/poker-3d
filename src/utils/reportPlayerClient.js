/**
 * The .online report socket client (2026-12-11, player discipline step 7,
 * P7-SPEC.md section 7). PURE: no socket.io import. It takes the app's socket
 * getter (services/socketService.js getSocket: null before the first connect
 * and after disconnectFromServer), so tests drive it with a fake socket. The
 * app's instance is services/reportPlayerService.js.
 *
 * - getReportConfig(): {enabled:false} at once (nothing emitted, nothing
 *   cached) without a connected socket. Else
 *   socket.timeout(5000).emit('getReportConfig', {}, (err, frame) => ...)
 *   (socket.io v4 timeout acks put the error FIRST). An enabled answer is
 *   cached per socket id for 5 minutes; an older poker-server never answers,
 *   so the timeout gives {enabled:false} and every report entry stays hidden.
 *   b5-fix F24 (2026-12-11): a disabled answer (switch off, a timeout, or a
 *   socket that is not signed in YET: .online signs in with oauthLogin after
 *   every connect) is NEVER cached, so the next card / replay asks again and
 *   a reconnect race cannot hide Report for 5 minutes.
 * - sendReport(payload): REPORT_RETRY at once without a connected socket.
 *   Else socket.timeout(15000).emit('reportPlayer', payload, ...). A timeout
 *   gives REPORT_RETRY. Never queued for later: a report is not a game action
 *   (emitPlayerAction is not used) and is never re-sent on its own.
 *
 * The server's reportConfigResult / reportPlayerResult events are not
 * listened to: the acks carry the same answers.
 */
import { normalizeReportConfig, normalizeReportResult } from './reportPlayer.js';

export const REPORT_CONFIG_TIMEOUT_MS = 5000;
export const REPORT_SEND_TIMEOUT_MS = 15000;
export const REPORT_CONFIG_CACHE_MS = 5 * 60 * 1000;

const off = () => ({ enabled: false, sections: [] });

export function createReportClient(getSocketFn, { now = () => Date.now() } = {}) {
  let cache = null; // { socketId, at, config }
  let inflight = null; // { socketId, promise }

  function liveSocket() {
    try {
      const s = typeof getSocketFn === 'function' ? getSocketFn() : null;
      return s && s.connected === true && typeof s.timeout === 'function' ? s : null;
    } catch {
      return null;
    }
  }

  function getReportConfig() {
    const s = liveSocket();
    if (!s) return Promise.resolve(off());
    const socketId = s.id == null ? null : String(s.id);
    if (cache && cache.socketId === socketId && now() - cache.at < REPORT_CONFIG_CACHE_MS) {
      return Promise.resolve(cache.config);
    }
    if (inflight && inflight.socketId === socketId) return inflight.promise;
    const promise = new Promise((resolve) => {
      let done = false;
      try {
        s.timeout(REPORT_CONFIG_TIMEOUT_MS).emit('getReportConfig', {}, (err, frame) => {
          if (done) return;
          done = true;
          const config = err ? off() : normalizeReportConfig(frame);
          if (config.enabled === true) cache = { socketId, at: now(), config };
          resolve(config);
        });
      } catch {
        if (!done) { done = true; resolve(off()); }
      }
    });
    inflight = { socketId, promise };
    promise.then(() => { if (inflight && inflight.promise === promise) inflight = null; });
    return promise;
  }

  function sendReport(payload) {
    const s = liveSocket();
    if (!s || !payload || typeof payload !== 'object') return Promise.resolve(normalizeReportResult(null, true));
    return new Promise((resolve) => {
      let done = false;
      try {
        s.timeout(REPORT_SEND_TIMEOUT_MS).emit('reportPlayer', payload, (err, res) => {
          if (done) return;
          done = true;
          resolve(normalizeReportResult(res, err));
        });
      } catch (e) {
        if (!done) { done = true; resolve(normalizeReportResult(null, e || true)); }
      }
    });
  }

  /** Tests only: forget the cached answer. */
  function forgetReportConfig() {
    cache = null;
    inflight = null;
  }

  return { getReportConfig, sendReport, forgetReportConfig };
}
