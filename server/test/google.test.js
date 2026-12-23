import assert from 'node:assert/strict';
import test from 'node:test';
import { authUrl, cleanCustomerId, insightQueries, isCustomerId, toInsightRows, toStatuses } from '../src/google.js';

test('ID khách hàng Google bỏ dấu gạch và kiểm tra đủ 10 số', () => {
  assert.equal(cleanCustomerId('123-456-7890'), '1234567890');
  assert.ok(isCustomerId('123-456-7890'));
  assert.ok(!isCustomerId('12345'));
  assert.ok(!isCustomerId('12345678ab'));
});

test('câu truy vấn theo cấp chiến dịch và nhóm quảng cáo', () => {
  const c = insightQueries({ level: 'campaign', since: '2026-12-01', until: '2026-12-07' });
  assert.ok(c.metrics.includes('FROM campaign'));
  assert.ok(!c.metrics.includes('ad_group'));
  const a = insightQueries({ level: 'adset', since: '2026-12-01', until: '2026-12-07' });
  assert.ok(a.metrics.includes('FROM ad_group'));
  assert.ok(a.byAction.includes('conversion_action_name'));
  assert.throws(() => insightQueries({ since: "2026-12-01' OR 1=1", until: '2026-12-07' }));
});

test('đổi dòng Google sang dạng giống Meta', () => {
  const metrics = [{ segments: { date: '2026-12-01' }, campaign: { id: '11', name: 'CD' }, adGroup: { id: '22', name: 'NH' }, customer: { currencyCode: 'VND' }, metrics: { costMicros: '50000000000', impressions: '100', clicks: '5', conversions: 3 } }];
  const byAction = [{ segments: { date: '2026-12-01', conversionActionName: 'Mua hàng' }, campaign: { id: '11' }, adGroup: { id: '22' }, metrics: { conversions: 2 } }];
  const [row] = toInsightRows(metrics, byAction, 'adset');
  assert.equal(row.spend, 50000);
  assert.equal(row.adsetId, '22');
  assert.equal(row.campaignId, '11');
  assert.deepEqual(row.actions, [{ type: 'conversions', value: 3 }, { type: 'conv:Mua hàng', value: 2 }]);
});

test('trạng thái chiến dịch và nhóm quảng cáo', () => {
  const camps = toStatuses([{ campaign: { id: 1, name: 'CD', status: 'PAUSED' }, campaignBudget: { amountMicros: '200000000' } }], 'campaign');
  assert.deepEqual(camps.get('1'), { name: 'CD', status: 'PAUSED', daily: 200, lifetime: 0 });
  const groups = toStatuses([{ adGroup: { id: 2, status: 'ENABLED' }, campaign: { status: 'PAUSED' } }], 'adset');
  assert.equal(groups.get('2').status, 'PAUSED');
});

test('đường dẫn cấp quyền xin refresh token', () => {
  const url = new URL(authUrl({ clientId: 'cid', redirectUri: 'https://x.vn/api/google/callback', state: 's1' }));
  assert.equal(url.searchParams.get('access_type'), 'offline');
  assert.equal(url.searchParams.get('state'), 's1');
  assert.ok(url.searchParams.get('scope').includes('adwords'));
});
