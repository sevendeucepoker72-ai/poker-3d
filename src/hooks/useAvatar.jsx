import { useState, useEffect } from 'react';
import {
  getAvatarInfo, getLastAvatarInfo, avatarExpiresInMs, onAvatarChange, preloadAvatar,
} from '../utils/avatarService';
import { safeName } from '../utils/tablePayload';
import {
  avatarLookupKey, avatarShowAs, initialsOf, INITIALS_FG, INITIALS_GRADIENT, DEFAULT_CHIP_EMOJIS,
} from '../utils/avatarDisplay';

/**
 * React hook that returns the unified avatar info for a player.
 * Auto-fetches from master API (/avatars/display/:id) if not cached.
 *
 * 2026-05-29 audit P1-4: returns { info, loading } now — info carries
 * the full { type, url, emoji, presetId, frameId } shape so callers
 * can render emoji presets too, not just uploaded photos. Backward-
 * compat: `url` is still exposed as a top-level field.
 *
 * 2026-11-26 (PIC-4, contract avatars C8): `avatarRef` is the player's MASTER
 * user id (a seat's / leaderboard row's `avatarRef`, or his own id). Anything
 * that is not a uuid — a name, a local id, null — is never looked up: info
 * stays null and the caller draws initials. `showAs` is the one rule
 * (utils/avatarDisplay.avatarShowAs).
 *
 * PIC-4 review fix (2026-11-26): the cache entry lives 1 hour now, and a seat
 * that mounted on a cache hit used to read the entry only - when the hour was
 * up it drew initials for the rest of the game (nothing asked again). Now a
 * mounted avatar (a) keeps the last info it knew (its own last answer, else
 * the cache's last known entry, getLastAvatarInfo) while a refresh is in
 * flight or after a failed one, so it never drops back to initials, and (b)
 * asks again when its entry expires (avatarExpiresInMs) and whenever the
 * cache tells it the entry changed (onAvatarChange: another lookup answered,
 * or forgetAvatar after his own approved upload). So a seat that stays
 * mounted shows a newly approved photo within the hour.
 */
// A failed lookup (no answer at all) is tried again this much later.
const AVATAR_RETRY_MS = 5 * 60 * 1000;
// Ask again just after the entry's expiry (never in a tight loop).
const REFRESH_SLACK_MS = 250;

export function useAvatar(avatarRef) {
  const key = avatarLookupKey(avatarRef);
  // The last answer this hook got for the key it was asked for (a lookup it
  // started, or a cache change it was told about).
  const [answer, setAnswer] = useState(null); // { key, info, answered } | null

  useEffect(() => {
    if (!key) return undefined;
    let live = true;
    let timer = null;
    function schedule(ms) {
      if (timer) clearTimeout(timer);
      timer = setTimeout(refresh, Math.max(REFRESH_SLACK_MS, ms));
    }
    // Take the cache's fresh entry, and ask again when it expires.
    function adoptCached() {
      const cached = getAvatarInfo(key);
      if (!cached) return false;
      setAnswer({ key, info: cached, answered: true });
      schedule((avatarExpiresInMs(key) ?? 0) + REFRESH_SLACK_MS);
      return true;
    }
    function refresh() {
      if (timer) { clearTimeout(timer); timer = null; }
      preloadAvatar(key).then((result) => {
        if (!live) return;
        if (result && adoptCached()) return;
        // No answer (network) - keep what this hook last showed, try later.
        setAnswer((prev) => ({
          key,
          info: result || (prev && prev.key === key ? prev.info : null),
          answered: true,
        }));
        schedule(AVATAR_RETRY_MS);
      });
    }
    const off = onAvatarChange((changed) => {
      if (!live || changed !== key) return;
      if (!adoptCached()) refresh(); // forgotten (his own new photo): ask again
    });
    const msLeft = getAvatarInfo(key) ? avatarExpiresInMs(key) : null;
    if (msLeft === null || msLeft === undefined) refresh();
    else schedule(msLeft + REFRESH_SLACK_MS);
    return () => {
      live = false;
      if (timer) clearTimeout(timer);
      off();
    };
  }, [key]);

  const held = answer && answer.key === key ? answer : null;
  const answered = !!(held && held.answered);
  const shownInfo = key ? (getAvatarInfo(key) || (held && held.info) || getLastAvatarInfo(key)) : null;
  const showAs = avatarShowAs(shownInfo);
  // the auto-assigned chip presets are never a picked avatar (extra guard, contract 1.2)
  const emoji = showAs === 'emoji' && !DEFAULT_CHIP_EMOJIS.includes(shownInfo.emoji) ? shownInfo.emoji : null;
  return {
    info: shownInfo,
    showAs: showAs === 'emoji' && !emoji ? 'initials' : showAs,
    url: showAs === 'photo' ? shownInfo.url : null,
    emoji,
    loading: !!key && !shownInfo && !answered,
  };
}

/**
 * Avatar component — renders, in order of preference:
 *   1. Uploaded (approved) photo (img) when showAs is 'photo'
 *   2. A PICKED preset emoji when showAs is 'emoji' (the auto-assigned chip-*
 *      presets are not a picked avatar: they show as initials, DEC-5)
 *   3. Initials in blue + gold (DEC-5; was a per-name hue)
 *
 * `avatarRef` = the player's master user id (null / absent -> initials, no
 * lookup). `name` = the name shown next to it (the initials come from it).
 */
export function PlayerAvatar({ avatarRef = null, name: rawName, size = 40, style = {} }) {
  const { url, emoji } = useAvatar(avatarRef);
  const [brokenUrl, setBrokenUrl] = useState(null);
  // R1 (AUTH-6) — a non-string name used to throw here (`(name||'?')[0]` of a
  // number / object) for every viewer of the seat.
  const name = safeName(rawName, '');
  const initials = initialsOf(name);

  if (url && brokenUrl !== url) {
    return (
      <img
        key={url}
        src={url}
        alt={name}
        style={{
          width: size, height: size, borderRadius: '50%',
          objectFit: 'cover', ...style,
        }}
        onError={() => setBrokenUrl(url)}
      />
    );
  }

  if (emoji) {
    return (
      <div style={{
        width: size, height: size, borderRadius: '50%',
        background: 'rgba(255,255,255,0.08)',
        border: '1px solid rgba(255,255,255,0.15)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        fontSize: size * 0.6, lineHeight: 1,
        ...style,
      }}>
        {emoji}
      </div>
    );
  }

  return (
    <div
      className="player-avatar-initials"
      aria-hidden="true"
      style={{
        width: size, height: size, borderRadius: '50%',
        background: INITIALS_GRADIENT,
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        color: INITIALS_FG, fontWeight: 700, fontSize: size * (initials.length > 1 ? 0.38 : 0.45),
        ...style,
      }}
    >
      {initials}
    </div>
  );
}
