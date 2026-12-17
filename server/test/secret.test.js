import assert from 'node:assert/strict';
import test from 'node:test';
import { decrypt, encrypt } from '../src/secret.js';

test('token được mã hóa và giải mã đúng', () => {
  const sealed = encrypt('EAAB-token-123', 'khoa-bi-mat');
  assert.ok(!sealed.includes('EAAB'));
  assert.notEqual(sealed, encrypt('EAAB-token-123', 'khoa-bi-mat'));
  assert.equal(decrypt(sealed, 'khoa-bi-mat'), 'EAAB-token-123');
});

test('sai khóa hoặc dữ liệu bị sửa thì không giải mã được', () => {
  const sealed = encrypt('EAAB-token-123', 'khoa-bi-mat');
  assert.throws(() => decrypt(sealed, 'khoa-khac'));
  const [iv, tag, data] = sealed.split('.');
  assert.throws(() => decrypt([iv, tag.slice(0, 8), data].join('.'), 'khoa-bi-mat'));
});
