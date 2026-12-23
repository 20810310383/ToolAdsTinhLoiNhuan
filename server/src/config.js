import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

dotenv.config({ path: fileURLToPath(new URL('../../.env', import.meta.url)), quiet: true });

const env = process.env;
const num = (value, fallback) => (Number(value) > 0 ? Number(value) : fallback);

export const config = {
  port: num(env.PORT, 4100),
  mongoUri: env.MONGODB_URI || 'mongodb://127.0.0.1:27017/adsreport',
  jwtSecret: env.JWT_SECRET || '',
  adminUsername: (env.ADMIN_USERNAME || 'admin').trim().toLowerCase(),
  adminPassword: env.ADMIN_PASSWORD || '',
  metaToken: env.META_TOKEN || '',
  metaVersion: env.META_API_VERSION || 'v26.0',
  metaBase: env.META_API_BASE || 'https://graph.facebook.com',
  googleDevToken: env.GOOGLE_ADS_DEVELOPER_TOKEN || '',
  googleClientId: env.GOOGLE_CLIENT_ID || '',
  googleClientSecret: env.GOOGLE_CLIENT_SECRET || '',
  googleVersion: env.GOOGLE_ADS_API_VERSION || 'v22',
  googleRedirect: env.GOOGLE_REDIRECT_URI || '',
  // Hộp thư trung gian để gửi mail cảnh báo (Gmail + mật khẩu ứng dụng).
  emailUser: (env.EMAIL_USER || '').trim(),
  emailPass: env.EMAIL_PASS || '',
  syncMinutes: num(env.SYNC_MINUTES, 30),
  syncDays: num(env.SYNC_DAYS, 3),
  // Số phút giữa các lần lấy số "hôm nay" (0 = tắt, chỉ chạy đồng bộ đầy đủ).
  liveMinutes: Math.max(0, Number(env.LIVE_MINUTES ?? 5) || 0),
  // Số phút giữa các lần dò ngân sách vượt hạn mức để báo Telegram (0 = tắt, chỉ dò sau mỗi lần đồng bộ).
  budgetMinutes: Math.max(0, Number(env.BUDGET_MINUTES ?? 2) || 0),
  // Số phút giữa các lần tự đẩy sang Google Sheet.
  sheetMinutes: num(env.SHEET_MINUTES, 30),
  sheetUrl: env.SHEET_WEBHOOK_URL || '',
  sheetSecret: env.SHEET_SECRET || '',
  sheetDays: num(env.SHEET_DAYS, 30),
};
