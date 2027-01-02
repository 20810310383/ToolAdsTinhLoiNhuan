/** Đánh giá chiến dịch / nhóm quảng cáo: nên tắt, giữ hay nuôi. Chỉ là hàm thuần để dễ kiểm thử. */

// min / max dùng để chặn giá trị người dùng nhập; 0 ở các ngưỡng "tùy chọn" nghĩa là tắt quy tắc đó.
// int: chỉ nhận số nguyên. Các ô còn lại nhận cả số thập phân (1.5 hoặc 1,5).
export const SETTING_FIELDS = {
  // Tự tính mốc chi tiêu theo giá hòa vốn (H) của từng sản phẩm; mã chưa có H thì dùng số tiền cố định.
  autoByProduct: { def: 1, min: 0, max: 1, int: true },
  minSpendX: { def: 0.7, min: 0, max: 20 },
  warnSpendX: { def: 1, min: 0, max: 20 },
  killSpendX: { def: 1.3, min: 0, max: 20 },
  minSpend: { def: 100000, min: 0, max: 1e9 },
  killSpend: { def: 150000, min: 0, max: 1e9 },
  killLossPct: { def: 30, min: 1, max: 100 },
  scaleRoiPct: { def: 30, min: 1, max: 1000 },
  scaleMinLeads: { def: 3, min: 1, max: 1000, int: true },
  maxCostPerLead: { def: 0, min: 0, max: 1e9 },
  // So thêm N ngày gần nhất với cả khoảng đang xem; 0 = tắt.
  recentDays: { def: 3, min: 0, max: 30, int: true },
  minCtr: { def: 0.8, min: 0, max: 100 },
  maxFrequency: { def: 3, min: 0, max: 100 },
  maxCpm: { def: 0, min: 0, max: 1e9 },
  budgetKillPct: { def: 80, min: 0, max: 100 },
};

export const DEFAULT_SETTINGS = Object.fromEntries(Object.entries(SETTING_FIELDS).map(([k, v]) => [k, v.def]));

/** Giữ các ngưỡng hợp lệ, ô sai hoặc trống thì về mặc định. */
export function normalizeSettings(input = {}) {
  const out = {};
  for (const [key, { def, min, max, int }] of Object.entries(SETTING_FIELDS)) {
    const raw = input?.[key];
    const n = raw === '' || raw === null || raw === undefined ? NaN : Number(typeof raw === 'string' ? raw.replace(',', '.') : raw);
    const v = Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def;
    out[key] = int ? Math.round(v) : v;
  }
  return out;
}

const ratio = (a, b) => (b > 0 ? a / b : null);

/** Các chỉ số suy ra từ số cộng dồn. */
export function metrics({ spend = 0, leads = 0, impressions = 0, clicks = 0, frequency = 0, profit = null }) {
  return {
    ctr: impressions > 0 ? (clicks / impressions) * 100 : null,
    cpm: ratio(spend * 1000, impressions),
    cpc: ratio(spend, clicks),
    costPerLead: ratio(spend, leads),
    frequency: frequency || null,
    roi: profit === null || spend <= 0 ? null : (profit / spend) * 100,
  };
}

/** Chi tiêu trung bình mỗi ngày đã chạm ngưỡng % của ngân sách ngày (chỉ xét ngân sách theo ngày). */
function nearBudget(row, s) {
  if (!(s.budgetKillPct > 0) || row.budgetType !== 'daily' || !(row.budget > 0)) return false;
  return row.spend / (row.days || 1) >= (row.budget * s.budgetKillPct) / 100;
}

const vnd = (n) => `${Math.round(n).toLocaleString('vi-VN')}đ`;
const pct = (n) => `${Math.round(Math.abs(n))}%`;

/** Các mốc chi tiêu áp cho một dòng: theo giá hòa vốn của sản phẩm, hoặc số cố định. */
export function thresholds(breakeven, settings = DEFAULT_SETTINGS) {
  const s = { ...DEFAULT_SETTINGS, ...settings };
  if (s.autoByProduct && breakeven > 0) {
    return { auto: true, min: s.minSpendX * breakeven, warn: s.warnSpendX * breakeven, kill: s.killSpendX * breakeven };
  }
  return { auto: false, min: s.minSpend, warn: s.minSpend, kill: s.killSpend };
}

/** Lãi lỗ của vài ngày gần nhất; null nếu chưa đủ dữ liệu để tin. */
function recentTrend(row, t, s) {
  const r = row.recent;
  if (!(s.recentDays > 0) || !r || !(row.breakeven > 0) || !(r.spend > 0) || r.spend < t.min) return null;
  return { days: s.recentDays, roi: ((row.breakeven * r.leads - r.spend) / r.spend) * 100, leads: r.leads };
}

/**
 * Trả về { verdict, reasons, flags }. Đi lần lượt: đủ dữ liệu chưa → có khách không → lãi lỗ cả khoảng → xu hướng gần đây.
 * verdict: kill (tắt) | fix (cần xử lý) | scale (nuôi/tăng ngân sách) | keep (giữ) | watch (chưa đủ dữ liệu) | unknown (thiếu giá hòa vốn).
 * flags: cảnh báo chất lượng kèm theo, độc lập với verdict: lowCtr, highFrequency, highCpm, highCpl.
 * reasons[0] là lý do chính kèm số liệu và việc nên làm.
 */
export function evaluate(row, settings = DEFAULT_SETTINGS) {
  const s = { ...DEFAULT_SETTINGS, ...settings };
  const m = metrics(row);
  const { spend, leads } = row;
  const t = thresholds(row.breakeven, s);
  const known = row.profit !== null && row.profit !== undefined;
  const recent = known ? recentTrend(row, t, s) : null;
  const reasons = [];
  const flags = [];

  if (m.ctr !== null && row.impressions >= 1000 && m.ctr < s.minCtr) flags.push('lowCtr');
  if (s.maxFrequency > 0 && m.frequency !== null && m.frequency > s.maxFrequency) flags.push('highFrequency');
  if (s.maxCpm > 0 && m.cpm !== null && m.cpm > s.maxCpm) flags.push('highCpm');
  if (s.maxCostPerLead > 0 && m.costPerLead !== null && m.costPerLead > s.maxCostPerLead) flags.push('highCpl');

  let verdict;
  const say = (v, text) => { verdict = v; reasons.push(text); };

  if (spend < t.min) {
    say('watch', `Mới tiêu ${vnd(spend)}, cần từ ${vnd(t.min)} mới đủ để kết luận`);
  } else if (leads === 0 && spend >= t.kill) {
    say('kill', `Tiêu ${vnd(spend)} chưa có khách (mốc tắt ${vnd(t.kill)}). Nên tắt`);
  } else if (nearBudget(row, s) && (leads === 0 || (known && row.profit < 0))) {
    say('kill', `Đã tiêu ${pct(((spend / (row.days || 1)) / row.budget) * 100)} ngân sách ngày mà chưa có lãi. Nên tắt`);
  } else if (leads === 0 && spend < t.warn) {
    say('watch', `Tiêu ${vnd(spend)} chưa có khách, chờ tới ${vnd(t.warn)} mới cảnh báo`);
  } else if (leads === 0) {
    say('fix', `Tiêu ${vnd(spend)} chưa có khách. Đổi mẫu hoặc tệp; chạm ${vnd(t.kill)} thì tắt`);
  } else if (!known) {
    if (s.maxCostPerLead > 0 && m.costPerLead !== null) {
      if (m.costPerLead > s.maxCostPerLead) say('kill', `Giá số ${vnd(m.costPerLead)} vượt mức ${vnd(s.maxCostPerLead)}`);
      else say('keep', `Giá số ${vnd(m.costPerLead)} trong mức cho phép`);
    } else {
      say('unknown', 'Chưa có giá hòa vốn của sản phẩm nên chưa tính được lãi lỗ. Nhập ở trang Sản phẩm');
    }
  } else if (m.roi <= -s.killLossPct) {
    if (recent && recent.roi >= 0) say('fix', `Cả kỳ lỗ ${pct(m.roi)} nhưng ${recent.days} ngày gần nhất đã lãi ${pct(recent.roi)}. Theo dõi thêm, chưa tắt`);
    else say('kill', `Lỗ ${pct(m.roi)}, quá mức cho phép ${s.killLossPct}%. Nên tắt`);
  } else if (recent && recent.roi <= -s.killLossPct) {
    say('fix', `Cả kỳ ${row.profit >= 0 ? 'vẫn lãi' : 'lỗ nhẹ'} nhưng ${recent.days} ngày gần nhất lỗ ${pct(recent.roi)}. Giảm ngân sách, đổi mẫu`);
  } else if (row.profit < 0) {
    say('fix', `Đang lỗ ${pct(m.roi)}: giá số ${vnd(m.costPerLead)}${row.breakeven > 0 ? `, hòa vốn ${vnd(row.breakeven)}` : ''}. Tối ưu lại, lỗ tới ${s.killLossPct}% thì tắt`);
  } else if (m.roi >= s.scaleRoiPct && leads >= s.scaleMinLeads) {
    if (recent && recent.roi < 0) say('fix', `Cả kỳ lãi ${pct(m.roi)} nhưng ${recent.days} ngày gần nhất đang lỗ ${pct(recent.roi)}. Chưa tăng ngân sách`);
    else if (flags.includes('highFrequency')) say('keep', 'Đang lãi nhưng khách thấy quảng cáo quá nhiều lần: thêm mẫu mới thay vì tăng ngân sách');
    else say('scale', `Lãi ${pct(m.roi)} với ${leads} khách. Có thể tăng ngân sách 20–30%`);
  } else {
    say('keep', m.roi >= s.scaleRoiPct ? `Lãi ${pct(m.roi)} nhưng mới ${leads} khách, theo dõi thêm` : `Lãi nhẹ ${pct(m.roi)}, giữ nguyên`);
  }

  if (flags.includes('lowCtr')) reasons.push('Tỷ lệ bấm thấp: nên đổi hình hoặc nội dung quảng cáo');
  if (flags.includes('highFrequency') && verdict !== 'keep') reasons.push('Tần suất cao: khách thấy quảng cáo quá nhiều lần');
  if (flags.includes('highCpm')) reasons.push('Chi phí hiển thị (CPM) cao: tệp đối tượng đang đắt');
  if (flags.includes('highCpl')) reasons.push('Giá mỗi khách vượt mức bạn đặt');
  return { verdict, reasons, flags, ...m };
}
