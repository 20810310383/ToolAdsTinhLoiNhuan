import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_SETTINGS, evaluate, normalizeSettings } from '../src/advisor.js';

const row = (o) => ({ spend: 200000, leads: 5, impressions: 20000, clicks: 300, frequency: 1.5, profit: 100000, ...o });

test('chi tiêu ít thì chưa kết luận', () => {
  assert.equal(evaluate(row({ spend: 50000, leads: 0, profit: -50000 })).verdict, 'watch');
});

test('tiêu đủ mà không có khách thì tắt', () => {
  assert.equal(evaluate(row({ leads: 0, profit: -200000 })).verdict, 'kill');
});

test('lỗ nặng thì tắt, lỗ nhẹ thì cần xử lý', () => {
  assert.equal(evaluate(row({ profit: -80000 })).verdict, 'kill');
  assert.equal(evaluate(row({ profit: -20000 })).verdict, 'fix');
});

test('lãi tốt, đủ khách thì nuôi', () => {
  const r = evaluate(row({ profit: 100000 }));
  assert.equal(r.verdict, 'scale');
  assert.equal(Math.round(r.roi), 50);
});

test('lãi tốt nhưng tần suất cao thì giữ và cảnh báo', () => {
  const r = evaluate(row({ frequency: 4 }));
  assert.equal(r.verdict, 'keep');
  assert.ok(r.flags.includes('highFrequency'));
});

test('chưa có giá hòa vốn thì chưa rõ', () => {
  assert.equal(evaluate(row({ profit: null })).verdict, 'unknown');
});

test('CTR thấp được cảnh báo', () => {
  assert.ok(evaluate(row({ clicks: 50 })).flags.includes('lowCtr'));
});

test('normalizeSettings chặn giá trị sai', () => {
  const s = normalizeSettings({ minSpend: 'abc', killLossPct: 500, minCtr: '1.5' });
  assert.equal(s.minSpend, DEFAULT_SETTINGS.minSpend);
  assert.equal(s.killLossPct, 100);
  assert.equal(s.minCtr, 1.5);
});

test('đề xuất tắt khi tiêu gần hết ngân sách ngày mà chưa lãi', () => {
  const base = { spend: 400000, leads: 2, impressions: 0, clicks: 0, frequency: 0, profit: -50000, budget: 250000, budgetType: 'daily', days: 2 };
  assert.equal(evaluate({ ...base, profit: -20000 }, { ...DEFAULT_SETTINGS, killLossPct: 90 }).verdict, 'kill');
  assert.notEqual(evaluate({ ...base, spend: 200000, profit: -1000 }, { ...DEFAULT_SETTINGS, killLossPct: 90 }).verdict, 'kill');
  assert.notEqual(evaluate({ ...base, profit: 50000 }).verdict, 'kill');
  assert.notEqual(evaluate({ ...base, profit: -20000 }, { ...DEFAULT_SETTINGS, killLossPct: 90, budgetKillPct: 0 }).verdict, 'kill');
});

test('mốc chi tiêu tự tính theo giá hòa vốn của sản phẩm', () => {
  const base = { leads: 0, breakeven: 200000 };
  const at = (spend) => evaluate(row({ ...base, spend, profit: -spend })).verdict;
  assert.equal(at(130000), 'watch'); // dưới 0,7 × H
  assert.equal(at(150000), 'watch');
  assert.equal(at(210000), 'fix'); // qua 1 × H chưa có khách
  assert.equal(at(270000), 'kill'); // qua 1,3 × H
  assert.equal(evaluate(row({ ...base, spend: 210000, profit: -210000 }), { autoByProduct: 0 }).verdict, 'kill');
});

test('so với vài ngày gần nhất', () => {
  const win = row({ spend: 400000, leads: 6, breakeven: 100000, profit: 200000 });
  assert.equal(evaluate(win).verdict, 'scale');
  assert.equal(evaluate({ ...win, recent: { spend: 200000, leads: 1 } }).verdict, 'fix');
  const lose = row({ spend: 400000, leads: 2, breakeven: 100000, profit: -200000 });
  assert.equal(evaluate(lose).verdict, 'kill');
  assert.equal(evaluate({ ...lose, recent: { spend: 100000, leads: 2 } }).verdict, 'fix');
  assert.equal(evaluate({ ...lose, recent: { spend: 100000, leads: 2 } }, { recentDays: 0 }).verdict, 'kill');
});

test('ngưỡng nhận số thập phân, dấu chấm hoặc phẩy', () => {
  const s = normalizeSettings({ minCtr: '1,2', maxFrequency: '2.5', minSpendX: '1.0', scaleMinLeads: 2.6 });
  assert.deepEqual([s.minCtr, s.maxFrequency, s.minSpendX, s.scaleMinLeads], [1.2, 2.5, 1, 3]);
});
