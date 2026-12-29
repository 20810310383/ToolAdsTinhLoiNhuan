import test from 'node:test';
import assert from 'node:assert/strict';
import { findSpam, isExcluded, spamIp, spamPhone } from '../src/spam.js';

let n = 0;
const o = (phone, date = '2026-12-20', extra = {}) => ({ _id: `o${++n}`, owner: 'u1', phone, date, ...extra });
const reasons = (orders, lists) => orders.map((x) => findSpam(orders, lists).flags.get(x._id)?.reason ?? null);

test('spamPhone: +84, dấu cách và thiếu số 0', () => {
  assert.equal(spamPhone('+84 347 477 001'), '0347477001');
  assert.equal(spamPhone('347477001'), '0347477001');
  assert.equal(spamPhone('0347.477.001'), '0347477001');
});

test('cụm: ≥3 số chung 7 số đầu trong 2 ngày liền', () => {
  assert.deepEqual(reasons([o('0347477001'), o('0347477004'), o('0347477109', '2026-12-21'), o('0909654123')]), ['cluster', 'cluster', 'cluster', null]);
});

test('cụm: 2 số, hoặc cách nhau quá 2 ngày, hoặc khác người thì không tính', () => {
  assert.deepEqual(reasons([o('0347477001'), o('0347477004'), o('0347477109', '2026-12-25')]), [null, null, null]);
  assert.deepEqual(reasons([o('0347477001'), o('0347477004'), o('0347477109', '2026-12-20', { owner: 'u2' })]), [null, null, null]);
});

test('dồn đơn: 4 đơn một ngày mới là spam', () => {
  const p = '0963085528';
  assert.deepEqual(reasons([o(p), o(p), o(p)]), [null, null, null]);
  assert.deepEqual(reasons([o(p), o(p), o(p), o(p), o(p, '2026-12-21')]), ['burst', 'burst', 'burst', 'burst', null]);
});

test('danh sách đen, khôi phục, và luật riêng đè luật cả đội', () => {
  const orders = [o('0909654123'), o('84909654123')];
  const team = { owner: null, kind: 'phone', value: '0909654123', type: 'block' };
  assert.deepEqual(reasons(orders, [team]), ['blacklist', 'blacklist']);
  assert.deepEqual(reasons(orders, [team, { owner: 'u1', kind: 'phone', value: '0909654123', type: 'allow' }]), [null, null]);
  const cluster = [o('0347477001'), o('0347477004'), o('0347477109')];
  assert.deepEqual(reasons(cluster, [{ owner: 'u1', kind: 'phone', value: '0347477001', type: 'allow' }]), [null, 'cluster', 'cluster']);
});

test('cùng IP với số trong danh sách đen chỉ cảnh báo; IP dùng chung nhiều số thì bỏ qua', () => {
  const block = [{ owner: 'u1', kind: 'phone', value: '0911111111', type: 'block' }];
  const orders = [o('0911111111', '2026-12-20', { ip: '1.1.1.1' }), o('0922222222', '2026-12-20', { ip: '1.1.1.1' })];
  const r = findSpam(orders, block);
  assert.equal(r.flags.has(orders[1]._id), false);
  assert.equal(r.ipWarn.get(orders[1]._id), '0911111111');
  const many = [1, 2, 3, 4, 5].map((i) => o(`09333333${i}0`, '2026-12-20', { ip: '1.1.1.1' }));
  assert.equal(findSpam([...orders, ...many], block).ipWarn.size, 0);
});

test('chỉ danh sách đen mới loại khỏi lead; cụm số và dồn đơn chỉ gắn nhãn', () => {
  assert.deepEqual(['blacklist', 'ip', 'cluster', 'burst', undefined].map(isExcluded), [true, true, false, false, false]);
});

test('chặn IP: loại mọi đơn từ IP đó (kể cả đơn không có SĐT), trừ số đã xác nhận không phải spam', () => {
  assert.equal(spamIp(' ::ffff:1.2.3.4 '), '1.2.3.4');
  const orders = [
    o('0911111111', '2026-12-20', { ip: '1.2.3.4' }),
    o('', '2026-12-20', { ip: '::ffff:1.2.3.4' }),
    o('0922222222', '2026-12-20', { ip: '1.2.3.4' }),
    o('0933333333', '2026-12-20', { ip: '5.6.7.8' }),
  ];
  const lists = [
    { owner: null, kind: 'ip', value: '1.2.3.4', type: 'block' },
    { owner: 'u1', kind: 'phone', value: '0922222222', type: 'allow' },
  ];
  assert.deepEqual(reasons(orders, lists), ['ip', 'ip', null, null]);
  assert.deepEqual(reasons(orders, [{ owner: 'u2', kind: 'ip', value: '1.2.3.4', type: 'block' }]), [null, null, null, null]);
});

test('số trong cụm mà IP bị chặn thì tính là bị loại, không chỉ nghi spam', () => {
  const orders = [o('0347477001', '2026-12-20', { ip: '9.9.9.9' }), o('0347477004'), o('0347477109')];
  assert.deepEqual(reasons(orders, [{ owner: 'u1', kind: 'ip', value: '9.9.9.9', type: 'block' }]), ['ip', 'cluster', 'cluster']);
});
