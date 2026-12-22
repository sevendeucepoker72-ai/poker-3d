// Platform sweep 2026-12-22 (p3d-phone-no-blur-rule-dropped) - the build's CSS
// minifier (Vite 8: lightningcss, with targets from vite.config.js
// build.target) DROPS an unprefixed `backdrop-filter` written BEFORE
// `-webkit-backdrop-filter` in the same rule, and keeps only the -webkit- one.
// Chrome reads only the unprefixed property, so the phone no-blur rule
// (mobile-overrides.css `@media (max-width: 767px) { * { ... } }`) did
// nothing on Android Chrome, and 31 blur rules lost their blur on Chrome /
// Firefox. Every rule now writes -webkit- first. This test runs the SAME
// minifier with the SAME targets over every CSS file under src/.
// node:test; lightningcss comes with vite (resolved through vite, as vite does).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const require = createRequire(import.meta.url);
const { transform } = createRequire(require.resolve('vite'))('lightningcss');
const CANON = fs.readFileSync(path.join(ROOT, 'canonical-features.txt'), 'utf8');
const VITE_CONFIG = fs.readFileSync(path.join(ROOT, 'vite.config.js'), 'utf8');

// vite.config.js build.target, converted the way Vite's convertTargets() does
// (es2019 expands to chrome73 / edge79 / safari12.1 / ios12.1 / firefox64 /
// opera60; the lowest version per browser wins). If the config's target
// changes, update both lines.
const BUILD_TARGET = "target: ['es2019', 'safari14', 'chrome87', 'firefox78', 'edge88'],";
const v = (major, minor = 0) => (major << 16) | (minor << 8);
const TARGETS = { chrome: v(73), edge: v(79), safari: v(12, 1), ios_saf: v(12, 1), firefox: v(64), opera: v(60) };

const PHONE_TOKEN = '*{-webkit-backdrop-filter:none!important;backdrop-filter:none!important}';
const UNPREFIXED = /(^|[^-\w])backdrop-filter\s*:/;
const PREFIXED = /-webkit-backdrop-filter\s*:/;

function cssFiles(dir) {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...cssFiles(p));
    else if (e.name.endsWith('.css')) out.push(p);
  }
  return out;
}
const FILES = cssFiles(path.join(ROOT, 'src'));
const rel = (p) => path.relative(ROOT, p).split(path.sep).join('/');
const minify = (code) => transform({ filename: 'x.css', code: Buffer.from(code), minify: true, targets: TARGETS }).code.toString();
const blocks = (css) => css.match(/\{[^{}]*\}/g) || [];
const webkitOnly = (css) => blocks(css).filter((b) => PREFIXED.test(b) && !UNPREFIXED.test(b));

test('the targets mirror vite.config.js build.target', () => {
  assert.ok(VITE_CONFIG.includes(BUILD_TARGET), 'vite.config.js build.target changed: update BUILD_TARGET and TARGETS here');
});

test('CONTROL: the minifier drops the unprefixed line when it comes first, keeps both when -webkit- is first', () => {
  assert.equal(minify('@media (max-width:767px){*{backdrop-filter:none!important;-webkit-backdrop-filter:none!important}}'),
    '@media (max-width:767px){*{-webkit-backdrop-filter:none!important}}');
  assert.equal(minify('@media (max-width:767px){*{-webkit-backdrop-filter:none!important;backdrop-filter:none!important}}'),
    `@media (max-width:767px){${PHONE_TOKEN}}`);
  assert.equal(webkitOnly(minify('.a{backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px)}')).length, 1);
  assert.equal(webkitOnly(minify('.a{-webkit-backdrop-filter:blur(8px);backdrop-filter:blur(8px)}')).length, 0);
});

test('no source rule writes backdrop-filter before -webkit-backdrop-filter', () => {
  const bad = [];
  for (const f of FILES) {
    const src = fs.readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '));
    const re = /\{[^{}]*\}/g;
    let m;
    while ((m = re.exec(src))) {
      const iU = m[0].search(UNPREFIXED);
      const iP = m[0].search(PREFIXED);
      if (iU >= 0 && iP >= 0 && iU < iP) bad.push(`${rel(f)}:${src.slice(0, m.index).split('\n').length}`);
    }
  }
  assert.deepEqual(bad, [], 'write -webkit-backdrop-filter first');
});

test('every src CSS file, minified like the build: no rule keeps ONLY -webkit-backdrop-filter', () => {
  assert.ok(FILES.length > 50, `found ${FILES.length} CSS files`);
  const bad = [];
  for (const f of FILES) {
    for (const b of webkitOnly(minify(fs.readFileSync(f, 'utf8')))) bad.push(`${rel(f)}: ${b.slice(0, 120)}`);
  }
  assert.deepEqual(bad, []);
});

test('the phone no-blur rule keeps both forms in the built CSS, and canonical-features locks it', () => {
  const out = minify(fs.readFileSync(path.join(ROOT, 'src/mobile-overrides.css'), 'utf8'));
  assert.ok(out.includes(`@media (max-width:767px){${PHONE_TOKEN}}`), 'mobile-overrides.css phone rule');
  assert.ok(CANON.split(/\r?\n/).includes(PHONE_TOKEN), 'canonical-features.txt token');
});
