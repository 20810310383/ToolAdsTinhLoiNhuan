import { config } from './config.js';
import { addDays, chunks, today } from './dates.js';
import { fetchInsights } from './meta.js';
import { AdAccount, Campaign, DailyStat, User } from './models.js';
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

async function syncAccount(account, token, since, until) {
  for (const range of chunks(since, until)) {
    const rows = await fetchInsights({
      actId: account.actId,
      ...range,
      token,
      version: config.metaVersion,
      base: config.metaBase,
    });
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
          update: { $set: { spend: r.spend, actions: r.actions, syncedAt: run } },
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
  }
}

export async function syncAll({ since, until, ownerId } = {}) {
  until ||= today();
  since ||= addDays(until, 1 - config.syncDays);
  const accounts = await AdAccount.find(ownerId ? { owner: ownerId } : {});
  const owners = await User.find({ _id: { $in: accounts.map((a) => a.owner).filter(Boolean) } }, 'metaToken role');
  const byId = new Map(owners.map((u) => [String(u._id), u]));
  const results = [];
  for (const account of accounts) {
    const id = String(account._id);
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
      results.push({ account: account.name, error: err.message });
    } finally {
      running.delete(id);
    }
    await account.save().catch((err) => console.error('Không lưu được trạng thái:', err.message));
  }
  return results;
}

export function startScheduler() {
  let busy = false;
  const tick = async () => {
    if (busy) return;
    busy = true;
    try {
      const failed = (await syncAll()).filter((r) => r.error);
      for (const r of failed) console.warn(`Đồng bộ ${r.account}: ${r.error}`);
      await pushAutoTabs();
    } catch (err) {
      console.error('Đồng bộ tự động lỗi:', err.message);
    } finally {
      busy = false;
    }
  };
  tick();
  setInterval(tick, config.syncMinutes * 60000);
}
