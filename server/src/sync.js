import { config } from './config.js';
import { addDays, chunks, today } from './dates.js';
import { accessToken, fetchGoogleInsights, fetchGoogleStatuses } from './google.js';
import { loginFor, loginsOf } from './googleLogins.js';
import { countOp, due, googleMinutes } from './googleQuota.js';
import { fetchCurrency, fetchInsights as fetchMetaInsights, fetchStatuses as fetchMetaStatuses, fetchBudgetActivities } from './meta.js';
import { recordBudgetChanges, syncMetaBudgetLog } from './budgetLog.js';
import { AdAccount, Adset, AdsetStat, Campaign, DailyStat, PriceSnapshot, AdsetSnapshot, User } from './models.js';
import { activeLimit, alertAdmins, campaignFields, canReceive, fetchedAt, overToSave, remindBudgets, runBudgetAlerts, statusFields } from './budgetAlert.js';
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
export async function googleAuth(account, owners) {
  const sealed = loginFor(owners.get(String(account.owner)), account)?.token;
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
  return {
    customerId: account.actId, loginCustomerId: account.loginCustomerId, token,
    devToken: config.googleDevToken, version: config.googleVersion, onCall: () => countOp(account.owner),
  };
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

// Ghi số của một khoảng ngày, dùng chung cho cả cách gọi API và Google Ads Script.
async function saveCampaignRows(account, rows, range) {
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
}

// Cấp nhóm quảng cáo, dùng cho tab Đề xuất.
async function saveAdsetRows(account, adsets, range) {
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

async function syncAccount(account, token, since, until) {
  for (const range of chunks(since, until)) {
    const rows = await fetchInsights({ ...metaOptions(account, token), ...range });
    await saveCampaignRows(account, rows, range);
    const adsets = await fetchInsights({ ...metaOptions(account, token), ...range, level: 'adset' });
    await saveAdsetRows(account, adsets, range);
  }
  await syncStatuses(account, token);
}

// Trạng thái chạy/tắt và ngân sách hiện tại; lỗi ở bước này không làm hỏng đợt đồng bộ. Trả về false nếu không lấy được gì.
async function syncStatuses(account, token, levels = ['campaign', 'adset'], ready) {
  const opts = metaOptions(account, token);
  if (!account.currency && !isGoogle(account)) {
    const currency = await fetchCurrency(opts);
    if (currency) {
      account.currency = currency;
      await AdAccount.updateOne({ _id: account._id }, { $set: { currency } });
    }
  }
  const unit = isGoogle(account) ? 1 : budgetUnit(account.currency);
  const got = {};
  for (const [level, Model, key] of [['campaign', Campaign, 'campaignId'], ['adset', Adset, 'adsetId']]) {
    if (!levels.includes(level)) continue;
    const statuses = ready ? ready[level] : await fetchStatuses({ ...opts, level });
    if (!statuses || (!statuses.size && !statuses.complete)) continue;
    got[level] = statuses;
    if (statuses.size) {
      const fields = new Map([...statuses].map(([id, s]) => [id, level === 'campaign' ? campaignFields(s, unit) : { ...statusFields(s, unit), learningStatus: s.learning || '', learningConversions: s.learningConversions || 0 }]));
      // Ghi lịch sử trước khi ghi đè; lỗi ở đây không được làm hỏng việc đồng bộ.
      await recordBudgetChanges(account, level, Model, key, fields).catch((err) => console.warn('Không ghi được lịch sử ngân sách:', err.message));
      await Model.bulkWrite([...fields].map(([id, $set]) => ({ updateOne: { filter: { [key]: id, account: account._id }, update: { $set } } })));
    }
    // Mục đã xóa/lưu trữ không còn được trả về, không đánh dấu thì giữ trạng thái cũ và bị cảnh báo mãi.
    if (statuses.complete) await Model.updateMany({ account: account._id, [key]: { $nin: [...statuses.keys()] }, $or: [{ budget: { $gt: 0 } }, { status: 'ACTIVE' }] }, { $set: { status: 'DELETED' } });
  }
  const limit = await activeLimit(account.platform);
  if (limit && (account.currency || isGoogle(account))) {
    const over = overToSave({ campaigns: got.campaign, adsets: got.adset, unit, account, limit });
    await saveNew(Campaign, 'campaignId', over.campaigns, account);
    await saveNew(Adset, 'adsetId', over.adsets, account);
  }
  await rollUpAdsetBudgets(account);
  if (!ready && !isGoogle(account)) {
    await syncMetaBudgetLog(account, { unit, fetchActivities: (since) => fetchBudgetActivities({ ...opts, since }) })
      .catch((err) => console.warn('Không đọc được lịch sử ngân sách:', err.message));
  }
  if (!got.campaign && !got.adset) return false;
  fetchedAt.set(String(account._id), Date.now());
  // Vừa lấy về là xét ngay, không đợi các tài khoản khác; chạy nền để không làm chậm báo cáo.
  runBudgetAlerts().catch((err) => console.warn('Cảnh báo ngân sách lỗi:', err.message));
  return true;
}

// Chỉ thêm mục chưa có; mục đã có thì giữ nguyên.
async function saveNew(Model, key, items, account) {
  if (!items.length) return;
  await Model.bulkWrite(items.map(({ [key]: id, ...fields }) => ({
    updateOne: { filter: { account: account._id, [key]: id }, update: { $setOnInsert: fields }, upsert: true },
  })), { ordered: false }).catch((err) => {
    // Đợt đồng bộ chạy cùng lúc vừa thêm đúng mục này.
    if (err.code !== 11000) throw err;
  });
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

// Script chạy mỗi giờ; quá 3 giờ không thấy gửi thì coi như đã dừng.
const SCRIPT_STALE_MS = 3 * 3600000;
const scriptFresh = (account) => Date.now() - (account.lastScriptAt?.getTime() ?? 0) < SCRIPT_STALE_MS;
const SCRIPT_STALE = 'Script Google Ads chưa gửi số hơn 3 giờ: mở Google Ads → Tập lệnh để kiểm tra lịch chạy';

/** Lưu số do Google Ads Script gửi về, rồi xét trạng thái, ngân sách, cảnh báo như khi gọi API. */
export async function ingestGoogle(account, data) {
  const id = String(account._id);
  if (running.has(id)) throw Object.assign(new Error('Đang đồng bộ, thử lại sau'), { status: 409 });
  running.add(id);
  try {
    const range = { since: data.since, until: data.until };
    await saveCampaignRows(account, data.campaign.rows, range);
    await saveAdsetRows(account, data.adset.rows, range);
    if (data.currency) account.currency = data.currency;
    await syncStatuses(account, '', ['campaign', 'adset'], { campaign: data.campaign.statuses, adset: data.adset.statuses });
    if (data.until >= today()) await snapshotToday(account).catch((err) => console.warn('Không chụp được số theo giờ:', err.message));
    account.feed = 'script';
    account.lastScriptAt = new Date();
    account.lastSyncAt = account.lastScriptAt;
    account.lastError = '';
    await account.save();
  } finally {
    running.delete(id);
  }
}

export async function syncAll({ since, until, ownerId, auto = false } = {}) {
  until ||= today();
  since ||= addDays(until, 1 - config.syncDays);
  const accounts = await AdAccount.find(ownerId ? { owner: ownerId } : {});
  const owners = await User.find({ _id: { $in: accounts.map((a) => a.owner).filter(Boolean) } }, 'metaToken googleToken googleLogins role');
  const byId = new Map(owners.map((u) => [String(u._id), u]));
  const results = [];
  // Tính nhịp từ lúc vòng bắt đầu: tài khoản đứng sau phải chờ tài khoản trước, ghi giờ lúc đến lượt thì nhịp 5 phút bị lỡ một vòng.
  const startedAt = Date.now();
  // Google có hạn mức lượt gọi mỗi ngày nên tự kéo số hôm nay theo nhịp riêng (mục Cài đặt), Meta giữ nhịp cũ.
  const minutes = auto && until >= today() && accounts.some(isGoogle) ? await googleMinutes() : 0;
  for (const account of accounts) {
    const id = String(account._id);
    // Tài khoản đang dùng Google Ads Script: số do script tự gửi; chỉ gọi API bù khi chủ đã kết nối và script im quá lâu.
    if (account.feed === 'script') {
      const connected = loginsOf(byId.get(String(account.owner))).length > 0;
      if (!connected) {
        const error = scriptFresh(account) ? '' : SCRIPT_STALE;
        if (account.lastError !== error) {
          account.lastError = error;
          await account.save().catch((err) => console.error('Không lưu được trạng thái:', err.message));
        }
        if (!auto) results.push({ account: account.name, error });
        continue;
      }
      if (auto && scriptFresh(account)) continue;
    }
    if (auto && blocked.get(id) > Date.now()) continue;
    let from = since;
    if (minutes && isGoogle(account)) {
      if (!due(googleTried.get(id) ?? account.lastSyncAt?.getTime(), minutes)) continue;
      googleTried.set(id, startedAt);
      // Đã đến lượt thì lấy đủ mấy ngày gần nhất, để đợt kéo 3 ngày không bị đợt "chỉ hôm nay" chen mất.
      from = addDays(until, 1 - config.syncDays) < since ? addDays(until, 1 - config.syncDays) : since;
    }
    if (!auto) blocked.delete(id);
    if (running.has(id)) {
      results.push({ account: account.name, error: 'Đang đồng bộ, thử lại sau' });
      continue;
    }
    running.add(id);
    try {
      await syncAccount(account, isGoogle(account) ? await googleAuth(account, byId) : tokenFor(account, byId), from, until);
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

// Tài khoản lỗi token hoặc lỗi 3 lần liền thì vòng dò ngân sách cho nghỉ 10 phút.
const misses = new Map();
// Lần thử đọc gần nhất của từng tài khoản Google, để giãn đúng nhịp đã cài.
const googleTried = new Map();
const googleWatched = new Map();
const WATCH_BATCH = 5;

async function watchAccount(account, owners) {
  const id = String(account._id);
  const now = Date.now();
  const miss = misses.get(id);
  if (blocked.get(id) > now || miss?.until > now) return;
  // Script đã gửi kèm trạng thái và ngân sách; không có kết nối API thì cũng không có gì để dò.
  if (account.feed === 'script' && (scriptFresh(account) || !loginsOf(owners.get(String(account.owner))).length)) return;
  // Đợt đồng bộ vừa lấy xong thì dùng luôn số đó.
  if (now - (fetchedAt.get(id) || 0) < Math.min(90000, config.budgetMinutes * 45000)) return;
  // Đợt đọc số liệu đã kèm trạng thái, nên với Google chỉ dò thêm khi đợt đó bị trễ.
  if (isGoogle(account)) {
    if (!due(Math.max(fetchedAt.get(id) || 0, googleWatched.get(id) || 0), (await googleMinutes()) + 3, now)) return;
    googleWatched.set(id, now);
  }
  let ok = false;
  let tokenError = false;
  try {
    // Nhóm quảng cáo Google không có ngân sách riêng nên chỉ cần hỏi cấp chiến dịch.
    ok = isGoogle(account)
      ? await syncStatuses(account, await googleAuth(account, owners), ['campaign'])
      : await syncStatuses(account, tokenFor(account, owners));
  } catch (err) {
    tokenError = isTokenError(err.message);
    console.warn(`Dò ngân sách ${account.name}: ${err.message}`);
  }
  if (ok) { misses.delete(id); return; }
  const count = (miss?.count || 0) + 1;
  misses.set(id, { count, until: tokenError || count >= 3 ? now + BACKOFF_MS : 0 });
}

// Vòng dò riêng cho cảnh báo ngân sách: chỉ hỏi trạng thái + ngân sách (nhẹ, không kéo số liệu), thấy vượt là gửi Telegram ngay.
let watching = false;
async function watchBudgets() {
  if (watching) return;
  watching = true;
  try {
    if (!((await activeLimit()) || (await activeLimit('google'))) || !(await alertAdmins()).some(canReceive)) return;
    const accounts = await AdAccount.find();
    const owners = await User.find({ _id: { $in: accounts.map((a) => a.owner) } }, 'metaToken googleToken googleLogins role');
    const byId = new Map(owners.map((u) => [String(u._id), u]));
    for (let i = 0; i < accounts.length; i += WATCH_BATCH) {
      await Promise.all(accounts.slice(i, i + WATCH_BATCH).map((a) => watchAccount(a, byId)));
    }
    // Mỗi tài khoản lấy xong đã tự báo mục mới; lượt này nhắc mục còn vượt và gửi lại tin lỗi.
    await remindBudgets();
  } catch (err) {
    console.warn('Dò ngân sách lỗi:', err.message);
  } finally {
    watching = false;
  }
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
      // Tắt vòng dò ngân sách (BUDGET_MINUTES=0) thì nhắc lại theo nhịp đồng bộ.
      await (config.budgetMinutes ? runBudgetAlerts : remindBudgets)().catch((err) => console.warn('Cảnh báo ngân sách lỗi:', err.message));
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
  if (config.budgetMinutes) {
    watchBudgets();
    setInterval(watchBudgets, config.budgetMinutes * 60000);
    console.log(`Dò hạn mức ngân sách mỗi ${config.budgetMinutes} phút`);
  }
}

// Vừa dán token mới: xóa cảnh báo cũ, bỏ chế độ tạm nghỉ và lấy số ngay (chạy nền).
export async function resyncOwner(ownerId) {
  await AdAccount.updateMany({ owner: ownerId }, { $set: { lastError: '' } });
  misses.clear();
  syncAll({ ownerId }).catch((err) => console.error('Không lấy được số sau khi đổi token:', err.message));
}
