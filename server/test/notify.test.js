import test from 'node:test';
import assert from 'node:assert/strict';
import { inQuiet, leadMessages, noLeadMessages, overMessages, summaryMessage, sendTelegram } from '../src/notify.js';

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

test('giá số vượt hòa vốn: báo, không báo lặp, nhắc lại sau 3 giờ, báo khi hạ xuống', () => {
  const over = [row('1', 2, { spend: 140000 })]; // giá số 70.000 > 55.000
  const t0 = 1_000_000;
  const a = overMessages(over, null, 'd', [], t0);
  assert.equal(a.messages.length, 1);
  assert.match(a.messages[0], /vượt hòa vốn · Mã K255/);
  assert.equal(overMessages(over, a.next, 'd', [], t0 + 60_000).messages.length, 0);
  assert.equal(overMessages(over, a.next, 'd', [], t0 + 4 * 3600_000).messages.length, 1);
  const ok = [row('1', 4, { spend: 160000 })]; // 40.000
  const b = overMessages(ok, a.next, 'd', [], t0 + 120_000);
  assert.match(b.messages[0], /đã về dưới hòa vốn/);
  assert.equal(overMessages(ok, b.next, 'd', [], t0 + 180_000).messages.length, 0);
});

test('giá số vượt: bỏ qua khi dưới 2 lead, thiếu hòa vốn hoặc không thuộc mã đã chọn', () => {
  assert.equal(overMessages([row('1', 1, { spend: 90000 })], null, 'd').messages.length, 0);
  assert.equal(overMessages([row('1', 3, { spend: 300000, breakeven: null })], null, 'd').messages.length, 0);
  assert.equal(overMessages([row('1', 3, { spend: 300000 })], null, 'd', ['K999']).messages.length, 0);
});

test('chi tiêu chưa ra lead: báo một lần mỗi nhóm, bỏ qua nhóm đã có lead hoặc chi ít', () => {
  const rows = [row('1', 0, { spend: 60000 }), row('2', 0, { spend: 20000 }), row('3', 2, { spend: 90000 }), row('4', 0, { spend: 150000, breakeven: null, code: 'X' })];
  const a = noLeadMessages(rows, null, 'd');
  assert.equal(a.messages.length, 2);
  assert.match(a.messages[0], /chưa ra lead · Mã K255/);
  assert.match(a.messages[1], /Mã X/);
  assert.equal(noLeadMessages(rows, a.next, 'd').messages.length, 0);
  assert.equal(noLeadMessages(rows, null, 'd', ['K999']).messages.length, 0);
});

test('Telegram: chưa nối được thì gửi lại, lỗi khác thì báo ngay', async (t) => {
  const fail = (code) => Object.assign(new TypeError('fetch failed'), { cause: { code } });
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    if (++calls < 3) throw fail('ETIMEDOUT');
    return { ok: true, json: async () => ({ ok: true }) };
  });
  await sendTelegram('1:a', '2', 'x', 0);
  assert.equal(calls, 3);

  calls = 0;
  t.mock.method(globalThis, 'fetch', async () => { calls++; throw fail('ECONNRESET'); });
  await assert.rejects(sendTelegram('1:a', '2', 'x', 0), /ECONNRESET/);
  assert.equal(calls, 1);
});
