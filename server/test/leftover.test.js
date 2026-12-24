import test from 'node:test';
import assert from 'node:assert/strict';
import { orderProduct, organicRows, splitLeads } from '../src/leftover.js';
import { skuFromUrl } from '../src/orders.js';

const D = '2026-12-23';
const lead = (who, x = {}) => ({ date: D, adsetId: '', campaignId: '', who, phone: who, name: '', sku: '', product: '', landingUrl: '', ...x });
const base = {
  byAdset: true,
  stats: [{ date: D, adsetId: 'n1', campaignId: 'c1' }],
  adsets: new Map([['n1', { account: 'A', campaignId: 'c1', name: 'Nhóm 1' }], ['n2', { account: 'A', campaignId: 'c1', name: 'Nhóm 2' }], ['n9', { account: 'B', campaignId: 'c9', name: 'Nhóm 9' }]]),
  campaigns: new Map([['c1', { account: 'A', name: 'CD K255', product: 'K255' }], ['c2', { account: 'A', name: 'CD 2', product: '' }], ['c9', { account: 'B', name: 'CD 9', product: '' }]]),
  viewed: new Set(['A']),
  codes: ['K22', 'K226', 'K255'],
};
const run = (leads, x = {}) => splitLeads({ ...base, leads, ...x });
const who = (list) => list.map((o) => o.phone);

test('nhóm không có số liệu ngày đó, ID lạ, thiếu ID đều được đếm; lead trong dòng thì không', () => {
  const { list } = run([
    lead('trong', { adsetId: 'n1', campaignId: 'c1' }),
    lead('tre', { adsetId: 'n2', campaignId: 'c1' }),
    lead('la', { adsetId: 'x' }),
    lead('camp', { campaignId: 'c1' }),
    lead('trang'),
  ]);
  assert.deepEqual(who(list).sort(), ['camp', 'la', 'trang', 'tre']);
  assert.match(list.find((o) => o.phone === 'tre').why, /không có số liệu/);
});

test('lead của tài khoản khác không lẫn vào tài khoản đang xem', () => {
  assert.deepEqual(who(run([lead('b1', { adsetId: 'n9', campaignId: 'c9' }), lead('b2', { campaignId: 'c9' })]).list), []);
});

test('lọc K255: theo SKU, không có SKU thì theo link, cuối cùng theo chiến dịch', () => {
  const leads = [
    lead('sku', { sku: 'K255' }),
    lead('link', { landingUrl: 'https://web.vn/nvq1giayk255fb?fbclid=K226' }),
    lead('camp', { campaignId: 'c1' }),
    lead('khac', { sku: 'K226', landingUrl: 'https://web.vn/k255' }),
    lead('la', { sku: 'K300', campaignId: 'c1' }),
    lead('trang'),
  ];
  const all = run(leads);
  assert.equal(all.list.length, 6);
  assert.deepEqual(all.products.sort(), ['K226', 'K255', 'K300']);
  assert.deepEqual(who(run(leads, { wantProducts: ['K255'] }).list).sort(), ['camp', 'link', 'sku']);
  assert.deepEqual(who(run(leads, { wantProducts: ['K22'] }).list), []);
});

test('một khách một ngày chỉ đếm 1 lần', () => {
  const { list } = run([lead('a', { adsetId: 'n1', campaignId: 'c1' }), lead('a'), lead('b'), lead('b', { adsetId: 'n2', campaignId: 'c1' })]);
  assert.deepEqual(who(list), ['b']);
  assert.match(list[0].why, /Nhóm 2/);
});

test('xem theo chiến dịch: lead thiếu ID nhóm đã ở trong dòng, không cộng thêm', () => {
  const r = run([lead('a', { campaignId: 'c1' }), lead('b', { campaignId: 'c2' })], { byAdset: false });
  assert.deepEqual(who(r.list), ['b']);
  assert.deepEqual(who(r.inCampaign), ['a']);
});

test('orderProduct: không nhầm K22 với K226', () => {
  assert.equal(orderProduct({ landingUrl: 'https://web.vn/k226' }, base.codes), 'K226');
});

test('link có gạch giữa mã: penren.vn/giay-k-202 là K202', () => {
  const codes = ['K202', 'K255'];
  assert.equal(orderProduct({ landingUrl: 'https://www.penren.vn/giay-k-202?utm=1' }, codes), 'K202');
  assert.equal(orderProduct({ landingUrl: 'https://web.kalamita.vn/dkt1depk255fb' }, codes), 'K255');
  assert.equal(orderProduct({ product: 'Giày K-202' }, codes), 'K202');
  assert.equal(skuFromUrl('https://www.penren.vn/giay-k-202/'), 'giayk202');
  assert.equal(skuFromUrl('https://www.penren.vn/giay-nam-k-202'), 'k202');
  assert.equal(skuFromUrl('https://web.kalamita.vn/dkt1depk255fb'), 'depk255');
});

test('tab Facebook/Google: đơn không rõ tài khoản chỉ tính cho một bên theo utm_source', () => {
  const leads = [lead('gg', { source: 'google' }), lead('fb', { source: 'facebook' }), lead('trong'), lead('ro', { campaignId: 'c2', source: 'google' })];
  const none = { stats: [], viewed: new Set() };
  assert.deepEqual(who(run(leads, { ...none, platform: 'google' }).list), ['gg']);
  assert.deepEqual(who(run(leads, { ...none, platform: 'facebook', viewed: new Set(['A']) }).list).sort(), ['fb', 'ro', 'trong']);
  assert.equal(run(leads).list.length, 4);
});

test('khách tự nhiên: chia theo ngày + SKU, chưa có hòa vốn thì không tính lợi nhuận', () => {
  const list = [{ date: '2026-01-01', sku: 'K1' }, { date: '2026-01-02', sku: 'K1' }, { date: '2026-01-01', sku: '' }];
  const be = new Map([['K1', 1000]]);
  const daily = organicRows(list, be);
  assert.equal(daily.length, 3);
  assert.ok(daily.every((r) => r.organic && r.spend === 0));
  assert.equal(daily.find((r) => !r.product).profit, null);
  const merged = organicRows(list, be, false);
  const k1 = merged.find((r) => r.adsetId === 'organic:K1');
  assert.equal(k1.leads, 2);
  assert.equal(k1.profit, 2000);
});
