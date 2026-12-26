import { config } from './config.js';
import { loadReport } from './data.js';
import { addDays, today } from './dates.js';
import { addOrphanLeads, buildMatrix } from './matrix.js';
import { Product, ReportOverride, User } from './models.js';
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

/** Tab "Thống kê ngày": mỗi ngày một dòng, mỗi mã sản phẩm 4 cột (chi tiêu, lead, giá số, hòa vốn). Mặc định cả tháng của ngày hôm qua. */
export async function pushMatrix(target, { from, to } = {}) {
  if (!target) throw new Error('Chưa cài Google Sheet, bấm “Google Sheet” để nhập');
  const end = to || addDays(today(), -1);
  const start = from || `${end.slice(0, 8)}01`;
  const report = await loadReport({ from: start, to: end, group: 'daily', ownerId: target.ownerId, surcharge: true });
  const breakevens = (await Product.find({ owner: target.ownerId }).sort('code').lean()).map((p) => ({ code: p.code, breakeven: p.breakeven }));
  // Sheet theo đúng nút bật/tắt "lead không thuộc nhóm nào" trên trang chi tiêu hàng ngày.
  const saved = await ReportOverride.findOne({ owner: target.ownerId, kind: 'dailyOrphan' }).lean();
  const rows = saved?.values?.on === true ? addOrphanLeads(report, breakevens).rows : report.rows;
  const res = await fetch(target.url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ secret: target.secret, mode: 'matrix', tab: 'Thống kê ngày', from: start, to: end, breakevens, ...buildMatrix(rows) }),
    signal: AbortSignal.timeout(60000),
  });
  const body = await res.json().catch(() => null);
  if (!body?.ok) throw sheetError(body?.error, res.status);
  return typeof body.url === 'string' && body.url.startsWith('https://docs.google.com/') ? body.url : '';
}

/** 00:15 mỗi ngày: đẩy bảng thống kê ngày vào Sheet của từng người. */
export async function pushDailyMatrix() {
  for (const user of await User.find()) {
    try {
      const target = targetFor(user);
      if (target) await pushMatrix(target);
    } catch (err) {
      console.warn(`Ghi bảng thống kê ngày ${user.username}: ${err.message}`);
    }
  }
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
