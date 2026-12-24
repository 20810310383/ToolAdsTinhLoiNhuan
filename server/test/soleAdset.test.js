import test from 'node:test';
import assert from 'node:assert/strict';
import { soleAdsetOf } from '../src/data.js';

test('soleAdsetOf: chỉ gán nhóm khi chiến dịch có đúng 1 nhóm chạy trong ngày', () => {
  const sole = soleAdsetOf([
    { campaignId: 'c1', adsetId: 'a1', date: '2026-12-01' },
    { campaignId: 'c1', adsetId: 'a1', date: '2026-12-02' },
    { campaignId: 'c1', adsetId: 'a2', date: '2026-12-02' },
    { campaignId: 'c1', adsetId: 'a1', date: '2026-12-02' },
  ]);
  assert.equal(sole('c1', '2026-12-01'), 'a1');
  assert.equal(sole('c1', '2026-12-02'), '');
  assert.equal(sole('c1', '2026-12-03'), '');
  assert.equal(sole('c2', '2026-12-01'), '');
});
