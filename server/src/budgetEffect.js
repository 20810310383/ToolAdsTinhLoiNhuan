// Đo hiệu quả sau mỗi lần đổi ngân sách: so giá số N ngày TRƯỚC với N ngày SAU ngày đổi.
// Ngày đổi và hôm nay không tính vì là ngày dở dang (nửa ngân sách cũ, nửa mới / chưa chạy hết).
import { addDays, today } from './dates.js';
import { dedupeLogs } from './budgetLog.js';

const MARKUP = 1.111; // giống trang Chi tiêu hàng ngày
const FLAT = 0.1; // giá số lệch trong ±10% coi như không đổi

const vnDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' });

export const keyOf = (account, level, objectId) => `${account}|${level}|${objectId}`;

export const BUCKETS = [
  { key: 'down', label: 'Giảm ngân sách', test: (p) => p < 0 },
  { key: 'up20', label: 'Tăng đến 20%', test: (p) => p > 0 && p <= 0.2 },
  { key: 'up50', label: 'Tăng 20 – 50%', test: (p) => p > 0.2 && p <= 0.5 },
  { key: 'upMore', label: 'Tăng trên 50%', test: (p) => p > 0.5 },
];

const price = (spend, leads) => (leads > 0 ? (spend / leads) * MARKUP : null);

/** Gộp các lần đổi trong cùng một ngày của một nhóm/chiến dịch: mức đầu ngày → mức cuối ngày. */
function perDay(logs) {
  const groups = new Map();
  for (const l of logs) {
    const k = keyOf(l.account, l.level, l.objectId);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(l);
  }
  const out = [];
  for (const [key, list] of groups) {
    const days = new Map();
    for (const l of dedupeLogs(list).sort((a, b) => a.at - b.at)) {
      const date = vnDay.format(new Date(l.at));
      const d = days.get(date);
      if (!d) days.set(date, { key, account: String(l.account), level: l.level, objectId: l.objectId, date, at: l.at, from: l.from, to: l.to, times: 1, by: l.by || '' });
      else Object.assign(d, { at: l.at, to: l.to, times: d.times + 1, by: l.by || d.by });
    }
    out.push(...days.values());
  }
  return out;
}

function windowSum(byDate, first, n) {
  let spend = 0;
  let leads = 0;
  for (let i = 0; i < n; i++) {
    const s = byDate?.get(addDays(first, i));
    if (s) {
      spend += s.spend;
      leads += s.leads;
    }
  }
  return { spend, leads, cost: price(spend, leads) };
}

function judge(before, after, done) {
  if (!done) return { status: 'waiting', change: null };
  if (!before.spend || !after.spend || !before.leads) return { status: 'nodata', change: null };
  if (!after.leads) return { status: 'bad', change: null };
  const change = after.cost / before.cost - 1;
  return { status: change > FLAT ? 'bad' : change < -FLAT ? 'good' : 'same', change };
}

/** Tổng hợp theo mức tăng/giảm. Bỏ các lần có đổi ngân sách chen giữa vì không biết do lần nào. */
export function summarize(rows) {
  return BUCKETS.map(({ key, label }) => {
    const list = rows.filter((r) => r.bucket === key && !r.mixed && ['good', 'same', 'bad'].includes(r.status));
    const sum = (side, f) => list.reduce((s, r) => s + r[side][f], 0);
    const before = price(sum('before', 'spend'), sum('before', 'leads'));
    const after = price(sum('after', 'spend'), sum('after', 'leads'));
    const count = (status) => list.filter((r) => r.status === status).length;
    return {
      key, label, total: list.length,
      good: count('good'), same: count('same'), bad: count('bad'),
      before, after, change: before && after ? after / before - 1 : null,
    };
  });
}

/**
 * logs: bản ghi BudgetLog; stats: Map keyOf(...) → Map(ngày → {spend (VND), leads});
 * days: số ngày mỗi bên; since: chỉ lấy lần đổi từ ngày này.
 */
export function measureChanges(logs, stats, { days, since, now = today() }) {
  const all = perDay(logs);
  const rows = all
    .filter((c) => c.date >= since && c.from > 0 && c.to > 0 && c.from !== c.to)
    .map((c) => {
      const byDate = stats.get(c.key);
      const before = windowSum(byDate, addDays(c.date, -days), days);
      const after = windowSum(byDate, addDays(c.date, 1), days);
      const pct = c.to / c.from - 1;
      const first = addDays(c.date, -days);
      const last = addDays(c.date, days);
      return {
        ...c, pct, before, after,
        bucket: BUCKETS.find((b) => b.test(pct))?.key,
        mixed: all.some((o) => o !== c && o.key === c.key && o.from !== o.to && o.date >= first && o.date <= last),
        readyOn: addDays(last, 1),
        ...judge(before, after, last < now),
      };
    })
    .sort((a, b) => b.at - a.at);
  return { rows, summary: summarize(rows) };
}
