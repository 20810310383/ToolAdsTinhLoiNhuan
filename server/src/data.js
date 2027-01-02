import { evaluate, metrics, normalizeSettings } from './advisor.js';
import { AdAccount, Adset, AdsetStat, AdvisorSetting, Campaign, DailyStat, PriceSnapshot, AdsetSnapshot, BudgetLog, Product, User } from './models.js';
import { buildReport, detectProduct } from './report.js';
import { budgetVnd, campaignsWithAdsetBudget, isGone } from './budgetAlert.js';
import { buildTrend, fillHours, lastHourOf } from './trend.js';
import { buildPriceRow } from './priceSheet.js';
import { addDays, today } from './dates.js';
import { loadOrderLeadHours, loadOrderLeads } from './orders.js';
import { organicRows, splitLeads } from './leftover.js';
import { loadBudgetHistory } from './budgetLog.js';
import { hourDates, keyOf, measureChanges } from './budgetEffect.js';
import { factorOf } from './markup.js';
import { adsetDelivery, campaignDelivery } from './delivery.js';

/** Lấy số trong database rồi tính báo cáo. Mỗi người chỉ thấy số của chính mình (`ownerId`). */
/** accountId rỗng = tất cả; có thể là nhiều id cách nhau bằng dấu phẩy. */
const inAccounts = (accountId, a) => !accountId || String(accountId).split(',').includes(String(a._id));

/** (campaignId, ngày) -> ID nhóm, chỉ khi ngày đó chiến dịch có đúng 1 nhóm có số liệu; ngược lại trả rỗng. */
export function soleAdsetOf(stats) {
  const map = new Map();
  for (const s of stats) {
    const key = `${s.campaignId}|${s.date}`;
    map.set(key, !map.has(key) || map.get(key) === s.adsetId ? s.adsetId : '');
  }
  return (campaignId, date) => map.get(`${campaignId}|${date}`) || '';
}

/** Chỉ Google Ads mới gán đơn chỉ có ID chiến dịch cho nhóm duy nhất; Facebook giữ cách đếm cũ. */
async function googleSoleAdset(accountIds, stats) {
  const docs = await AdAccount.find({ _id: { $in: accountIds }, platform: 'google' }, '_id').lean();
  const google = new Set(docs.map((a) => String(a._id)));
  return soleAdsetOf(stats.filter((s) => google.has(String(s.account))));
}

/** Lead từ đơn; đơn chỉ có ID nhóm (không có ID chiến dịch) thì suy ra chiến dịch từ dữ liệu nhóm của Meta. */
async function orderLeadsFor(ownerId, from, to, accountIds) {
  const [a, b] = await Promise.all([
    Adset.find({ account: { $in: accountIds } }, 'adsetId campaignId').lean(),
    AdsetStat.find({ account: { $in: accountIds } }, 'account adsetId campaignId date').lean(),
  ]);
  const map = new Map();
  for (const x of [...b, ...a]) if (x.campaignId) map.set(x.adsetId, x.campaignId);
  return loadOrderLeads(ownerId, from, to, (id) => map.get(id) || '', await googleSoleAdset(accountIds, b));
}

/** Tra cứu nhóm và chiến dịch theo ID: { account, campaignId, name } / { account, name, product }. */
async function adIndex(accountIds, codes) {
  const [seen, docs, campaigns] = await Promise.all([
    AdsetStat.aggregate([
      { $match: { account: { $in: accountIds } } },
      { $group: { _id: { adsetId: '$adsetId', campaignId: '$campaignId', account: '$account' } } },
    ]),
    Adset.find({ account: { $in: accountIds } }, 'account adsetId campaignId name').lean(),
    Campaign.find({ account: { $in: accountIds } }, 'account campaignId name productCode').lean(),
  ]);
  const adsets = new Map();
  const campaignIndex = new Map();
  for (const x of [...seen.map((s) => s._id), ...docs]) {
    if (!x.adsetId) continue;
    const old = adsets.get(x.adsetId);
    adsets.set(x.adsetId, { account: String(x.account), campaignId: x.campaignId || old?.campaignId || '', name: x.name || old?.name || '' });
    if (x.campaignId && !campaignIndex.has(x.campaignId)) campaignIndex.set(x.campaignId, { account: String(x.account), name: '', product: '' });
  }
  for (const c of campaigns) {
    campaignIndex.set(c.campaignId, { account: String(c.account), name: c.name || '', product: c.productCode || detectProduct(c.name ?? '', codes) });
  }
  return { adsets, campaignIndex };
}

/** Lead lũy kế theo giờ từ đơn cho các tài khoản đang xem; null nếu không ai tính theo đơn. */
async function trendOrderLeads(scope, from, to) {
  const owners = new Map();
  for (const a of scope.accounts) {
    if (!a.owner) continue;
    const id = String(a.owner);
    owners.set(id, a.owner);
  }
  if (!owners.size) return null;
  const ids = scope.accounts.map((a) => a._id);
  const [a, b] = await Promise.all([
    Adset.find({ account: { $in: ids } }, 'adsetId campaignId').lean(),
    AdsetStat.find({ account: { $in: ids } }, 'account adsetId campaignId date').lean(),
  ]);
  const map = new Map();
  for (const x of [...b, ...a]) if (x.campaignId) map.set(x.adsetId, x.campaignId);
  const ol = await loadOrderLeadHours([...owners.values()], from, to, (id) => map.get(id) || '', await googleSoleAdset(ids, b));
  return { owns: (account) => owners.has(String(account.owner)), adset: ol.adset, campaign: ol.campaign };
}

export async function loadReport({ from, to, group, ownerId, accountId, product = '', adset = '', campaign = '', platform = '', surcharge = false }) {
  if (!ownerId) throw new Error('Thiếu người dùng');
  const allAccounts = await AdAccount.find({ owner: ownerId }).lean();
  const accounts = allAccounts.filter((a) => inAccounts(accountId, a) && (!platform || (a.platform || 'facebook') === platform));
  const byId = new Map(accounts.map((a) => [String(a._id), a]));
  const ids = accounts.map((a) => a._id);
  const allIds = allAccounts.map((a) => a._id);

  const byAdset = group === 'adset' || group === 'adsetAll' || !!adset;
  const [stats, campaigns, products, adsetDocs] = await Promise.all([
    byAdset
      ? AdsetStat.find({ account: { $in: ids }, date: { $gte: from, $lte: to } }).lean()
      : DailyStat.find({ account: { $in: ids }, date: { $gte: from, $lte: to } }).lean(),
    Campaign.find({ account: { $in: ids } }).lean(),
    Product.find({ owner: ownerId }).lean(),
    Adset.find({ account: { $in: ids } }, 'account adsetId campaignId name budget budgetType status learningStatus learningConversions').lean(),
  ]);
  const adsetName = new Map(adsetDocs.map((a) => [`${a.account}:${a.adsetId}`, a.name]));
  const adsetInfo = new Map(adsetDocs.map((a) => [`${a.account}:${a.adsetId}`, a]));
  const adsetBudgeted = campaignsWithAdsetBudget(adsetDocs);
  const campaignById = new Map(campaigns.map((c) => [c.campaignId, c]));
  const breakeven = new Map(products.map((p) => [p.code, p.breakeven]));
  const codes = [...breakeven.keys()];
  // Tra ID theo mọi tài khoản của người dùng: đơn của tài khoản khác không bị nhầm là đơn thiếu ID.
  const { adsets, campaignIndex } = await adIndex(allIds, codes);
  const ol = await orderLeadsFor(ownerId, from, to, allIds);

  // Số đem so với hạn mức: ngân sách của nhóm, hoặc của chiến dịch nếu ngân sách cài ở chiến dịch.
  // Dòng xem theo chiến dịch không có adsetId: chỉ cảnh báo khi ngân sách cài ở chiến dịch.
  const budgetCheck = (s, set, campaign, account) => {
    if (s.adsetId && !campaign?.ownBudget && set?.budget > 0) return { budgetVnd: budgetVnd(set.budget, account), budgetLevel: 'adset', budgetType: set.budgetType };
    if (!isGone(campaign?.status) && campaign?.budget > 0 && (campaign.ownBudget || !adsetBudgeted.has(`${s.account}:${s.campaignId}`))) return { budgetVnd: budgetVnd(campaign.budget, account), budgetLevel: 'campaign', budgetType: campaign.budgetType };
    return {};
  };
  const all = stats.map((s) => {
    const account = byId.get(String(s.account));
    const campaign = campaignById.get(s.campaignId);
    const code = campaign?.productCode || detectProduct(campaign?.name ?? '', codes);
    const ownLeads = ol?.owns(account);
    return {
      date: s.date,
      campaignId: s.campaignId,
      campaignName: campaign?.name || s.campaignId,
      adsetId: s.adsetId || '',
      adsetName: s.adsetId ? adsetName.get(`${s.account}:${s.adsetId}`) || s.adsetId : '',
      adsetBudget: s.adsetId ? adsetInfo.get(`${s.account}:${s.adsetId}`)?.budget || 0 : 0,
      adsetBudgetType: s.adsetId ? adsetInfo.get(`${s.account}:${s.adsetId}`)?.budgetType || '' : '',
      ...budgetCheck(s, adsetInfo.get(`${s.account}:${s.adsetId}`), campaign, account),
      // Ngân sách để hiện ở cột chiến dịch (cả khi chưa vượt hạn mức). Không riêng = số cộng từ các nhóm.
      campaignBudget: campaign?.budget || 0,
      campaignBudgetType: campaign?.budgetType || '',
      campaignOwnBudget: !!campaign?.ownBudget || (campaign?.budget > 0 && !adsetBudgeted.has(`${s.account}:${s.campaignId}`)),
      adsetStatus: s.adsetId ? adsetInfo.get(`${s.account}:${s.adsetId}`)?.status || '' : '',
      account: account.name,
      platform: account.platform === 'google' ? 'google' : 'facebook',
      productCode: code,
      breakeven: breakeven.get(code) ?? null,
      impressions: s.impressions || 0,
      clicks: s.clicks || 0,
      frequency: s.frequency || 0,
      // Báo cáo giữ số kéo từ nền tảng (chỉ nhân hệ số user cài); phụ phí chỉ cộng khi surcharge.
      spend: s.spend * (surcharge ? factorOf(account) : account.spendFactor || 1),
      leads: byAdset
        ? (ownLeads ? ol.adset(account, s.date, s.adsetId) : s.actions.find((a) => a.type === account.leadAction)?.value ?? 0)
        : (ownLeads ? ol.campaign(account, s.date, s.campaignId) : s.actions.find((a) => a.type === account.leadAction)?.value ?? 0),
    };
  });
  // Danh sách cho bộ lọc: lấy trước khi lọc để chọn xong vẫn còn thấy các mục khác.
  const options = {
    products: [...new Set(all.map((f) => f.productCode).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'vi')),
    adsets: byAdset
      ? [...new Map(all.filter((f) => f.adsetId).map((f) => [f.adsetId, { id: f.adsetId, campaignId: f.campaignId, name: f.adsetName, product: f.productCode }])).values()]
        .sort((a, b) => a.name.localeCompare(b.name, 'vi'))
      : adsetDocs.map((a) => {
        const c = campaignById.get(a.campaignId);
        return { id: a.adsetId, campaignId: a.campaignId, name: a.name || a.adsetId, product: c?.productCode || detectProduct(c?.name ?? '', codes) };
      }).sort((a, b) => a.name.localeCompare(b.name, 'vi')),
  };
  options.campaigns = [...new Map(all.filter((f) => f.campaignId).map((f) => [f.campaignId, { id: f.campaignId, name: f.campaignName || f.campaignId, product: f.productCode }])).values()]
    .sort((a, b) => a.name.localeCompare(b.name, 'vi'));
  const wantCampaigns = String(campaign).split(',').filter(Boolean);
  const wantProducts = String(product).split(',').filter(Boolean);
  const wantAdsets = String(adset).split(',').filter(Boolean);
  const facts = all.filter((f) => (!wantProducts.length || wantProducts.includes(f.productCode)) && (!wantAdsets.length || wantAdsets.includes(f.adsetId)) && (!wantCampaigns.length || wantCampaigns.includes(f.campaignId)));
  const built = buildReport(facts, group);
  // Lead từ đơn không nằm ở dòng nào: lọc cùng điều kiện với bảng (sản phẩm theo SKU của đơn, không có thì theo link).
  const left = ol && splitLeads({
    leads: ol.leads, stats, byAdset, adsets, campaigns: campaignIndex, viewed: new Set(byId.keys()),
    codes: [...new Set([...codes, ...[...campaignIndex.values()].map((c) => c.product).filter(Boolean)])],
    wantProducts, wantCampaigns, wantAdsets, platform,
  });
  // Đánh dấu đơn của chiến dịch Google: chỉ chúng mới được cộng vào dòng chiến dịch.
  // platform: theo tài khoản quảng cáo của đơn; không rõ tài khoản thì theo utm_source (bảng chi tiêu hàng ngày).
  left?.list.forEach((o) => { o.platform = o.account ? (byId.get(String(o.account))?.platform === 'google' ? 'google' : 'facebook') : o.sourcePlatform; });
  left?.list.forEach((o) => { o.google = byId.get(String(campaignIndex.get(o.campaignId)?.account))?.platform === 'google'; });
  if (left) {
    // Tổng = lead trong các dòng + lead không nằm ở dòng nào.
    const leads = built.total.leads + left.list.length;
    built.total = { ...built.total, leads, costPerLead: leads ? built.total.spend / leads : null, orphans: left.inCampaign };
    options.products = [...new Set([...options.products, ...left.products])].sort((a, b) => a.localeCompare(b, 'vi'));
  }
  const settings = await loadAdvisorSettings(ownerId);
  const rangeDays = Math.max(1, Math.round((new Date(to) - new Date(from)) / 86400000) + 1);
  const history = await loadBudgetHistory(ids, (value, id) => budgetVnd(value, byId.get(id)));
  // Nhóm không đặt ngân sách riêng (ngân sách ở chiến dịch) thì xem lịch sử của chiến dịch.
  const budgetHistory = (r) => {
    if (r.adsetId && r.budgetLevel !== 'campaign') return { level: 'adset', items: history('adset', r.adsetId) };
    return { level: 'campaign', items: r.budgetLevel === 'campaign' ? history('campaign', r.campaignId) : [] };
  };
  const adsetById = new Map(adsetDocs.map((a) => [a.adsetId, a]));
  const adsetsOf = Map.groupBy(adsetDocs, (a) => a.campaignId);
  const delivery = (r) => {
    if (!r.campaignId) return {};
    const campaign = campaignById.get(r.campaignId);
    const whole = campaignDelivery(campaign, adsetsOf.get(r.campaignId));
    return { campaignDelivery: whole, delivery: r.adsetId ? adsetDelivery(adsetById.get(r.adsetId), campaign) : whole };
  };
  // Số của vài ngày gần nhất theo nhóm QC / chiến dịch / mã, để so xu hướng với cả khoảng (chỉ khi khoảng xem dài hơn).
  const recentFrom = settings.recentDays > 0 && rangeDays > settings.recentDays
    ? new Date(Date.parse(to) - (settings.recentDays - 1) * 86400000).toISOString().slice(0, 10)
    : null;
  const recentSums = new Map();
  if (recentFrom) {
    for (const f of facts) {
      if (f.date < recentFrom) continue;
      for (const key of [`a:${f.adsetId}`, `c:${f.campaignId}`, `p:${f.productCode}`]) {
        const sum = recentSums.get(key) ?? { spend: 0, leads: 0 };
        sum.spend += f.spend;
        sum.leads += f.leads;
        recentSums.set(key, sum);
      }
    }
  }
  // Dòng theo từng ngày không so xu hướng; dòng không có gì trong các ngày gần nhất cũng vậy.
  const recentOf = (r) => (r.date ? undefined : recentSums.get(r.adsetId ? `a:${r.adsetId}` : r.campaignId ? `c:${r.campaignId}` : `p:${r.product}`));
  const judge = (r) => {
    const base = { ...r, status: r.adsetStatus, budget: r.adsetBudget, budgetType: r.adsetBudgetType, days: r.date ? 1 : rangeDays, recent: recentOf(r) };
    const { verdict, reasons, flags, ctr, cpm, cpc } = evaluate(base, settings);
    return { ...r, verdict, reasons, flags, ctr, cpm, cpc, budgetHistory: budgetHistory(r), ...delivery(r) };
  };
  built.rows = built.rows.map(judge);
  // Xem nhóm QC nhiều ngày: kèm dòng gộp cả khoảng (đánh giá tính trên cả khoảng); trình duyệt cộng số từ các dòng ngày.
  if (group === 'adset' && from !== to) built.merged = buildReport(facts, 'adsetAll').rows.map(judge);
  // Trang Tổng hợp mã: đề xuất tính trên cả khoảng, gộp mọi nhóm QC của cùng một mã.
  // Ngân sách của mã = tổng ngân sách ngày của các nhóm QC đang chạy.
  if (group === 'adset') {
    built.byCode = buildReport(facts, 'product').rows.filter((r) => r.product).map((r) => {
      const own = facts.filter((f) => f.productCode === r.product);
      const active = own.filter((f) => f.adsetStatus === 'ACTIVE');
      const budgets = new Map(active.filter((f) => f.adsetBudgetType === 'daily' && f.adsetBudget).map((f) => [f.adsetId, f.adsetBudget]));
      const budget = [...budgets.values()].reduce((s, n) => s + n, 0) || null;
      const { verdict, reasons, flags } = evaluate({ ...r, status: active.length ? 'ACTIVE' : own[0]?.adsetStatus, budget, budgetType: 'daily', days: rangeDays, recent: recentOf(r) }, settings);
      return { product: r.product, verdict, reasons, flags };
    });
  }
  // Trả riêng, không trộn vào rows: trình duyệt quyết định ẩn/hiện.
  const organic = organicRows(left?.list ?? [], breakeven, !['campaign', 'product', 'adsetAll'].includes(group));
  const organicMerged = built.merged ? organicRows(left?.list ?? [], breakeven, false) : [];
  return { ...built, settings, options, organic, organicMerged, unattributed: left?.list.length ?? null, unattributedList: left?.list ?? [] };
}

export async function loadAdvisorSettings(ownerId) {
  const saved = await AdvisorSetting.findOne({ owner: ownerId }).lean();
  return normalizeSettings(saved?.values);
}

/** Gộp số liệu theo chiến dịch hoặc nhóm quảng cáo rồi đưa ra đề xuất tắt / giữ / nuôi. */
export async function loadAdvisor({ from, to, level = 'campaign', ownerId, accountId, onlyActive = false }) {
  if (!ownerId) throw new Error('Thiếu người dùng');
  const adset = level === 'adset';
  const accounts = (await AdAccount.find({ owner: ownerId }).lean())
    .filter((a) => inAccounts(accountId, a));
  const byId = new Map(accounts.map((a) => [String(a._id), a]));
  const ids = accounts.map((a) => a._id);
  const days = Math.max(1, Math.round((new Date(to) - new Date(from)) / 86400000) + 1);
  const range = { account: { $in: ids }, date: { $gte: from, $lte: to } };

  const [stats, campaigns, adsets, products, settings] = await Promise.all([
    (adset ? AdsetStat : DailyStat).find(range).lean(),
    Campaign.find({ account: { $in: ids } }).lean(),
    adset ? Adset.find({ account: { $in: ids } }).lean() : [],
    Product.find({ owner: ownerId }).lean(),
    loadAdvisorSettings(ownerId),
  ]);
  const campaignById = new Map(campaigns.map((c) => [c.campaignId, c]));
  const adsetById = new Map(adsets.map((a) => [a.adsetId, a]));
  const breakeven = new Map(products.map((p) => [p.code, p.breakeven]));
  const codes = [...breakeven.keys()];

  const ol = await orderLeadsFor(ownerId, from, to, ids);
  const groups = new Map();
  for (const s of stats) {
    const account = byId.get(String(s.account));
    const key = adset ? s.adsetId : s.campaignId;
    const campaign = campaignById.get(s.campaignId);
    let g = groups.get(key);
    if (!g) {
      const own = adset ? adsetById.get(s.adsetId) : campaign;
      const code = campaign?.productCode || detectProduct(campaign?.name ?? '', codes);
      g = {
        id: key,
        name: own?.name || key,
        campaignName: campaign?.name || s.campaignId,
        campaignId: s.campaignId,
        account: account.name,
        status: own?.status || '',
        budget: own?.budget || 0,
        budgetType: own?.budgetType || '',
        productCode: code,
        breakeven: breakeven.get(code) ?? null,
        spend: 0, leads: 0, impressions: 0, clicks: 0, freqWeighted: 0,
      };
      groups.set(key, g);
    }
    g.spend += s.spend * factorOf(account);
    g.leads += ol?.owns(account)
      ? (adset ? ol.adset(account, s.date, s.adsetId) : ol.campaign(account, s.date, s.campaignId))
      : s.actions.find((a) => a.type === account.leadAction)?.value ?? 0;
    g.impressions += s.impressions || 0;
    g.clicks += s.clicks || 0;
    g.freqWeighted += (s.frequency || 0) * (s.impressions || 0);
  }

  const summary = { kill: 0, fix: 0, scale: 0, keep: 0, watch: 0, unknown: 0, warn: 0 };
  const totals = { spend: 0, leads: 0, impressions: 0, clicks: 0 };
  let rows = [...groups.values()].map((g) => {
    const frequency = g.impressions > 0 ? g.freqWeighted / g.impressions : 0;
    const profit = g.breakeven === null ? null : g.breakeven * g.leads - g.spend;
    const row = { ...g, frequency, profit, days };
    delete row.freqWeighted;
    const result = evaluate(row, settings);
    return { ...row, ...result };
  });
  if (onlyActive) rows = rows.filter((r) => !r.status || r.status === 'ACTIVE');
  rows.sort((a, b) => b.spend - a.spend);
  for (const r of rows) {
    summary[r.verdict]++;
    if (r.flags.length) summary.warn++;
    totals.spend += r.spend;
    totals.leads += r.leads;
    totals.impressions += r.impressions;
    totals.clicks += r.clicks;
  }
  return { level, settings, summary, totals: { ...totals, ...metrics(totals) }, rows, unattributed: ol?.unattributed ?? null, unattributedList: ol?.unattributedList ?? [] };
}

/**
 * Phạm vi dữ liệu giá số: `ownerId` là một người dùng, hoặc "all" (chỉ chủ web được truyền) để xem mọi người.
 * Trả về tài khoản ads, và hàm tra mã sản phẩm / hòa vốn theo đúng chủ của tài khoản.
 */
async function trendScope(ownerId, accountId) {
  if (!ownerId) throw new Error('Thiếu người dùng');
  const all = ownerId === 'all';
  const accounts = (await AdAccount.find(all ? {} : { owner: ownerId }).lean())
    .filter((a) => inAccounts(accountId, a));
  const [products, users] = await Promise.all([
    Product.find(all ? {} : { owner: ownerId }).lean(),
    User.find(all ? {} : { _id: ownerId }, 'username name').lean(),
  ]);
  const codesBy = new Map();
  const breakevenBy = new Map();
  for (const p of products) {
    const o = String(p.owner);
    if (!codesBy.has(o)) codesBy.set(o, []);
    codesBy.get(o).push(p.code);
    breakevenBy.set(`${o}|${p.code}`, p.breakeven);
  }
  const names = new Map(users.map((u) => [String(u._id), u.name || u.username]));
  return {
    accounts,
    codes: [...new Set(products.map((p) => p.code))].sort(),
    codesOf: (account) => codesBy.get(String(account.owner)) ?? [],
    breakevenOf: (account, code) => breakevenBy.get(`${account.owner}|${code}`) ?? null,
    ownerName: (account) => names.get(String(account.owner)) ?? '',
  };
}

/** Biến động giá số theo giờ của một mã sản phẩm trong một ngày (từ các ảnh chụp lũy kế). */
export async function loadTrend({ date, productCode, accountId, campaignId = '', ownerId }) {
  const scope = await trendScope(ownerId, accountId);
  const ol = await trendOrderLeads(scope, date, date);
  const { accounts } = scope;
  const byId = new Map(accounts.map((a) => [String(a._id), a]));
  const ids = accounts.map((a) => a._id);
  const [snaps, campaigns] = await Promise.all([
    PriceSnapshot.find({ account: { $in: ids }, date }).lean(),
    Campaign.find({ account: { $in: ids } }).lean(),
  ]);
  const campaignById = new Map(campaigns.map((c) => [`${c.account}:${c.campaignId}`, c]));
  const code = productCode || '';
  const breakevens = new Set(accounts.map((a) => scope.breakevenOf(a, code)).filter((v) => v != null));
  const breakeven = code && breakevens.size === 1 ? [...breakevens][0] : null;
  const seen = new Map();
  const inCode = snaps.filter((s) => {
    if (!code) return true;
    const c = campaignById.get(`${s.account}:${s.campaignId}`);
    return (c?.productCode || detectProduct(c?.name ?? '', scope.codesOf(byId.get(String(s.account))))) === code;
  });
  for (const s of inCode) {
    const key = `${s.account}:${s.campaignId}`;
    if (!seen.has(key)) seen.set(key, { id: String(s.campaignId), name: campaignById.get(key)?.name || String(s.campaignId), account: byId.get(String(s.account)).name });
  }
  const rows = inCode
    .filter((s) => !campaignId || String(s.campaignId) === campaignId)
    .map((s) => {
      const account = byId.get(String(s.account));
      return {
        campaignId: `${s.account}:${s.campaignId}`,
        hour: s.hour,
        spend: s.spend,
        leads: ol?.owns(account) ? ol.campaign(account, date, s.campaignId, s.hour) : s.actions.find((a) => a.type === account.leadAction)?.value ?? 0,
      };
    });
  // Google: bù giờ chưa lấy được số để giờ nào cũng có giá số (xem fillHours).
  const upto = lastHourOf(date);
  const isGoogle = (account) => account?.platform === 'google';
  const filledRows = [
    ...rows.filter((r) => !isGoogle(byId.get(r.campaignId.split(':')[0]))),
    ...fillHours(rows.filter((r) => isGoogle(byId.get(r.campaignId.split(':')[0]))), upto, (key, hour) => {
      const [accountKey, id] = key.split(':');
      const account = byId.get(accountKey);
      const own = ol?.owns(account);
      if (own) return ol.campaign(account, date, id, hour);
      const last = rows.filter((r) => r.campaignId === key && r.hour <= hour).sort((a, b) => a.hour - b.hour).at(-1);
      return last?.leads ?? 0;
    }),
  ];
  const updatedAt = snaps.reduce((m, s) => (s.syncedAt > m ? s.syncedAt : m), 0) || null;
  // Chọn một chiến dịch thì thêm số theo từng nhóm quảng cáo của nó.
  let adsetRows = [];
  if (campaignId) {
    const [aSnaps, adsets] = await Promise.all([
      AdsetSnapshot.find({ account: { $in: ids }, date, campaignId }).lean(),
      Adset.find({ account: { $in: ids }, campaignId }, 'adsetId name').lean(),
    ]);
    const names = new Map(adsets.map((a) => [a.adsetId, a.name]));
    const by = new Map();
    const googleAdsets = new Map();
    for (const s of aSnaps) {
      const account = byId.get(String(s.account));
      const id = String(s.adsetId);
      if (!by.has(id)) by.set(id, []);
      if (isGoogle(account)) googleAdsets.set(id, account);
      by.get(id).push({ campaignId: id, hour: s.hour, spend: s.spend, leads: ol?.owns(account) ? ol.adset(account, date, id, s.hour) : s.actions.find((a) => a.type === account.leadAction)?.value ?? 0 });
    }
    adsetRows = [...by].map(([id, list]) => {
      const account = googleAdsets.get(id);
      const full = account ? fillHours(list, upto, ol?.owns(account) ? (_, hour) => ol.adset(account, date, id, hour) : null) : list;
      const t = buildTrend(full, breakeven);
      return { id, name: names.get(id) || id, estimated: t.hours.map((h) => !!h.estimated), prices: t.hours.map((h) => h.price), leads: t.hours.map((h) => h.leads), stats: t.stats };
    }).sort((a, b) => a.name.localeCompare(b.name));
  }
  return {
    date, productCode: code, campaignId, adsets: adsetRows, products: scope.codes, updatedAt,
    accounts: accounts.map((a) => ({ id: String(a._id), name: a.name })),
    campaigns: [...seen.values()].sort((a, b) => a.name.localeCompare(b.name)),
    ...buildTrend(filledRows, breakeven),
  };
}

/** Ma trận giá số theo giờ: mỗi dòng = (ngày, tài khoản, mã sản phẩm), 24 cột giờ. */
export async function loadTrendGrid({ from, to, productCode, accountId, ownerId, platform = '' }) {
  const full = await trendScope(ownerId, '');
  const platformOf = (a) => a.platform || 'facebook';
  // Mỗi tab một nền tảng; ô chọn tài khoản vẫn liệt kê đủ tài khoản của tab đó.
  const inTab = full.accounts.filter((a) => !platform || platformOf(a) === platform);
  const scope = { ...full, accounts: inTab.filter((a) => inAccounts(accountId, a)) };
  const ol = await trendOrderLeads(scope, from, to);
  const { accounts } = scope;
  const ids = accounts.map((a) => a._id);
  const byId = new Map(accounts.map((a) => [String(a._id), a]));
  const [snaps, campaigns, adsetSnaps, adsets] = await Promise.all([
    PriceSnapshot.find({ account: { $in: ids }, date: { $gte: from, $lte: to } }).lean(),
    Campaign.find({ account: { $in: ids } }).lean(),
    AdsetSnapshot.find({ account: { $in: ids }, date: { $gte: from, $lte: to } }).lean(),
    Adset.find({ account: { $in: ids } }, 'adsetId name').lean(),
  ]);
  const adsetName = new Map(adsets.map((a) => [a.adsetId, a.name]));
  const campaignById = new Map(campaigns.map((c) => [`${c.account}:${c.campaignId}`, c]));
  const groups = new Map();
  let updatedAt = 0;
  for (const s of snaps) {
    const account = byId.get(String(s.account));
    const c = campaignById.get(`${s.account}:${s.campaignId}`);
    const code = c?.productCode || detectProduct(c?.name ?? '', scope.codesOf(account)) || '';
    if (productCode && code !== productCode) continue;
    const key = `${s.date}|${s.account}|${code}`;
    if (!groups.has(key)) groups.set(key, { date: s.date, accountId: String(s.account), account: account.name, owner: scope.ownerName(account), productCode: code, breakeven: scope.breakevenOf(account, code), rows: [], campaigns: new Map(), adsets: new Map() });
    groups.get(key).campaigns.set(String(s.campaignId), { id: String(s.campaignId), name: c?.name || String(s.campaignId) });
    groups.get(key).rows.push({
      campaignId: String(s.campaignId),
      hour: s.hour,
      spend: s.spend,
      leads: ol?.owns(account) ? ol.campaign(account, s.date, s.campaignId, s.hour) : s.actions.find((a) => a.type === account.leadAction)?.value ?? 0,
    });
    if (s.syncedAt > updatedAt) updatedAt = s.syncedAt;
  }
  // Nhóm quảng cáo: gắn vào cùng dòng với chiến dịch của nó.
  for (const s of adsetSnaps) {
    const account = byId.get(String(s.account));
    const c = campaignById.get(`${s.account}:${s.campaignId}`);
    const code = c?.productCode || detectProduct(c?.name ?? '', scope.codesOf(account)) || '';
    const g = groups.get(`${s.date}|${s.account}|${code}`);
    if (!g) continue;
    const id = String(s.adsetId);
    if (!g.adsets.has(id)) g.adsets.set(id, { id, name: adsetName.get(id) || id, campaignId: String(s.campaignId), campaignName: c?.name || String(s.campaignId), snaps: [] });
    g.adsets.get(id).snaps.push({
      campaignId: id,
      hour: s.hour,
      spend: s.spend,
      leads: ol?.owns(account) ? ol.adset(account, s.date, id, s.hour) : s.actions.find((a) => a.type === account.leadAction)?.value ?? 0,
    });
  }
  const rows = [...groups.values()].map((g) => {
    const account = byId.get(g.accountId);
    const google = platformOf(account) === 'google';
    const own = ol?.owns(account);
    const upto = lastHourOf(g.date);
    const full = (list, leadsAt) => (google ? fillHours(list, upto, own ? leadsAt : null) : list);
    const { hours, stats } = buildTrend(full(g.rows, (id, hour) => ol.campaign(account, g.date, id, hour)), g.breakeven);
    const adsetRows = [...g.adsets.values()].map((a) => {
      const t = buildTrend(full(a.snaps, (id, hour) => ol.adset(account, g.date, id, hour)), g.breakeven);
      return { id: a.id, name: a.name, campaignId: a.campaignId, campaignName: a.campaignName, estimated: t.hours.map((h) => !!h.estimated), prices: t.hours.map((h) => h.price), leads: t.hours.map((h) => h.leads), stats: t.stats };
    }).sort((a, b) => a.campaignName.localeCompare(b.campaignName) || a.name.localeCompare(b.name));
    return { date: g.date, accountId: g.accountId, account: g.account, owner: g.owner, productCode: g.productCode, breakeven: g.breakeven, campaigns: [...g.campaigns.values()].sort((a, b) => a.name.localeCompare(b.name)), adsets: adsetRows, estimated: hours.map((h) => !!h.estimated), prices: hours.map((h) => h.price), leads: hours.map((h) => h.leads), stats };
  });
  rows.sort((a, b) => b.date.localeCompare(a.date) || a.owner.localeCompare(b.owner) || a.account.localeCompare(b.account) || a.productCode.localeCompare(b.productCode));
  return {
    from, to, products: scope.codes, updatedAt: updatedAt || null, rows,
    accounts: inTab.map((a) => ({ id: String(a._id), name: a.name })),
    platforms: Object.fromEntries(['facebook', 'google'].map((p) => [p, full.accounts.filter((a) => platformOf(a) === p).length])),
  };
}

/** Bảng "Care ads": mỗi dòng = một nhân viên (chủ tài khoản) × một mã sản phẩm trong một ngày. */
export async function loadCare({ date, ownerId, accountId }) {
  const scope = await trendScope(ownerId, accountId);
  const { accounts } = scope;
  const byId = new Map(accounts.map((a) => [String(a._id), a]));
  const ids = accounts.map((a) => a._id);
  const [stats, campaigns, adsetStats, adsetDocs] = await Promise.all([
    DailyStat.find({ account: { $in: ids }, date }).lean(),
    Campaign.find({ account: { $in: ids } }).lean(),
    AdsetStat.find({ account: { $in: ids }, date }).lean(),
    Adset.find({ account: { $in: ids } }).lean(),
  ]);
  const campaignById = new Map(campaigns.map((c) => [c.campaignId, c]));
  const campaignOf = new Map(campaigns.map((c) => [`${c.account}:${c.campaignId}`, c]));
  const adsetName = new Map(adsetDocs.map((a) => [`${a.account}:${a.adsetId}`, a.name]));
  const ol = await orderLeadsFor(ownerId, date, date, ids);
  const groups = new Map();
  for (const s of adsetStats) {
    const account = byId.get(String(s.account));
    if (!account) continue;
    const campaign = campaignOf.get(`${s.account}:${s.campaignId}`);
    const code = campaign?.productCode || detectProduct(campaign?.name ?? '', scope.codesOf(account)) || '';
    const key = `${account.owner}|${code}`;
    if (!groups.has(key)) groups.set(key, { staff: scope.ownerName(account), code, breakeven: scope.breakevenOf(account, code), spend: 0, leads: 0, at: null, adsets: new Map() });
    const g = groups.get(key);
    const ak = `${s.account}:${s.adsetId}`;
    if (!g.adsets.has(ak)) g.adsets.set(ak, { id: s.adsetId, name: adsetName.get(ak) || s.adsetId, campaignName: campaign?.name || s.campaignId, spend: 0, leads: 0 });
    const a = g.adsets.get(ak);
    a.spend += s.spend * factorOf(account);
    a.leads += ol?.owns(account) ? ol.adset(account, s.date, s.adsetId) : s.actions.find((x) => x.type === account.leadAction)?.value ?? 0;
  }
  for (const s of stats) {
    const account = byId.get(String(s.account));
    if (!account) continue;
    const campaign = campaignById.get(s.campaignId);
    const code = campaign?.productCode || detectProduct(campaign?.name ?? '', scope.codesOf(account)) || '';
    const key = `${account.owner}|${code}`;
    if (!groups.has(key)) groups.set(key, { staff: scope.ownerName(account), code, breakeven: scope.breakevenOf(account, code), spend: 0, leads: 0, at: null, adsets: new Map() });
    const g = groups.get(key);
    g.spend += s.spend * factorOf(account);
    g.leads += ol?.owns(account) ? ol.campaign(account, s.date, s.campaignId) : s.actions.find((x) => x.type === account.leadAction)?.value ?? 0;
    const t = account.lastSyncAt ? new Date(account.lastSyncAt).getTime() : 0;
    if (t > (g.at ?? 0)) g.at = t;
  }
  const rows = [...groups.values()].map((g) => {
    const spend = Math.round(g.spend);
    const costPerLead = g.leads ? Math.round(g.spend / g.leads) : null;
    const known = g.breakeven !== null && g.breakeven !== undefined;
    return {
      date, time: g.at ? new Date(g.at).toISOString() : null, staff: g.staff, platform: 'Facebook', code: g.code,
      spend, leads: g.leads, costPerLead, breakeven: known ? g.breakeven : null,
      profitPerLead: known && costPerLead !== null ? g.breakeven - costPerLead : null,
      profit: known ? Math.round(g.breakeven * g.leads - g.spend) : null,
      adsets: [...g.adsets.values()].map((a) => {
        const cpl = a.leads ? Math.round(a.spend / a.leads) : null;
        return {
          id: a.id, name: a.name, campaignName: a.campaignName, spend: Math.round(a.spend), leads: a.leads, costPerLead: cpl,
          profitPerLead: known && cpl !== null ? g.breakeven - cpl : null,
          profit: known ? Math.round(g.breakeven * a.leads - a.spend) : null,
        };
      }).sort((x, y) => y.spend - x.spend),
    };
  }).sort((a, b) => a.staff.localeCompare(b.staff, 'vi') || a.code.localeCompare(b.code, 'vi'));
  const updatedAt = accounts.map((a) => a.lastSyncAt).filter(Boolean).sort().at(-1) ?? null;
  return { date, updatedAt, rows };
}

/** Bảng "Giá số (đang thử nghiệm)": mỗi dòng = một nhóm quảng cáo, giá số hôm nay / 3 ngày / 7 ngày kèm cảnh báo. */
export async function loadPriceSheet({ date, ownerId, accountId }) {
  const scope = await trendScope(ownerId, accountId);
  const { accounts } = scope;
  const byId = new Map(accounts.map((a) => [String(a._id), a]));
  const ids = accounts.map((a) => a._id);
  const from3 = addDays(date, -2);
  const from7 = addDays(date, -6);
  const [stats, campaigns, adsets] = await Promise.all([
    AdsetStat.find({ account: { $in: ids }, date: { $gte: from7, $lte: date } }).lean(),
    Campaign.find({ account: { $in: ids } }).lean(),
    Adset.find({ account: { $in: ids } }).lean(),
  ]);
  const campaignById = new Map(campaigns.map((c) => [`${c.account}:${c.campaignId}`, c]));
  const adsetById = new Map(adsets.map((a) => [`${a.account}:${a.adsetId}`, a]));
  const empty = () => ({ spend: 0, leads: 0 });
  const ol = await orderLeadsFor(ownerId, from7, date, ids);
  const groups = new Map();
  for (const s of stats) {
    const account = byId.get(String(s.account));
    if (!account) continue;
    const key = `${s.account}:${s.adsetId}`;
    let g = groups.get(key);
    if (!g) {
      const campaign = campaignById.get(`${s.account}:${s.campaignId}`);
      const code = campaign?.productCode || detectProduct(campaign?.name ?? '', scope.codesOf(account)) || '';
      g = {
        adsetId: s.adsetId, name: adsetById.get(key)?.name || s.adsetId, status: adsetById.get(key)?.status || '',
        campaignName: campaign?.name || s.campaignId, account: account.name, staff: scope.ownerName(account),
        code, breakeven: scope.breakevenOf(account, code),
        today: { ...empty(), impressions: 0, clicks: 0, lpv: 0 }, d3: empty(), d7: empty(),
      };
      groups.set(key, g);
    }
    const leads = ol?.owns(account) ? ol.adset(account, s.date, s.adsetId) : s.actions.find((x) => x.type === account.leadAction)?.value ?? 0;
    g.d7.spend += s.spend; g.d7.leads += leads;
    if (s.date >= from3) { g.d3.spend += s.spend; g.d3.leads += leads; }
    if (s.date === date) {
      g.today.spend += s.spend; g.today.leads += leads;
      g.today.impressions += s.impressions || 0;
      g.today.clicks += s.clicks || 0;
      g.today.lpv += s.actions.find((x) => x.type === 'landing_page_view')?.value ?? 0;
    }
  }
  const order = { red: 0, orange: 1, info: 2, ok: 3 };
  const rows = [...groups.values()].filter((g) => g.today.spend > 0 || g.d3.spend > 0).map((g) => {
    const r = buildPriceRow(g);
    return {
      adsetId: g.adsetId, name: g.name, status: g.status, campaignName: g.campaignName, account: g.account, staff: g.staff,
      code: g.code, breakeven: g.breakeven,
      spend: Math.round(g.today.spend), leads: g.today.leads, clicks: g.today.clicks, lpv: g.today.lpv,
      cpm: r.cpm, cpc: r.cpc, lpvRatio: r.lpvRatio,
      priceToday: r.price.today, price3: r.price.d3, price7: r.price.d7,
      flags: r.flags, warnings: r.warnings, hint: r.hint, level: r.level,
    };
  }).sort((a, b) => a.staff.localeCompare(b.staff, 'vi') || a.code.localeCompare(b.code, 'vi') || order[a.level] - order[b.level] || b.spend - a.spend);
  const summary = { red: 0, orange: 0, info: 0, ok: 0 };
  for (const r of rows) summary[r.level]++;
  const updatedAt = accounts.map((a) => a.lastSyncAt).filter(Boolean).sort().at(-1) ?? null;
  return { date, updatedAt, summary, rows, products: scope.codes, accounts: accounts.map((a) => ({ id: String(a._id), name: a.name })) };
}

/** Trang "Hiệu quả đổi ngân sách": mỗi lần đổi từ ngày `since` đến `until`, giá số trước và sau tính đến từng giờ. */
export async function loadBudgetEffect({ ownerId, days, since, until }) {
  const to = today();
  const from = addDays(since, -days);
  const range = { from: since, to: until };
  const accounts = await AdAccount.find({ owner: ownerId }).lean();
  const byId = new Map(accounts.map((a) => [String(a._id), a]));
  const allIds = accounts.map((a) => a._id);
  // Lấy log sớm hơn vài ngày để biết lần đổi liền trước, và đến tận bây giờ để biết lần đổi kế tiếp.
  const logs = await BudgetLog.find({ account: { $in: allIds }, at: { $gte: new Date(`${from}T00:00:00+07:00`) } }).lean();
  if (!logs.length) return { ...measureChanges([], new Map(), { days, ...range }), days, ...range };

  const idsOf = (level) => [...new Set(logs.filter((l) => l.level === level).map((l) => l.objectId))];
  const match = { account: { $in: allIds }, date: { $gte: from, $lte: to } };
  const hourly = { account: { $in: allIds }, date: { $in: hourDates(logs, days) } };
  const [adsetStats, dailyStats, adsetSnaps, campaignSnaps, adsets, campaigns, products, ol] = await Promise.all([
    AdsetStat.find({ ...match, adsetId: { $in: idsOf('adset') } }).lean(),
    DailyStat.find({ ...match, campaignId: { $in: idsOf('campaign') } }).lean(),
    AdsetSnapshot.find({ ...hourly, adsetId: { $in: idsOf('adset') } }, 'account adsetId date hour spend actions').lean(),
    PriceSnapshot.find({ ...hourly, campaignId: { $in: idsOf('campaign') } }, 'account campaignId date hour spend actions').lean(),
    Adset.find({ account: { $in: allIds } }, 'account adsetId campaignId name').lean(),
    Campaign.find({ account: { $in: allIds } }).lean(),
    Product.find({ owner: ownerId }).lean(),
    trendOrderLeads({ accounts }, from, to),
  ]);

  const stats = new Map();
  const dayFor = (level, id, s) => {
    const account = byId.get(String(s.account));
    if (!account) return null;
    const key = keyOf(s.account, level, id);
    if (!stats.has(key)) {
      const item = { days: new Map() };
      // Lead từ đơn biết chính xác từng giờ, không phụ thuộc lúc lấy số quảng cáo.
      if (ol?.owns(account)) item.leadsBefore = (date, h) => ol[level](account, date, id, h - 1);
      stats.set(key, item);
    }
    const item = stats.get(key);
    if (!item.days.has(s.date)) item.days.set(s.date, { spend: 0, leads: 0, snaps: [] });
    return { day: item.days.get(s.date), account };
  };
  const value = (s, account) => ({
    spend: s.spend * factorOf(account),
    leads: s.actions.find((a) => a.type === account.leadAction)?.value ?? 0,
  });
  const addTotal = (level, id, s) => {
    const found = dayFor(level, id, s);
    if (!found) return;
    const v = value(s, found.account);
    found.day.spend += v.spend;
    found.day.leads += v.leads;
  };
  const addSnap = (level, id, s) => {
    const found = dayFor(level, id, s);
    if (found) found.day.snaps.push({ hour: s.hour, ...value(s, found.account) });
  };
  for (const s of adsetStats) addTotal('adset', s.adsetId, s);
  for (const s of dailyStats) addTotal('campaign', s.campaignId, s);
  for (const s of adsetSnaps) addSnap('adset', s.adsetId, s);
  for (const s of campaignSnaps) addSnap('campaign', s.campaignId, s);

  const { rows, summary } = measureChanges(logs, stats, { days, ...range });
  const campaignBy = new Map(campaigns.map((c) => [`${c.account}|${c.campaignId}`, c]));
  const adsetBy = new Map(adsets.map((a) => [`${a.account}|${a.adsetId}`, a]));
  const codes = products.map((p) => p.code);
  return {
    days,
    ...range,
    summary,
    rows: rows.map((r) => {
      const { key, objectId } = r;
      const account = byId.get(r.account);
      const adset = r.level === 'adset' ? adsetBy.get(`${r.account}|${objectId}`) : null;
      const campaign = campaignBy.get(`${r.account}|${adset ? adset.campaignId : objectId}`);
      const code = campaign?.productCode || detectProduct(campaign?.name ?? '', codes) || '';
      return {
        ...r,
        id: `${key}|${new Date(r.at).getTime()}`,
        name: (adset ? adset.name : campaign?.name) || objectId,
        campaignName: adset ? campaign?.name || '' : '',
        accountName: account.name || '',
        platform: account.platform || 'meta',
        code,
        breakeven: products.find((p) => p.code === code)?.breakeven ?? null,
        from: budgetVnd(r.from, account),
        to: budgetVnd(r.to, account),
      };
    }),
  };
}
