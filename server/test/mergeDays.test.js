import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildReport } from '../src/report.js';
import { mergeDays } from '../../client/src/mergeDays.js';

const fact = (date, adsetId, spend, leads, breakeven = 100) => ({
  date, adsetId, adsetName: adsetId, campaignId: 'c1', campaignName: 'C', account: 'a', productCode: 'K1', breakeven, spend, leads,
});
const facts = [fact('2026-12-22', 's1', 300, 2), fact('2026-12-23', 's1', 100, 0), fact('2026-12-23', 's2', 50, 1, null)];

test('gộp nhiều ngày ra đúng như server gộp theo nhóm', () => {
  const days = buildReport(facts, 'adset').rows.map((r) => ({ ...r, profitPct: 100 }));
  const all = buildReport(facts, 'adsetAll').rows;
  const out = mergeDays(days, all);
  assert.equal(out.length, 2);
  out.forEach((r, i) => {
    for (const k of ['adsetId', 'spend', 'leads', 'costPerLead', 'profit', 'profitPerLead']) assert.equal(r[k], all[i][k], k);
  });
  assert.equal(out[0].parts.length, 2);
});

test('cộng theo số đã chỉnh từng ngày, % khác nhau thì để trống', () => {
  const days = buildReport(facts, 'adset').rows.map((r) => (r.adsetId === 's1' && r.date === '2026-12-23' ? { ...r, spend: 110, profit: -110, profitPct: 80 } : { ...r, profitPct: 100 }));
  const [s1] = mergeDays(days, buildReport(facts, 'adsetAll').rows);
  assert.equal(s1.spend, 410);
  assert.equal(s1.profit, -210);
  assert.equal(s1.profitPct, null);
});
