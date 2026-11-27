// 2026-11-26 (players / profiles build) - the .online client halves of the
// game server's name work (contracts names C-16 / C-17; DEC-2 a, DEC-3 a,
// DEC-21 a): `profileNameUpdated` (the website name it follows, or a staff
// rename) is shown at once, and the admin dashboard has a staff Rename
// (`adminSetDisplayName {userId, name | null}`, answered by
// `adminSetDisplayNameResult`; no answer in 8 s = "Rename is not available yet").
// node:test, no dependency; loads the REAL pure module + static guards on JSX.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const SRC_DIR = new URL('../../src/', import.meta.url);
const R = await import(new URL('utils/staffRename.js', SRC_DIR).href);
const N = await import(new URL('utils/displayNameRules.js', SRC_DIR).href);
const readSrc = (rel) => fs.readFileSync(new URL(rel, SRC_DIR), 'utf8');

test('profileNameFromUpdate / profileNamePatch: the pushed name, valid names end the name prompt', () => {
  assert.equal(R.profileNameFromUpdate({ displayName: '  Stacy   L. ', source: 'website' }), 'Stacy L.');
  assert.equal(R.profileNameFromUpdate({ displayName: '' }), null);
  assert.equal(R.profileNameFromUpdate({ displayName: 42 }), null);
  assert.equal(R.profileNameFromUpdate({ displayName: 'x'.repeat(41) }), null, 'a malformed frame');
  assert.equal(R.profileNameFromUpdate(null), null);
  assert.deepEqual(R.profileNamePatch({ displayName: 'Stacy L.', source: 'staff' }), { playerName: 'Stacy L.', needsUsername: false });
  // shown as sent (the server is the gate), but a name that fails the rule never ends the prompt
  assert.deepEqual(R.profileNamePatch({ displayName: 'Player' }), { playerName: 'Player' });
  assert.equal(R.profileNamePatch({}), null);
});

test('staffRenamePayload: a valid name, "follow the website" = null, refusals in words', () => {
  assert.deepEqual(R.staffRenamePayload(12, '  Big Al  '), { payload: { userId: 12, name: 'Big Al' } });
  assert.deepEqual(R.staffRenamePayload('12', 'Big Al'), { payload: { userId: 12, name: 'Big Al' } });
  assert.deepEqual(R.staffRenamePayload(12, 'anything', { followWebsite: true }), { payload: { userId: 12, name: null } });
  assert.deepEqual(R.staffRenamePayload(12, 'Ace 1234567'), { problem: N.NAME_RULE_TEXT.name_phone_like });
  assert.deepEqual(R.staffRenamePayload(12, 'Jöhn'), { problem: N.NAME_RULE_TEXT.name_chars });
  assert.deepEqual(R.staffRenamePayload(12, 'player'), { problem: N.NAME_RULE_TEXT.name_reserved });
  assert.deepEqual(R.staffRenamePayload(12, ''), { problem: N.NAME_RULE_TEXT.name_length });
  for (const bad of [null, undefined, 0, -3, 1.5, 'abc']) {
    assert.deepEqual(R.staffRenamePayload(bad, 'Big Al'), { problem: R.STAFF_RENAME_BAD_USER_TEXT });
  }
  assert.equal(R.STAFF_RENAME_TIMEOUT_MS, 8000);
  assert.equal(R.STAFF_RENAME_UNAVAILABLE_TEXT, 'Rename is not available yet');
});

test('adminUserMatches: login username OR display name, case-insensitive', () => {
  const u = { id: 3, username: 'm:0f3c', displayName: 'Stacy L.' };
  assert.equal(R.adminUserMatches(u, ''), true);
  assert.equal(R.adminUserMatches(u, 'stacy'), true);
  assert.equal(R.adminUserMatches(u, 'M:0F'), true);
  assert.equal(R.adminUserMatches(u, 'bob'), false);
  assert.equal(R.adminUserMatches({ id: 4, username: 'bob', displayName: null }, 'bob'), true);
  assert.equal(R.adminUserMatches(null, 'bob'), false);
});

test('static: App listens for profileNameUpdated with a named handler and removes it', () => {
  const app = readSrc('App.jsx');
  assert.ok(app.includes("socket.on('profileNameUpdated', handleProfileNameUpdated)"));
  assert.ok(app.includes("socket.off('profileNameUpdated', handleProfileNameUpdated)"));
  assert.ok(app.includes('profileNamePatch(data)'));
  assert.ok(app.includes('setPlayerName(patch.playerName)'));
});

test('static: the admin dashboard renames through adminSetDisplayName with an 8 s answer', () => {
  const dash = readSrc('components/ui/AdminDashboard.jsx');
  assert.ok(dash.includes("socket.emit('adminSetDisplayName', r.payload)"));
  assert.ok(/RESULT_EVENTS = \[[\s\S]*?'adminSetDisplayNameResult',[\s\S]*?\];/.test(dash), 'toast + list refresh');
  assert.ok(dash.includes("socket.on('adminSetDisplayNameResult', onRenameResult)"));
  assert.ok(dash.includes("socket.off('adminSetDisplayNameResult', onRenameResult)"));
  assert.ok(dash.includes('STAFF_RENAME_TIMEOUT_MS') && dash.includes('STAFF_RENAME_UNAVAILABLE_TEXT'));
  assert.ok(dash.includes('className="admin-rename-form"'));
  assert.ok(dash.includes('Follow website name'));
  assert.ok(dash.includes('adminUserMatches(u, searchQuery)'));
  // no red in the new form (blue / gold only)
  const form = dash.slice(dash.indexOf('className="admin-rename-form"'), dash.indexOf('Save name') + 20);
  assert.ok(!/#(?:f00|ff0000|ef4444|dc2626|f87171|e11d48)\b|\bred\b/i.test(form));
});

test('canonical-features: the staff rename and the pushed name are locked', () => {
  const cf = fs.readFileSync(new URL('../../canonical-features.txt', import.meta.url), 'utf8').split(/\r?\n/);
  for (const tok of ['profileNameUpdated', 'adminSetDisplayName', 'admin-rename-form', 'Rename is not available yet']) {
    assert.ok(cf.includes(tok), `token ${tok}`);
  }
});
