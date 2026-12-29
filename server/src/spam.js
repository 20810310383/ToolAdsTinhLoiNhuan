// Nhận dạng đơn phá / spam. Đơn vẫn được lưu và hiện ra.
// Chỉ đơn có SĐT hoặc IP trong danh sách đen mới không tính lead; dấu hiệu tự nhận dạng chỉ để gắn nhãn.
export const CLUSTER_PREFIX = 7; // số chữ số đầu giống nhau
export const CLUSTER_MIN = 3; // từ bấy nhiêu số khác nhau trở lên
export const CLUSTER_DAYS = 2; // trong bấy nhiêu ngày liền nhau
export const BURST_MIN = 4; // một số đặt từ bấy nhiêu đơn trong một ngày
const SHARED_IP_MAX = 5; // IP dùng cho quá nhiều số (IP máy chủ gửi đơn) thì không cảnh báo
const EXCLUDED = new Set(['blacklist', 'ip']);

/** Lý do này có loại đơn khỏi lead không (còn lại chỉ là nhãn "nghi spam"). */
export const isExcluded = (reason) => EXCLUDED.has(reason);

// SĐT chuẩn để so: chỉ còn chữ số, 84… → 0…, 9 số thì thêm 0 đầu
export function spamPhone(p) {
  let d = String(p ?? '').replace(/\D/g, '');
  if (d.startsWith('84') && d.length >= 11) d = '0' + d.slice(2);
  return d.length === 9 && d[0] !== '0' ? '0' + d : d;
}

export const spamIp = (v) => String(v ?? '').trim().toLowerCase().replace(/^::ffff:(?=\d+\.)/, '');

const dayNum = (d) => Math.round(Date.parse(`${d}T00:00:00Z`) / 86400000);

// lists: [{ owner (null = cả đội), kind: 'phone' | 'ip', value, type: 'block' | 'allow' }] → luật riêng đè luật cả đội
function ruleOf(lists) {
  const map = new Map(lists.map((l) => [`${l.owner ?? ''}|${l.kind}|${l.value}`, l.type]));
  return (owner, kind, value) => (value ? map.get(`${owner}|${kind}|${value}`) ?? map.get(`|${kind}|${value}`) : undefined);
}

/**
 * Trả về { flags: Map(id → { reason, key }), ipWarn: Map(id → sđt trong danh sách đen cùng IP) }
 * reason: 'blacklist' | 'ip' (loại khỏi lead) | 'cluster' | 'burst' (chỉ gắn nhãn).
 * orders cần: _id, owner, phone, date, ip.
 */
export function findSpam(orders, lists = []) {
  const rule = ruleOf(lists);
  const rows = orders.map((o) => ({ o, owner: String(o.owner), phone: spamPhone(o.phone), ip: spamIp(o.ip) }));
  const flags = new Map();
  const flag = (r, reason, key) => { if (!flags.has(String(r.o._id))) flags.set(String(r.o._id), { reason, key }); };
  // Số đã được xác nhận "không phải spam" thì không gắn nhãn, không loại
  const allowed = (r) => rule(r.owner, 'phone', r.phone) === 'allow';

  for (const r of rows) if (rule(r.owner, 'phone', r.phone) === 'block') flag(r, 'blacklist', r.phone);
  for (const r of rows) if (!allowed(r) && rule(r.owner, 'ip', r.ip) === 'block') flag(r, 'ip', r.ip);

  const withPhone = rows.filter((r) => r.phone);

  // Cụm số giống nhau: chung 7 số đầu, ≥3 số khác nhau trong 2 ngày liền
  const clusters = new Map();
  for (const r of withPhone) {
    if (r.phone.length !== 10 || r.phone[0] !== '0') continue;
    const k = `${r.owner}|${r.phone.slice(0, CLUSTER_PREFIX)}`;
    if (!clusters.has(k)) clusters.set(k, []);
    clusters.get(k).push({ ...r, day: dayNum(r.o.date) });
  }
  for (const [k, group] of clusters) {
    for (const start of new Set(group.map((r) => r.day))) {
      const win = group.filter((r) => r.day >= start && r.day < start + CLUSTER_DAYS);
      if (new Set(win.map((r) => r.phone)).size < CLUSTER_MIN) continue;
      for (const r of win) if (!allowed(r)) flag(r, 'cluster', k.split('|')[1]);
    }
  }

  // Dồn đơn: một số đặt quá nhiều đơn trong một ngày
  const bursts = new Map();
  for (const r of withPhone) {
    const k = `${r.owner}|${r.phone}|${r.o.date}`;
    if (!bursts.has(k)) bursts.set(k, []);
    bursts.get(k).push(r);
  }
  for (const group of bursts.values()) {
    if (group.length < BURST_MIN) continue;
    for (const r of group) if (!allowed(r)) flag(r, 'burst', r.phone);
  }

  // Cùng IP với số trong danh sách đen: chỉ cảnh báo, người dùng tự quyết có chặn IP không
  const ips = new Map();
  for (const r of withPhone) {
    if (!r.ip) continue;
    if (!ips.has(r.ip)) ips.set(r.ip, new Set());
    ips.get(r.ip).add(r.phone);
  }
  const badIp = new Map();
  for (const r of withPhone) {
    if (r.ip && flags.get(String(r.o._id))?.reason === 'blacklist' && ips.get(r.ip).size <= SHARED_IP_MAX) badIp.set(r.ip, r.phone);
  }
  const ipWarn = new Map();
  for (const r of rows) {
    const id = String(r.o._id);
    if (!isExcluded(flags.get(id)?.reason) && badIp.has(r.ip) && !allowed(r)) ipWarn.set(id, badIp.get(r.ip));
  }
  return { flags, ipWarn };
}
