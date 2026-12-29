import { test } from 'node:test';
import assert from 'node:assert/strict';
import { budgetScope, currentBudget, observeLimits, observeSpend, parseBudget, parseSpend, topupsFromProposals } from '../src/accountBudget.js';

test('đọc ngân sách: đổi micros, dùng hạn mức đã điều chỉnh, vô hạn = null', () => {
  const b = parseBudget({ id: '1', status: 'APPROVED', approvedSpendingLimitMicros: '2000000000000', adjustedSpendingLimitMicros: '2100000000000', amountServedMicros: '1748974000000' });
  assert.equal(b.limit, 2100000);
  assert.equal(b.spent, 1748974);
  assert.equal(parseBudget({ approvedSpendingLimitType: 'INFINITE' }).limit, null);
});

test('ngân sách hiện tại: đã duyệt, đang trong thời hạn', () => {
  const list = [
    { id: 'old', status: 'APPROVED', start: '2026-01-01 00:00:00', end: '2026-02-01 00:00:00' },
    { id: 'now', status: 'APPROVED', start: '2026-10-26 00:00:00', end: '' },
    { id: 'future', status: 'APPROVED', start: '2027-01-01 00:00:00', end: '' },
  ];
  assert.equal(currentBudget(list, '2026-12-29 10:00:00').id, 'now');
});

test('lần nạp = chênh lệch hạn mức của từng đề xuất đã duyệt', () => {
  const p = (at, type, limit, status = 'APPROVED_HELD', budget = 'b1') => ({ at, type, limit, status, budget, name: '' });
  const out = topupsFromProposals([p('3', 'UPDATE', 1500), p('1', 'CREATE', 1000, 'APPROVED', ''), p('2', 'UPDATE', 3000), p('4', 'UPDATE', 9999, 'PENDING')]);
  assert.deepEqual(out.map((x) => [x.amount, x.total, x.kind]), [[1000, 1000, 'new'], [2000, 3000, 'add'], [-1500, 1500, 'cut']]);
});

test('tự ghi lịch sử khi hạn mức đổi', () => {
  const budget = { id: '1', status: 'APPROVED', limit: 1000, start: '2026-10-26 00:00:00', name: 'x' };
  const first = observeLimits([], [budget], '2026-12-01 00:00:00');
  assert.equal(first[0].at, budget.start);
  assert.equal(observeLimits(first, [budget]).length, 1);
  const next = observeLimits(first, [{ ...budget, limit: 1500 }], '2026-12-29 09:00:00');
  assert.deepEqual([next[1].amount, next[1].at], [500, '2026-12-29 09:00:00']);
});

test('quyền xem: không phải admin chỉ thấy của mình, kể cả khi đang xem như người khác', () => {
  const admin = { _id: 'a', role: 'admin' };
  const leader = { _id: 'l', role: 'leader' };
  const staff = { _id: 's', role: 'nhanvienmkt' };
  assert.deepEqual(budgetScope(admin, admin).filter, {});
  assert.deepEqual(budgetScope(admin, staff).filter, { owner: 's' });
  assert.deepEqual(budgetScope(leader, staff), { filter: { owner: 'l' }, ownOnly: true });
});

test('chi tiêu: gộp theo ngày và giờ, bỏ giờ không chi', () => {
  const row = (date, hour, micros) => ({ segments: { date, hour }, metrics: { costMicros: String(micros) } });
  const { today, days } = parseSpend([
    row('2026-12-29', 9, 2000000), row('2026-12-29', 7, 1000000), row('2026-12-29', 8, 0), row('2026-12-28', 23, 5000000),
  ], '2026-12-29');
  assert.deepEqual(today, { day: '2026-12-29', total: 3, hours: [{ hour: 7, spent: 1 }, { hour: 9, spent: 2 }] });
  assert.deepEqual(days, [
    { date: '2026-12-29', total: 3, from: 7, to: 10, hours: [[7, 1], [9, 2]] },
    { date: '2026-12-28', total: 5, from: 23, to: 24, hours: [[23, 5]] },
  ]);
});

test('chi tiêu: ghi mốc mỗi khi số trong ngày đổi, sang ngày mới thì bỏ mốc cũ', () => {
  const day = '2026-12-29';
  const old = [{ at: '2026-12-28 23:00:00', total: 9, delta: 1 }];
  const first = observeSpend(old, { day, total: 3 }, day + ' 08:00:00');
  assert.deepEqual(first, [{ at: day + ' 08:00:00', total: 3, delta: null }]);
  assert.deepEqual(observeSpend(first, { day, total: 3 }, day + ' 08:10:00'), first);
  assert.equal(observeSpend(first, { day, total: 5 }, day + ' 08:20:00').at(-1).delta, 2);
});
