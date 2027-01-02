import { config } from './config.js';
import { loadReport } from './data.js';
import { addDays, today } from './dates.js';
import { User } from './models.js';
import { decrypt } from './secret.js';

// Người dùng tự nhập URL, nên chỉ nhận đúng Apps Script để máy chủ không bị dùng gọi địa chỉ khác.
export const isScriptUrl = (url) => /^https:\/\/script\.google\.com\/(a\/macros\/[\w.-]+|macros)\/s\/[\w-]+\/exec$/.test(url);

/** Sheet khai báo sẵn trong .env: dùng cho chủ web khi chưa nhập Sheet trên web. */
const envTarget = (user) => (user.username === config.adminUsername && config.sheetUrl && config.sheetSecret
  ? { url: config.sheetUrl, secret: config.sheetSecret, ownerId: user._id, mode: user.sheetMode }
  : null);

function ownTarget(user) {
  if (!user.sheetUrl || !user.sheetSecret) return null;
  return {
    url: user.sheetUrl,
    secret: decrypt(user.sheetSecret, config.jwtSecret),
    ownerId: user._id,
    mode: user.sheetMode,
  };
}

/** Sheet mà người này được ghi vào. */
export const targetFor = (user) => ownTarget(user) ?? envTarget(user);
export const sheetEnabled = (user) => Boolean((user.sheetUrl && user.sheetSecret) || envTarget(user));

/** Bản Apps Script cũ không hiểu kiểu dữ liệu mới nên đọc data.rows bị lỗi: báo rõ cách sửa. */
export function sheetError(error, status) {
  if (/reading .map./.test(error || '')) return new Error('Apps Script trong Google Sheet là bản cũ: vào Cài đặt bước 4 bấm "Chép đoạn mã", dán đè vào Apps Script rồi Triển khai phiên bản mới');
  return new Error(`Google Sheet từ chối: ${error || `HTTP ${status}`}`);
}

/** Ghi đè một tab trong Google Sheet bằng báo cáo đã tính. */
export async function pushSheet(target, { tab, from, to, group, accountId, platform }) {
  if (!target) throw new Error('Chưa cài Google Sheet, bấm “Google Sheet” để nhập');
  const report = await loadReport({ from, to, group, accountId, platform, ownerId: target.ownerId });
  const res = await fetch(target.url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ secret: target.secret, mode: target.mode === 'formula' ? 'formula' : 'server', tab, from, to, ...report }),
    signal: AbortSignal.timeout(60000),
  });
  const body = await res.json().catch(() => null);
  if (!body?.ok) throw sheetError(body?.error, res.status);
}

/** Hai tab tự cập nhật sau mỗi lần đồng bộ tự động, vào Sheet của từng người. */
export async function pushAutoTabs() {
  const to = today();
  for (const user of await User.find()) {
    try {
      const target = targetFor(user);
      if (!target) continue;
      await pushSheet(target, { tab: 'Theo ngày', from: addDays(to, 1 - config.sheetDays), to, group: 'daily' });
      await pushSheet(target, { tab: 'Hôm nay', from: to, to, group: 'product' });
    } catch (err) {
      console.warn(`Ghi Google Sheet ${user.username}: ${err.message}`);
    }
  }
}
