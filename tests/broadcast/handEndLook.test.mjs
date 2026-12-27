// 2026-12-27 - three look rules of a finished tournament hand (AGENT.md rule 33).
// The placing itself needs a browser: it was checked in pictures at 360x640,
// 390x844, 844x390 and 1440x900; these keep the rules in the source.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = (p) => readFileSync(new URL(`../../src/${p}`, import.meta.url), 'utf8');

test('a WINNER tag looks for room at its own seat, in every size, before it goes anywhere else', () => {
  const s = src('components/scene/appPlacement.js');
  const pass2 = s.slice(s.indexOf('let specs = seatLater.map('), s.indexOf('const hard = specs.map('));
  assert.ok(pass2.length > 0);
  assert.match(pass2, /choose\(sp\.el, \(w, h\) => sp\.own\(w, h\)\.filter\(\(c\) => !c\.diag\), sp\.origin, sp\.pod\)/);
  assert.match(pass2, /commit\(sp\.el, near, sp\.origin\)/);
  // beside AND below the plate is under the next player's plate on a phone
  assert.match(s, /y: Pl\.y \+ Pl\.h \+ 2, diag: true/);
  // never over a card, a label or a player still in the hand
  assert.match(pass2, /\(o\.wt \|\| 1\) <= 2/);
});

test('no 0% / 100% badges beside the winner at a table whose hand end is timed', () => {
  assert.match(src('components/game/GameHUD.jsx'), /\{!timedHandKey && equityResults && Object\.keys\(equityResults\)\.length > 0/);
});

test('on a computer the strip is as wide as the action bar: the Last Hand button beside it stays free', () => {
  const css = src('components/game/ShowdownStrip.css');
  const wide = css.indexOf('min(100vw - 16px, 980px)');
  const desk = css.indexOf('max(560px, var(--app-bar-w, 980px))');
  assert.ok(wide > 0 && desk > wide, 'the desktop width comes after the tablet width');
});
