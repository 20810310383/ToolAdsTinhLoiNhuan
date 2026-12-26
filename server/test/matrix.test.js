import test from 'node:test';
import assert from 'node:assert/strict';
import { addOrphanLeads, buildMatrix } from '../src/matrix.js';
import { buildReport } from '../src/report.js';
import { factorOf } from '../src/markup.js';

test('buildMatrix gom theo ngày và mã sản phẩm', () => {
  const m = buildMatrix([
    { date: '2026-12-18', product: 'K255', breakeven: 60000, spend: 100, leads: 2 },
    { date: '2026-12-18', product: 'K255', breakeven: 60000, spend: 50, leads: 1 },
    { date: '2026-12-18', product: null, breakeven: null, spend: 10, leads: 0 },
    { date: '2026-12-19', product: 'K226', breakeven: 80000, spend: 200, leads: 4 },
  ]);
  assert.deepEqual(m.products.map((p) => p.code), ['K226', 'K255', 'Khác']);
  assert.equal(m.days.length, 2);
  const d18 = m.days[0].cells;
  assert.equal(d18[0].spend, null); // K226 chưa chạy ngày 18
  assert.equal(d18[1].spend, 150);
  assert.equal(d18[1].leads, 3);
  assert.equal(d18[1].costPerLead.toFixed(2), '50.00');
  assert.equal(m.total[1].spend, 150);
  assert.equal(m.total[0].costPerLead.toFixed(2), '50.00');
  assert.equal(m.total[2].costPerLead, null);
});

test('addOrphanLeads cộng lead không thuộc nhóm vào đúng mã, giá số chia tổng lead', () => {
  const report = {
    rows: [{ date: '2026-12-18', product: 'K333', breakeven: 60000, spend: 120000, leads: 3 }],
    options: { products: ['K333'] },
    unattributedList: [{ date: '2026-12-18', sku: 'K333' }, { date: '2026-12-18', sku: 'LA' }],
  };
  const r = addOrphanLeads(report, [{ code: 'K333', breakeven: 60000 }]);
  assert.equal(r.added, 1);
  assert.equal(r.skipped, 1);
  const cell = buildMatrix(r.rows).days[0].cells[0];
  assert.equal(cell.leads, 4);
  assert.equal(cell.costPerLead.toFixed(0), '30000');
});

test('buildMatrix tách theo nền tảng khi có số Google, tổng chung vẫn cộng cả hai', () => {
  const fb = { date: '2026-12-18', product: 'K255', breakeven: 60000, spend: 100, leads: 2, platform: 'facebook' };
  assert.deepEqual(buildMatrix([fb]).platforms, []);
  const m = buildMatrix([fb, { ...fb, date: '2026-12-19', spend: 300, leads: 1, platform: 'google' }]);
  assert.deepEqual(m.platforms.map((p) => p.id), ['facebook', 'google']);
  assert.deepEqual(m.platforms[1].days.map((d) => d.date), ['2026-12-19']);
  assert.equal(m.platforms[0].total[0].spend, 100);
  assert.equal(m.platforms[1].total[0].spend, 300);
  assert.equal(m.total[0].spend, 400);
  assert.equal(m.total[0].leads, 3);
});

test('số Google đi qua buildReport vẫn được tách riêng ở trang theo ngày', () => {
  const fact = { date: '2026-12-25', campaignId: '1', campaignName: 'c', account: 'A', productCode: 'K226', breakeven: 80000, spend: 100000, leads: 1 };
  const { rows } = buildReport([{ ...fact, platform: 'facebook' }, { ...fact, campaignId: '2', spend: 300000, platform: 'google' }], 'daily');
  const { platforms } = buildMatrix(rows);
  assert.deepEqual(platforms.map((p) => p.id), ['facebook', 'google']);
  assert.equal(platforms[0].total[0].spend, 100000);
  assert.equal(platforms[1].total[0].spend, 300000);
});

test('phụ phí / hệ số nhân đúng một lần ở nguồn, giá số = chi tiêu / lead', () => {
  assert.equal(factorOf({ platform: 'facebook', spendFactor: 1 }), 1.111);
  assert.equal(factorOf({ platform: 'google', spendFactor: 1 }), 1.125);
  assert.equal(factorOf({}), 1.111);
  assert.equal(factorOf({ platform: 'google', spendFactor: 1.111 }), 1.111);
  assert.equal(factorOf({ platform: 'facebook', spendFactor: 1.1 }), 1.1);
  assert.equal(factorOf({ platform: 'facebook', spendFactor: 25000 }), 25000);
  const spend = 1284923 / 1.111 * factorOf({ platform: 'facebook', spendFactor: 1 });
  const m = buildMatrix([{ date: '2026-12-26', product: 'K251', breakeven: null, spend, leads: 32 }]);
  assert.equal(Math.round(m.total[0].spend), 1284923);
  assert.equal(Math.round(m.total[0].costPerLead), 40154);
});
