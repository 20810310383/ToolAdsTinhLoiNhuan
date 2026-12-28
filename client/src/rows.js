// Công thức dùng chung giữa trang Báo cáo và trang Tổng hợp.

// Khóa lưu % lợi nhuận / % chi tiêu của từng dòng.
export const rowKey = (r) => `${r.date}|${r.adsetId}|${r.campaignId}|${r.product}|${r.campaign}|${r.account}`;

// Cộng thêm % chi tiêu của riêng dòng; lợi nhuận trừ phần chi tiêu tăng thêm.
export function addSpend(r, percent) {
  if (!percent) return r;
  const spend = r.spend * (1 + percent / 100), d = spend - r.spend;
  const kl = r.profit !== null && r.profitPerLead ? r.profit / r.profitPerLead : null;
  const profit = r.profit === null ? null : r.profit - d;
  return { ...r, spend, costPerLead: r.leads ? spend / r.leads : r.costPerLead, profit, profitPerLead: profit !== null && kl ? profit / kl : r.profitPerLead };
}

// Nhân % lợi nhuận (nhân cho cả lãi lẫn lỗ). Không đặt thì 100%.
export function scaleProfit(r, percent) {
  const v = Number(percent), k = v > 0 ? v / 100 : 1;
  return { ...r, profitPct: k * 100, profit: r.profit === null ? null : r.profit * k, profitPerLead: r.profitPerLead == null ? r.profitPerLead : r.profitPerLead * k };
}

// Cộng dồn các dòng. Giá số = chi tiêu / số lead. Lợi nhuận và hòa vốn chỉ tính trên
// những dòng đã có giá hòa vốn (như trang Báo cáo); mỗi số là trung bình theo lead.
export function sumRows(rows) {
  let spend = 0, leads = 0, organic = 0, profit = null, knownLeads = 0, breakevenSum = 0, missing = 0;
  const prices = new Set(), accounts = new Set(), owners = new Set(), campaigns = new Set();
  let impressions = 0, clicks = 0, freqSum = 0, freqImp = 0;
  for (const r of rows) {
    spend += r.spend;
    leads += r.leads;
    impressions += r.impressions || 0;
    clicks += r.clicks || 0;
    if (r.frequency && r.impressions) { freqSum += r.frequency * r.impressions; freqImp += r.impressions; }
    if (r.organic) organic += r.leads;
    else campaigns.add(r.campaign);
    String(r.account || '').split(', ').filter(Boolean).forEach((a) => accounts.add(a));
    if (r.ownerName) owners.add(r.ownerName);
    if (r.profit !== null) profit = (profit || 0) + r.profit;
    if (r.breakeven === null || r.breakeven === undefined) { missing += r.spend; continue; }
    prices.add(r.breakeven);
    knownLeads += r.leads;
    breakevenSum += r.breakeven * r.leads;
  }
  return {
    spend, leads, organic, profit, missing, impressions, clicks,
    frequency: freqImp ? freqSum / freqImp : null,
    ctr: impressions ? clicks / impressions * 100 : null,
    cpm: impressions ? Math.round(spend / impressions * 1000) : null,
    cpc: clicks ? Math.round(spend / clicks) : null,
    costPerLead: leads ? spend / leads : null,
    breakeven: knownLeads ? breakevenSum / knownLeads : prices.size === 1 ? [...prices][0] : null,
    profitPerLead: profit !== null && knownLeads ? profit / knownLeads : null,
    accounts: [...accounts], owners: [...owners], campaigns: [...campaigns].filter(Boolean),
  };
}

// Gộp theo mã sản phẩm, bỏ mã không có chi tiêu lẫn lead.
export function byProduct(rows) {
  const groups = new Map();
  for (const r of rows) {
    const code = r.product || '';
    if (!groups.has(code)) groups.set(code, []);
    groups.get(code).push(r);
  }
  return [...groups].map(([product, list]) => ({ product, ...sumRows(list) })).filter((x) => x.spend || x.leads);
}
