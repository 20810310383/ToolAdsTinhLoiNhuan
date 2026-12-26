import { markupOf } from './markup.js';

const OTHER = 'Khác';

/**
 * Bảng ngày × mã sản phẩm (giống bảng nhập tay): mỗi mã có Chi tiêu, Số lead, Giá số, Hòa vốn.
 * rows: các dòng của báo cáo 'daily' ({date, platform, product, breakeven, spend, leads}).
 * days/total là số gộp mọi nền tảng (Google Sheet dùng); byPlatform/totalByPlatform tách riêng từng nền tảng.
 */
export function buildMatrix(rows) {
  const codes = new Map(); // mã → giá hòa vốn
  for (const r of rows) {
    const code = r.product || OTHER;
    if (!codes.has(code)) codes.set(code, r.breakeven ?? null);
    else if (codes.get(code) === null && r.breakeven != null) codes.set(code, r.breakeven);
  }
  const list = [...codes.keys()].sort((a, b) => (a === OTHER) - (b === OTHER) || a.localeCompare(b));
  const products = list.map((code) => ({ code, breakeven: codes.get(code) }));

  // Giá số = chi tiêu đã cộng phụ phí / lead (Facebook +11,1%, Google +12,5%).
  const cost = (c) => (c.leads > 0 ? c.marked / c.leads : null);

  const has = (id) => rows.some((r) => (r.platform || 'facebook') === id);
  // Tách theo nền tảng chỉ khi có số Google; chỉ có Facebook thì days/total đã đủ.
  const platforms = has('google') ? ['facebook', 'google'].filter(has) : [];

  return {
    products,
    ...sumMatrix(rows, products, cost),
    platforms: platforms.map((id) => ({ id, ...sumMatrix(rows.filter((r) => (r.platform || 'facebook') === id), products, cost) })),
  };
}

/** Cộng dồn theo ngày × mã, giữ đúng thứ tự cột của products. */
function sumMatrix(rows, products, cost) {
  const days = new Map(); // ngày → { mã → {spend, marked, leads} }
  for (const r of rows) {
    const code = r.product || OTHER;
    const day = days.get(r.date) ?? new Map();
    const cell = day.get(code) ?? { spend: 0, marked: 0, leads: 0 };
    cell.spend += r.spend;
    cell.marked += r.spend * markupOf(r.platform);
    cell.leads += r.leads;
    day.set(code, cell);
    days.set(r.date, day);
  }
  const totals = products.map(() => ({ spend: 0, marked: 0, leads: 0 }));
  const outDays = [...days.keys()].sort().map((date) => ({
    date,
    cells: products.map(({ code, breakeven }, i) => {
      const c = days.get(date).get(code) ?? { spend: 0, marked: 0, leads: 0 };
      totals[i].spend += c.spend;
      totals[i].marked += c.marked;
      totals[i].leads += c.leads;
      const active = c.spend > 0 || c.leads > 0;
      return { spend: active ? c.spend : null, leads: active ? c.leads : null, costPerLead: cost(c), breakeven: active ? breakeven : null };
    }),
  }));
  return { days: outDays, total: totals.map((t, i) => ({ spend: t.spend, leads: t.leads, costPerLead: cost(t), breakeven: products[i].breakeven })) };
}

/**
 * Lead không thuộc nhóm nào, tính thêm vào đúng ngày và mã sản phẩm (chi tiêu 0, mỗi người 1 lead)
 * để giá số = chi tiêu / tổng lead. Lead không nhận ra mã thì bỏ qua (skipped), không dồn vào 'Khác'.
 */
export function addOrphanLeads(report, products) {
  const known = new Set(report.options?.products || []);
  const breakeven = new Map(products.map((p) => [p.code, p.breakeven]));
  const list = report.unattributedList || [];
  const extra = list.filter((l) => known.has(l.sku))
    .map((l) => ({ date: l.date, platform: l.platform || 'facebook', product: l.sku, breakeven: breakeven.get(l.sku) ?? null, spend: 0, leads: 1 }));
  return { rows: [...report.rows, ...extra], added: extra.length, skipped: list.length - extra.length };
}
