// 2026-12-22 (platform sweep 2) - p3d-game-1, the .online table: a queued
// pre-action (Fold / Check-Fold / Call Any / Check) belongs to the table, hand
// AND street it was armed on. One armed on the flop whose street closed
// without his turn coming back (he bet, queued Call Any, the other player
// called) fired on the turn and called an all-in he never saw.
// node:test, no dependency; loads the REAL pure module + static guards.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const SRC_DIR = new URL('../../src/', import.meta.url);
const A = await import(new URL('utils/actionBar.js', SRC_DIR).href);
const readSrc = (rel) => fs.readFileSync(new URL(rel, SRC_DIR), 'utf8');

test('preActionStillValid: same table + hand + street fires; any other street, hand or table drops it', () => {
  const ctx = A.preActionContext({ tableId: 't-1', hand: 12, phase: 'Flop' });
  assert.deepEqual(ctx, { tableId: 't-1', hand: 12, phase: 'Flop' });
  assert.equal(A.preActionStillValid(ctx, { tableId: 't-1', hand: 12, phase: 'Flop' }), true);
  assert.equal(A.preActionStillValid(ctx, { tableId: 't-1', hand: 12, phase: 'Turn' }), false, 'flop -> turn');
  assert.equal(A.preActionStillValid(A.preActionContext({ tableId: 't-1', hand: 12, phase: 'Turn' }), { tableId: 't-1', hand: 12, phase: 'River' }), false, 'turn -> river');
  assert.equal(A.preActionStillValid(ctx, { tableId: 't-1', hand: 13, phase: 'Flop' }), false, 'another hand');
  assert.equal(A.preActionStillValid(ctx, { tableId: 't-2', hand: 12, phase: 'Flop' }), false, 'another table');
  assert.equal(A.preActionStillValid(null, { tableId: 't-1', hand: 12, phase: 'Turn' }), true, 'no stamp: unchanged behaviour');
  // missing values compare as null on both sides
  assert.equal(A.preActionStillValid(A.preActionContext({}), {}), true);
  assert.equal(A.preActionStillValid(A.preActionContext({ tableId: 't-1' }), { tableId: 't-1', hand: undefined, phase: undefined }), true);
});

test('static: GameHUD stamps the street, checks it before firing, and drops the pre-action on every street change', () => {
  const hud = readSrc('components/game/GameHUD.jsx');
  assert.ok(hud.includes('preActionCtxRef.current = preActionContext({ tableId: preActionTableId, hand: preActionHand, phase });'));
  assert.ok(hud.includes('if (!preActionStillValid(ctx, { tableId: preActionTableId, hand: preActionHand, phase })) {'));
  assert.ok(hud.includes('preActionTableId, preActionHand, phase, isAof, aofFreeCheck, preActionKeysSig]'), 'the firing effect re-runs on the street');
  // the firing effect is declared before the phase reset (so the stamp check is what stops the same-commit case)
  const fire = hud.indexOf('if (!preActionStillValid(ctx,');
  const reset = hud.indexOf("// Clear auto-action and pre-action when a new hand starts");
  assert.ok(fire > 0 && reset > fire);
  const resetBody = hud.slice(reset, hud.indexOf('}, [phase]);', reset));
  assert.ok(/\}\s*\/\/ Sweep2 p3d-game-1[\s\S]*setPreAction\(null\);\s*$/.test(resetBody), 'cleared on ANY phase change, outside the new-hand branch');
});
