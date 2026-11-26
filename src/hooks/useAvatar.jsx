import { useState, useEffect } from 'react';
import { getAvatarInfo, preloadAvatar } from '../utils/avatarService';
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
 */
export function useAvatar(avatarRef) {
  const key = avatarLookupKey(avatarRef);
  // The answer of the lookup this hook started, for the key it was asked for.
  const [fetched, setFetched] = useState(null); // { key, info } | null

  useEffect(() => {
    if (!key || getAvatarInfo(key)) return undefined;
    let live = true;
    preloadAvatar(key).then((result) => {
      if (live) setFetched({ key, info: result || null });
    });
    return () => { live = false; };
  }, [key]);

  const answered = !!fetched && fetched.key === key;
  const shownInfo = key ? (getAvatarInfo(key) || (answered ? fetched.info : null)) : null;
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
