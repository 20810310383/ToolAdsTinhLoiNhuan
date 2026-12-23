import { config } from './config.js';
import { addDays, chunks, today } from './dates.js';
import { accessToken, fetchGoogleInsights, fetchGoogleStatuses } from './google.js';
import { fetchInsights as fetchMetaInsights, fetchStatuses as fetchMetaStatuses } from './meta.js';
import { AdAccount, Adset, AdsetStat, Campaign, DailyStat, PriceSnapshot, AdsetSnapshot, User } from './models.js';
import { runBudgetAlerts } from './budgetAlert.js';
import { runNotifications } from './notify.js';
import { decrypt } from './secret.js';
import { pushAutoTabs, pushDailyMatrix } from './sheet.js';

const running = new Set();

// Mỗi người dùng token của mình; token trong .env chỉ dành cho chủ web.
function tokenFor(account, owners) {
  const owner = owners.get(String(account.owner));
  const sealed = owner?.metaToken;
  if (!sealed) {
    if (owner?.role === 'admin' && config.metaToken) return config.metaToken;
    throw new Error('Chưa có token Meta: vào mục Cài đặt để nhập token');
  }
  try {
    return decrypt(sealed, config.jwtSecret);
  } catch {
    throw new Error('Không đọc được token đã lưu, hãy nhập lại token');
  }
}

const isGoogle = (account) => account.platform === 'google';

// Google: mỗi người kết nối bằng tài khoản Google của mình (refresh token); chỉ cần OAuth Client ID/Secret của project Google Cloud (không còn dùng developer token).
async function googleAuth(account, owners) {
  const sealed = owners.get(String(account.owner))?.googleToken;
  if (!sealed) throw new Error('Chưa kết nối Google Ads: vào mục Cài đặt để kết nối');
  if (!config.googleClientId || !config.googleClientSecret) {
    throw new Error('Máy chủ chưa cấu hình Google Ads (GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET)');
  }
  let refreshToken;
  try {
    refreshToken = decrypt(sealed, config.jwtSecret);
  } catch {
    throw new Error('Không đọc được token Google đã lưu, hãy kết nối lại');
  }
  const token = await accessToken({ refreshToken, clientId: config.googleClientId, clientSecret: config.googleClientSecret });
  return { customerId: account.actId, loginCustomerId: account.loginCustomerId, token, devToken: config.googleDevToken, version: config.googleVersion };
}

// token là chuỗi (Meta) hoặc object tùy chọn đã dựng sẵn (Google).
const metaOptions = (account, token) => (typeof token === 'object' ? token : {
  actId: account.actId,
  token,
  version: config.metaVersion,
  base: config.metaBase,
});

const fetchInsights = (opts) => (opts.customerId ? fetchGoogleInsights(opts) : fetchMetaInsights(opts));
const fetchStatuses = (opts) => (opts.customerId ? fetchGoogleStatuses(opts) : fetchMetaStatuses(opts));

const metricFields = (r) => ({
  spend: r.spend,
  actions: r.actions,
  impressions: r.impressions || 0,
  clicks: r.clicks || 0,
  frequency: r.frequency || 0,
});

async function syncAccount(account, token, since, until) {
  for (const range of chunks(since, until)) {
    const rows = await fetchInsights({ ...metaOptions(account, token), ...range });
    const run = new Date();
    if (rows.length) {
      await Campaign.bulkWrite(rows.map((r) => ({
        updateOne: {
          filter: { account: account._id, campaignId: r.campaignId },
          update: { $set: { name: r.campaignName } },
          upsert: true,
        },
      })));
      await DailyStat.bulkWrite(rows.map((r) => ({
        updateOne: {
          filter: { account: account._id, date: r.date, campaignId: r.campaignId },
          update: { $set: { ...metricFields(r), syncedAt: run } },
          upsert: true,
        },
      })));
      if (rows[0].currency) account.currency = rows[0].currency;
    }
    // Chỉ xóa số cũ sau khi đã lấy đủ số mới, để lỗi mạng không làm mất dữ liệu.
    await DailyStat.deleteMany({
      account: account._id,
      date: { $gte: range.since, $lte: range.until },
      syncedAt: { $ne: run },
    });

    // Cấp nhóm quảng cáo, dùng cho tab Đề xuất.
    const adsets = await fetchInsights({ ...metaOptions(account, token), ...range, level: 'adset' });
    const adsetRun = new Date();
    if (adsets.length) {
      await Adset.bulkWrite(adsets.map((r) => ({
        updateOne: {
          filter: { account: account._id, adsetId: r.adsetId },
          update: { $set: { campaignId: r.campaignId, name: r.adsetName } },
          upsert: true,
        },
      })));
      await AdsetStat.bulkWrite(adsets.map((r) => ({
        updateOne: {
          filter: { account: account._id, date: r.date, adsetId: r.adsetId },
          update: { $set: { campaignId: r.campaignId, ...metricFields(r), syncedAt: adsetRun } },
          upsert: true,
        },
      })));
    }
    await AdsetStat.deleteMany({
      account: account._id,
      date: { $gte: range.since, $lte: range.until },
      syncedAt: { $ne: adsetRun },
    });
  }
  await syncStatuses(account, token);
}

// Trạng thái chạy/tắt hiện tại; lỗi ở bước này không làm hỏng đợt đồng bộ.
async function syncStatuses(account, token) {
  for (const [level, Model, key] of [['campaign', Campaign, 'campaignId'], ['adset', Adset, 'adsetId']]) {
    const statuses = await fetchStatuses({ ...metaOptions(account, token), level });
    if (!statuses.size) continue;
    const unit = isGoogle(account) ? 1 : budgetUnit(account.currency);
    await Model.bulkWrite([...statuses].map(([id, s]) => {
      const lifetime = !s.daily && s.lifetime > 0;
      return {
        updateOne: {
          filter: { [key]: id, account: account._id },
          update: { $set: { status: s.status, budget: (lifetime ? s.lifetime : s.daily) / unit, budgetType: s.daily ? 'daily' : lifetime ? 'lifetime' : '' } },
        },
      };
    }));
  }
  await rollUpAdsetBudgets(account);
}

// Tiền tệ không có số lẻ thì Meta trả đúng số tiền; còn lại trả theo đơn vị nhỏ (xu) nên chia 100.
const ZERO_DECIMAL = new Set(['VND', 'JPY', 'KRW', 'CLP', 'ISK', 'PYG', 'UGX', 'XAF', 'XOF']);
const budgetUnit = (currency) => (ZERO_DECIMAL.has(String(currency).toUpperCase()) ? 1 : 100);

// Chiến dịch không đặt ngân sách riêng (ngân sách ở nhóm QC): cộng ngân sách ngày của các nhóm đang chạy.
async function rollUpAdsetBudgets(account) {
  const camps = await Campaign.find({ account: account._id, budgetType: '' }, 'campaignId').lean();
  if (!camps.length) return;
  const adsets = await Adset.find({ account: account._id, status: 'ACTIVE', budgetType: 'daily', campaignId: { $in: camps.map((c) => c.campaignId) } }, 'campaignId budget').lean();
  const sum = new Map();
  for (const a of adsets) sum.set(a.campaignId, (sum.get(a.campaignId) || 0) + a.budget);
  if (!sum.size) return;
  await Campaign.bulkWrite([...sum].map(([campaignId, budget]) => ({
    updateOne: { filter: { campaignId, account: account._id }, update: { $set: { budget, budgetType: 'daily' } } },
  })));
}

// Tài khoản lỗi token (hết hạn/sai) thì tạm nghỉ, tránh gọi Meta mỗi phút và đầy log.
const BACKOFF_MS = 10 * 60000;
const blocked = new Map();
const isTokenError = (message) => /\b190\b|token|kết nối|invalid_grant|UNAUTHENTICATED/i.test(message);

const hourFmt = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', hourCycle: 'h23' });

// Chụp số lũy kế hôm nay vào giờ hiện tại để vẽ biểu đồ biến động giá số.
async function snapshotToday(account) {
  const date = today();
  const hour = Number(hourFmt.format(new Date())) % 24;
  const rows = await DailyStat.find({ account: account._id, date }).lean();
  const adsetRows = await AdsetStat.find({ account: account._id, date }).lean();
  const syncedAt = new Date();
  if (adsetRows.length) {
    await AdsetSnapshot.bulkWrite(adsetRows.map((r) => ({
      updateOne: {
        filter: { account: account._id, date, hour, adsetId: r.adsetId },
        update: { $set: { campaignId: r.campaignId, spend: r.spend, actions: r.actions, syncedAt } },
        upsert: true,
      },
    })));
  }
  if (!rows.length) return;
  await PriceSnapshot.bulkWrite(rows.map((r) => ({
    updateOne: {
      filter: { account: account._id, date, hour, campaignId: r.campaignId },
      update: { $set: { spend: r.spend, actions: r.actions, syncedAt } },
      upsert: true,
    },
  })));
}

export async function syncAll({ since, until, ownerId, auto = false } = {}) {
  until ||= today();
  since ||= addDays(until, 1 - config.syncDays);
  const accounts = await AdAccount.find(ownerId ? { owner: ownerId } : {});
  const owners = await User.find({ _id: { $in: accounts.map((a) => a.owner).filter(Boolean) } }, 'metaToken googleToken role');
  const byId = new Map(owners.map((u) => [String(u._id), u]));
  const results = [];
  for (const account of accounts) {
    const id = String(account._id);
    if (auto && blocked.get(id) > Date.now()) continue;
    if (!auto) blocked.delete(id);
    if (running.has(id)) {
      results.push({ account: account.name, error: 'Đang đồng bộ, thử lại sau' });
      continue;
    }
    running.add(id);
    try {
      await syncAccount(account, isGoogle(account) ? await googleAuth(account, byId) : tokenFor(account, byId), since, until);
      if (until >= today()) await snapshotToday(account).catch((err) => console.error('Không chụp được số theo giờ:', err.message));
      account.lastSyncAt = new Date();
      account.lastError = '';
      results.push({ account: account.name, error: '' });
    } catch (err) {
      account.lastError = err.message;
      if (isTokenError(err.message)) blocked.set(id, Date.now() + BACKOFF_MS);
      results.push({ account: account.name, error: err.message });
    } finally {
      running.delete(id);
    }
    await account.save().catch((err) => console.error('Không lưu được trạng thái:', err.message));
  }
  return results;
}

// Hai nhịp: "trực tiếp" (chỉ hôm nay, nhẹ, mỗi LIVE_MINUTES phút) và "đầy đủ"
// (SYNC_DAYS ngày gần nhất, mỗi SYNC_MINUTES phút) để sửa số của những ngày trước.
export function startScheduler() {
  let busy = false;
  let lastFull = 0;
  let lastSheet = 0;
  let lastDaily = '';
  const live = config.liveMinutes;
  const step = live ? Math.min(live, config.syncMinutes) : config.syncMinutes;
  const tick = async () => {
    if (busy) return;
    busy = true;
    try {
      const now = Date.now();
      const full = !live || now - lastFull >= config.syncMinutes * 60000 - 1000;
      const results = await syncAll(full ? { auto: true } : { since: today(), until: today(), auto: true });
      if (full) lastFull = now;
      for (const r of results.filter((x) => x.error)) console.warn(`Đồng bộ ${r.account}: ${r.error}`);
      await runNotifications().catch((err) => console.warn('Thông báo Telegram lỗi:', err.message));
      await runBudgetAlerts().catch((err) => console.warn('Cảnh báo ngân sách lỗi:', err.message));
      // 00:15 giờ Việt Nam: kéo lại số của hôm qua từ Meta rồi ghi bảng thống kê ngày (chạy lại nhiều lần vẫn đúng).
      const vnNow = new Date(now + 7 * 3600000).toISOString();
      const day = vnNow.slice(0, 10);
      if (vnNow.slice(11, 16) >= '00:15' && lastDaily !== day) {
        lastDaily = day;
        const yesterday = addDays(day, -1);
        await syncAll({ since: yesterday, until: yesterday, auto: true });
        await pushDailyMatrix();
      }
      if (now - lastSheet >= config.sheetMinutes * 60000 - 1000) {
        lastSheet = now;
        await pushAutoTabs();
      }
    } catch (err) {
      console.error('Đồng bộ tự động lỗi:', err.message);
    } finally {
      busy = false;
    }
  };
  tick();
  setInterval(tick, step * 60000);
}

// Vừa dán token mới: xóa cảnh báo cũ, bỏ chế độ tạm nghỉ và lấy số ngay (chạy nền).
export async function resyncOwner(ownerId) {
  await AdAccount.updateMany({ owner: ownerId }, { $set: { lastError: '' } });
  syncAll({ ownerId }).catch((err) => console.error('Không lấy được số sau khi đổi token:', err.message));
}
