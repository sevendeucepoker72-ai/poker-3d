// 2026-12-22 (platform sweep 2) - p3d-game-2, the .online table: Options >
// Customize Avatar from a WATCHED table sent only 'leaveTable', which the
// server ignores for a spectator (no playerSessions entry), so the socket kept
// watching and the table streamed back into the store on the customizer. It
// now stops spectating, exactly like Back to Lobby (R2 TABLEUI-15).
// node:test, no dependency; static guard on GameHUD.jsx.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const SRC_DIR = new URL('../../src/', import.meta.url);
const HUD = fs.readFileSync(new URL('components/game/GameHUD.jsx', SRC_DIR), 'utf8');

test('static: Customize Avatar stops spectating for a watcher, leaves the table otherwise', () => {
  const end = HUD.indexOf("setScreen('customizer');");
  assert.ok(end > 0);
  const start = HUD.lastIndexOf('setShowOptions(false);', end);
  const block = HUD.slice(start, end);
  assert.ok(/if \(isSpectating \|\| gameState\?\.isSpectator === true\) stopSpectating\(\);\s*else leaveTable\(\);/.test(block), block);
  // the same branch Back to Lobby already has
  const back = HUD.slice(HUD.indexOf('const handleBackToLobby = useCallback('));
  assert.ok(/if \(isSpectating \|\| gameState\?\.isSpectator === true\) stopSpectating\(\);\s*else leaveTable\(\);/.test(back));
  // and only one customizer exit exists, so none is left on the old path
  assert.equal(HUD.split("setScreen('customizer');").length, 2);
});
