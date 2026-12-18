import assert from 'node:assert/strict';
import test from 'node:test';
import { buildTrend } from '../src/trend.js';

test('giá số theo giờ: gộp lũy kế các chiến dịch, giờ không có ảnh để trống', () => {
  const t = buildTrend([
    { campaignId: 'a', hour: 8, spend: 100, leads: 1 },
    { campaignId: 'a', hour: 10, spend: 300, leads: 2 },
    { campaignId: 'b', hour: 10, spend: 100, leads: 2 },
  ], 150);
  assert.equal(t.hours[8].price, 100);
  assert.equal(t.hours[9].price, null);
  assert.equal(t.hours[10].price, 100);
  assert.equal(t.stats.latest, 100);
  assert.equal(t.stats.lastHour, 10);
  assert.equal(t.stats.status, 'ok');
  assert.equal(t.stats.changePct, 0);
});

test('vượt hòa vốn và chưa có lead', () => {
  const t = buildTrend([{ campaignId: 'a', hour: 5, spend: 500, leads: 2 }, { campaignId: 'a', hour: 6, spend: 900, leads: 3 }], 200);
  assert.equal(t.stats.status, 'over');
  assert.equal(t.stats.max, 300);
  assert.ok(Math.abs(t.stats.changePct - 0.2) < 1e-9);
  assert.equal(buildTrend([{ campaignId: 'a', hour: 5, spend: 50, leads: 0 }], 200).stats.status, 'empty');
});
