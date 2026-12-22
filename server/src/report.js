/** Tính toán báo cáo — thuần hàm, không đụng database. */

/** Tìm mã sản phẩm trong tên chiến dịch; ưu tiên mã dài nhất, không khớp nếu số bị nối dài (K22 ≠ K226). */
export function detectProduct(campaignName, codes) {
  const name = String(campaignName).toUpperCase();
  return [...codes]
    .sort((a, b) => b.length - a.length)
    .find((code) => {
      const escaped = code.toUpperCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      return new RegExp(/\d$/.test(code) ? `${escaped}(?!\\d)` : escaped).test(name);
    }) || '';
}

const GROUPS = {
  daily: (f) => `${f.date}|${f.campaignId}`,
  campaign: (f) => f.campaignId,
  product: (f) => f.productCode || `?${f.campaignId}`,
  day: (f) => f.date,
  adset: (f) => `${f.date}|${f.adsetId}`,
  adsetAll: (f) => f.adsetId,
};

export const isGroup = (g) => Object.hasOwn(GROUPS, g);

function finish(row) {
  const { leads, spend, known, knownSpend, knownLeads, breakevenSum } = row;
  const complete = known === row.count;
  const profit = known ? breakevenSum - knownSpend : null;
  return {
    date: row.date,
    campaign: row.campaign,
    campaignId: row.campaignId,
    adsetId: row.adsetId,
    adset: row.adset,
    adsetBudget: row.adsetBudget,
    adsetBudgetType: row.adsetBudgetType,
    adsetStatus: row.adsetStatus,
    account: [...row.accounts].join(', '),
    product: row.product,
    spend,
    leads,
    impressions: row.impressions,
    clicks: row.clicks,
    frequency: row.impressions > 0 ? row.freqWeighted / row.impressions : 0,
    costPerLead: leads ? spend / leads : null,
    // Hòa vốn của dòng gộp nhiều sản phẩm là trung bình theo số lead.
    breakeven: row.products.size === 1 ? row.breakeven : knownLeads ? breakevenSum / knownLeads : null,
    profitPerLead: profit !== null && knownLeads ? profit / knownLeads : null,
    profit,
    complete,
    orphans: row.orphans,
  };
}

function newRow() {
  return {
    date: '', campaign: '', campaignId: '', adsetId: '', adset: '', adsetBudget: 0, adsetBudgetType: '', adsetStatus: '', product: '', breakeven: null,
    accounts: new Set(), products: new Set(), orphans: [],
    spend: 0, leads: 0, impressions: 0, clicks: 0, freqWeighted: 0, count: 0, known: 0, knownSpend: 0, knownLeads: 0, breakevenSum: 0,
  };
}

function add(row, f) {
  row.count += 1;
  row.spend += f.spend;
  row.leads += f.leads;
  if (f.orphans?.length) row.orphans.push(...f.orphans);
  row.impressions += f.impressions || 0;
  row.clicks += f.clicks || 0;
  row.freqWeighted += (f.frequency || 0) * (f.impressions || 0);
  row.accounts.add(f.account);
  row.products.add(f.productCode);
  if (f.breakeven !== null) {
    row.known += 1;
    row.knownSpend += f.spend;
    row.knownLeads += f.leads;
    row.breakevenSum += f.breakeven * f.leads;
  }
}

/**
 * facts: [{date, campaignId, campaignName, account, productCode, breakeven|null, spend, leads}]
 * Lợi nhuận = hòa vốn × số lead − chi tiêu. Dòng chưa có hòa vốn không tính vào tổng lợi nhuận.
 */
export function buildReport(facts, group = 'daily') {
  const groups = new Map();
  const total = newRow();
  for (const f of facts) {
    const key = GROUPS[group](f);
    let row = groups.get(key);
    if (!row) {
      row = newRow();
      if (group === 'daily' || group === 'day' || group === 'adset') row.date = f.date;
      if (group === 'daily' || group === 'campaign' || group === 'adset' || group === 'adsetAll') {
        row.campaign = f.campaignName;
        row.campaignId = f.campaignId;
      }
      if (group === 'adset' || group === 'adsetAll') {
        row.adsetId = f.adsetId;
        row.adset = f.adsetName;
        row.adsetBudget = f.adsetBudget;
        row.adsetBudgetType = f.adsetBudgetType;
        row.adsetStatus = f.adsetStatus;
      }
      if (group !== 'day') {
        row.product = f.productCode;
        row.breakeven = f.breakeven;
        if (group === 'product' && !f.productCode) row.campaign = f.campaignName;
      }
      groups.set(key, row);
    }
    add(row, f);
    add(total, f);
  }

  const rows = [...groups.values()].map(finish);
  rows.sort((a, b) => b.date.localeCompare(a.date) || b.spend - a.spend);

  const sum = finish({ ...total, products: new Set(['a', 'b']) });
  // Xem theo nhóm: lead của đơn không thuộc nhóm nào không nằm trong dòng nào, nhưng vẫn tính vào tổng.
  const extra = group === 'adset' || group === 'adsetAll' ? total.orphans.length : 0;
  const totalLeads = sum.leads + extra;
  return {
    rows,
    total: {
      spend: sum.spend,
      leads: totalLeads,
      adsLeads: sum.leads,
      orphans: total.orphans,
      costPerLead: totalLeads ? sum.spend / totalLeads : null,
      profit: sum.profit,
      profitPerLead: sum.profitPerLead,
      missingSpend: total.spend - total.knownSpend,
    },
  };
}
