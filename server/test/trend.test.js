import assert from 'node:assert/strict';
import test from 'node:test';
import { buildTrend, fillHours, lastHourOf } from '../src/trend.js';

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

test('Google: giờ chưa lấy số giữ chi phí gần nhất, lead đếm theo đơn', () => {
  const snaps = [{ campaignId: 'a', hour: 8, spend: 100, leads: 1 }, { campaignId: 'a', hour: 10, spend: 300, leads: 2 }];
  const leads = { 9: 2, 11: 3 };
  const t = buildTrend(fillHours(snaps, 11, (_, h) => leads[h]));
  assert.deepEqual([8, 9, 10, 11].map((h) => t.hours[h].price), [100, 50, 150, 100]);
  assert.deepEqual([8, 9, 10, 11].map((h) => !!t.hours[h].estimated), [false, true, false, true]);
  assert.equal(t.hours[12].price, null);
});

test('lastHourOf tính theo giờ Việt Nam', () => {
  const now = Date.parse('2026-12-24T03:30:00Z');
  assert.equal(lastHourOf('2026-12-24', now), 10);
  assert.equal(lastHourOf('2026-12-23', now), 23);
  assert.equal(lastHourOf('2026-12-25', now), -1);
});
