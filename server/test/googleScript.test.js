import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import { FIRST_DAYS, buildScript, hasActivity, parsePayload, scriptDays } from '../src/googleScript.js';

const URL_ = 'https://example.com/api/google/script/abc';

test('scriptDays: lần đầu 30 ngày, sau đó bù khoảng bị lỡ', () => {
  const now = Date.parse('2026-12-24T12:00:00Z');
  assert.equal(scriptDays(null, now), FIRST_DAYS);
  assert.equal(scriptDays(new Date(now - 3600000), now), 4);
  assert.equal(scriptDays(new Date(now - 10 * 86400000), now), 13);
  assert.equal(scriptDays(new Date(now - 90 * 86400000), now), FIRST_DAYS);
});

test('script chạy được và dữ liệu gửi lên được web nhận', () => {
  const row = {
    segments: { date: '2026-12-24', conversionActionName: 'Lead' },
    campaign: { id: '11', name: 'CD 1', status: 'ENABLED', primaryStatus: 'ELIGIBLE' },
    adGroup: { id: '22', name: 'Nhóm 1', status: 'ENABLED' },
    campaignBudget: { amountMicros: '500000000000' },
    metrics: { costMicros: '120000000000', impressions: '100', clicks: '5', conversions: 2 },
  };
  let sent;
  const reply = (body) => ({ getResponseCode: () => 200, getContentText: () => JSON.stringify(body) });
  const context = vm.createContext({
    Logger: { log: () => {} },
    Utilities: { formatDate: (d) => d.toISOString().slice(0, 10) },
    AdsApp: {
      currentAccount: () => ({
        getCustomerId: () => '123-456-7890', getTimeZone: () => 'UTC',
        getName: () => 'Shop', getCurrencyCode: () => 'VND',
      }),
      search: (query) => {
        assert.ok(!query.includes('1111-11-11') && !query.includes('2222-22-22'));
        const rows = [{ ...row, segments: { ...row.segments, date: new Date().toISOString().slice(0, 10) } }];
        return { hasNext: () => rows.length > 0, next: () => rows.shift() };
      },
    },
    UrlFetchApp: {
      fetch: (url, options) => {
        if (options.method !== 'post') return reply({ days: 4 });
        sent = JSON.parse(options.payload);
        return reply({ message: 'ok' });
      },
    },
  });
  vm.runInContext(`${buildScript(URL_)}\nmain();`, context);

  const data = parsePayload(sent);
  assert.equal(data.actId, '1234567890');
  assert.equal(data.currency, 'VND');
  assert.equal(data.campaign.rows.length, 1);
  assert.equal(data.campaign.rows[0].campaignId, '11');
  assert.equal(data.adset.rows[0].adsetId, '22');
  assert.equal(data.campaign.statuses.complete, true);
  assert.ok(hasActivity(data));
});

test('parsePayload từ chối dữ liệu sai', () => {
  const part = { metrics: [], byAction: [] };
  const good = { customerId: '1234567890', since: '2026-12-22', until: '2026-12-24', campaign: part, adset: part };
  assert.equal(hasActivity(parsePayload(good)), false);
  assert.throws(() => parsePayload({ ...good, customerId: 'abc' }), { status: 400 });
  assert.throws(() => parsePayload({ ...good, since: '2026-10-01' }), { status: 400 });
  assert.throws(() => parsePayload({ ...good, since: '2026-12-25' }), { status: 400 });
  assert.throws(() => parsePayload({ ...good, campaign: {} }), { status: 400 });
  assert.throws(() => parsePayload({ ...good, adset: undefined }), { status: 400 });
});
