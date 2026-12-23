import assert from 'node:assert/strict';
import test from 'node:test';
import { search } from '../src/google.js';
import { due, summarize } from '../src/googleQuota.js';

test('đủ số phút mới đọc Google lại, chừa 30 giây', () => {
  const now = 10_000_000;
  assert.equal(due(undefined, 15, now), true);
  assert.equal(due(now - 14 * 60000, 15, now), false);
  assert.equal(due(now - 15 * 60000 + 20000, 15, now), true);
});

test('gộp lượt đọc trong ngày: tổng, còn lại và từng người', () => {
  const users = [
    { _id: 'a', name: 'An', googleToken: 'x' },
    { _id: 'b', name: 'Bình' },
    { _id: 'c', name: 'Chi' },
  ];
  const got = summarize({ users, rows: [{ user: 'a', ops: 10 }, { user: 'b', ops: 30 }], accounts: [{ owner: 'b' }, { owner: 'b' }], limit: 100 });
  assert.equal(got.used, 40);
  assert.equal(got.remaining, 60);
  assert.deepEqual(got.users.map((u) => [u.id, u.ops, u.accounts, u.connected]), [['b', 30, 2, false], ['a', 10, 0, true]]);
  assert.equal(summarize({ users, rows: [{ user: 'a', ops: 200 }], accounts: [], limit: 100 }).remaining, 0);
});

test('lật nhiều trang chỉ tính một lượt đọc', async () => {
  let pages = 0;
  let counted = 0;
  const fetchImpl = async () => {
    pages += 1;
    return { ok: true, status: 200, json: async () => ({ results: [{}], nextPageToken: pages < 3 ? 'next' : undefined }) };
  };
  const rows = await search('SELECT 1', { customerId: '1234567890', token: 't', devToken: 'd', version: 'v22', fetchImpl, onCall: async () => { counted += 1; } });
  assert.equal(rows.length, 3);
  assert.equal(counted, 1);
});
