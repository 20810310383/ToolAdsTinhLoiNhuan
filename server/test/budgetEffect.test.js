import test from 'node:test';
import assert from 'node:assert/strict';
import { keyOf, measureChanges } from '../src/budgetEffect.js';

const at = (day, hour) => new Date(`${day}T${String(hour).padStart(2, '0')}:30:00+07:00`);
const log = (day, hour, from, to) => ({ account: 'a', level: 'adset', objectId: '1', at: at(day, hour), from, to, source: 'sync' });
const day = (spend, leads, snaps = []) => ({ spend, leads, snaps: snaps.map(([hour, s, l]) => ({ hour, spend: s, leads: l })) });
const run = (logs, days, now = at('2026-12-20', 15), extra = {}) =>
  measureChanges(logs, new Map([[keyOf('a', 'adset', '1'), { days: new Map(Object.entries(days)), ...extra }]]), { days: 1, from: '2026-12-01', to: '2026-12-31', now: now.getTime() });

test('tính đến từng giờ: trước 24 giờ, sau đến hiện tại, giá số nhân 11,1%', () => {
  const { rows, summary } = run([log('2026-12-20', 10, 100, 150)], {
    '2026-12-19': day(1000, 10, [[9, 400, 4]]),
    '2026-12-20': day(900, 3, [[9, 300, 3]]),
  });
  const [r] = rows;
  assert.deepEqual([r.before.spend, r.before.leads], [900, 9]); // 600 hôm qua từ 10h + 300 sáng nay
  assert.deepEqual([r.after.spend, r.after.leads], [600, 0]);
  assert.equal(r.running, true);
  assert.equal(r.after.hours, 5);
  assert.equal(r.status, 'bad'); // đã tiêu quá tiền một lead mà chưa có lead
  assert.equal(summary.find((b) => b.key === 'up50').bad, 1);
});

test('mỗi lần đổi một dòng, khoảng so dừng ở lần đổi liền trước và kế tiếp', () => {
  const { rows } = run([log('2026-12-20', 8, 100, 200), log('2026-12-20', 12, 200, 100)], {
    '2026-12-19': day(0, 0),
    '2026-12-20': day(1000, 10, [[7, 200, 2], [11, 600, 4]]),
  });
  assert.equal(rows.length, 2);
  assert.deepEqual([rows[1].after.spend, rows[1].after.leads, rows[1].running], [400, 2, false]);
  assert.deepEqual([rows[0].before.spend, rows[0].before.leads], [400, 2]);
  assert.deepEqual([rows[0].after.spend, rows[0].after.leads], [400, 6]);
  assert.equal(rows[0].status, 'good');
});

test('lead theo đơn lấy đúng giờ; thiếu số theo giờ thì không so; vừa đổi thì chờ', () => {
  const days = { '2026-12-19': day(1000, 0, [[9, 400, 0]]), '2026-12-20': day(500, 0, [[9, 300, 0]]) };
  const leadsBefore = (date, h) => (date === '2026-12-19' ? h : h >= 24 ? 4 : 2);
  const r = run([log('2026-12-20', 10, 100, 150)], days, at('2026-12-20', 15), { leadsBefore }).rows[0];
  assert.deepEqual([r.before.leads, r.after.leads], [16, 2]);

  const gap = run([log('2026-12-20', 10, 100, 150)], { ...days, '2026-12-20': day(500, 0) }).rows[0];
  assert.deepEqual([gap.status, gap.reason], ['nodata', 'nohour']);

  const fresh = run([log('2026-12-20', 10, 100, 150)], {
    '2026-12-19': day(1000, 10, [[9, 400, 4]]),
    '2026-12-20': day(300, 3, [[9, 300, 3]]),
  }).rows[0];
  assert.deepEqual([fresh.status, fresh.reason], ['waiting', 'nospend']);
});

test('lọc theo ngày đổi', () => {
  const logs = [log('2026-12-10', 10, 100, 150), log('2026-12-20', 10, 150, 100)];
  const { rows } = measureChanges(logs, new Map(), { days: 1, from: '2026-12-01', to: '2026-12-10', now: at('2026-12-20', 15).getTime() });
  assert.deepEqual(rows.map((r) => r.date), ['2026-12-10']);
});
