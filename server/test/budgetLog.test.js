import { test } from 'node:test';
import assert from 'node:assert/strict';
import { changedBudgets, mergeLogs, parseActivity } from '../src/budgetLog.js';

test('chỉ ghi khi ngân sách thật sự đổi; chiến dịch phải có ngân sách riêng', () => {
  const next = new Map([['a', { budget: 200 }], ['b', { budget: 100 }], ['c', { budget: 0 }]]);
  const old = [{ id: 'a', budget: 100 }, { id: 'b', budget: 100 }, { id: 'c', budget: 50 }];
  assert.deepEqual(changedBudgets('adset', old, next), [{ objectId: 'a', from: 100, to: 200 }]);
  assert.deepEqual(changedBudgets('campaign', old, next), []);
});

test('đọc nhật ký Meta dạng số và dạng lồng nhau, dữ liệu lạ thì bỏ qua', () => {
  const event = (extra, type = 'update_ad_set_budget') => ({ event_type: type, object_id: '1', event_time: '2026-12-20T03:00:00+0000', actor_name: 'An', extra_data: JSON.stringify(extra) });
  const flat = parseActivity(event({ old_value: 100000, new_value: '150000' }));
  assert.deepEqual([flat.level, flat.from, flat.to, flat.by], ['adset', 100000, 150000, 'An']);
  const nested = parseActivity(event({ old_value: { old_value: 1000 }, new_value: { new_value: 2500 } }, 'update_campaign_budget'), 100);
  assert.deepEqual([nested.level, nested.from, nested.to], ['campaign', 10, 25]);
  assert.equal(parseActivity(event({ old_value: '₫100.000', new_value: 'x' })), null);
  assert.equal(parseActivity(event({ old_value: 1, new_value: 2 }, 'update_ad_set_name')), null);
});

test('lần đồng bộ trùng với dòng của Meta chỉ hiện một lần', () => {
  const at = (h) => new Date(Date.UTC(2026, 11, 20, h));
  const list = mergeLogs([
    { source: 'meta', at: at(1), from: 100, to: 200, by: 'An' },
    { source: 'sync', at: at(2), from: 100, to: 200 },
    { source: 'sync', at: at(3), from: 200, to: 300 },
  ]);
  assert.deepEqual(list.map((l) => [l.to, l.by]), [[300, ''], [200, 'An']]);
});
