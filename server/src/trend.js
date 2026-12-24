const vnNow = (now) => new Date(now + 7 * 3600000).toISOString();

/** Giờ cuối cần có số của một ngày (giờ VN): hôm nay là giờ hiện tại, ngày đã qua là 23h, ngày chưa tới là -1. */
export function lastHourOf(date, now = Date.now()) {
  const iso = vnNow(now);
  const day = iso.slice(0, 10);
  if (date === day) return Number(iso.slice(11, 13));
  return date < day ? 23 : -1;
}

/**
 * Google Ads chỉ gửi chi phí theo đợt (Script mỗi giờ): giờ chưa có lần lấy số nào thì giữ chi phí gần nhất,
 * còn lead vẫn đếm đúng theo giờ qua leadsAt (đơn hàng). Dòng được bù có cờ carried.
 */
export function fillHours(snaps, upto, leadsAt = null) {
  const byCampaign = new Map();
  for (const s of snaps) {
    if (!byCampaign.has(s.campaignId)) byCampaign.set(s.campaignId, []);
    byCampaign.get(s.campaignId).push(s);
  }
  const out = [...snaps];
  for (const [campaignId, list] of byCampaign) {
    list.sort((a, b) => a.hour - b.hour);
    let i = 0;
    for (let hour = list[0].hour; hour <= upto; hour++) {
      while (i + 1 < list.length && list[i + 1].hour <= hour) i++;
      if (list[i].hour === hour) continue;
      out.push({ campaignId, hour, spend: list[i].spend, leads: leadsAt ? leadsAt(campaignId, hour) : list[i].leads, carried: true });
    }
  }
  return out;
}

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
  const real = new Set(snaps.filter((s) => !s.carried).map((s) => s.hour));
  for (const h of hours) {
    if (!seen.has(h.hour)) continue;
    for (const list of byCampaign.values()) {
      let last = null;
      for (const s of list) if (s.hour <= h.hour) last = s;
      if (last) { h.spend += last.spend; h.leads += last.leads; }
    }
    h.price = h.leads > 0 ? h.spend / h.leads : null;
    if (!real.has(h.hour)) h.estimated = true;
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
