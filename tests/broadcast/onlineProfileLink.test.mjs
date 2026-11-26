// 2026-11-26 (players / profiles build) - ON-16, the .online client: a shared
// `?profile=<id>` link opened by a signed-out visitor was lost at sign-in
// (LoginScreen started it with no return path; the callback always went back
// to '/'). The link is now carried through the sign-in and the lobby opens it.
// Only `/?profile=<public id | numeric id>` is ever honoured (no open redirect).
// node:test, no dependency; loads the REAL pure module + static guards.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const SRC_DIR = new URL('../../src/', import.meta.url);
const P = await import(new URL('utils/profileTarget.js', SRC_DIR).href);
const readSrc = (rel) => fs.readFileSync(new URL(rel, SRC_DIR), 'utf8');

test('profileReturnPath: only /?profile=<id>, from a search or a stored path', () => {
  const PID = 'p0123456789abcde';
  assert.equal(P.profileReturnPath(`?profile=${PID}`), `/?profile=${PID}`);
  assert.equal(P.profileReturnPath(`/?profile=${PID}`), `/?profile=${PID}`);
  assert.equal(P.profileReturnPath(`/?x=1&profile=${PID}#frag`), `/?profile=${PID}`, 'other params / hash dropped');
  assert.equal(P.profileReturnPath('/?profile=42'), '/?profile=42');
  for (const bad of [
    '/', '', null, undefined, '?profile=', '?profile=abc', `?profile=${PID.toUpperCase()}`, '?profile=1234567890123',
    `/lobby?profile=${PID}`, `https://evil.example/?profile=${PID}`, `//evil.example/?profile=${PID}`, '?token=abc',
  ]) {
    assert.equal(P.profileReturnPath(bad), null, `refused: ${String(bad)}`);
  }
  // what comes back opens the same profile the lobby's ?profile= handler reads
  assert.deepEqual(P.profileTargetFromParam(new URLSearchParams(P.profileReturnPath(`?profile=${PID}`).slice(2)).get('profile')),
    { publicId: PID, userId: null, name: '' });
});

test('static: the link is carried through sign-in and restored after it', () => {
  const login = readSrc('components/ui/LoginScreen.jsx');
  assert.ok(login.includes('returnTo = profileReturnPath(window.location.search'));
  assert.ok(login.includes('startLogin(returnTo ? { returnTo } : undefined)'));
  const auth = readSrc('services/authService.js');
  assert.ok(auth.includes('export function peekPendingReturnTo(state)'));
  assert.ok(auth.includes('returnTo: returnTo || null,'), 'startLogin keeps storing it in the pending map');
  const cb = readSrc('components/ui/AuthCallback.jsx');
  assert.ok(!cb.includes("replaceState({}, '', '/')"), 'no scrub back to / that drops the link');
  assert.ok(cb.includes('profileReturnPath(peekPendingReturnTo(state))'));
  assert.ok(cb.includes('exit({ ...(opts || {}), returnTo: returnPath })'));
  assert.ok(cb.includes('window.location.replace(returnPath)'));
  const app = readSrc('App.jsx');
  assert.ok(app.includes("window.history.replaceState({}, '', profileReturnPath(returnTo) || '/')"));
  const lobby = readSrc('components/ui/Lobby.jsx');
  assert.ok(lobby.includes("url.searchParams.get('profile')"), 'the lobby still opens ?profile= on mount');
});
