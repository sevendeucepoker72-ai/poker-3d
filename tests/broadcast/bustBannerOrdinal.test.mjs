// Platform sweep 2026-12-22 (p3d-bust-banner-ordinal; look review A28) - the
// tournament bust banner's unpaid-place line said "You placed 21th / 22th /
// 23th" (a hand-rolled 1st / 2nd / 3rd / else 'th'). It now uses the shared
// ordinal() from utils/qualifierList.js (the same one QualifierDashboard, the
// broadcast and ownFinishLine use). node:test, no dependency: the REAL pure
// helper + a static guard on GameHUD.jsx.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const SRC_DIR = new URL('../../src/', import.meta.url);
const L = await import(new URL('utils/qualifierList.js', SRC_DIR).href);
const HUD = fs.readFileSync(new URL('components/game/GameHUD.jsx', SRC_DIR), 'utf8');

test('ordinal(): 1st-4th, 11th-13th, 21st / 22nd / 23rd, 31st, 101st, 111th-113th', () => {
  const want = {
    1: '1st', 2: '2nd', 3: '3rd', 4: '4th', 10: '10th',
    11: '11th', 12: '12th', 13: '13th', 14: '14th',
    21: '21st', 22: '22nd', 23: '23rd', 24: '24th', 31: '31st', 32: '32nd', 33: '33rd', 43: '43rd',
    101: '101st', 102: '102nd', 111: '111th', 112: '112th', 113: '113th', 121: '121st',
  };
  for (const [n, s] of Object.entries(want)) assert.equal(L.ordinal(Number(n)), s, `place ${n}`);
});

test('GameHUD bust banner: the unpaid-place line uses ordinal(eliminatedPosition.position), no hand-rolled suffix', () => {
  assert.match(HUD, /import \{ ordinal \} from '\.\.\/\.\.\/utils\/qualifierList';/, 'ordinal imported from utils/qualifierList');
  assert.match(HUD, /You placed \{ordinal\(eliminatedPosition\.position\)\}/, 'the banner line');
  assert.doesNotMatch(HUD, /eliminatedPosition\.position === 1 \? 'st'/, 'the old 1st/2nd/3rd-else-th chain is gone');
  assert.doesNotMatch(HUD, /You placed \{eliminatedPosition\.position\}/, 'no raw number + separate suffix');
  // CONTROL: the paid-place line (Sit & Go fix-all F7) and its token are untouched.
  assert.match(HUD, /bustBannerPrizeLine\(eliminatedPosition\) \? \(/);
  assert.match(HUD, /className="tournament-bust-prize"/);
});
