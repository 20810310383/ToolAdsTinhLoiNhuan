import test from 'node:test';
import assert from 'node:assert/strict';
import { inQuiet, leadMessages, summaryMessage } from '../src/notify.js';

const row = (adsetId, leads, extra = {}) => ({ adsetId, name: `N${adsetId}`, code: 'K255', spend: leads * 40000, leads, breakeven: 55000, ...extra });

test('lần đầu chỉ ghi mốc, không báo', () => {
  const r = leadMessages([row('1', 5)], null, '2026-01-01');
  assert.equal(r.messages.length, 0);
  assert.equal(r.next.leads.a_1, 5);
});

test('lead tăng thì gộp một tin theo mã', () => {
  const prev = { date: '2026-01-01', leads: { a_1: 5, a_2: 1 } };
  const r = leadMessages([row('1', 7), row('2', 2)], prev, '2026-01-01');
  assert.equal(r.messages.length, 1);
  assert.match(r.messages[0], /\+3 lead · Mã K255/);
});

test('lead không tăng hoặc giảm thì im lặng; lọc theo mã', () => {
  const prev = { date: '2026-01-01', leads: { a_1: 5 } };
  assert.equal(leadMessages([row('1', 4)], prev, '2026-01-01').messages.length, 0);
  assert.equal(leadMessages([row('1', 9)], prev, '2026-01-01', ['K999']).messages.length, 0);
});

test('sang ngày mới thì ghi mốc lại', () => {
  const prev = { date: '2025-12-31', leads: { a_1: 5 } };
  assert.equal(leadMessages([row('1', 3)], prev, '2026-01-01').messages.length, 0);
});

test('giờ im lặng qua nửa đêm', () => {
  assert.equal(inQuiet(23, 22, 7), true);
  assert.equal(inQuiet(3, 22, 7), true);
  assert.equal(inQuiet(12, 22, 7), false);
  assert.equal(inQuiet(12, null, null), false);
});

test('tóm tắt có tổng và top lãi/lỗ', () => {
  const m = summaryMessage('2026-01-01', [{ spend: 100000, leads: 2, profit: 10000 }], [row('1', 5), row('2', 1, { spend: 90000 })]);
  assert.match(m, /Top lãi/);
  assert.match(m, /Top lỗ/);
});
