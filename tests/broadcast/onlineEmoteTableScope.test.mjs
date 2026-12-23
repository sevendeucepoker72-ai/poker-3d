// 2026-12-22 (platform sweep 2) - p3d-game-gap-1, .online emotes / table
// reactions in multi-table mode: the wheel sent no tableId (the server sent
// the emote to the main seat's table), and every joined table's emotes were
// drawn over whichever table was on screen. The wheel now names the table on
// screen (tableScope, like chat and every other table action), and a frame
// naming another table is not drawn. A frame with no tableId (an older
// server) shows as before; single-table mode sends no key, as before.
// node:test, no dependency; the REAL pure helpers + static guards.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const SRC_DIR = new URL('../../src/', import.meta.url);
const TF = await import(new URL('utils/tableFlows.js', SRC_DIR).href);
const readSrc = (rel) => fs.readFileSync(new URL(rel, SRC_DIR), 'utf8');

test('the receive rule: another table\'s emote is dropped, the shown table\'s and an unstamped one are drawn', () => {
  assert.equal(TF.isOtherTableReply({ seatIndex: 2, emoteId: 'gg', tableId: 't-A' }, 't-B'), true);
  assert.equal(TF.isOtherTableReply({ seatIndex: 5, emoteId: 'gg', tableId: 't-B' }, 't-B'), false);
  assert.equal(TF.isOtherTableReply({ seatIndex: 5, emoteId: 'gg' }, 't-B'), false, 'an older server: as before');
  // the send scope: the table on screen in multi-table mode, no key in single-table mode
  assert.equal(TF.tableScope('t-B'), 't-B');
  assert.equal(TF.tableScope(null), undefined);
  assert.deepEqual(JSON.parse(JSON.stringify({ emoteId: 'gg', tableId: TF.tableScope(null) })), { emoteId: 'gg' });
});

test('static: the wheel sends the table on screen; App drops another table\'s emote and reaction', () => {
  const wheel = readSrc('components/game/EmoteWheel.jsx');
  assert.ok(wheel.includes("import { tableScope } from '../../utils/tableFlows';"));
  assert.ok(wheel.includes('socket.emit(event, { [payloadKey]: entry.id, tableId: tableScope(useTableStore.getState().currentTableId) });'));
  const app = readSrc('App.jsx');
  for (const ev of ['emote', 'tableReaction']) {
    const at = app.indexOf(`socket.on('${ev}', (data) => {`);
    assert.ok(at > 0, ev);
    const body = app.slice(at, app.indexOf('store.addEmote(', at));
    assert.ok(body.includes('if (isOtherTableReply(data, store.gameState?.tableId)) return;'), `${ev} is table-scoped`);
  }
});
