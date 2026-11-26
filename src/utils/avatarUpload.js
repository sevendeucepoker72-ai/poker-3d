// 2026-11-26 (players / profiles build, PIC-3; contracts avatars C4 / C6, DEC-7 a).
// PURE - no imports, so the tests load it in Node. The .online "Upload Photo"
// (components/ui/AvatarCustomizer.jsx) failed every time (0 of 6 in 30 days):
//  - it sent the raw stored access token, which is OPAQUE for every session
//    entered through "Play Online" -> the master API's requireAuth answered
//    401 "invalid token". It now sends getHttpBearer() in EVERY tab (a JWT
//    access token, else the JWT id_token, which the API accepts), like every
//    other .online call to the master API;
//  - it sent `userId` = the LOCAL game-server id, which names another master
//    account -> 403 even with a good token. The body is now `{ imageData }`
//    only: the API takes the identity from the token.
// The photo is cropped square, at most 512 px, and sent as a JPEG of at most
// 400 KB (the API resizes to 512 px; an 80 px photo looked blurry to reviewers).

/** Longest side of the photo sent (contract C4). */
export const PHOTO_MAX_DIM = 512;
/** Upper bound of the JPEG sent, raw bytes (contract C4). */
export const PHOTO_TARGET_BYTES = 400 * 1024;
export const PHOTO_QUALITY_START = 0.85;
export const PHOTO_QUALITY_MIN = 0.5;
export const PHOTO_QUALITY_STEP = 0.1;
/** Largest source file we try to decode (a phone photo is well under this). */
export const PHOTO_SOURCE_MAX_BYTES = 8 * 1024 * 1024;

// HEIC is not offered: desktop browsers cannot draw it on a canvas (iOS photo
// picks arrive as JPEG anyway).
const PHOTO_TYPE_RE = /^image\/(png|jpe?g|webp|gif|bmp)$/i;
/** The file-picker `accept` list (no HEIC). */
export const PHOTO_ACCEPT = 'image/png,image/jpeg,image/webp,image/gif,image/bmp';

export const PHOTO_TEXT = {
  notSignedIn: 'Sign in to upload a photo.',
  ticketTabNoToken: 'To upload a photo, sign in with your American Pub Poker account on this device.',
  badType: 'Please pick a JPG or PNG photo.',
  tooLargeSource: 'That photo is too large (max 8 MB). Please pick a smaller photo.',
  unreadable: 'We could not read that photo. Please pick a JPG or PNG photo.',
  tooLarge: 'That photo is too large. Please pick a smaller photo.',
  expired: 'Your sign-in has expired. Sign out and back in, then try again.',
  failed: 'Upload failed. Please try again.',
  network: 'Upload failed (network). Please try again.',
  uploading: 'Uploading…',
  pending: 'Photo submitted — pending review. It appears at the table once an admin approves it.',
  approved: 'Photo approved — it shows at the table.',
};

/** Null when `file` can be sent to the photo pipeline, else the sentence to show. */
export function photoFileProblem(file) {
  if (!file) return PHOTO_TEXT.badType;
  if (!PHOTO_TYPE_RE.test(String(file.type || ''))) return PHOTO_TEXT.badType;
  if (Number(file.size) > PHOTO_SOURCE_MAX_BYTES) return PHOTO_TEXT.tooLargeSource;
  return null;
}

/**
 * The centre square of a `w` x `h` image and the output side:
 * `{ sx, sy, side, out }` (out = min(side, PHOTO_MAX_DIM), never 0).
 */
export function squareCrop(w, h) {
  const W = Math.max(0, Number(w) || 0);
  const H = Math.max(0, Number(h) || 0);
  const side = Math.min(W, H);
  return {
    sx: (W - side) / 2,
    sy: (H - side) / 2,
    side,
    out: Math.max(1, Math.min(side, PHOTO_MAX_DIM)),
  };
}

/** Raw bytes of a base64 data URL (what the API counts), 0 when not one. */
export function dataUrlRawBytes(dataUrl) {
  if (typeof dataUrl !== 'string') return 0;
  const i = dataUrl.indexOf(',');
  if (i < 0) return 0;
  const b64 = dataUrl.slice(i + 1).replace(/\s/g, '');
  const pad = b64.endsWith('==') ? 2 : (b64.endsWith('=') ? 1 : 0);
  return Math.max(0, Math.floor((b64.length * 3) / 4) - pad);
}

/**
 * Encode with `encode(quality) -> dataUrl` from PHOTO_QUALITY_START down by
 * PHOTO_QUALITY_STEP to PHOTO_QUALITY_MIN until the result is at most
 * PHOTO_TARGET_BYTES. Returns `{ dataUrl, quality, bytes }` (the smallest try
 * when none fits; the API then says if it is too large).
 */
export function encodeUnderTarget(encode) {
  let best = null;
  for (let q = PHOTO_QUALITY_START; q >= PHOTO_QUALITY_MIN - 1e-9; q = Math.round((q - PHOTO_QUALITY_STEP) * 100) / 100) {
    const dataUrl = encode(q);
    const bytes = dataUrlRawBytes(dataUrl);
    best = { dataUrl, quality: q, bytes };
    if (bytes > 0 && bytes <= PHOTO_TARGET_BYTES) return best;
  }
  return best;
}

/** The request body for POST /avatars/upload: the image only, never a user id. */
export function uploadBody(dataUrl) {
  return { imageData: dataUrl };
}

/**
 * The customizer line for an upload answer: `{ ok, status, text }`.
 * `status` 'pending' | 'approved' | 'error'. 401 = an expired / unusable
 * sign-in (own sentence); 400 / 413 / 429 = the API's `message` as written;
 * anything else = the API's message or a generic line.
 */
export function uploadResultText(httpStatus, body) {
  const msg = body && typeof body.message === 'string' && body.message.trim() ? body.message.trim().slice(0, 240) : '';
  if (httpStatus >= 200 && httpStatus < 300 && body && body.success) {
    const approved = body.approved === true || body.status === 'approved';
    return { ok: true, status: approved ? 'approved' : 'pending', text: approved ? PHOTO_TEXT.approved : PHOTO_TEXT.pending };
  }
  if (httpStatus === 401) return { ok: false, status: 'error', text: PHOTO_TEXT.expired };
  if (httpStatus === 413) return { ok: false, status: 'error', text: msg || PHOTO_TEXT.tooLarge };
  return { ok: false, status: 'error', text: msg || PHOTO_TEXT.failed };
}
