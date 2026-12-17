import { AdAccount, Campaign, DailyStat, Product } from './models.js';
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
