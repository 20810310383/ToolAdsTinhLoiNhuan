import { BudgetLog } from './models.js';

// Lịch sử đổi ngân sách lấy từ 2 nguồn: so sánh khi đồng bộ (mọi nền tảng, tính từ lúc bật tính năng)
// và nhật ký hoạt động của Meta (có cả các lần đổi trước đó và người đổi).

const DAY = 24 * 3600 * 1000;
const KEEP_DAYS = 2; // chỉ hiển thị chừng này ngày
const META_DAYS = 30; // đọc nhật ký Meta lùi về chừng này ngày
const META_EVERY = 10 * 60 * 1000;
const EVENTS = { update_ad_set_budget: 'adset', update_campaign_budget: 'campaign' };
const metaReadAt = new Map();

const upsert = (e) => ({
  updateOne: {
    filter: { account: e.account, level: e.level, objectId: e.objectId, at: e.at, source: e.source },
    update: { $setOnInsert: e },
    upsert: true,
  },
});

/** So ngân sách mới với ngân sách đang lưu; gọi TRƯỚC khi ghi đè. fields: Map id -> {budget, ownBudget?}. */
export function changedBudgets(level, old, fields) {
  const out = [];
  for (const o of old) {
    const next = fields.get(o.id);
    if (!next || !(o.budget > 0) || !(next.budget > 0) || o.budget === next.budget) continue;
    // Chiến dịch không đặt ngân sách riêng thì số lưu chỉ là tổng các nhóm, không phải lần đổi của chiến dịch.
    if (level === 'campaign' && !(o.ownBudget && next.ownBudget)) continue;
    out.push({ objectId: o.id, from: o.budget, to: next.budget });
  }
  return out;
}

export async function recordBudgetChanges(account, level, Model, key, fields) {
  const docs = await Model.find({ account: account._id, [key]: { $in: [...fields.keys()] } }, `${key} budget ownBudget`).lean();
  const changes = changedBudgets(level, docs.map((d) => ({ id: d[key], budget: d.budget, ownBudget: d.ownBudget })), fields);
  const at = new Date();
  if (changes.length) await BudgetLog.bulkWrite(changes.map((c) => upsert({ account: account._id, level, at, source: 'sync', ...c })));
}

// Meta không mô tả cấu trúc extra_data nên đọc cả dạng số lẫn dạng object lồng nhau; không chắc thì bỏ qua.
function amount(v, side) {
  if (v && typeof v === 'object') return amount(v[side] ?? v.value ?? v.amount, side);
  const n = typeof v === 'number' ? v : /^\d+$/.test(String(v ?? '')) ? Number(v) : NaN;
  return n > 0 ? n : null;
}

/** Một sự kiện trong nhật ký Meta -> {level, objectId, at, from, to, by}, hoặc null nếu không đọc được. */
export function parseActivity(a, unit = 1) {
  const level = EVENTS[a?.event_type];
  const at = new Date(a?.event_time ?? '');
  if (!level || !a.object_id || Number.isNaN(at.getTime())) return null;
  let extra;
  try { extra = typeof a.extra_data === 'string' ? JSON.parse(a.extra_data) : a.extra_data; } catch { return null; }
  const from = amount(extra?.old_value, 'old_value');
  const to = amount(extra?.new_value, 'new_value');
  if (from === null || to === null || from === to) return null;
  return { level, objectId: String(a.object_id), at, from: from / unit, to: to / unit, by: a.actor_name || '' };
}

export async function syncMetaBudgetLog(account, { fetchActivities, unit }) {
  const id = String(account._id);
  if (Date.now() - (metaReadAt.get(id) || 0) < META_EVERY) return;
  metaReadAt.set(id, Date.now());
  const events = await fetchActivities(Math.floor((Date.now() - META_DAYS * DAY) / 1000));
  const parsed = [];
  for (const a of events) {
    const p = parseActivity(a, unit);
    if (p) parsed.push({ account: account._id, source: 'meta', ...p });
    // old_value null là lần đặt ngân sách đầu tiên (vừa tạo), không phải lần đổi nên không cần cảnh báo.
    else if (EVENTS[a.event_type] && !/"old_value":\s*null/.test(JSON.stringify(a.extra_data ?? '').replaceAll('\\', ''))) console.warn(`Không đọc được lần đổi ngân sách của act_${account.actId}: ${String(a.extra_data).slice(0, 200)}`);
  }
  if (parsed.length) await BudgetLog.bulkWrite(parsed.map(upsert));
}

/** Gộp 2 nguồn: lần đồng bộ trùng với một dòng của Meta (cùng số mới, trong 24 giờ) thì bỏ. Trả về mới nhất trước. */
export function dedupeLogs(logs) {
  const meta = logs.filter((l) => l.source === 'meta');
  return logs.filter((l) => l.source === 'meta' || !meta.some((m) => m.to === l.to && Math.abs(l.at - m.at) < DAY));
}

export function mergeLogs(logs) {
  return dedupeLogs(logs)
    .sort((a, b) => b.at - a.at)
    .slice(0, 10)
    .map(({ at, from, to, by }) => ({ at, from, to, by: by || '' }));
}

/** Trả về hàm (level, objectId) => danh sách lần đổi của các tài khoản đã cho; convert đổi số tiền sang VND. */
export async function loadBudgetHistory(accountIds, convert = (v) => v) {
  const found = await BudgetLog.find({ account: { $in: accountIds }, at: { $gte: new Date(Date.now() - KEEP_DAYS * DAY) } }).lean();
  const logs = found.map((l) => ({ ...l, from: convert(l.from, String(l.account)), to: convert(l.to, String(l.account)) }));
  const byObject = new Map();
  for (const l of logs) {
    const key = `${l.level}:${l.objectId}`;
    if (!byObject.has(key)) byObject.set(key, []);
    byObject.get(key).push(l);
  }
  const merged = new Map([...byObject].map(([key, list]) => [key, mergeLogs(list)]));
  return (level, objectId) => merged.get(`${level}:${objectId}`) ?? [];
}
