// Tính biểu đồ biến động giá số theo giờ (hàm thuần, có test).
// snaps: [{ campaignId, hour, spend, leads }] là số lũy kế trong ngày tại từng lần chụp.
export function buildTrend(snaps, breakeven = null) {
  const hours = Array.from({ length: 24 }, (_, hour) => ({ hour, price: null, spend: 0, leads: 0 }));
  const byCampaign = new Map();
  for (const s of snaps) {
    if (!byCampaign.has(s.campaignId)) byCampaign.set(s.campaignId, []);
    byCampaign.get(s.campaignId).push(s);
  }
  for (const list of byCampaign.values()) list.sort((a, b) => a.hour - b.hour);
  const seen = new Set(snaps.map((s) => s.hour));
  for (const h of hours) {
    if (!seen.has(h.hour)) continue;
    for (const list of byCampaign.values()) {
      let last = null;
      for (const s of list) if (s.hour <= h.hour) last = s;
      if (last) { h.spend += last.spend; h.leads += last.leads; }
    }
    h.price = h.leads > 0 ? h.spend / h.leads : null;
  }
  const filled = hours.filter((h) => h.price !== null);
  const latest = filled.at(-1) ?? null;
  const first = filled[0] ?? null;
  const prices = filled.map((h) => h.price);
  const stats = {
    latest: latest?.price ?? null,
    min: prices.length ? Math.min(...prices) : null,
    max: prices.length ? Math.max(...prices) : null,
    lastHour: latest?.hour ?? null,
    changePct: first && latest && first.price > 0 && filled.length > 1 ? (latest.price - first.price) / first.price : null,
    status: latest === null ? 'empty' : breakeven == null ? 'unknown' : latest.price <= breakeven ? 'ok' : 'over',
  };
  return { breakeven, hours, stats };
}
