import test from 'node:test';
import assert from 'node:assert/strict';
import { keyOf, measureChanges } from '../src/budgetEffect.js';

const log = (day, from, to, extra = {}) => ({ account: 'a', level: 'adset', objectId: '1', at: new Date(`${day}T10:00:00+07:00`), from, to, source: 'sync', ...extra });
const stats = (byDate) => new Map([[keyOf('a', 'adset', '1'), new Map(Object.entries(byDate).map(([d, [spend, leads]]) => [d, { spend, leads }]))]]);
const run = (logs, byDate, days = 1) => measureChanges(logs, stats(byDate), { days, since: '2026-12-01', now: '2026-12-20' });

test('giá số trước/sau nhân 11,1%, không tính ngày đổi', () => {
  const { rows, summary } = run([log('2026-12-10', 100, 150)], { '2026-12-09': [1000, 10], '2026-12-10': [9999, 1], '2026-12-11': [1500, 10] });
  assert.equal(Math.round(rows[0].before.cost * 1000), 111100);
  assert.equal(rows[0].status, 'bad');
  assert.equal(rows[0].bucket, 'up50');
  assert.equal(summary.find((b) => b.key === 'up50').bad, 1);
});

test('chưa đủ ngày sau thì chờ, mất hết lead là xấu', () => {
  assert.equal(run([log('2026-12-19', 100, 120)], {}).rows[0].status, 'waiting');
  const r = run([log('2026-12-10', 100, 120)], { '2026-12-09': [1000, 5], '2026-12-11': [800, 0] }).rows[0];
  assert.equal(r.status, 'bad');
  assert.equal(r.change, null);
});

test('gộp trong ngày, đánh dấu đổi chen giữa và không đưa vào tổng hợp', () => {
  const { rows, summary } = run(
    [log('2026-12-10', 100, 120), log('2026-12-10', 120, 130, { at: new Date('2026-12-10T15:00:00+07:00') }), log('2026-12-11', 130, 100)],
    { '2026-12-09': [1000, 10], '2026-12-11': [1000, 10], '2026-12-12': [1000, 10] },
  );
  const first = rows.find((r) => r.date === '2026-12-10');
  assert.deepEqual([first.from, first.to, first.times, first.mixed], [100, 130, 2, true]);
  assert.equal(summary.reduce((s, b) => s + b.total, 0), 0);
});
