/**
 * useWakeLock — request Screen Wake Lock while active so the phone
 * doesn't sleep mid-turn. PWA audit #9: without this, an idle phone
 * locks during a long decision, which drops the socket and auto-folds
 * you. Pokerstars mobile + every other poker app on mobile uses this.
 *
 * Browser support: Chrome/Edge 84+, Safari 16.4+. Falls back to no-op
 * on unsupported browsers (no throw).
 *
 * Usage:
 *   useWakeLock(isMyTurn);  // acquires while true, releases on false
 */

import { useEffect, useRef } from 'react';

export default function useWakeLock(active) {
  const lockRef = useRef(null);

  useEffect(() => {
    if (typeof navigator === 'undefined') return;
    if (!('wakeLock' in navigator)) return; // unsupported browser — no-op

    let cancelled = false;
    let asking = false;  // one request at a time: a second lock would never be given back

    async function acquire() {
      if (cancelled || asking) return;
      if (lockRef.current) return;
      asking = true;
      try {
        const lock = await navigator.wakeLock.request('screen');
        if (cancelled) { try { await lock.release(); } catch {} return; }
        lockRef.current = lock;
        lock.addEventListener('release', () => { if (lockRef.current === lock) lockRef.current = null; });
      } catch (err) {
        // Common reasons: document hidden, permission denied.
        // Silent — caller has no way to resolve, and the app still works
        // without a lock; only UX impact is possible screen sleep.
      } finally {
        asking = false;
      }
    }

    function release() {
      const l = lockRef.current;
      lockRef.current = null;
      if (l) { try { l.release?.(); } catch {} }
    }

    // Re-acquire after visibility returns (browser auto-releases locks
    // when the document is hidden; the release fires silently).
    const onVisibility = () => {
      if (document.visibilityState === 'visible' && active) acquire();
    };

    if (active) {
      acquire();
      document.addEventListener('visibilitychange', onVisibility);
      // 2027-01-01 — and at every tap while there is none: one refusal (Safari gives it only right
      // after a tap), or the system taking it away, used to be final for as long as `active` stays
      // true, a whole tournament now. 'pointerup', not 'pointerdown': for a touch the browser
      // counts a user action only from there. acquire() does nothing while a lock is held.
      document.addEventListener('pointerup', acquire, { passive: true });
    }

    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVisibility);
      document.removeEventListener('pointerup', acquire);
      release();
    };
  }, [active]);
}
