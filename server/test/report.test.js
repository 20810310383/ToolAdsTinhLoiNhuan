import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chunks, isDate } from '../src/dates.js';
import { fetchInsights } from '../src/meta.js';
import { buildReport, detectProduct } from '../src/report.js';

const fact = (o) => ({
  date: '2026-12-15', campaignId: '1', campaignName: 'c', account: 'A',
  productCode: 'K226', breakeven: 80000, spend: 0, leads: 0, ...o,
});

test('lợi nhuận = hòa vốn × lead − chi tiêu', () => {
  const { rows, total } = buildReport([
    fact({ campaignId: '1', spend: 300000, leads: 5 }),
    fact({ campaignId: '2', productCode: 'AK03', breakeven: 70000, spend: 200000, leads: 2 }),
  ]);
  assert.equal(rows[0].costPerLead, 60000);
  assert.equal(rows[0].profitPerLead, 20000);
  assert.equal(rows[0].profit, 100000);
  assert.equal(total.profit, 40000);
  assert.equal(total.profitPerLead, 40000 / 7);
});

test('không có lead thì lỗ bằng chi tiêu', () => {
  const { rows } = buildReport([fact({ spend: 50000 })]);
  assert.equal(rows[0].costPerLead, null);
  assert.equal(rows[0].profit, -50000);
});

test('dòng chưa có hòa vốn không tính vào tổng lợi nhuận', () => {
  const { total } = buildReport([
    fact({ spend: 100000, leads: 2 }),
    fact({ campaignId: '2', productCode: '', breakeven: null, spend: 90000, leads: 1 }),
  ]);
  assert.equal(total.spend, 190000);
  assert.equal(total.profit, 60000);
  assert.equal(total.missingSpend, 90000);
});

test('gộp theo sản phẩm cộng nhiều ngày và nhiều tài khoản', () => {
  const { rows } = buildReport([
    fact({ spend: 100000, leads: 2 }),
    fact({ date: '2026-12-14', campaignId: '2', account: 'B', spend: 50000, leads: 1 }),
  ], 'product');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].account, 'A, B');
  assert.equal(rows[0].breakeven, 80000);
  assert.equal(rows[0].profit, 90000);
});

test('nhận diện mã sản phẩm trong tên chiến dịch', () => {
  const codes = ['K22', 'K226', 'K03', 'AK03'];
  assert.equal(detectProduct('dkt1giayk226fb', codes), 'K226');
  assert.equal(detectProduct('Dép AK03 - test', codes), 'AK03');
  assert.equal(detectProduct('K2267', codes), '');
});

test('ngày và chia đoạn', () => {
  assert.equal(isDate('2026-02-30'), false);
  assert.deepEqual(chunks('2026-01-01', '2026-02-15'), [
    { since: '2026-01-01', until: '2026-01-30' },
    { since: '2026-01-31', until: '2026-02-15' },
  ]);
});

test('đọc Meta nhiều trang, token không nằm trong URL', async () => {
  const seen = [];
  const pages = [
    { data: [{ date_start: '2026-12-15', campaign_id: '9', campaign_name: 'K226', spend: '1200', actions: [{ action_type: 'lead', value: '3' }] }],
      paging: { next: 'https://graph.example/v26.0/next?after=x&access_token=SECRET' } },
    { data: [] },
  ];
  const fetchImpl = async (url, options) => {
    seen.push({ url, auth: options.headers.Authorization });
    return { ok: true, json: async () => pages.shift() };
  };
  const rows = await fetchInsights({ actId: '1', since: '2026-12-15', until: '2026-12-15', token: 'SECRET', version: 'v26.0', base: 'https://graph.example', fetchImpl });
  assert.equal(seen.length, 2);
  assert.ok(seen.every((s) => !s.url.includes('SECRET') && s.auth === 'Bearer SECRET'));
  assert.deepEqual(rows[0].actions, [{ type: 'lead', value: 3 }]);
  assert.equal(rows[0].spend, 1200);
});

test('lỗi từ Meta được báo ra', async () => {
  const fetchImpl = async () => ({ ok: false, status: 400, json: async () => ({ error: { code: 190, message: 'token hết hạn' } }) });
  await assert.rejects(fetchInsights({ actId: '1', token: 't', version: 'v', base: 'https://graph.example', fetchImpl }), /190: token hết hạn/);
});
