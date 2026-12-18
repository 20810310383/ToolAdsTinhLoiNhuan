import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPriceRow } from '../src/priceSheet.js';

const base = { today: { spend: 100000, leads: 5, impressions: 2000, clicks: 40, lpv: 36 }, d3: { spend: 300000, leads: 15 }, d7: { spend: 700000, leads: 35 }, breakeven: 30000 };
const texts = (r) => r.warnings.map((w) => w.text);

test('ổn: không cảnh báo', () => {
  const r = buildPriceRow(base);
  assert.equal(r.level, 'ok');
  assert.equal(r.price.d3, 20000);
  assert.equal(r.cpc, 2500);
  assert.equal(r.cpm, 50000);
  assert.equal(r.hint, null);
});
test('có chi tiêu chưa click', () => {
  const r = buildPriceRow({ ...base, today: { ...base.today, clicks: 0, lpv: 0 } });
  assert.ok(texts(r).includes('Có chi tiêu, chưa có click'));
  assert.equal(r.level, 'orange');
});
test('nghi lỗi Ladipage', () => {
  const r = buildPriceRow({ ...base, today: { ...base.today, clicks: 30, lpv: 20 } });
  assert.ok(texts(r).includes('Nghi lỗi Ladipage: LPV/click 67%'));
  assert.equal(r.level, 'red');
  assert.match(r.hint, /Ladipage/);
  const z = buildPriceRow({ ...base, today: { ...base.today, clicks: 30, lpv: 0 } });
  assert.match(texts(z)[0], /0% – kiểm tra/);
});
test('ít click thì chưa đánh giá LPV', () => {
  const r = buildPriceRow({ ...base, today: { ...base.today, clicks: 5, lpv: 0 } });
  assert.equal(r.lpvRatio, null);
});
test('giá số 3N / 7N vượt hòa vốn', () => {
  const a = buildPriceRow({ ...base, d3: { spend: 600000, leads: 15 } });
  assert.ok(texts(a).includes('Giá số 3N vượt hòa vốn'));
  const b = buildPriceRow({ ...base, d3: { spend: 600000, leads: 15 }, d7: { spend: 1400000, leads: 35 } });
  assert.ok(texts(b).includes('Giá số 3N và 7N đều vượt hòa vốn'));
  assert.equal(b.level, 'red');
  assert.match(b.hint, /Chưa đủ căn cứ/);
});
test('3N tăng so với 7N', () => {
  const r = buildPriceRow({ ...base, d3: { spend: 378000, leads: 15 }, d7: { spend: 700000, leads: 35 } });
  assert.ok(texts(r).includes('Giá số 3N tăng 26% so với 7N'));
});
test('chưa đủ lead; không có hòa vốn thì không so', () => {
  const r = buildPriceRow({ ...base, today: { ...base.today, leads: 1 }, breakeven: null });
  assert.ok(texts(r).includes('Chưa đủ 3 lead hôm nay để đánh giá giá số'));
  assert.equal(r.flags.d3, false);
});
