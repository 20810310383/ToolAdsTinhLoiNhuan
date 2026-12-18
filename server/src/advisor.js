/** Đánh giá chiến dịch / nhóm quảng cáo: nên tắt, giữ hay nuôi. Chỉ là hàm thuần để dễ kiểm thử. */

// min / max dùng để chặn giá trị người dùng nhập; 0 ở các ngưỡng "tùy chọn" nghĩa là tắt quy tắc đó.
export const SETTING_FIELDS = {
  minSpend: { def: 100000, min: 0, max: 1e9 },
  killSpend: { def: 150000, min: 0, max: 1e9 },
  killLossPct: { def: 30, min: 1, max: 100 },
  scaleRoiPct: { def: 30, min: 1, max: 1000 },
  scaleMinLeads: { def: 3, min: 1, max: 1000 },
  maxCostPerLead: { def: 0, min: 0, max: 1e9 },
  minCtr: { def: 0.8, min: 0, max: 100 },
  maxFrequency: { def: 3, min: 0, max: 100 },
  maxCpm: { def: 0, min: 0, max: 1e9 },
  budgetKillPct: { def: 80, min: 0, max: 100 },
};

export const DEFAULT_SETTINGS = Object.fromEntries(Object.entries(SETTING_FIELDS).map(([k, v]) => [k, v.def]));

/** Giữ các ngưỡng hợp lệ, ô sai hoặc trống thì về mặc định. */
export function normalizeSettings(input = {}) {
  const out = {};
  for (const [key, { def, min, max }] of Object.entries(SETTING_FIELDS)) {
    const raw = input?.[key];
    const n = raw === '' || raw === null || raw === undefined ? NaN : Number(raw);
    out[key] = Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def;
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

/**
 * Trả về { verdict, reasons, flags }.
 * verdict: kill (tắt) | scale (nuôi/tăng ngân sách) | keep (giữ) | watch (chưa đủ dữ liệu) | unknown (thiếu giá hòa vốn).
 * flags: các cảnh báo kèm theo, độc lập với verdict: lowCtr, highFrequency, highCpm, highCpl.
 */
/** Chi tiêu trung bình mỗi ngày đã chạm ngưỡng % của ngân sách ngày (chỉ xét ngân sách theo ngày). */
function nearBudget(row, s) {
  if (!(s.budgetKillPct > 0) || row.budgetType !== 'daily' || !(row.budget > 0)) return false;
  return row.spend / (row.days || 1) >= (row.budget * s.budgetKillPct) / 100;
}

export function evaluate(row, settings = DEFAULT_SETTINGS) {
  const s = { ...DEFAULT_SETTINGS, ...settings };
  const m = metrics(row);
  const { spend, leads } = row;
  const reasons = [];
  const flags = [];

  if (m.ctr !== null && row.impressions >= 1000 && m.ctr < s.minCtr) flags.push('lowCtr');
  if (s.maxFrequency > 0 && m.frequency !== null && m.frequency > s.maxFrequency) flags.push('highFrequency');
  if (s.maxCpm > 0 && m.cpm !== null && m.cpm > s.maxCpm) flags.push('highCpm');
  if (s.maxCostPerLead > 0 && m.costPerLead !== null && m.costPerLead > s.maxCostPerLead) flags.push('highCpl');

  let verdict;
  if (spend < s.minSpend) {
    verdict = 'watch';
    reasons.push('Chi tiêu còn ít, chưa đủ để kết luận');
  } else if (leads === 0 && spend >= s.killSpend) {
    verdict = 'kill';
    reasons.push('Đã tiêu đủ ngân sách mà chưa có khách nào');
  } else if (nearBudget(row, s) && (leads === 0 || (row.profit !== null && row.profit !== undefined && row.profit < 0))) {
    verdict = 'kill';
    reasons.push(`Đã tiêu gần hết ngân sách ngày (${Math.round(((row.spend / (row.days || 1)) / row.budget) * 100)}%) mà chưa có lãi`);
  } else if (row.profit === null || row.profit === undefined) {
    if (s.maxCostPerLead > 0 && m.costPerLead !== null) {
      verdict = m.costPerLead > s.maxCostPerLead ? 'kill' : 'keep';
      reasons.push(m.costPerLead > s.maxCostPerLead ? 'Giá mỗi khách vượt mức cho phép' : 'Giá mỗi khách trong mức cho phép');
    } else {
      verdict = 'unknown';
      reasons.push('Chưa có giá hòa vốn của sản phẩm nên chưa tính được lãi lỗ');
    }
  } else if (m.roi <= -s.killLossPct) {
    verdict = 'kill';
    reasons.push(`Lỗ ${Math.round(-m.roi)}% so với chi tiêu`);
  } else if (m.roi >= s.scaleRoiPct && leads >= s.scaleMinLeads) {
    if (flags.includes('highFrequency')) {
      verdict = 'keep';
      reasons.push('Đang lãi nhưng khách thấy quảng cáo quá nhiều lần, nên thêm mẫu mới thay vì tăng ngân sách');
    } else {
      verdict = 'scale';
      reasons.push(`Lãi ${Math.round(m.roi)}% so với chi tiêu, đã có ${leads} khách`);
    }
  } else if (row.profit >= 0) {
    verdict = 'keep';
    reasons.push(m.roi >= s.scaleRoiPct ? 'Lãi tốt nhưng còn ít khách, theo dõi thêm' : 'Đang lãi nhẹ hoặc hòa vốn');
  } else {
    verdict = 'keep';
    reasons.push(`Đang lỗ ${Math.round(-m.roi)}%, chưa tới mức phải tắt`);
  }

  if (flags.includes('lowCtr')) reasons.push('Tỷ lệ bấm thấp: nên đổi hình hoặc nội dung quảng cáo');
  if (flags.includes('highFrequency') && verdict !== 'keep') reasons.push('Tần suất cao: khách thấy quảng cáo quá nhiều lần');
  if (flags.includes('highCpm')) reasons.push('Chi phí hiển thị (CPM) cao: tệp đối tượng đang đắt');
  if (flags.includes('highCpl')) reasons.push('Giá mỗi khách vượt mức bạn đặt');
  return { verdict, reasons, flags, ...m };
}
