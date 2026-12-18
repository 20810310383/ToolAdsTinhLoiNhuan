import { evaluate, metrics, normalizeSettings } from './advisor.js';
import { AdAccount, Adset, AdsetStat, AdvisorSetting, Campaign, DailyStat, Product } from './models.js';
import { buildReport, detectProduct } from './report.js';

/** Lấy số trong database rồi tính báo cáo. Mỗi người chỉ thấy số của chính mình (`ownerId`). */
export async function loadReport({ from, to, group, ownerId, accountId }) {
  if (!ownerId) throw new Error('Thiếu người dùng');
  const accounts = (await AdAccount.find({ owner: ownerId }).lean())
    .filter((a) => !accountId || String(a._id) === accountId);
  const byId = new Map(accounts.map((a) => [String(a._id), a]));
  const ids = accounts.map((a) => a._id);

  const [stats, campaigns, products] = await Promise.all([
    DailyStat.find({ account: { $in: ids }, date: { $gte: from, $lte: to } }).lean(),
    Campaign.find({ account: { $in: ids } }).lean(),
    Product.find({ owner: ownerId }).lean(),
  ]);
  const campaignById = new Map(campaigns.map((c) => [c.campaignId, c]));
  const breakeven = new Map(products.map((p) => [p.code, p.breakeven]));
  const codes = [...breakeven.keys()];

  const facts = stats.map((s) => {
    const account = byId.get(String(s.account));
    const campaign = campaignById.get(s.campaignId);
    const code = campaign?.productCode || detectProduct(campaign?.name ?? '', codes);
    return {
      date: s.date,
      campaignId: s.campaignId,
      campaignName: campaign?.name || s.campaignId,
      account: account.name,
      productCode: code,
      breakeven: breakeven.get(code) ?? null,
      spend: s.spend * account.spendFactor,
      leads: s.actions.find((a) => a.type === account.leadAction)?.value ?? 0,
    };
  });
  return buildReport(facts, group);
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
    .filter((a) => !accountId || String(a._id) === accountId);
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
    g.spend += s.spend * account.spendFactor;
    g.leads += s.actions.find((a) => a.type === account.leadAction)?.value ?? 0;
    g.impressions += s.impressions || 0;
    g.clicks += s.clicks || 0;
    g.freqWeighted += (s.frequency || 0) * (s.impressions || 0);
  }

  const summary = { kill: 0, scale: 0, keep: 0, watch: 0, unknown: 0, warn: 0 };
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
  return { level, settings, summary, totals: { ...totals, ...metrics(totals) }, rows };
}
