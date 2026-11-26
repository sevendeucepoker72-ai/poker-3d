// 2026-11-26 (players / profiles build) - ON-15, the .online client: the club
// member card's "Win Rate" is the server's chipsWon / (chipsWon + chipsLost)
// (poker-server clubManager.ts), a chip ratio that matched no other win rate.
// It is labelled "Chips Won %" (field and formula unchanged).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const src = fs.readFileSync(new URL('../../src/components/ui/ClubsPanel.jsx', import.meta.url), 'utf8');

test('static: the club member card says "Chips Won %", never "Win Rate"', () => {
  assert.ok(src.includes('<span className="club-profile-label">Chips Won %</span>'));
  assert.ok(src.includes('title="Share of chips won vs lost in this club"'));
  assert.ok(!src.includes('<span className="club-profile-label">Win Rate</span>'));
  assert.ok(src.includes('{memberProfile.winRate}%'), 'the server field is still shown');
});
