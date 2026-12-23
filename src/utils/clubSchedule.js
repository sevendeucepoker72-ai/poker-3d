// Platform sweep 2 (2026-12-23, x-ps-rest-1). PURE - no imports, so the tests
// load it in Node.
//
// The club Schedule Table form is a <input type="datetime-local">: its value
// ("2026-07-07T19:30") has no zone and is the manager's OWN wall time, the
// zone the scheduled list shows it back in (new Date(...).toLocaleString()).
// poker-server read that naive string as server UTC (Railway runs UTC), so a
// 7:30 PM table opened hours early; it now reads a zone-less time as Denver
// time and keeps a time that carries a zone as sent. The client sends the
// full ISO instant, so a manager in any zone gets the time they picked.

/**
 * The datetime-local value as a full ISO instant (browser zone), or the
 * trimmed value unchanged when it is not a date the browser can read (the
 * server then applies its own rule). Empty in, empty out.
 */
export function scheduledTimeIso(localValue) {
  const raw = typeof localValue === 'string' ? localValue.trim() : '';
  if (!raw) return raw;
  const d = new Date(raw);
  return Number.isNaN(d.getTime()) ? raw : d.toISOString();
}
