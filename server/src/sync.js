import { config } from './config.js';
import { addDays, chunks, today } from './dates.js';
import { fetchInsights, fetchStatuses } from './meta.js';
import { AdAccount, Adset, AdsetStat, Campaign, DailyStat, User } from './models.js';
import { decrypt } from './secret.js';
import { pushAutoTabs } from './sheet.js';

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

const metaOptions = (account, token) => ({
  actId: account.actId,
  token,
  version: config.metaVersion,
  base: config.metaBase,
});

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
          filter: { campaignId: r.campaignId },
          update: { $set: { account: account._id, name: r.campaignName } },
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
          filter: { adsetId: r.adsetId },
          update: { $set: { account: account._id, campaignId: r.campaignId, name: r.adsetName } },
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
    await Model.bulkWrite([...statuses].map(([id, status]) => ({
      updateOne: { filter: { [key]: id, account: account._id }, update: { $set: { status } } },
    })));
  }
}

// Tài khoản lỗi token (hết hạn/sai) thì tạm nghỉ, tránh gọi Meta mỗi phút và đầy log.
const BACKOFF_MS = 10 * 60000;
const blocked = new Map();
const isTokenError = (message) => /\b190\b|token/i.test(message);

export async function syncAll({ since, until, ownerId, auto = false } = {}) {
  until ||= today();
  since ||= addDays(until, 1 - config.syncDays);
  const accounts = await AdAccount.find(ownerId ? { owner: ownerId } : {});
  const owners = await User.find({ _id: { $in: accounts.map((a) => a.owner).filter(Boolean) } }, 'metaToken role');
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
      await syncAccount(account, tokenFor(account, byId), since, until);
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
