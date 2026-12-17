import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

/** Mã hóa token Meta trước khi lưu vào database (AES-256-GCM, khóa suy ra từ JWT_SECRET). */
const keyFrom = (secret) => createHash('sha256').update(`meta-token:${secret}`).digest();

export function encrypt(plain, secret) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', keyFrom(secret), iv);
  const data = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return [iv, cipher.getAuthTag(), data].map((b) => b.toString('base64')).join('.');
}

export function decrypt(sealed, secret) {
  const [iv, tag, data] = String(sealed).split('.').map((part) => Buffer.from(part, 'base64'));
  const decipher = createDecipheriv('aes-256-gcm', keyFrom(secret), iv, { authTagLength: 16 });
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
}
