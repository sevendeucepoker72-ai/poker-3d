// 2026-11-26 (players / profiles build) - ON-5, the .online client: the lobby's
// two editable "Your name" boxes changed only this tab's local name (others kept
// seeing the old one: the game server seats a signed-in player under his
// account name) and clearing one disabled every Join button with no hint. The
// lobby now shows the account name read-only with "Change name" (the profile's
// real rename), and no join depends on a typed name.
// node:test, no dependency; static guards on the JSX.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const SRC_DIR = new URL('../../src/', import.meta.url);
const readSrc = (rel) => fs.readFileSync(new URL(rel, SRC_DIR), 'utf8');

test('static: no editable name box and no join gated on a typed name', () => {
  const lobby = readSrc('components/ui/Lobby.jsx');
  assert.ok(!/nameInput/.test(lobby), 'the nameInput state and its props are gone');
  assert.ok(!/upc-name-input|placeholder="Enter your name\.\.\."/.test(lobby), 'both editable boxes are gone');
  assert.ok(!/setPlayerName\(/.test(lobby), 'a join never overwrites the account name');
  assert.ok(!/disabled=\{!nameInput/.test(lobby));
  // the read-only account name + Change name, on the home card and the profile tab
  assert.equal((lobby.match(/className="lobby-account-name(?: |")/g) || []).length, 2);
  assert.equal((lobby.match(/className="lobby-change-name-btn" onClick=\{openNameChange\}/g) || []).length, 2);
  assert.ok(lobby.includes("setProfileTarget({ own: true, editName: true })"));
  // joins send the account name (the server ignores it for a signed-in socket)
  assert.ok(lobby.includes('joinTable(tbl.tableId, joinName,'));
  assert.ok(lobby.includes('quickPlay(joinName, avatar)'));
});

test('static: the profile opens with the rename open for "Change name"', () => {
  const profile = readSrc('components/ui/PlayerProfile.jsx');
  assert.ok(profile.includes('useState(() => ownByTarget && target?.editName === true)'));
});

test('static: the Change name button is blue / gold', () => {
  const css = readSrc('components/ui/Lobby.css');
  const i = css.indexOf('.lobby-change-name-btn {');
  assert.ok(i > 0);
  const block = css.slice(i, css.indexOf('}', i));
  assert.match(block, /#ffd24a/);
  assert.ok(!/#(?:e74c3c|c0392b|ef4444|dc2626|f97316|ea580c)/i.test(block));
});
