import assert from 'node:assert/strict';
import test from 'node:test';
import { LEGACY_LOGIN, loginFor, loginsOf, reassignments, removeLogin, saveLogin } from '../src/googleLogins.js';
import { exchangeCode } from '../src/google.js';

const user = () => ({ googleToken: 'old', googleLogins: [{ _id: 'b', email: 'b@gmail.com', token: 'tb' }] });

test('nhiều Gmail: gán đúng Gmail, không còn thì lấy cái đầu', () => {
  assert.deepEqual(loginsOf(user()).map((l) => l.id), [LEGACY_LOGIN, 'b']);
  assert.equal(loginFor(user(), { googleLogin: 'b' }).token, 'tb');
  assert.equal(loginFor(user(), { googleLogin: '' }).token, 'old');
  assert.equal(loginFor(user(), { googleLogin: 'mất' }).token, 'old');
  assert.equal(loginFor({}, {}), null);
});

test('nhiều Gmail: kết nối lại thì thay token, Gmail mới thì thêm, ngắt từng cái', () => {
  const u = user();
  saveLogin(u, { email: 'b@gmail.com', sealed: 'tb2' });
  saveLogin(u, { email: 'c@gmail.com', sealed: 'tc' });
  assert.deepEqual(u.googleLogins.map((l) => l.token), ['tb2', 'tc']);
  removeLogin(u, LEGACY_LOGIN);
  removeLogin(u, 'b');
  assert.equal(u.googleToken, '');
  assert.deepEqual(u.googleLogins.map((l) => l.email), ['c@gmail.com']);
});

test('nhiều Gmail: chuyển tài khoản sang Gmail thấy được nó', () => {
  const accounts = [
    { _id: 1, actId: '1', googleLogin: '' },
    { _id: 2, actId: '2', googleLogin: 'đã ngắt' },
    { _id: 3, actId: '3', googleLogin: 'b' },
    { _id: 4, actId: '4', googleLogin: '' },
  ];
  const seen = new Map([
    ['1', [{ loginId: 'b', loginCustomerId: '999' }]],
    ['2', [{ loginId: LEGACY_LOGIN }]],
    ['3', [{ loginId: 'b' }]],
  ]);
  assert.deepEqual(reassignments(user(), accounts, seen, new Set()), [
    { id: 1, googleLogin: 'b', loginCustomerId: '999' },
    { id: 2, googleLogin: LEGACY_LOGIN, loginCustomerId: '' },
  ]);
  assert.deepEqual(reassignments(user(), accounts.slice(0, 1), seen, new Set([LEGACY_LOGIN])), []);
});

const reply = (body) => async () => ({ ok: true, status: 200, json: async () => body });
const idToken = `x.${Buffer.from(JSON.stringify({ email: 'a@gmail.com' })).toString('base64url')}.y`;

test('đổi mã lấy token kèm địa chỉ Gmail, thiếu quyền Google Ads thì báo lỗi', async () => {
  const ok = { refresh_token: 'r', id_token: idToken, scope: 'openid https://www.googleapis.com/auth/adwords' };
  assert.deepEqual(await exchangeCode({ fetchImpl: reply(ok) }), { refreshToken: 'r', email: 'a@gmail.com' });
  await assert.rejects(exchangeCode({ fetchImpl: reply({ ...ok, scope: 'openid email' }) }), /Google Ads/);
});
