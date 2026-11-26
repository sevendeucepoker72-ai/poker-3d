// 2026-11-26 (players / profiles build) - ON-14, the .online client: the roles /
// VIP self-heal (refreshUserRolesFromMe) never ran - it accepted only an
// all-digits master id (master ids are uuids) and called /me with no sign-in
// (refused under REQUIRE_AUTH_ENFORCE=1). It now uses the uuid subject of this
// tab's own bearer, sends that bearer, and keeps only roles / VIP fields.
// node:test, no dependency; loads the REAL pure module + static guards.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const SRC_DIR = new URL('../../src/', import.meta.url);
const M = await import(new URL('utils/meRefresh.js', SRC_DIR).href);
const readSrc = (rel) => fs.readFileSync(new URL(rel, SRC_DIR), 'utf8');

const UID = '0b1c2d3e-4f50-4617-8899-aabbccddeeff';

test('masterIdForMe: any uuid spelling; never digits-only or a name', () => {
  assert.equal(M.masterIdForMe(UID), UID);
  assert.equal(M.masterIdForMe(UID.toUpperCase()), UID.toUpperCase());
  assert.equal(M.masterIdForMe(UID.replace(/-/g, '')), UID.replace(/-/g, ''));
  for (const bad of ['12345', '', null, undefined, 'john.smith', `${UID}0`]) assert.equal(M.masterIdForMe(bad), null);
});

test('meRequestInit: this tab bearer, no cookies; none without a bearer', () => {
  assert.deepEqual(M.meRequestInit('a.b.c'), { method: 'GET', credentials: 'omit', headers: { Authorization: 'Bearer a.b.c' } });
  assert.equal(M.meRequestInit(null), null);
  assert.equal(M.meRequestInit(''), null);
});

test('mePatchFrom: only roles / isVip / vipLevel / vipExpiration (never PII)', () => {
  const body = { success: true, data: {
    id: UID, email: 'x@example.invalid', phone: '5550000000', gamesSuspended: false,
    roles: ['player', 'dealer', 7], isVip: true, vipLevel: 2, vipLevelExpiration: '2027-01-01T07:00:00.000Z',
  } };
  assert.deepEqual(M.mePatchFrom(body), {
    userRoles: ['player', 'dealer'], isVip: true, vipLevel: 2, vipExpiration: '2027-01-01T07:00:00.000Z',
  });
  assert.deepEqual(M.mePatchFrom({ roles: [], isVip: false }), { userRoles: [], isVip: false });
  assert.deepEqual(M.mePatchFrom({ vipExpiration: '2027-02-01', vipLevelExpiration: 'x' }), { vipExpiration: '2027-02-01' });
  assert.deepEqual(M.mePatchFrom(null), {});
});

test('static: App refreshes with the bearer and keeps the auto-heal tags', () => {
  const app = readSrc('App.jsx');
  assert.ok(!app.includes("sub && /^\\d+$/.test(sub)"), 'the digits-only check is gone');
  assert.ok(app.includes('masterId = masterIdForMe(oidcSubject(bearer));'));
  assert.ok(app.includes('const init = masterId ? meRequestInit(bearer) : null;'));
  assert.ok(app.includes('const patch = mePatchFrom(body);'));
  assert.ok(app.includes('[dealer-auto-heal] userRoles merged from /me'));
  assert.ok(app.includes('[vip-auto-heal] isVip merged from /me'));
});
