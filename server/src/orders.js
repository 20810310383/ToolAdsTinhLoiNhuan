import crypto from 'node:crypto';
import { AdAccount, Adset, Campaign, Order, SpamRule, User } from './models.js';
import { findSpam, isExcluded } from './spam.js';
import { addDays } from './dates.js';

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

const GOOGLE_CLICK = ['gclid', 'gbraid', 'wbraid', 'gad_source', 'gad_campaignid'];

/**
 * ID quảng cáo, Nguồn, Loại của đơn. Web gửi trường nào thì dùng trường đó; thiếu thì đọc từ link khách vào.
 * Google Ads tự gắn gclid / gad_campaignid vào link (không cần điền UTM) nên nhận ra được đơn từ Google.
 */
export function adFields(data = {}, landingUrl = '') {
  let query = new URLSearchParams();
  try { query = new URL(landingUrl, 'http://web').searchParams; } catch { /* link hỏng thì bỏ qua */ }
  const url = {};
  for (const [key, value] of query) if (!/^\{.*\}$/.test(value.trim())) url[key] = value.trim(); // "{campaignid}" chưa được thay
  const pick = (max, ...names) => str(first(data, ...names) || first(url, ...names), max);

  const clicked = GOOGLE_CLICK.some((k) => first(url, k) || first(data, k));
  const source = pick(100, 'source', 'utm_source') || (clicked ? 'google' : '');
  const google = /google|adwords|^gg/i.test(source);
  const content = pick(100, 'utm_content');
  let adsetId = pick(100, 'adsetId', 'adset_id', 'utm_term');
  if (google && adsetId && !isNumId(adsetId)) adsetId = ''; // utm_term của Google thường là từ khóa
  return {
    campaignId: pick(100, 'campaignId', 'campaign_id', 'utm_id') || (google ? pick(100, 'gad_campaignid') : ''),
    campaignName: pick(300, 'campaignName', 'campaign_name', 'utm_campaign'),
    adsetId,
    adsetName: pick(300, 'adsetName', 'adset_name'),
    adId: pick(100, 'adId', 'ad_id') || (isNumId(content) ? content : ''),
    source,
    type: pick(100, 'type', 'utm_medium') || (clicked && google ? 'cpc' : ''),
  };
}

/** Đơn đến từ đâu, để lọc: 'google' | 'facebook' | ''. Đơn cũ chưa lưu Nguồn thì đoán theo link khách vào. */
export function orderChannel(o = {}) {
  const source = String(o.source || '').trim() || adFields({}, o.landingUrl).source;
  if (/google|adwords|^gg/i.test(source)) return 'google';
  if (/facebook|instagram|^(fb|ig|meta)(?![a-z])/i.test(source)) return 'facebook';
  return !source && /[?&]fbclid=/i.test(String(o.landingUrl || '')) ? 'facebook' : '';
}

/** Gói mua kiểu LadiPage: "✔ 2 ĐÔI : 318K + FREE SHIP (159K/1 ĐÔI)" → số lượng, tạm tính, ship, đơn giá. */
export function parsePackage(v) {
  const m = String(v ?? '').match(/(\d+)\s*[^\s:]+\s*:\s*(\d+)\s*K\s*\+\s*(?:FREE\s*SHIP|(\d+)\s*K\s*SHIP)(?:\s*\((\d+)\s*K\s*\/)?/i);
  if (!m) return null;
  const qty = Number(m[1]);
  const subtotal = Number(m[2]) * 1000;
  return { qty, subtotal, ship: m[3] ? Number(m[3]) * 1000 : 0, unitPrice: m[4] ? Number(m[4]) * 1000 : Math.round(subtotal / qty) };
}

/** Tiền mua kèm từ nhãn "1 DÂY THẮT LƯNG DA: 75K" (cộng mọi số có đuôi K). */
export const addonAmount = (v) => [...String(v ?? '').matchAll(/(\d+)\s*K\b/gi)].reduce((s, m) => s + Number(m[1]) * 1000, 0);

/** Chuẩn hóa dữ liệu thô từ web khách thành một đơn. Trả về null nếu không có gì dùng được. */
export function normalizeOrder(body = {}, { ip = '', now = new Date() } = {}) {
  const t = { ...(body.tracking && typeof body.tracking === 'object' ? body.tracking : {}), ...body };
  const time = parseTime(first(body, 'time', 'created_at', 'createdAt', 'order_time'), now);
  const phone = str(first(body, 'phone', 'so_dien_thoai', 'tel'), 30);
  const name = str(first(body, 'name', 'full_name', 'customer_name'), 200);
  if (!phone && !name) return null;
  const landingUrl = str(first(body, 'landingUrl', 'landing_url', 'url', 'link') || first(t, 'landing_url'), 1000);
  const pkg = parsePackage(body.form_item555) || {};
  const bundleText = first(body, 'bundle', 'form_item100', 'mua_kem');
  const qty = Math.max(1, money(first(body, 'qty', 'quantity', 'so_luong')) || pkg.qty || 1);
  const unitPrice = money(first(body, 'unitPrice', 'unit_price', 'price', 'don_gia')) || pkg.unitPrice || 0;
  const ship = money(first(body, 'ship', 'shipping', 'phi_ship')) || pkg.ship || 0;
  const bundleAmount = money(first(body, 'bundleAmount', 'addonTotal', 'bundle_amount', 'tien_mua_kem')) || addonAmount(bundleText);
  const subtotalGiven = money(first(body, 'subtotal', 'tam_tinh')) || pkg.subtotal || 0;
  // message của Sandbox: "SP: <sản phẩm khác> | <ghi chú>"
  const msg = String(first(body, 'note', 'customerNote', 'message', 'ghi_chu') ?? '');
  const sp = !first(body, 'product', 'productName', 'product_name', 'san_pham') && msg.match(/^SP:\s*([^|]*?)\s*(?:\|\s*(.*))?$/s);
  const subtotal = subtotalGiven || unitPrice * qty;
  const total = money(first(body, 'total', 'cod', 'tong_thu', 'amount')) || subtotal + ship + bundleAmount;
  return {
    time,
    date: vnDate(time),
    name,
    phone,
    address: str([first(body, 'address', 'dia_chi', 'street'), first(body, 'ward'), first(body, 'district'), first(body, 'state', 'province'), String(first(body, 'state|district|ward') || '').split('|').map((x) => x.trim()).reverse().join(', ')].filter(Boolean).join(', '), 500),
    note: str(sp ? sp[2] : msg, 1000),
    product: str(sp ? sp[1] : first(body, 'product', 'productName', 'product_name', 'san_pham'), 300),
    sku: str(first(body, 'sku', 'ma_sku'), 100),
    color: str(first(body, 'color', 'form_item573', 'mau'), 100),
    size: str(String(first(body, 'size', 'form_item574') ?? '').replace(/^\s*size\s*/i, ''), 100),
    qty,
    unitPrice,
    bundle: str(bundleText, 300),
    subtotal,
    ship,
    bundleAmount,
    total,
    ...adFields(t, landingUrl),
    landingUrl,
    ip: str(first(body, 'ip') || ip, 60),
    systemId: str(first(body, 'systemId', 'system_id', 'id', '_id'), 100),
    orderCode: str(first(body, 'orderCode', 'order_code', 'code', 'ma_don'), 100),
  };
}

/** Đơn đã lưu từ trước: điền các ô ID / Nguồn / Loại còn trống theo link khách vào. Không ghi đè ô đã có. */
export async function backfillTracking() {
  const orders = await Order.find(
    { landingUrl: /[?&](utm_|gclid=|gbraid=|wbraid=|gad_|campaign_id=|adset_id=|ad_id=)/, $or: [{ source: '' }, { type: '' }, { campaignId: '' }] },
    'campaignId campaignName adsetId adsetName adId source type landingUrl',
  ).lean();
  const ops = [];
  for (const o of orders) {
    const found = adFields({ source: o.source }, o.landingUrl);
    const set = Object.fromEntries(Object.entries(found).filter(([k, v]) => v && !o[k]));
    if (Object.keys(set).length) ops.push({ updateOne: { filter: { _id: o._id }, update: { $set: set } } });
  }
  if (ops.length) await Order.bulkWrite(ops);
  return ops.length;
}

/**
 * Điền tên chiến dịch, tên nhóm (và ID chiến dịch nếu thiếu) cho đơn, lấy từ dữ liệu quảng cáo đã đồng bộ của chính user.
 * Tên web gửi sang được giữ nguyên, trừ khi trống hoặc chỉ là ID. Sửa trực tiếp trên các phần tử của list.
 */
export async function fillAdNames(ownerId, list) {
  const lacks = (name, id) => id && (!name || name === id);
  const need = list.filter((o) => lacks(o.campaignName, o.campaignId) || lacks(o.adsetName, o.adsetId) || (o.adsetId && !o.campaignId));
  if (!need.length) return list;
  const accounts = await AdAccount.find({ owner: ownerId }, '_id').lean();
  const account = { $in: accounts.map((a) => a._id) };
  const adsetIds = need.map((o) => o.adsetId).filter(Boolean);
  const adsets = adsetIds.length ? await Adset.find({ account, adsetId: { $in: adsetIds } }, 'adsetId campaignId name').lean() : [];
  const byAdset = new Map(adsets.map((a) => [a.adsetId, a]));
  for (const o of need) {
    const a = byAdset.get(o.adsetId);
    if (!a) continue;
    if (!o.campaignId) o.campaignId = a.campaignId;
    if (lacks(o.adsetName, o.adsetId)) o.adsetName = a.name || o.adsetName;
  }
  const campaignIds = need.map((o) => o.campaignId).filter(Boolean);
  const campaigns = campaignIds.length ? await Campaign.find({ account, campaignId: { $in: campaignIds } }, 'campaignId name').lean() : [];
  const names = new Map(campaigns.map((c) => [c.campaignId, c.name]));
  for (const o of need) if (lacks(o.campaignName, o.campaignId)) o.campaignName = names.get(o.campaignId) || o.campaignName;
  return list;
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
/** SĐT chuẩn hóa để so trùng: chỉ giữ số, +84/84 đầu → 0. */
export function phoneKey(p) {
  const d = String(p ?? '').replace(/\D/g, '');
  return d.startsWith('84') && d.length >= 11 ? `0${d.slice(2)}` : d;
}

/** Đơn đặt lại cùng SĐT + cùng SKU trong vòng bấy nhiêu ngày thì bị coi là trùng (chỉ tính đơn sớm nhất). */
export const DEDUPE_DAYS = 2;
// Nhìn lùi xa hơn from để chuỗi đơn cách nhau <= 2 ngày xác định đúng đơn mốc (nếu chỉ lùi 2 ngày, đơn đầu kỳ bị lấy làm mốc sai => lead đầu kỳ bị đếm thiếu).
export const DEDUPE_LOOKBACK = 30;

/** Nối mã bị tách bằng gạch: "giay-k-202" -> "giayk202", "k_202" -> "k202". */
export const joinCode = (s) => String(s || '')
  .replace(/(?<![a-z])([a-z])[-_ ]+(?=\d)/gi, '$1')
  .replace(/(giay|dep|sneaker)[-_]+(?=[a-z]\d)/gi, '$1');

/**
 * Lấy SKU từ link trang đích, vd domain/nvq1giayk343fb: nvq1 = chủ web, giayk343 = SKU, fb = nền tảng (gg, zl...).
 * Lấy cụm chữ+số cuối cùng của đoạn đường dẫn cuối (bỏ chữ nền tảng ở đuôi, bỏ tiền tố chủ web).
 */
export function skuFromUrl(url) {
  const path = String(url || '').split(/[?#]/)[0].replace(/\/+$/, '');
  const seg = joinCode((path.split('/').pop() || '').trim().toLowerCase());
  if (!seg || seg.includes('.')) return '';
  const m = seg.match(/[a-z]+\d+/g);
  // sneakerk226 = giày K226: quy về cùng 1 mã với giayk226 để lọc và gộp trùng cho khớp.
  return m ? m.at(-1).replace(/^sneaker(?=[a-z]\d)/, 'giay') : '';
}

// Khóa SKU của đơn: SKU > tên sản phẩm > SKU lấy từ link trang đích.
export const skuKey = (o) => String(o.sku || o.product || skuFromUrl(o.landingUrl) || '').trim().toLowerCase();

// SKU dùng cho bộ lọc trang Đơn hàng: SKU > SKU lấy từ link khách bấm vào > tên sản phẩm ('' = không xác định được).
export const NO_SKU = '-';
export const filterSku = (o) => (String(o.sku || '').trim() || skuFromUrl(o.landingUrl) || String(o.product || '').trim()).toLowerCase();

/** Gom đơn theo SKU cho ô chọn: [{ sku, count }], nhiều đơn xếp trước, nhóm không xác định (NO_SKU) xếp cuối. */
export function countSkus(orders) {
  const m = new Map();
  for (const o of orders) { const k = filterSku(o) || NO_SKU; m.set(k, (m.get(k) || 0) + 1); }
  return [...m].map(([sku, count]) => ({ sku, count }))
    .sort((a, b) => (a.sku === NO_SKU) - (b.sku === NO_SKU) || b.count - a.count || a.sku.localeCompare(b.sku));
}

// Khóa 1 lead: cùng SĐT + cùng SKU là 1; khác SKU là lead khác.
export const leadKey = (phone, sku, product, landingUrl) => phoneKey(phone) + '|' + skuKey({ sku, product, landingUrl });

const dayNum = (d) => Math.round(Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)) / 86400000);

/**
 * Tìm đơn trùng. Cùng SĐT + cùng SKU (không có SKU thì theo tên sản phẩm); đơn sau cách đơn được giữ <= days ngày thì trùng.
 * Quá days ngày thì đơn đó thành đơn mới (được giữ) và mốc so sánh dời theo. Không có SĐT thì không bao giờ trùng.
 * Trả về [{ phone, sku, kept, dups: [đơn trùng] }], mỗi nhóm có ít nhất 1 đơn trùng.
 */
export function findDuplicates(orders, days = DEDUPE_DAYS) {
  const groups = new Map();
  for (const o of orders) {
    const phone = phoneKey(o.phone);
    if (!phone) continue;
    const sku = skuKey(o);
    const k = `${o.owner}|${phone}|${sku}`;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(o);
  }
  const out = [];
  for (const list of groups.values()) {
    list.sort((a, b) => new Date(a.time) - new Date(b.time));
    let cur = null;
    for (const o of list) {
      if (cur && dayNum(o.date) - dayNum(cur.kept.date) <= days) { cur.dups.push(o); continue; }
      cur = { phone: phoneKey(o.phone), sku: o.sku || o.product || skuFromUrl(o.landingUrl) || '', kept: o, dups: [] };
      out.push(cur);
    }
  }
  return out.filter((g) => g.dups.length);
}

/** Danh sách _id đơn trùng trong khoảng from..to của những người đã bật lọc trùng (có xét thêm 2 ngày trước from). */
export async function duplicateIds(ownerIds, from, to) {
  const users = await User.find({ _id: { $in: ownerIds }, dedupeOrders: true }, '_id').lean();
  if (!users.length) return [];
  const orders = await Order.find(
    { owner: { $in: users.map((u) => u._id) }, date: { $gte: addDays(from, -DEDUPE_LOOKBACK), $lte: to }, $or: [{ phone: { $gt: '' } }, { ip: { $gt: '' } }] },
    'owner time date phone sku product landingUrl',
  ).lean();
  return findDuplicates(orders).flatMap((g) => g.dups.map((o) => o._id));
}

const SPAM_LOOKBACK = 7; // nạp thêm đơn trước from để xét cụm và IP

/** Đơn spam của những người này: flags/ipWarn theo _id, kèm các đơn đã nạp và danh sách đen. */
export async function spamFor(ownerIds, from, to) {
  const [lists, orders] = await Promise.all([
    SpamRule.find({ $or: [{ owner: { $in: ownerIds } }, { owner: null }] }).sort({ updatedAt: -1 }).lean(),
    Order.find(
      { owner: { $in: ownerIds }, date: { $gte: addDays(from, -SPAM_LOOKBACK), $lte: addDays(to, 1) }, phone: { $gt: '' } },
      'owner time date name phone product sku color size qty total orderCode campaignId campaignName adsetId adsetName source ip',
    ).sort({ time: 1 }).lean(),
  ]);
  return { ...findSpam(orders, lists), orders, lists };
}

/** _id các đơn không được tính lead: đơn trùng (nếu bật lọc) và đơn có SĐT/IP trong danh sách đen. */
async function excludedIds(ownerIds, from, to) {
  const [dups, { flags, orders }] = await Promise.all([duplicateIds(ownerIds, from, to), spamFor(ownerIds, from, to)]);
  return [...dups, ...orders.filter((o) => isExcluded(flags.get(String(o._id))?.reason)).map((o) => o._id)];
}

/**
 * Lead lũy kế theo giờ (giờ VN) từ đơn hàng, để tính giá số theo giờ: đếm SĐT khác nhau có đơn từ 0h đến hết giờ `hour`.
 * ownerIds: danh sách _id (ObjectId) của những người tính lead theo đơn.
 */
export async function loadOrderLeadHours(ownerIds, from, to, campaignOfAdset = () => '', soleAdset = () => '') {
  const skip = await excludedIds(ownerIds, from, to);
  const rows = await Order.aggregate([
    { $match: { owner: { $in: ownerIds }, date: { $gte: from, $lte: to }, ...(skip.length ? { _id: { $nin: skip } } : {}) } },
    { $group: {
      _id: { owner: '$owner', date: '$date', adsetId: '$adsetId', campaignId: '$campaignId', phone: '$phone', sku: '$sku', product: '$product', landingUrl: '$landingUrl', id: { $cond: [{ $gt: [{ $strLenCP: { $ifNull: ['$phone', ''] } }, 0] }, null, '$_id'] } },
      h: { $min: { $hour: { date: '$time', timezone: 'Asia/Ho_Chi_Minh' } } },
    } },
  ]);
  const byAdset = new Map();
  const byCampaign = new Map();
  const add = (map, key, who, h) => {
    let m = map.get(key);
    if (!m) { m = new Map(); map.set(key, m); }
    if (!m.has(who) || h < m.get(who)) m.set(who, h);
  };
  for (const r of rows) {
    const { owner, date, campaignId, phone, sku, product, landingUrl, id } = r._id;
    const adsetId = r._id.adsetId || (campaignId ? soleAdset(campaignId, date) : '');
    const who = phoneKey(phone) ? leadKey(phone, sku, product, landingUrl) : String(id);
    if (adsetId) add(byAdset, `${owner}|${date}|${adsetId}`, who, r.h);
    const camp = campaignId || (adsetId ? campaignOfAdset(adsetId) : '');
    if (camp) add(byCampaign, `${owner}|${date}|${camp}`, who, r.h);
  }
  const count = (map, key, hour) => {
    let n = 0;
    for (const h of map.get(key)?.values() ?? []) if (h <= hour) n++;
    return n;
  };
  return {
    adset: (account, date, id, hour) => count(byAdset, `${account.owner}|${date}|${id}`, hour),
    campaign: (account, date, id, hour) => count(byCampaign, `${account.owner}|${date}|${id}`, hour),
  };
}

/** Lead = số SĐT khác nhau theo ngày + nhóm quảng cáo (đơn không có SĐT thì mỗi đơn tính 1). */
export async function loadOrderLeads(ownerId, from, to, campaignOfAdset = () => '', soleAdset = () => '') {
  const users = ownerId === 'all'
    ? await User.find({}, '_id').lean()
    : await User.find({ _id: ownerId }, '_id').lean();
  if (!users.length) return null;
  const ids = users.map((u) => u._id);
  const skip = await excludedIds(ids, from, to);
  const rows = await Order.aggregate([
    { $match: { owner: { $in: ids }, date: { $gte: from, $lte: to }, ...(skip.length ? { _id: { $nin: skip } } : {}) } },
    { $group: { _id: { owner: '$owner', date: '$date', adsetId: '$adsetId', campaignId: '$campaignId', phone: '$phone', sku: '$sku', product: '$product', landingUrl: '$landingUrl', id: { $cond: [{ $gt: [{ $strLenCP: { $ifNull: ['$phone', ''] } }, 0] }, null, '$_id'] } }, n: { $sum: 1 }, name: { $first: '$name' }, source: { $first: '$source' } } },
  ]);
  const own = new Set(users.map((u) => String(u._id)));
  const byAdset = new Map();
  const byCampaign = new Map();
  const lost = new Map();
  const leads = [];
  const add = (map, key, who) => { if (!map.has(key)) map.set(key, new Set()); map.get(key).add(who); };
  for (const r of rows) {
    const { owner, date, campaignId, phone, sku, product, landingUrl, id } = r._id;
    // Đơn chỉ có ID chiến dịch (Google tự gắn thẻ): chiến dịch có đúng 1 nhóm chạy trong ngày thì tính cho nhóm đó.
    const adsetId = r._id.adsetId || (campaignId ? soleAdset(campaignId, date) : '');
    const who = phoneKey(phone) ? leadKey(phone, sku, product, landingUrl) : String(id);
    if (adsetId) add(byAdset, `${owner}|${date}|${adsetId}`, who);
    const camp = campaignId || (adsetId ? campaignOfAdset(adsetId) : '');
    if (camp) add(byCampaign, `${owner}|${date}|${camp}`, who);
    leads.push({ date, adsetId: adsetId || '', campaignId: camp || '', who, phone: phone || '', name: r.name || '', sku: sku || '', product: product || '', landingUrl: landingUrl || '', source: r.source || '' });
    if (!camp && !lost.has(`${owner}|${date}|${who}`)) lost.set(`${owner}|${date}|${who}`, { phone: phone || '', name: r.name || '', date, noCampaign: true });
  }
  return {
    /** Số lead (SĐT khác nhau theo ngày) của đơn không gắn được vào chiến dịch nào (thiếu ID). */
    unattributed: lost.size,
    unattributedList: [...lost.values()],
    owns: (account) => own.has(String(account.owner)),
    adset: (account, date, id) => byAdset.get(`${account.owner}|${date}|${id}`)?.size ?? 0,
    campaign: (account, date, id) => byCampaign.get(`${account.owner}|${date}|${id}`)?.size ?? 0,
    /** Từng lead kèm ID, SKU, link: dùng để tìm lead không nằm ở dòng nào của báo cáo (leftover.js). */
    leads,
  };
}
