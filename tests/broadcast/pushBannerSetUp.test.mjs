// 2026-12-22 (platform sweep 2) - p3d-app-4, the .online lobby push banner:
// "Set up" ran window.open(target, '_blank', 'noopener,noreferrer'), which
// ALWAYS returns null (the noopener feature), so the banner never dismissed
// and the anchor's own target=_blank then opened a second tab. The anchor
// alone opens the tab now, and the banner dismisses once the click has run.
// node:test, no dependency; static guard on the component.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const SRC = fs.readFileSync(new URL('../../src/components/PlayerAppPushBanner.jsx', import.meta.url), 'utf8');
const code = SRC.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');

test('Set up: no extra window.open; the anchor opens the one tab; dismiss is deferred past the click', () => {
  assert.ok(!code.includes('window.open('), 'no second tab');
  assert.ok(!code.includes('preventDefault'), 'the link click is never cancelled');
  const anchor = code.slice(code.indexOf('<a'), code.indexOf('Set up'));
  assert.ok(anchor.includes('href={target}'));
  assert.ok(anchor.includes('target="_blank"'));
  assert.ok(anchor.includes('rel="noopener noreferrer"'));
  assert.ok(/onClick=\{\(\) => \{\s*setTimeout\(dismiss, 0\);\s*\}\}/.test(anchor));
  // the dismiss it runs is the 30-day one (same key, same writer as the X)
  assert.ok(code.includes("const STORAGE_KEY = 'apk_online_push_banner_dismissed_at';"));
  assert.ok(/const dismiss = \(\) => \{\s*try \{ localStorage\.setItem\(STORAGE_KEY, String\(Date\.now\(\)\)\); \} catch \(_\) \{\}\s*setVisible\(false\);/.test(code));
  // the canonical lock token stays
  assert.ok(code.includes('player-app-push-banner--lobby'));
});
