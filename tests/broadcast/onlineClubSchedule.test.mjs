// Platform sweep 2 (2026-12-23, x-ps-rest-1 / x-ps-rest-6), the .online client's
// Clubs panel.
// - Schedule Table sends the full ISO instant (browser zone) for the form's
//   zone-less datetime-local value; poker-server reads a zone-less time as
//   Denver time and keeps a time with a zone as sent.
// - A referral join the club still has to approve (status 'pending') shows the
//   panel's existing "Join request sent! Waiting for approval." line.
// node:test, no dependency; loads the REAL pure module + static guards on JSX.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const SRC_DIR = new URL('../../src/', import.meta.url);
const S = await import(new URL('utils/clubSchedule.js', SRC_DIR).href);
const panel = fs.readFileSync(new URL('components/ui/ClubsPanel.jsx', SRC_DIR), 'utf8');

test('a datetime-local value becomes the same wall time in the browser zone, as a full ISO instant', () => {
  const v = '2026-07-07T19:30';
  const iso = S.scheduledTimeIso(v);
  assert.match(iso, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
  const back = new Date(iso);
  assert.deepEqual(
    [back.getFullYear(), back.getMonth() + 1, back.getDate(), back.getHours(), back.getMinutes()],
    [2026, 7, 7, 19, 30],
  );
  // With seconds too (some browsers send them).
  assert.equal(S.scheduledTimeIso('2026-12-24T18:00:30'), new Date(2026, 11, 24, 18, 0, 30).toISOString());
  // A value that already carries a zone keeps its instant.
  assert.equal(S.scheduledTimeIso('2026-07-08T01:30:00.000Z'), '2026-07-08T01:30:00.000Z');
});

test('an empty or unreadable value is passed through (the server applies its own rule)', () => {
  assert.equal(S.scheduledTimeIso(''), '');
  assert.equal(S.scheduledTimeIso('   '), '');
  assert.equal(S.scheduledTimeIso(undefined), '');
  assert.equal(S.scheduledTimeIso('not a time'), 'not a time');
});

test('static: Schedule Table sends scheduledTimeIso(schedTableTime), not the raw form value', () => {
  assert.ok(panel.includes("import { scheduledTimeIso } from '../../utils/clubSchedule';"));
  assert.ok(panel.includes('scheduledTime: scheduledTimeIso(schedTableTime),'));
  assert.ok(!panel.includes('scheduledTime: schedTableTime,'));
});

test('static: a pending referral join shows the existing approval line; a joined one clears it', () => {
  const start = panel.indexOf('const onReferralJoined = (data) => {');
  assert.ok(start > 0);
  const end = panel.indexOf('const onReferralStatsReceived', start);
  const body = panel.slice(start, end);
  assert.ok(body.includes("if (data.status === 'pending') {"));
  assert.ok(body.includes("setError('Join request sent! Waiting for approval.');"));
  assert.ok(body.includes("setError('');"));
  assert.ok(body.includes("socket.emit('getMyClubs');"), 'the club list still refreshes');
  // The same wording the club-code join already uses (no new text).
  const joined = panel.slice(panel.indexOf('const onClubJoined = (data) => {'), panel.indexOf('const onClubLeft'));
  assert.ok(joined.includes("setError('Join request sent! Waiting for approval.');"));
});
