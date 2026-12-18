// Bảng "Giá số (đang thử nghiệm)": tính chỉ số và cảnh báo cho từng nhóm quảng cáo (hàm thuần, có test).
export const LIMITS = {
  cpm: 70000,        // CPM hôm nay từ mức này trở lên thì tô hồng
  cpc: 4500,         // CPC hôm nay từ mức này trở lên thì tô hồng
  minClicks: 10,     // cần tối thiểu bấy nhiêu click mới đánh giá LPV/click
  lpvRatio: 0.7,     // LPV/click dưới mức này nghi lỗi trang đích
  minLeads: 3,       // dưới mức này chưa đủ căn cứ đánh giá giá số hôm nay
  risePct: 20,       // giá số 3N tăng hơn bấy nhiêu % so với 7N thì cảnh báo
};

const div = (a, b) => (b > 0 ? a / b : null);
const pct = (v) => `${Math.round(v * 100)}%`;

/**
 * w = { today, d3, d7 } mỗi mục { spend, leads }; today có thêm impressions, clicks, lpv.
 * Trả về chỉ số, các ô cần tô màu và danh sách cảnh báo.
 */
export function buildPriceRow({ today, d3, d7, breakeven = null }, limits = LIMITS) {
  const L = { ...LIMITS, ...limits };
  const known = breakeven !== null && breakeven !== undefined;
  const price = {
    today: div(today.spend, today.leads),
    d3: div(d3.spend, d3.leads),
    d7: div(d7.spend, d7.leads),
  };
  const cpm = today.impressions > 0 ? (today.spend * 1000) / today.impressions : null;
  const cpc = div(today.spend, today.clicks);
  const lpvRatio = today.clicks >= L.minClicks ? (today.lpv || 0) / today.clicks : null;

  const over = (p) => known && p !== null && p > breakeven;
  const flags = {
    cpm: cpm !== null && cpm >= L.cpm,
    cpc: cpc !== null && cpc >= L.cpc,
    today: over(price.today),
    d3: over(price.d3),
    d7: over(price.d7),
  };
  const lpvBad = lpvRatio !== null && lpvRatio < L.lpvRatio;

  const warnings = []; // { level: 'red' | 'orange' | 'info', text }
  const add = (level, text, icon) => warnings.push({ level, text, icon });
  if (today.spend > 0 && today.clicks === 0) add('orange', 'Có chi tiêu, chưa có click', 'click');
  if (lpvBad) add('red', lpvRatio === 0 ? 'Nghi lỗi Ladipage: LPV/click 0% – kiểm tra trang/tracking ngay' : `Nghi lỗi Ladipage: LPV/click ${pct(lpvRatio)}`, 'page');
  if (flags.d3 && flags.d7) add('red', 'Giá số 3N và 7N đều vượt hòa vốn', 'price');
  else if (flags.d3) add('orange', 'Giá số 3N vượt hòa vốn', 'price');
  const rise = price.d3 !== null && price.d7 > 0 ? (price.d3 - price.d7) / price.d7 : null;
  if (rise !== null && rise * 100 > L.risePct) add('orange', `Giá số 3N tăng ${Math.round(rise * 100)}% so với 7N`, 'rise');
  if (today.spend > 0 && today.leads < L.minLeads) add('info', `Chưa đủ ${L.minLeads} lead hôm nay để đánh giá giá số`, 'lead');

  const priceIssue = flags.d3 || flags.d7 || (rise !== null && rise * 100 > L.risePct);
  let hint = null;
  if (priceIssue || lpvBad) {
    if (lpvBad) hint = 'Gợi ý: Kiểm tra Ladipage/tracking trước khi chỉnh quảng cáo';
    else if (flags.cpm) hint = 'Gợi ý: CPM cao – đổi đối tượng/vị trí hoặc làm mới nội dung quảng cáo';
    else if (flags.cpc) hint = 'Gợi ý: CPC cao – kiểm tra nội dung quảng cáo, thu hút click kém';
    else hint = 'Gợi ý: Chưa đủ căn cứ nguyên nhân – đối chiếu media, LP và lead';
  }
  const level = warnings.some((w) => w.level === 'red') ? 'red'
    : warnings.some((w) => w.level === 'orange') ? 'orange'
    : warnings.length ? 'info' : 'ok';
  return { price, cpm, cpc, lpvRatio, flags, warnings, hint, level };
}
