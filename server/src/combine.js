// Gộp báo cáo của nhiều người. Mỗi người được tính riêng (cài đặt hòa vốn, nguồn lead, đơn hàng của họ)
// rồi mới ghép lại, nên tổng luôn bằng tổng các bảng xem từng người.
const sum = (list) => list.reduce((a, v) => a + (v || 0), 0);
const sumOrNull = (list) => (list.every((v) => v === null || v === undefined) ? null : sum(list));
const unique = (list, key) => [...new Map(list.map((x) => [key(x), x])).values()];

export function combineTotals(totals) {
  const list = totals.filter(Boolean);
  if (!list.length) return null;
  const spend = sum(list.map((t) => t.spend));
  const leads = sum(list.map((t) => t.leads));
  const profit = sumOrNull(list.map((t) => t.profit));
  // Số lead tính được lợi nhuận của từng người = lợi nhuận / lợi nhuận trên 1 lead.
  const knownLeads = sum(list.map((t) => (t.profit && t.profitPerLead ? t.profit / t.profitPerLead : 0)));
  const out = {
    spend, leads, profit,
    costPerLead: leads ? spend / leads : null,
    profitPerLead: profit !== null && knownLeads ? profit / knownLeads : null,
    missingSpend: sum(list.map((t) => t.missingSpend)),
  };
  if (list.some((t) => t.orphans !== undefined)) out.orphans = sum(list.map((t) => t.orphans));
  return out;
}

/** parts: [{ owner: { id, name }, report }] với report là kết quả loadReport của người đó. */
export function combineReports(parts) {
  // Gắn người sở hữu vào từng dòng để phân biệt các tài khoản/nhóm trùng tên.
  const collect = (field) => parts.flatMap(({ owner, report }) => (report[field] || []).map((r) => ({ ...r, owner: owner.id, ownerName: owner.name })));
  const byDate = (a, b) => String(b.date ?? '').localeCompare(String(a.date ?? '')) || b.spend - a.spend;
  const options = (field, key) => unique(parts.flatMap((p) => p.report.options?.[field] || []), key);
  const out = {
    ...parts[0]?.report,
    rows: collect('rows').sort(byDate),
    total: combineTotals(parts.map((p) => p.report.total)),
    options: { products: options('products', (x) => x), adsets: options('adsets', (x) => x.id), campaigns: options('campaigns', (x) => x.id) },
    organic: collect('organic').sort(byDate),
    organicMerged: collect('organicMerged'),
    unattributed: sumOrNull(parts.map((p) => p.report.unattributed)),
    unattributedList: collect('unattributedList'),
  };
  if (parts.some((p) => p.report.merged)) out.merged = collect('merged').sort((a, b) => b.spend - a.spend);
  return out;
}

/** Tài khoản quảng cáo được nhiều người cùng kết nối (chi tiêu sẽ bị cộng nhiều lần khi gộp). */
export function sharedAccounts(accounts) {
  const byAct = new Map();
  for (const a of accounts) {
    const hit = byAct.get(a.actId) || { name: a.name, owners: new Set() };
    hit.owners.add(String(a.owner));
    byAct.set(a.actId, hit);
  }
  return [...byAct.values()].filter((x) => x.owners.size > 1).map((x) => x.name);
}
