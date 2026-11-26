// 2026-11-26 (players / profiles build) - ON-10, the .online client: notes,
// colour tags and HUD stats are keyed by the player's opaque public id
// (`pid:<publicId>`: the record row's own, else the live seat at that index
// when it still holds the same name), else the name (bots, older servers).
// Two players with the same name no longer share them. A name-keyed note moves
// to the `pid:` key the first time that seat is seen (never over an existing one).
// node:test, no dependency; loads the REAL pure modules + static guards on JSX.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const SRC_DIR = new URL('../../src/', import.meta.url);
const K = await import(new URL('utils/playerKeys.js', SRC_DIR).href);
const T = await import(new URL('utils/opponentTracker.js', SRC_DIR).href);
const readSrc = (rel) => fs.readFileSync(new URL(rel, SRC_DIR), 'utf8');

const PA = 'p00000000000000a';
const PB = 'p00000000000000b';

test('playerKeyOf: pid:<publicId> when the seat has one, else the name', () => {
  assert.equal(K.playerKeyOf({ publicId: PA, name: 'Player' }), `pid:${PA}`);
  assert.equal(K.playerKeyOf({ publicId: null, name: 'Bot Bob' }), 'Bot Bob');
  assert.equal(K.playerKeyOf({ publicId: 'not-an-id', name: 'Ace' }), 'Ace');
  assert.equal(K.playerKeyOf({ publicId: null, name: '' }), null);
  assert.equal(K.playerKeyOf(), null);
});

test('recordRowKey: the row id, else the live seat (same name only), else the name', () => {
  const live = [
    { seatIndex: 0, playerName: 'Player', publicId: PA },
    { seatIndex: 1, playerName: 'Someone Else', publicId: PB },
  ];
  assert.equal(K.recordRowKey({ seatIndex: 3, name: 'Player', publicId: PB }, live), `pid:${PB}`);
  assert.equal(K.recordRowKey({ seatIndex: 0, name: 'Player' }, live), `pid:${PA}`);
  assert.equal(K.recordRowKey({ seatIndex: 1, name: 'Player' }, live), 'Player', 'the seat changed hands: name');
  assert.equal(K.recordRowKey({ seatIndex: 0, name: 'Player' }, null), 'Player');
  assert.equal(K.recordRowKey({ seatIndex: 5, playerName: 'Bot' }, live), 'Bot');
});

test('moveNameNoteToPublicId: one-time move, never over an existing pid entry', () => {
  const notes = { Player: { note: 'tight', color: 'nit' } };
  assert.equal(K.moveNameNoteToPublicId(notes, 'Player', PA), true);
  assert.deepEqual(notes, { [`pid:${PA}`]: { note: 'tight', color: 'nit' } });
  assert.equal(K.moveNameNoteToPublicId(notes, 'Player', PB), false, 'nothing left under the name');
  const both = { Player: { note: 'old' }, [`pid:${PA}`]: { note: 'kept' } };
  assert.equal(K.moveNameNoteToPublicId(both, 'Player', PA), false);
  assert.deepEqual(both[`pid:${PA}`], { note: 'kept' });
  assert.equal(K.moveNameNoteToPublicId({ Player: {} }, 'Player', null), false, 'no public id: stays under the name');
});

test('opponent stats: two players called "Player" are tracked apart', () => {
  T.resetOpponentStats();
  const record = {
    players: [
      { seatIndex: 0, name: 'Player', publicId: PA },
      { seatIndex: 1, name: 'Player', publicId: PB },
      { seatIndex: 2, name: 'Me' },
    ],
    actionLog: [
      { seatIndex: 0, action: 'raised to 200', street: 'preflop' },
      { seatIndex: 1, action: 'folded', street: 'preflop' },
    ],
  };
  T.recordHandStats(record, 2);
  const a = T.getOpponentStats(K.playerKeyOf({ publicId: PA, name: 'Player' }));
  const b = T.getOpponentStats(K.playerKeyOf({ publicId: PB, name: 'Player' }));
  assert.equal(a.hands, 1);
  assert.equal(a.vpip, 100);
  assert.equal(b.hands, 1);
  assert.equal(b.vpip, 0);
  assert.equal(T.getOpponentStats('Player').hands, 0, 'nothing under the bare name');
  // an older record (no publicId) falls back to the live seats of that table
  T.recordHandStats({ players: [{ seatIndex: 0, name: 'Player' }], actionLog: [] }, 2, [{ seatIndex: 0, playerName: 'Player', publicId: PA }]);
  assert.equal(T.getOpponentStats(`pid:${PA}`).hands, 2);
  T.resetOpponentStats();
});

test('static: the table keys notes / tags / stats by the seat public id', () => {
  const table = readSrc('components/scene/PokerTable2D.jsx');
  assert.ok(table.includes('getPlayerTag(name, seatPublicId)'));
  assert.ok(table.includes('getOpponentStats(playerKeyOf({ publicId: seatPublicId, name }))'));
  assert.ok(table.includes('migratePlayerNote(name, seatPublicId)'));
  assert.ok(table.includes("new CustomEvent('viewOpponentStats', { detail: subject })"));
  const hud = readSrc('components/game/GameHUD.jsx');
  assert.ok(hud.includes('recordHandStats(rec, yourSeat, liveSeats)'));
  const notes = readSrc('components/ui/PlayerNotes.jsx');
  assert.ok(notes.includes('notes[noteKey] = '));
  assert.ok(!/notes\[playerName\]/.test(notes), 'never keyed by the bare name prop');
  const app = readSrc('App.jsx');
  assert.ok(app.includes('publicId={notesPlayer.publicId}'));
});
