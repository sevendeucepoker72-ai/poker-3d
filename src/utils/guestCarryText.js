// 2026-11-26 (players / profiles build, ON-12; contract online C12, DEC-22).
// PURE - no imports, so the tests load it in Node.
//
// The guest carry-over offer was shown to whichever account signed in first on
// the device, with nothing saying whose guest it was; on a shared pub tablet
// the next person could take a former guest's progress with one tap, and
// "Not now" bound the key to the wrong account. The offer now says whose
// guest progress it is (the game server's peek `displayName`: the guest's
// public name or its GuestNNNN name) and has "This is not mine", which neither
// binds nor forgets the key. Guest progress can be brought over until
// March 31, 2027 (`carry_over_closed` after that, forgets the key).

const NAME_MAX = 40;

/** The guest's shown name from a peek answer, or null (older server / none). */
export function guestShownName(peek) {
  const v = peek && typeof peek.displayName === 'string' ? peek.displayName.replace(/\s+/g, ' ').trim() : '';
  if (!v) return null;
  return v.length > NAME_MAX ? `${v.slice(0, NAME_MAX - 1)}…` : v;
}

/** "Guest progress from Stacy L." / "Guest progress from a guest account". */
export function guestOwnerLine(offer) {
  const name = offer && typeof offer.displayName === 'string' && offer.displayName ? offer.displayName : null;
  return name ? `Guest progress from ${name}` : 'Guest progress from a guest account';
}

export const GUEST_NOT_MINE_TEXT = 'This is not mine';
export const GUEST_CARRY_CLOSED_TEXT = 'Guest progress could be brought over until March 31, 2027.';
