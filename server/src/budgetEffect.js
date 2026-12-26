// Đo hiệu quả sau mỗi lần đổi ngân sách, tính đến từng giờ.
// "Sau" = từ giờ đổi đến lần đổi kế tiếp (chưa đổi nữa thì đến hiện tại).
// "Trước" = tối đa N ngày ngay trước giờ đổi, không lấn qua lần đổi liền trước.
import { dedupeLogs } from './budgetLog.js';
import { MARKUP } from './markup.js';

const FLAT = 0.1; // giá số lệch trong ±10% coi như không đổi
const HOUR = 3600000;
const VN = 7 * HOUR;
const STALE = 3; // chấp nhận số lấy chậm tối đa bấy nhiêu giờ

export const keyOf = (account, level, objectId) => `${account}|${level}|${objectId}`;

export const BUCKETS = [
  { key: 'down', label: 'Giảm ngân sách', test: (p) => p < 0 },
  { key: 'up20', label: 'Tăng đến 20%', test: (p) => p > 0 && p <= 0.2 },
  { key: 'up50', label: 'Tăng 20 – 50%', test: (p) => p > 0.2 && p <= 0.5 },
  { key: 'upMore', label: 'Tăng trên 50%', test: (p) => p > 0.5 },
];

// marked = chi tiêu đã cộng phụ phí theo nền tảng.
const price = (marked, leads) => (leads > 0 ? marked / leads : null);

// Mốc giờ: số giờ tính từ 1970 theo giờ VN, nên một ngày là đúng 24 mốc liên tiếp.
const slotOf = (at) => Math.floor((new Date(at).getTime() + VN) / HOUR);
const dayOf = (slot) => new Date(Math.floor(slot / 24) * 24 * HOUR).toISOString().slice(0, 10);
const timeOf = (slot) => slot * HOUR - VN;

const ZERO = { spend: 0, leads: 0 };

/**
 * Lũy kế của một ngày tính đến trước giờ `h` (0..24). null = không có số ở giờ đó.
 * item: { days: Map(ngày → { spend, leads, snaps: [{ hour, spend, leads }] }), leadsBefore?(ngày, h) }
 */
function cumulative(item, date, h) {
  if (h <= 0) return ZERO;
  const day = item?.days.get(date);
  let value = ZERO;
  if (day && h >= 24) value = day;
  else if (day) {
    let snap = null;
    for (const s of day.snaps || []) if (s.hour < h && (!snap || s.hour > snap.hour)) snap = s;
    if (snap && snap.hour >= h - STALE) value = snap;
    else if (day.spend > 0 && h > STALE) return null;
  }
  return { spend: value.spend, leads: item?.leadsBefore ? item.leadsBefore(date, h) : value.leads };
}

/** Tổng trong khoảng mốc giờ [start, end). */
function windowSum(item, start, end) {
  let spend = 0;
  let leads = 0;
  let missing = false;
  for (let first = Math.floor(start / 24) * 24; first < end; first += 24) {
    const date = dayOf(first);
    const a = cumulative(item, date, Math.max(start - first, 0));
    const b = cumulative(item, date, Math.min(end - first, 24));
    if (!a || !b) {
      missing = true;
      continue;
    }
    spend += Math.max(b.spend - a.spend, 0);
    leads += Math.max(b.leads - a.leads, 0);
  }
  const marked = spend * (item?.markup ?? MARKUP.facebook);
  return { spend, marked, leads, cost: price(marked, leads), missing, from: timeOf(start), to: timeOf(end), hours: Math.max(end - start, 0) };
}

function judge(before, after, running) {
  const none = (reason) => ({ status: 'nodata', reason, change: null });
  const wait = (reason) => ({ status: 'waiting', reason, change: null });
  if (!before.hours || (!after.hours && !running)) return none('samehour');
  if (before.missing || after.missing) return none('nohour');
  if (!before.spend) return none('nobefore');
  if (!before.leads) return none('nolead');
  if (!after.spend) return running ? wait('nospend') : none('noafter');
  if (!after.leads) {
    // Chưa có lead chỉ là xấu khi đã tiêu quá số tiền trước đây đủ ra một lead.
    if (after.marked > before.cost) return { status: 'bad', reason: '', change: null };
    return running ? wait('few') : none('few');
  }
  const change = after.cost / before.cost - 1;
  return { status: change > FLAT ? 'bad' : change < -FLAT ? 'good' : 'same', reason: '', change };
}

/** Tổng hợp theo mức tăng/giảm, chỉ tính những lần đã so được. */
export function summarize(rows) {
  return BUCKETS.map(({ key, label }) => {
    const list = rows.filter((r) => r.bucket === key && ['good', 'same', 'bad'].includes(r.status));
    const sum = (side, f) => list.reduce((s, r) => s + r[side][f], 0);
    const before = price(sum('before', 'marked'), sum('before', 'leads'));
    const after = price(sum('after', 'marked'), sum('after', 'leads'));
    const count = (status) => list.filter((r) => r.status === status).length;
    return {
      key, label, total: list.length,
      good: count('good'), same: count('same'), bad: count('bad'),
      before, after, change: before && after ? after / before - 1 : null,
    };
  });
}

/** Các lần đổi thật sự (đã bỏ trùng), gom theo nhóm/chiến dịch, cũ trước mới sau. */
export function changesByKey(logs) {
  const groups = new Map();
  for (const l of logs) {
    const k = keyOf(l.account, l.level, l.objectId);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(l);
  }
  for (const [key, list] of groups) {
    groups.set(key, dedupeLogs(list).filter((l) => l.from !== l.to).sort((a, b) => a.at - b.at));
  }
  return groups;
}

/** Những ngày cần số theo giờ: ngày đổi và ngày bắt đầu khoảng "trước". */
export function hourDates(logs, days) {
  const out = new Set();
  for (const l of logs) {
    const slot = slotOf(l.at);
    out.add(dayOf(slot));
    out.add(dayOf(slot - days * 24));
  }
  return [...out];
}

/**
 * logs: bản ghi BudgetLog; stats: Map keyOf(...) → item (xem cumulative), spend tính bằng VND;
 * days: số ngày tối đa của khoảng "trước"; from/to: chỉ lấy lần đổi trong khoảng ngày này.
 */
export function measureChanges(logs, stats, { days, from, to, now = Date.now() }) {
  const end = (Math.floor(slotOf(now) / 24) + 1) * 24; // hết hôm nay = đến số mới nhất
  const rows = [];
  for (const [key, list] of changesByKey(logs)) {
    const item = stats.get(key);
    list.forEach((c, i) => {
      const slot = slotOf(c.at);
      const date = dayOf(slot);
      if (date < from || date > to || !(c.from > 0) || !(c.to > 0)) return;
      const prev = list[i - 1];
      const next = list[i + 1];
      const before = windowSum(item, Math.max(slot - days * 24, prev ? slotOf(prev.at) : -Infinity), slot);
      const after = windowSum(item, slot, next ? slotOf(next.at) : end);
      const running = !next;
      if (running) {
        after.to = new Date(now).getTime();
        after.hours = Math.max(slotOf(now) - slot, 0);
      }
      const pct = c.to / c.from - 1;
      rows.push({
        key, account: String(c.account), level: c.level, objectId: c.objectId, date, at: c.at,
        from: c.from, to: c.to, by: c.by || '', pct, before, after, running,
        bucket: BUCKETS.find((b) => b.test(pct))?.key,
        ...judge(before, after, running),
      });
    });
  }
  rows.sort((a, b) => b.at - a.at);
  return { rows, summary: summarize(rows) };
}
