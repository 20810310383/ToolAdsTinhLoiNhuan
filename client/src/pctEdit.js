// Hộp hỏi % dùng chung cho trang Báo cáo và Tổng hợp mã. % lưu theo từng dòng (rowKey)
// nên đặt ở trang này thì trang kia cũng ăn theo.
// Trả về null khi bấm Hủy, { error } khi nhập sai, ngược lại { next, message }.
import { rowKey } from './rows.js';

export const signedPct = (n) => `${n > 0 ? '+' : ''}${n}%`;
const parseAdj = (v) => { if (String(v).trim() === '') return 0; const n = Number(String(v).replace(',', '.').replace(/[%\s]/g, '')); return Number.isFinite(n) && n > -100 ? n : null; };

export function askSpendPct(map, rows, label, count) {
  const keys = [...new Set(rows.map(rowKey))];
  const cur = new Set(keys.map((k) => Number(map[k]) || 0));
  const v = window.prompt(`CHI TIÊU của ${label}\nCộng thêm bao nhiêu % so với số hiện tại?\n\n• Nhập 10  → chi tiêu tăng 10% (VD 1.000.000 thành 1.100.000)\n• Nhập -5  → chi tiêu giảm 5%\n• Nhập 0 hoặc để trống → giữ nguyên\n\nChỉ áp dụng cho ${label}; lợi nhuận tự trừ phần chênh lệch.`, cur.size === 1 ? String([...cur][0]) : '');
  if (v === null) return null;
  const pct = parseAdj(v);
  if (pct === null) return { error: 'Nhập số % cộng thêm (VD 10, -5, 0). Không được nhỏ hơn hoặc bằng -100.' };
  const next = { ...map };
  for (const k of keys) { if (!pct) delete next[k]; else next[k] = pct; }
  return { next, message: `Đã đặt chi tiêu ${signedPct(pct)} cho ${count}.` };
}

export function askProfitPct(map, rows, label, count) {
  const keys = [...new Set(rows.map(rowKey))];
  const cur = new Set(keys.map((k) => (Number(map[k]) > 0 ? Math.round(Number(map[k]) * 100) / 100 : 100)));
  const v = window.prompt(`TỔNG LỢI NHUẬN của ${label}\nChỉ lấy bao nhiêu % tổng lợi nhuận?\n\n• Nhập 80  → lấy 80% (lợi nhuận 100.000 hiển thị 80.000)\n• Nhập 100, 0 hoặc để trống → giữ nguyên\n• Nhập 120 → lấy 120%\n\nÁp dụng cho cả dòng lãi lẫn dòng lỗ (lỗ 100.000 với 80% hiển thị -80.000).\nChỉ đổi cách hiển thị ở trang Báo cáo và Tổng hợp mã, không ảnh hưởng Google Sheet/Telegram.`, cur.size === 1 ? [...cur][0] : '100');
  if (v === null) return null;
  let n = String(v).trim() === '' ? 100 : Number(String(v).replace(',', '.').replace(/[%\s]/g, ''));
  if (n === 0) n = 100; // bỏ trống hoặc 0 = giữ nguyên
  if (!(n > 0)) return { error: 'Nhập số % lớn hơn 0 (VD 80), hoặc để trống/0 để giữ nguyên.' };
  const next = { ...map };
  for (const k of keys) { if (n === 100) delete next[k]; else next[k] = n; }
  return { next, message: `Đã đặt tổng lợi nhuận lấy ${n}% cho ${count}.` };
}
