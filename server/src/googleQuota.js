// Hạn mức Google Ads API: cả project dùng chung một số lượt gọi mỗi ngày (mức Basic: 15.000), nên đếm lại để mọi người cùng thấy.
import { loginsOf } from './googleLogins.js';
import { today } from './dates.js';
import { AdAccount, AppSetting, GoogleUsage, User } from './models.js';

export const DAILY_LIMIT = Number(process.env.GOOGLE_ADS_DAILY_LIMIT) || 15000;
export const MINUTE_CHOICES = [5, 10, 15, 20, 30, 60];
export const DEFAULT_MINUTES = 15;

/** Đã đủ `minutes` phút kể từ lần đọc trước chưa (chừa 30 giây vì nhịp hẹn giờ không đều tuyệt đối). */
export const due = (lastAt, minutes, now = Date.now()) => now - (Number(lastAt) || 0) >= minutes * 60000 - 30000;

/** Gộp số đã dùng trong ngày: tổng, còn lại và từng người (dùng nhiều xếp trước). */
export function summarize({ rows, users, accounts, limit = DAILY_LIMIT }) {
  const ops = new Map(rows.map((r) => [String(r.user), r.ops]));
  const owned = new Map();
  for (const a of accounts) owned.set(String(a.owner), (owned.get(String(a.owner)) || 0) + 1);
  const used = rows.reduce((sum, r) => sum + r.ops, 0);
  const list = users
    .map((u) => {
      const id = String(u._id);
      return { id, name: u.name || u.username, ops: ops.get(id) || 0, accounts: owned.get(id) || 0, connected: loginsOf(u).length > 0 };
    })
    .filter((u) => u.ops || u.accounts || u.connected)
    .sort((a, b) => b.ops - a.ops || a.name.localeCompare(b.name, 'vi'));
  return { limit, used, remaining: Math.max(0, limit - used), users: list };
}

/** Gọi trước mỗi lượt hỏi Google: hết lượt trong ngày thì dừng, còn thì cộng cho người đó. */
export async function countOp(userId) {
  const day = today();
  const [total] = await GoogleUsage.aggregate([{ $match: { day } }, { $group: { _id: null, ops: { $sum: '$ops' } } }]);
  if ((total?.ops || 0) >= DAILY_LIMIT) {
    throw new Error(`Đã hết ${DAILY_LIMIT.toLocaleString('vi-VN')} lượt đọc Google Ads của hôm nay, sang ngày mới sẽ đọc tiếp`);
  }
  await GoogleUsage.updateOne({ day, user: userId ?? null }, { $inc: { ops: 1 } }, { upsert: true });
}

export async function googleMinutes() {
  const saved = await AppSetting.findOne({ key: 'google' }, 'minutes').lean();
  return MINUTE_CHOICES.includes(saved?.minutes) ? saved.minutes : DEFAULT_MINUTES;
}

export async function usageToday() {
  const day = today();
  const [rows, users, accounts, minutes] = await Promise.all([
    GoogleUsage.find({ day }).lean(),
    User.find({}, 'name username googleToken googleLogins').lean(),
    // Tài khoản nhận số từ Google Ads Script không tốn lượt gọi.
    AdAccount.find({ platform: 'google', feed: { $ne: 'script' } }, 'owner').lean(),
    googleMinutes(),
  ]);
  return { day, minutes, ...summarize({ rows, users, accounts }) };
}
