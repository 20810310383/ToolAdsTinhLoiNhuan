import crypto from 'node:crypto';
import { Order, User } from './models.js';

const VN_DATE = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit' });

export const newOrderKey = () => crypto.randomBytes(18).toString('base64url');

const str = (v, max = 500) => String(v ?? '').trim().slice(0, max);
const first = (b, ...names) => {
  for (const n of names) {
    const v = b?.[n];
    if (v !== undefined && v !== null && String(v).trim() !== '') return v;
  }
  return '';
};

/** "159.000 ₫", "159,000", 159000 → 159000 */
export function money(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? Math.round(v) : 0;
  const digits = String(v ?? '').replace(/[^\d-]/g, '');
  const n = Number(digits);
  return Number.isFinite(n) ? n : 0;
}

/** Nhận cả "10:52:09 19/12/2026", ISO, hoặc số mili giây; không đọc được thì lấy giờ hiện tại. */
export function parseTime(v, now = new Date()) {
  if (v === '' || v === undefined || v === null) return now;
  if (typeof v === 'number' || /^\d{10,13}$/.test(String(v))) {
    const n = Number(v);
    return new Date(n < 1e12 ? n * 1000 : n);
  }
  const m = String(v).trim().match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?\s+(\d{1,2})\/(\d{1,2})\/(\d{4})$/)
    || null;
  if (m) {
    const [, h, mi, s = '0', d, mo, y] = m;
    const t = new Date(`${y}-${mo.padStart(2, '0')}-${d.padStart(2, '0')}T${h.padStart(2, '0')}:${mi}:${s.padStart(2, '0')}+07:00`);
    if (!Number.isNaN(t.getTime())) return t;
  }
  const t = new Date(v);
  return Number.isNaN(t.getTime()) ? now : t;
}

export const vnDate = (d) => VN_DATE.format(d);

const isNumId = (v) => /^\d{5,}$/.test(String(v ?? '').trim());

/** Chuẩn hóa dữ liệu thô từ web khách thành một đơn. Trả về null nếu không có gì dùng được. */
export function normalizeOrder(body = {}, { ip = '', now = new Date() } = {}) {
  const t = { ...(body.tracking && typeof body.tracking === 'object' ? body.tracking : {}), ...body };
  const time = parseTime(first(body, 'time', 'created_at', 'createdAt', 'order_time'), now);
  const phone = str(first(body, 'phone', 'so_dien_thoai', 'tel'), 30);
  const name = str(first(body, 'name', 'full_name', 'customer_name'), 200);
  if (!phone && !name) return null;
  const content = first(t, 'utm_content');
  const qty = Math.max(1, money(first(body, 'qty', 'quantity', 'so_luong')) || 1);
  const unitPrice = money(first(body, 'unitPrice', 'unit_price', 'price', 'don_gia'));
  const ship = money(first(body, 'ship', 'shipping', 'phi_ship'));
  const bundleAmount = money(first(body, 'bundleAmount', 'bundle_amount', 'tien_mua_kem'));
  const subtotal = money(first(body, 'subtotal', 'tam_tinh')) || unitPrice * qty;
  const total = money(first(body, 'total', 'cod', 'tong_thu', 'amount')) || subtotal + ship + bundleAmount;
  return {
    time,
    date: vnDate(time),
    name,
    phone,
    address: str(first(body, 'address', 'dia_chi'), 500),
    note: str(first(body, 'note', 'message', 'ghi_chu'), 1000),
    product: str(first(body, 'product', 'product_name', 'san_pham'), 300),
    sku: str(first(body, 'sku', 'ma_sku'), 100),
    color: str(first(body, 'color', 'mau'), 100),
    size: str(first(body, 'size'), 100),
    qty,
    unitPrice,
    bundle: str(first(body, 'bundle', 'mua_kem'), 300),
    subtotal,
    ship,
    bundleAmount,
    total,
    campaignId: str(first(t, 'campaignId', 'campaign_id', 'utm_id'), 100),
    campaignName: str(first(t, 'campaignName', 'campaign_name', 'utm_campaign'), 300),
    adsetId: str(first(t, 'adsetId', 'adset_id', 'utm_term'), 100),
    adId: str(first(t, 'adId', 'ad_id') || (isNumId(content) ? content : ''), 100),
    source: str(first(t, 'source', 'utm_source'), 100),
    type: str(first(t, 'type', 'utm_medium'), 100),
    landingUrl: str(first(body, 'landingUrl', 'landing_url', 'url', 'link'), 1000),
    ip: str(first(body, 'ip') || ip, 60),
    systemId: str(first(body, 'systemId', 'system_id', 'id', '_id'), 100),
    orderCode: str(first(body, 'orderCode', 'order_code', 'code', 'ma_don'), 100),
  };
}

/** Mã đơn: lấy mã khách gửi, không có thì 6 ký tự cuối của ID hệ thống (như DB19F3). */
export function withCode(o) {
  return { ...o, orderCode: o.orderCode || (o.systemId ? o.systemId.slice(-6).toUpperCase() : '') };
}

/**
 * Số lead theo ngày + nhóm quảng cáo (và theo chiến dịch) từ đơn hàng.
 * Trả về null nếu người này chưa chọn tính lead theo đơn, để chỗ gọi dùng số của Meta.
 * Khóa: `${chủ}|${ngày}|${id}`.
 */
export async function loadOrderLeads(ownerId, from, to) {
  const users = ownerId === 'all'
    ? await User.find({ leadSource: 'orders' }, '_id').lean()
    : await User.find({ _id: ownerId, leadSource: 'orders' }, '_id').lean();
  if (!users.length) return null;
  const rows = await Order.aggregate([
    { $match: { owner: { $in: users.map((u) => u._id) }, date: { $gte: from, $lte: to } } },
    { $group: { _id: { owner: '$owner', date: '$date', adsetId: '$adsetId', campaignId: '$campaignId' }, n: { $sum: 1 } } },
  ]);
  const own = new Set(users.map((u) => String(u._id)));
  const byAdset = new Map();
  const byCampaign = new Map();
  for (const r of rows) {
    const { owner, date, adsetId, campaignId } = r._id;
    if (adsetId) byAdset.set(`${owner}|${date}|${adsetId}`, (byAdset.get(`${owner}|${date}|${adsetId}`) ?? 0) + r.n);
    if (campaignId) byCampaign.set(`${owner}|${date}|${campaignId}`, (byCampaign.get(`${owner}|${date}|${campaignId}`) ?? 0) + r.n);
  }
  return {
    owns: (account) => own.has(String(account.owner)),
    adset: (account, date, id) => byAdset.get(`${account.owner}|${date}|${id}`) ?? 0,
    campaign: (account, date, id) => byCampaign.get(`${account.owner}|${date}|${id}`) ?? 0,
  };
}
