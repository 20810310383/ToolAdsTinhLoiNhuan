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

test('lỗ nặng thì tắt, lỗ nhẹ thì giữ', () => {
  assert.equal(evaluate(row({ profit: -80000 })).verdict, 'kill');
  assert.equal(evaluate(row({ profit: -20000 })).verdict, 'keep');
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
