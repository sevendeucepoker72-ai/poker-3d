// 2026-11-26 (players / profiles build, ON-9; contract online C8.2). PURE - no
// imports, so the tests load it in Node.
//
// The .online display-name rule, mirrored for instant feedback (the game
// server is the real gate): 2-20 characters, only `A-Z a-z 0-9 space _ . ' -`,
// at least one letter or digit, fewer than 7 digits (a phone-like name was
// accepted and then shown to everyone else as "Player"), and never "Player"
// itself. Used by the choose-a-name screen (App.jsx) and the profile rename
// (PlayerProfile.jsx), which also stop waiting after 10 s ("Save" could spin
// forever) and say the server's refusal, keyed by its `code` when it sends one.

export const DISPLAY_NAME_RE = /^[A-Za-z0-9 _.'-]+$/;
export const DISPLAY_NAME_MIN = 2;
export const DISPLAY_NAME_MAX = 20;
export const RENAME_TIMEOUT_MS = 10_000;
export const RENAME_TIMEOUT_TEXT = 'The game server did not answer — try again.';

/** One sentence per refusal code (the server's `setDisplayNameResult.code`). */
export const NAME_RULE_TEXT = {
  name_length: 'Name must be 2-20 characters.',
  name_chars: "Only English letters, numbers, spaces and _ . ' - are allowed.",
  name_no_alnum: 'Name needs at least one letter or number.',
  name_phone_like: 'A name cannot look like a phone number. Use fewer than 7 digits.',
  name_reserved: '"Player" cannot be used as a name. Please pick another.',
  name_taken: 'That name is already taken. Please pick another.',
  not_authenticated: 'Your sign-in has not reached the game server yet. Please try again in a moment.',
  rename_rate_limited: 'You have changed your name too many times today.',
};

/** 7+ digits anywhere = phone-like (poker-server publicIdentity.isPhoneLike). */
export function isPhoneLikeName(v) {
  return (String(v || '').match(/\d/g) || []).length >= 7;
}

/**
 * Null when `raw` passes the rule, else `{ code, text }` (codes = the
 * server's C8.2 vocabulary).
 */
export function displayNameProblem(raw) {
  const n = String(raw ?? '').trim();
  if (n.length < DISPLAY_NAME_MIN || n.length > DISPLAY_NAME_MAX) return { code: 'name_length', text: NAME_RULE_TEXT.name_length };
  if (!DISPLAY_NAME_RE.test(n)) return { code: 'name_chars', text: NAME_RULE_TEXT.name_chars };
  if (!/[A-Za-z0-9]/.test(n)) return { code: 'name_no_alnum', text: NAME_RULE_TEXT.name_no_alnum };
  if (isPhoneLikeName(n)) return { code: 'name_phone_like', text: NAME_RULE_TEXT.name_phone_like };
  if (n.toLowerCase() === 'player') return { code: 'name_reserved', text: NAME_RULE_TEXT.name_reserved };
  return null;
}

/** "about 3 hours" / "about 25 minutes" / "about a minute" for a wait in seconds. */
export function formatRetryAfter(sec) {
  const s = Math.max(0, Math.ceil(Number(sec) || 0));
  if (s >= 5400) return `about ${Math.round(s / 3600)} hours`;
  if (s >= 3000) return 'about an hour';
  if (s >= 90) return `about ${Math.round(s / 60)} minutes`;
  return 'about a minute';
}

/**
 * The sentence for a failed `setDisplayNameResult`: the server's `error` (as
 * today), else the sentence for its `code`; a rate limit adds when he can try
 * again (`retryAfterSec`).
 */
export function renameRefusalText(data, fallback = 'Failed to update name.') {
  const code = data && typeof data.code === 'string' ? data.code : '';
  const err = data && typeof data.error === 'string' && data.error.trim() ? data.error.trim().slice(0, 200) : '';
  let text = err || NAME_RULE_TEXT[code] || fallback;
  if (code === 'rename_rate_limited' && Number(data.retryAfterSec) > 0) {
    text = `${text.replace(/[.!]?$/, '.')} You can change it again in ${formatRetryAfter(data.retryAfterSec)}.`;
  }
  return text;
}

/**
 * Send `setDisplayName {name}` on `socket` and settle ONCE with the answer:
 * `{ success: true, displayName }` | `{ success: false, text, code? }` - a
 * timeout after RENAME_TIMEOUT_MS answers RENAME_TIMEOUT_TEXT and removes the
 * listener (a late answer is ignored).
 */
export function requestDisplayName(socket, name, { timeoutMs = RENAME_TIMEOUT_MS, fallback } = {}) {
  return new Promise((resolve) => {
    if (!socket || typeof socket.emit !== 'function') {
      resolve({ success: false, text: 'Not connected.' });
      return;
    }
    let done = false;
    let timer = null;
    const finish = (r) => {
      if (done) return;
      done = true;
      if (timer) clearTimeout(timer);
      try { socket.off('setDisplayNameResult', onResult); } catch { /* ignore */ }
      resolve(r);
    };
    function onResult(data) {
      if (data && data.success) {
        finish({ success: true, displayName: typeof data.displayName === 'string' && data.displayName ? data.displayName : String(name).trim() });
      } else {
        finish({ success: false, code: data && typeof data.code === 'string' ? data.code : undefined, text: renameRefusalText(data, fallback) });
      }
    }
    socket.on('setDisplayNameResult', onResult);
    timer = setTimeout(() => finish({ success: false, code: 'timeout', text: RENAME_TIMEOUT_TEXT }), timeoutMs);
    try {
      socket.emit('setDisplayName', { name: String(name).trim() });
    } catch {
      finish({ success: false, text: RENAME_TIMEOUT_TEXT });
    }
  });
}
