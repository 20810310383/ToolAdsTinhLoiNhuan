/** Lead từ đơn hàng không nằm ở dòng nào của báo cáo — thuần hàm, không đụng database. */
import { detectProduct } from './report.js';
import { filterSku, joinCode } from './orders.js';

const isCode = (s) => /^[a-z]+\d+$/i.test(s);
const pathOf = (url) => String(url || '').split(/[?#]/)[0].replace(/^[a-z]+:\/\//i, '').replace(/^[^/]*/, '');

/**
 * Mã sản phẩm của 1 đơn: SKU của đơn > link khách bấm vào > tên sản phẩm > sản phẩm của chiến dịch.
 * SKU của đơn là 1 mã khác chưa khai báo (vd K300) thì giữ mã đó, không gán theo chiến dịch.
 */
export function orderProduct(o, codes, campaignProduct = '') {
  const sku = joinCode(String(o.sku || '').trim());
  const found = detectProduct(sku, codes);
  if (found) return found;
  if (isCode(sku)) return sku.toUpperCase();
  return detectProduct(joinCode(pathOf(o.landingUrl)), codes) || detectProduct(joinCode(o.product), codes) || campaignProduct || '';
}

/**
 * leads: từ loadOrderLeads. stats: mọi dòng số liệu của các tài khoản đang xem (trước khi lọc sản phẩm/chiến dịch/nhóm).
 * adsets / campaigns: Map id -> { account, name, product } của TẤT CẢ tài khoản người dùng; viewed: Set id tài khoản đang xem.
 * Trả về:
 * - list: lead không nằm trong dòng nào (phải cộng thêm vào tổng), mỗi khách mỗi ngày 1 lead.
 * - inCampaign: lead đã nằm trong dòng chiến dịch nhưng không có ID nhóm (chỉ để xem, không cộng thêm).
 * - products: mã sản phẩm của các lead trên trước khi lọc, cho ô chọn sản phẩm.
 */
/** utm_source của đơn thuộc nền tảng nào; không ghi gì hoặc nguồn khác thì tính là Facebook. */
const platformOfSource = (source) => (/google|adwords|^gg/i.test(source || '') ? 'google' : 'facebook');

export function splitLeads({ leads, stats, byAdset, adsets, campaigns, viewed, codes, wantProducts = [], wantCampaigns = [], wantAdsets = [], platform = '' }) {
  const field = byAdset ? 'adsetId' : 'campaignId';
  const rows = new Set(stats.map((s) => `${s.date}|${s[field]}`));
  const inRow = (l) => !!l[field] && rows.has(`${l.date}|${l[field]}`);
  const counted = new Set(leads.filter(inRow).map((l) => `${l.date}|${l.who}`));

  const why = (l) => {
    if (!l.adsetId && !l.campaignId) return 'Thiếu cả ID chiến dịch và ID nhóm';
    if (!l.adsetId) return `Có ID chiến dịch (${campaigns.get(l.campaignId)?.name || l.campaignId}) nhưng thiếu ID nhóm`;
    const known = adsets.get(l.adsetId);
    if (known) return `Nhóm "${known.name || l.adsetId}" không có số liệu quảng cáo trong ngày này`;
    return `ID nhóm ${l.adsetId} không có trong các tài khoản đã kết nối`;
  };

  const products = new Set();
  // Bản có ID nhóm đứng trước: khách trùng trong ngày thì giữ bản nhiều thông tin nhất.
  const rank = (l) => (l.adsetId ? 0 : l.campaignId ? 1 : 2);
  const pick = (source) => {
    const seen = new Set();
    const out = [];
    for (const l of [...source].sort((a, b) => rank(a) - rank(b))) {
      const account = adsets.get(l.adsetId)?.account || campaigns.get(l.campaignId)?.account;
      if (account && !viewed.has(account)) continue;
      // Đơn không rõ tài khoản: chỉ tính cho một nền tảng theo utm_source, tránh đếm ở cả hai tab.
      if (!account && platform && platformOfSource(l.source) !== platform) continue;
      const code = orderProduct(l, codes, campaigns.get(l.campaignId)?.product);
      if (code) products.add(code);
      if (wantProducts.length && !wantProducts.includes(code)) continue;
      if (wantCampaigns.length && !wantCampaigns.includes(l.campaignId)) continue;
      if (wantAdsets.length && !wantAdsets.includes(l.adsetId)) continue;
      const key = `${l.date}|${l.who}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ phone: l.phone, name: l.name, date: l.date, sku: code || filterSku(l).toUpperCase(), campaignId: l.campaignId || '', landingUrl: l.landingUrl || '', why: why(l), account: account || '', sourcePlatform: platformOfSource(l.source) });
    }
    return out;
  };
  const list = pick(leads.filter((l) => !inRow(l) && !counted.has(`${l.date}|${l.who}`)));
  const inCampaign = byAdset ? [] : pick(leads.filter((l) => inRow(l) && !l.adsetId));
  return { list, inCampaign, products: [...products] };
}

/**
 * Dòng "Khách tự nhiên" của bảng báo cáo: lead không nằm ở nhóm nào, chia theo sản phẩm (và theo ngày nếu daily).
 * Không có chi tiêu nên lợi nhuận = hòa vốn × số lead; chưa khai hòa vốn thì để trống, không tính.
 */
export function organicRows(list, breakeven, daily = true) {
  const groups = new Map();
  for (const o of list) {
    const date = daily ? o.date : '';
    const key = `${date}|${o.sku}`;
    if (!groups.has(key)) groups.set(key, { date, sku: o.sku, leads: 0 });
    groups.get(key).leads += 1;
  }
  return [...groups.values()].sort((a, b) => b.leads - a.leads || a.sku.localeCompare(b.sku)).map(({ date, sku, leads }) => {
    const be = breakeven.get(sku) ?? null;
    return {
      organic: true, date, campaign: 'Khách tự nhiên', campaignId: 'organic', adsetId: `organic:${sku}`, adset: sku || 'Chưa rõ mã', product: sku,
      account: '', spend: 0, leads, impressions: 0, clicks: 0, frequency: 0, costPerLead: 0,
      breakeven: be, profitPerLead: be, profit: be === null ? null : be * leads, complete: be !== null,
    };
  });
}
