// 2026-11-26 (players / profiles build, ON-12; contract online C12, DEC-22).
// PURE - its only import is the pure displayNameRules.js, so the tests load it
// in Node.
//
// The guest carry-over offer was shown to whichever account signed in first on
// the device, with nothing saying whose guest it was; on a shared pub tablet
// the next person could take a former guest's progress with one tap, and
// "Not now" bound the key to the wrong account. The offer now says whose
// guest progress it is (the game server's peek `displayName`: the guest's
// public name or its GuestNNNN name) and has "This is not mine", which neither
// binds nor forgets the key. Guest progress can be brought over until
// March 31, 2027 (`carry_over_closed` after that, forgets the key).
//
// Review fix (2026-11-26): the LIVE game server (poker-server f530b18,
// guestClaim.ts:444) sends the guest row's RAW stored display_name (else its
// username) - the public-name / never-a-phone rule of contract C12 ships with
// a later poker-server build ("Ship order: any"). This line is shown to
// whoever signs in next on a shared device, so the client applies the same
// display-name rule itself: a name that fails it (phone-like - 7+ digits -,
// characters outside A-Z a-z 0-9 space _ . ' -, no letter or digit, not 2-20
// characters, or "Player") is never shown; the line says "a guest account".

import { displayNameProblem } from './displayNameRules.js';

/** The guest's shown name from a peek answer, or null (older server / none / fails the name rule). */
export function guestShownName(peek) {
  const v = peek && typeof peek.displayName === 'string' ? peek.displayName.replace(/\s+/g, ' ').trim() : '';
  if (!v) return null;
  return displayNameProblem(v) ? null : v;
}

/** "Guest progress from Stacy L." / "Guest progress from a guest account". */
export function guestOwnerLine(offer) {
  const name = offer && typeof offer.displayName === 'string' && offer.displayName ? offer.displayName : null;
  return name ? `Guest progress from ${name}` : 'Guest progress from a guest account';
}

export const GUEST_NOT_MINE_TEXT = 'This is not mine';
export const GUEST_CARRY_CLOSED_TEXT = 'Guest progress could be brought over until March 31, 2027.';
