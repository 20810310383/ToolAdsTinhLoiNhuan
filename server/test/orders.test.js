import test from 'node:test';
import assert from 'node:assert/strict';
import { money, normalizeOrder, parseTime, vnDate, withCode } from '../src/orders.js';

test('money đọc được số tiền kiểu Việt Nam', () => {
  assert.equal(money('159.000 ₫'), 159000);
  assert.equal(money('318,000'), 318000);
  assert.equal(money(159000), 159000);
  assert.equal(money(''), 0);
});

test('parseTime: giờ Việt Nam, ISO và mili giây', () => {
  assert.equal(parseTime('10:52:09 19/12/2026').toISOString(), '2026-12-19T03:52:09.000Z');
  assert.equal(parseTime('2026-12-19T03:52:09Z').toISOString(), '2026-12-19T03:52:09.000Z');
  const now = new Date('2026-01-01T00:00:00Z');
  assert.equal(parseTime('linh tinh', now), now);
  assert.equal(parseTime('', now), now);
});

test('vnDate tính theo ngày Việt Nam', () => {
  assert.equal(vnDate(new Date('2026-12-18T18:00:00Z')), '2026-12-19');
});

test('normalizeOrder: lấy trường, tracking và tính tiền', () => {
  const o = normalizeOrder({
    name: 'Nam', phone: '0866669447', address: 'Daklak', product: 'Dép K255', sku: 'K255',
    color: 'Đen', size: '41', qty: 2, unitPrice: '159.000 ₫',
    time: '10:52:09 19/12/2026', utm_id: '120001', utm_campaign: 'K255 test', utm_term: '120002', utm_content: '120003',
    utm_source: 'facebook', systemId: '6b25ff691060dafa51db19f3',
  }, { ip: '1.2.3.4' });
  assert.equal(o.date, '2026-12-19');
  assert.equal(o.subtotal, 318000);
  assert.equal(o.total, 318000);
  assert.equal(o.campaignId, '120001');
  assert.equal(o.adsetId, '120002');
  assert.equal(o.adId, '120003');
  assert.equal(o.ip, '1.2.3.4');
  assert.equal(withCode(o).orderCode, 'DB19F3');
});

test('normalizeOrder: không có tên lẫn số điện thoại thì bỏ', () => {
  assert.equal(normalizeOrder({ address: 'x' }), null);
});
