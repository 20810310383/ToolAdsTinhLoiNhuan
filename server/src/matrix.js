/**
 * Bảng ngày × mã sản phẩm (giống bảng nhập tay): mỗi mã có Chi tiêu, Số lead, Giá số, Hòa vốn.
 * rows: các dòng của báo cáo 'daily' ({date, product, breakeven, spend, leads}).
 */
export function buildMatrix(rows) {
  const OTHER = 'Khác';
  const codes = new Map(); // mã → giá hòa vốn
  const days = new Map(); // ngày → { mã → {spend, leads} }
  for (const r of rows) {
    const code = r.product || OTHER;
    if (!codes.has(code)) codes.set(code, r.breakeven ?? null);
    else if (codes.get(code) === null && r.breakeven != null) codes.set(code, r.breakeven);
    const day = days.get(r.date) ?? new Map();
    const cell = day.get(code) ?? { spend: 0, leads: 0 };
    cell.spend += r.spend;
    cell.leads += r.leads;
    day.set(code, cell);
    days.set(r.date, day);
  }

  const products = [...codes.keys()].sort((a, b) => (a === OTHER) - (b === OTHER) || a.localeCompare(b));
  const dates = [...days.keys()].sort();
  // Giá số = (chi tiêu / lead) + 10%.
  const cost = (c) => (c.leads > 0 ? (c.spend / c.leads) * 11 / 10 : null);

  const totals = Object.fromEntries(products.map((p) => [p, { spend: 0, leads: 0 }]));
  const outDays = dates.map((date) => {
    const cells = products.map((p) => {
      const c = days.get(date).get(p) ?? { spend: 0, leads: 0 };
      totals[p].spend += c.spend;
      totals[p].leads += c.leads;
      const active = c.spend > 0 || c.leads > 0;
      return { spend: active ? c.spend : null, leads: active ? c.leads : null, costPerLead: cost(c), breakeven: active ? codes.get(p) : null };
    });
    return { date, cells };
  });

  return {
    products: products.map((code) => ({ code, breakeven: codes.get(code) })),
    days: outDays,
    total: products.map((p) => ({ spend: totals[p].spend, leads: totals[p].leads, costPerLead: cost(totals[p]), breakeven: codes.get(p) })),
  };
}
