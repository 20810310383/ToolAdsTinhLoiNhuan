import test from 'node:test';
import assert from 'node:assert/strict';
import { buildMatrix } from '../src/matrix.js';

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
  assert.equal(d18[1].costPerLead, 50);
  assert.equal(m.total[1].spend, 150);
  assert.equal(m.total[0].costPerLead, 50);
  assert.equal(m.total[2].costPerLead, null);
});
