import test from 'node:test';
import assert from 'node:assert/strict';
import { adFields, money, normalizeOrder, phoneKey, parseTime, vnDate, withCode } from '../src/orders.js';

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

test('normalizeOrder: nhận đúng tên trường Sandbox/LadiPage', () => {
  const o = normalizeOrder({
    name: 'A', phone: '09', address: '12 Lê Lợi',
    'state|district|ward': 'Hà Nội|Ba Đình|Phúc Xá',
    form_item573: 'ĐEN', form_item574: 'SIZE 40',
    form_item555: '✔ 2 ĐÔI : 318K + FREE SHIP (159K/1 ĐÔI)',
    form_item100: '1 DÂY THẮT LƯNG DA: 75K',
    message: 'SP: Dép K255 | giao tối',
  });
  assert.equal(o.address, '12 Lê Lợi, Phúc Xá, Ba Đình, Hà Nội');
  assert.equal(o.color, 'ĐEN');
  assert.equal(o.size, '40');
  assert.equal(o.qty, 2);
  assert.equal(o.unitPrice, 159000);
  assert.equal(o.subtotal, 318000);
  assert.equal(o.ship, 0);
  assert.equal(o.bundleAmount, 75000);
  assert.equal(o.total, 393000);
  assert.equal(o.product, 'Dép K255');
  assert.equal(o.note, 'giao tối');
});

test('phoneKey: so trùng SĐT dù khác định dạng', () => {
  assert.equal(phoneKey('+84 900 000 000'), '0900000000');
  assert.equal(phoneKey('0900.000.000'), '0900000000');
  assert.equal(phoneKey(''), '');
});

import { findDuplicates as _fd } from '../src/orders.js';
test('lọc trùng: cùng SĐT + SKU trong 2 ngày chỉ giữ đơn sớm nhất', () => {
  const o = (id, date, h, sku, phone = '0900000001') => ({ _id: id, owner: 'u', phone, sku, date, time: new Date(`${date}T${String(h).padStart(2, '0')}:00:00+07:00`) });
  const g = _fd([o(1, '2026-12-19', 10, 'A'), o(2, '2026-12-19', 20, 'A'), o(3, '2026-12-20', 9, 'A'), o(4, '2026-12-20', 9, 'B'), o(5, '2026-12-22', 9, 'A'), o(6, '2026-12-19', 9, 'A', '')]);
  assert.equal(g.length, 1);
  assert.equal(g[0].kept._id, 1);
  assert.deepEqual(g[0].dups.map((x) => x._id), [2, 3, 5].filter((x) => x !== 5));
});

import { leadKey } from '../src/orders.js';
test('leadKey: khác SKU là lead khác, cùng SKU dù khác định dạng SĐT là 1', () => {
  assert.notEqual(leadKey('0900000001', 'A'), leadKey('0900000001', 'B'));
  assert.equal(leadKey('+84900000001', 'a '), leadKey('0900000001', 'A'));
});

import { skuFromUrl } from '../src/orders.js';
test('skuFromUrl: lấy SKU giữa tiền tố chủ web và hậu tố nền tảng', () => {
  assert.equal(skuFromUrl('https://shop.vn/nvq1giayk343fb'), 'giayk343');
  assert.equal(skuFromUrl('https://shop.vn/nvq1giayk343gg?x=1'), 'giayk343');
  assert.equal(skuFromUrl('https://shop.vn/giayk343/'), 'giayk343');
  assert.equal(skuFromUrl('https://shop.vn/'), '');
  assert.equal(skuFromUrl(''), '');
});
test('lọc trùng: đơn không SKU thì phân biệt theo link trang đích', () => {
  const o = (id, url) => ({ _id: id, owner: 'u', phone: '0900000009', landingUrl: url, date: '2026-12-20', time: new Date(`2026-12-20T0${id}:00:00+07:00`) });
  const g = _fd([o(1, 'https://s.vn/nvq1giayk343fb'), o(2, 'https://s.vn/nvq1giayk226fb'), o(3, 'https://s.vn/nvq1giayk343gg')]);
  assert.equal(g.length, 1);
  assert.deepEqual(g[0].dups.map((x) => x._id), [3]);
});

test('lọc trùng: cùng SĐT + cùng SKU nhưng khác nền tảng (fb/gg) vẫn là 1 lead', () => {
  const o = (id, url, h) => ({ _id: id, owner: 'u', phone: '0900000008', landingUrl: url, date: '2026-12-20', time: new Date(`2026-12-20T${h}:00:00+07:00`) });
  const g = _fd([o(1, 'https://s.vn/nvq1giayk333fb', '08'), o(2, 'https://s.vn/nvq1giayk333gg', '09'), o(3, 'https://s.vn/nvq1giayk333zl', '10')]);
  assert.equal(g.length, 1);
  assert.deepEqual(g[0].dups.map((x) => x._id), [2, 3]);
});

import { countSkus, filterSku, orderChannel } from '../src/orders.js';
test('bộ lọc SKU: SKU > link khách bấm vào > tên sản phẩm', () => {
  assert.equal(filterSku({ sku: ' GiayK343 ', landingUrl: 'https://s.vn/nvq1giayk226fb' }), 'giayk343');
  assert.equal(filterSku({ sku: '', product: 'Giày da', landingUrl: 'https://s.vn/nvq1giayk343fb?x=1' }), 'giayk343');
  assert.equal(filterSku({ product: 'Giày da' }), 'giày da');
  assert.equal(filterSku({}), '');
  assert.deepEqual(countSkus([{}, {}, {}, { sku: 'GIAYK343' }, { landingUrl: 'https://s.vn/nvq1giayk343gg' }, { sku: 'k1' }]),
    [{ sku: 'giayk343', count: 2 }, { sku: 'k1', count: 1 }, { sku: '-', count: 3 }]);
});

test('đơn từ Google Ads: chỉ có link vào vẫn ra Nguồn, Loại, ID chiến dịch', () => {
  const o = normalizeOrder({ phone: '0900000000', landingUrl: 'https://a.vn/?gad_source=1&gad_campaignid=23456789012&gclid=abc' });
  assert.deepEqual([o.source, o.type, o.campaignId, o.adsetId], ['google', 'cpc', '23456789012', '']);
});

test('đơn từ Google Ads: UTM trong link, từ khóa và {…} không bị coi là ID nhóm', () => {
  const o = adFields({}, 'https://a.vn/?utm_source=google&utm_medium=cpc&campaign_id=111111&adset_id=222222&ad_id=333333');
  assert.deepEqual([o.source, o.type, o.campaignId, o.adsetId, o.adId], ['google', 'cpc', '111111', '222222', '333333']);
  assert.equal(adFields({}, '/?utm_source=google&utm_term=dep+nam').adsetId, '');
  assert.equal(adFields({}, '/?utm_source=google&adset_id={adgroupid}').adsetId, '');
});

test('trường web gửi được ưu tiên; đơn Facebook không bị gán thành Google', () => {
  const o = adFields({ utm_source: 'facebook', utm_medium: 'paid', utm_term: '444444' }, '/?utm_source=google&gclid=x&gad_campaignid=999999');
  assert.deepEqual([o.source, o.type, o.campaignId, o.adsetId], ['facebook', 'paid', '', '444444']);
  assert.equal(adFields({}, 'https://a.vn/').source, '');
});

test('orderChannel: nhận nguồn Google / Facebook, đơn cũ thì đoán theo link', () => {
  assert.equal(orderChannel({ source: 'Google' }), 'google');
  assert.equal(orderChannel({ source: 'fb' }), 'facebook');
  assert.equal(orderChannel({ source: 'ig' }), 'facebook');
  assert.equal(orderChannel({ landingUrl: 'https://s.vn/a?gclid=abc' }), 'google');
  assert.equal(orderChannel({ landingUrl: 'https://s.vn/a?fbclid=abc' }), 'facebook');
  assert.equal(orderChannel({ source: 'zalo', landingUrl: 'https://s.vn/a?fbclid=abc' }), '');
  assert.equal(orderChannel({}), '');
});

test('skuFromUrl: link kalamita không có đuôi nền tảng', () => {
  for (const [slug, sku] of [['depk255kalamita', 'depk255'], ['giayk236kalamita', 'giayk236'], ['sneakerk226kalamita', 'giayk226']]) {
    assert.equal(skuFromUrl(`https://www.kalamita.vn/${slug}`), sku);
    assert.equal(skuFromUrl(`https://www.kalamita.vn/${slug}/?fbclid=abc&utm_term=123456`), sku);
  }
  assert.equal(skuFromUrl('https://www.kalamita.vn/sneaker-k-226'), 'giayk226');
});
