import assert from 'node:assert/strict';
import test from 'node:test';
import { ALL_KEYS, PRESETS, canViewUser, effectivePermissions, roleOf, sanitize, viewingPermissions } from '../src/permissions.js';

const team = { _id: 't1', leader: 'l1' };
const otherTeam = { _id: 't2', leader: 'l2' };
const admin = { _id: 'a1', role: 'admin' };
const leader = { _id: 'l1', role: 'leader' };
const mktInTeam = { _id: 'm1', role: 'nhanvienmkt', team: 't1' };
const mktOther = { _id: 'm2', role: 'nhanvienmkt', team: 't2' };
const mktFree = { _id: 'm3', role: 'nhanvienmkt' };

test('admin xem được dữ liệu của mọi người', () => {
  for (const u of [leader, mktInTeam, mktOther, mktFree, { _id: 'a2', role: 'admin' }]) assert.equal(canViewUser(admin, u, null), true);
});

test('leader chỉ xem được nhân viên thuộc team mình', () => {
  assert.equal(canViewUser(leader, leader, null), true);
  assert.equal(canViewUser(leader, mktInTeam, team), true);
  assert.equal(canViewUser(leader, mktOther, otherTeam), false);
  assert.equal(canViewUser(leader, mktFree, null), false);
  // Đưa nhầm team của mình cho người thuộc team khác cũng không qua.
  assert.equal(canViewUser(leader, mktOther, team), false);
});

test('leader không xem được leader khác hay admin, kể cả khi họ mang mã team của mình', () => {
  assert.equal(canViewUser(leader, { _id: 'l2', role: 'leader', team: 't1' }, team), false);
  assert.equal(canViewUser(leader, { _id: 'a1', role: 'admin', team: 't1' }, team), false);
});

test('nhân viên MKT và sale chỉ xem được chính mình', () => {
  assert.equal(canViewUser(mktInTeam, mktInTeam, team), true);
  assert.equal(canViewUser(mktInTeam, { _id: 'm9', role: 'nhanvienmkt', team: 't1' }, team), false);
  assert.equal(canViewUser({ _id: 'l1', role: 'sale' }, mktInTeam, team), false);
});

test('leader xem nhân viên thì chỉ có quyền xem, không thấy trang chứa token', () => {
  const keys = viewingPermissions(leader);
  assert.ok(keys.includes('report.view') && keys.includes('orders.view'));
  assert.ok(keys.every((k) => k.endsWith('.view')));
  assert.ok(!keys.includes('setup.view') && !keys.includes('telegram.view'));
});

test('leader bị admin tắt trang nào thì xem nhân viên cũng không có trang đó', () => {
  const keys = viewingPermissions({ ...leader, permissions: ['report.view', 'report.edit'] });
  assert.deepEqual(keys, ['report.view']);
});

test('admin luôn toàn quyền dù danh sách quyền riêng bị thiếu', () => {
  const keys = effectivePermissions({ role: 'admin', permissions: ['guide.view'] });
  assert.ok(ALL_KEYS.every((k) => keys.includes(k)) && keys.includes('users.view'));
});

test('chưa chỉnh quyền riêng thì dùng mặc định theo vai trò', () => {
  assert.deepEqual(new Set(effectivePermissions({ role: 'nhanvienmkt', permissions: [] })), new Set(PRESETS.nhanvienmkt));
  assert.ok(!effectivePermissions({ role: 'nhanvienmkt' }).includes('orders.delete'));
  assert.ok(!effectivePermissions({ role: 'leader' }).includes('users.view'));
});

test('có quyền chức năng thì tự có quyền vào trang đó, trang khác thì không', () => {
  assert.deepEqual(new Set(effectivePermissions({ role: 'nhanvienmkt', permissions: ['orders.delete'] })), new Set(['orders.delete', 'orders.view']));
});

test('quyền lạ và quyền trùng bị loại, không tự cấp được trang phân quyền', () => {
  assert.deepEqual(sanitize(['orders.view', 'orders.view', 'users.view', 'abc', null]), ['orders.view']);
  assert.deepEqual(sanitize('orders.view'), []);
  assert.deepEqual(effectivePermissions({ role: 'leader', permissions: ['users.view', 'guide.view'] }), ['guide.view']);
});

test('tài khoản cũ "staff" thành leader, vai trò lạ thành nhân viên MKT', () => {
  assert.equal(roleOf({ role: 'staff' }), 'leader');
  assert.equal(roleOf({ role: 'gi-do' }), 'nhanvienmkt');
  assert.equal(roleOf({}), 'nhanvienmkt');
});
