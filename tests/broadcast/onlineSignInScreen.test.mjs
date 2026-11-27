// 2026-11-26 (players / profiles build) - ON-8 / ON-9, contract online C8.1,
// the .online client part: a sign-in that lands while the player holds a live
// seat keeps him at his table (the live-seat probe is checked BEFORE
// `needsUsername`); the choose-a-name prompt waits for his next lobby visit.
// A newer poker-server asks more accounts for a name (a stored 'Player' or an
// invalid name becomes null), and the name screen used to take a seated
// player off the table while his seat was blinded off (gameplay F140 class).
// node:test, no dependency; loads the REAL pure module + static guards.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const SRC_DIR = new URL('../../src/', import.meta.url);
const F = await import(new URL('utils/tableFlows.js', SRC_DIR).href);
const readSrc = (rel) => fs.readFileSync(new URL(rel, SRC_DIR), 'utf8');

const seated = () => true;
const notSeated = () => false;

test('screenAfterSignInFor: the live seat wins over needsUsername', () => {
  assert.equal(F.screenAfterSignInFor({ needsUsername: true }, 'table', seated), 'table');
  assert.equal(F.screenAfterSignInFor({ needsUsername: false }, 'table', seated), 'table');
  // not seated (or not on the table screen): the old rules
  assert.equal(F.screenAfterSignInFor({ needsUsername: true }, 'table', notSeated), 'chooseUsername');
  assert.equal(F.screenAfterSignInFor({ needsUsername: true }, 'lobby', seated), 'chooseUsername');
  assert.equal(F.screenAfterSignInFor({ needsUsername: true }, 'login', null), 'chooseUsername');
  assert.equal(F.screenAfterSignInFor({}, 'table', notSeated), 'lobby');
  assert.equal(F.screenAfterSignInFor({}, 'login', null), 'lobby');
  // a probe that throws: the rules below, as before
  assert.equal(F.screenAfterSignInFor({ needsUsername: true }, 'table', () => { throw new Error('x'); }), 'chooseUsername');
  assert.equal(F.screenAfterSignInFor({}, 'table', () => { throw new Error('x'); }), 'lobby');
});

test('lobbyOrNamePrompt: the waiting name prompt opens at the next lobby visit', () => {
  const needs = { isLoggedIn: true, needsUsername: true };
  assert.equal(F.lobbyOrNamePrompt('lobby', needs), 'chooseUsername');
  for (const s of ['table', 'customizer', 'career', 'login', 'chooseUsername']) {
    assert.equal(F.lobbyOrNamePrompt(s, needs), s, `${s} unchanged`);
  }
  assert.equal(F.lobbyOrNamePrompt('lobby', { isLoggedIn: true, needsUsername: false }), 'lobby');
  assert.equal(F.lobbyOrNamePrompt('lobby', { isLoggedIn: false, needsUsername: true }), 'lobby');
  assert.equal(F.lobbyOrNamePrompt('lobby'), 'lobby');
});

test('bootRestoreShowsTable: a seat restored before a needs-a-name sign-in opens the table', () => {
  const now = 1_000_000;
  const pending = { at: now - 1000, tableId: 't1' };
  const gameState = { tableId: 't1', yourSeat: 3 };
  assert.equal(F.bootRestoreShowsTable(pending, { screen: 'chooseUsername', gameState, isSpectating: false, now }), true);
  assert.equal(F.bootRestoreShowsTable(pending, { screen: 'lobby', gameState, isSpectating: false, now }), true);
  assert.equal(F.bootRestoreShowsTable(pending, { screen: 'customizer', gameState, isSpectating: false, now }), false);
  assert.equal(F.bootRestoreShowsTable(pending, { screen: 'chooseUsername', gameState, isSpectating: true, now }), false);
  assert.equal(F.bootRestoreShowsTable(pending, { screen: 'chooseUsername', gameState: { tableId: 't1', yourSeat: -1 }, isSpectating: false, now }), false);
});

test('static: gameStore and the name screens use these rules', () => {
  const store = readSrc('store/gameStore.js');
  assert.ok(store.includes('return screenAfterSignInFor(userData, current, _keepTableScreenProbe);'));
  assert.ok(!/function screenAfterSignIn\(userData, current\) \{\s*if \(userData\.needsUsername\)/.test(store), 'needsUsername is no longer checked first');
  assert.ok(store.includes('setScreen: (screen) => set({ screen: lobbyOrNamePrompt(screen, get()) }),'));
  // reset on sign-out, cleared when he picks a name
  assert.ok(/playerName: '',\s*needsUsername: false,/.test(store), 'sign-out resets needsUsername');
  const app = readSrc('App.jsx');
  assert.ok(/setPlayerName\(r\.displayName\);[\s\S]{0,200}useGameStore\.setState\(\{ needsUsername: false \}\);\s*useGameStore\.getState\(\)\.setScreen\('lobby'\);/.test(app),
    'the choose-a-name screen clears needsUsername before going to the lobby');
  const profile = readSrc('components/ui/PlayerProfile.jsx');
  assert.ok(profile.includes('useGameStore.setState({ needsUsername: false })'), 'a rename from the profile ends the waiting prompt');
});
