// Ngân sách tài khoản Google Ads (mục "Thanh toán > Ngân sách tài khoản"): hạn mức, đã chi, các lần nạp thêm.
import { config } from './config.js';
import { search } from './google.js';
import { googleMinutes } from './googleQuota.js';
import { loginFor } from './googleLogins.js';
import { AccountBudget, AdAccount, BudgetExclusion, User } from './models.js';
import { googleAuth } from './sync.js';

const amount = (v) => (v === undefined || v === null || v === '' ? null : (Number(v) || 0) / 1e6);
const vnTime = (ms = Date.now()) => new Date(ms + 7 * 3600000).toISOString().slice(0, 19).replace('T', ' ');

const BUDGET_QUERY = `SELECT account_budget.resource_name, account_budget.id, account_budget.name, account_budget.status,
  account_budget.approved_spending_limit_micros, account_budget.approved_spending_limit_type,
  account_budget.adjusted_spending_limit_micros, account_budget.adjusted_spending_limit_type,
  account_budget.amount_served_micros, account_budget.total_adjustments_micros,
  account_budget.approved_start_date_time, account_budget.proposed_start_date_time,
  account_budget.approved_end_date_time, account_budget.purchase_order_number
  FROM account_budget`;

const PROPOSAL_QUERY = `SELECT account_budget_proposal.id, account_budget_proposal.account_budget,
  account_budget_proposal.proposal_type, account_budget_proposal.status, account_budget_proposal.proposed_name,
  account_budget_proposal.proposed_spending_limit_micros, account_budget_proposal.approved_spending_limit_micros,
  account_budget_proposal.creation_date_time, account_budget_proposal.approval_date_time
  FROM account_budget_proposal`;

// Chi tiêu theo ngày và giờ (giờ của tài khoản), lấy riêng vì tài khoản trả bằng thẻ không có ngân sách vẫn có chi tiêu.
// Một câu truy vấn cho cả hôm nay lẫn 62 ngày (đủ cho "tháng trước") để không tốn thêm quota.
const SPEND_DAYS = 62;
const spendQuery = (from, to) =>
  `SELECT segments.date, segments.hour, metrics.cost_micros FROM customer WHERE segments.date BETWEEN '${from}' AND '${to}'`;

export function parseSpend(rows = [], day = vnTime().slice(0, 10)) {
  const byDay = new Map();
  for (const r of rows) {
    const spent = amount(r.metrics?.costMicros) ?? 0;
    const date = r.segments?.date;
    if (spent <= 0 || !date) continue;
    if (!byDay.has(date)) byDay.set(date, []);
    byDay.get(date).push({ hour: Number(r.segments?.hour) || 0, spent });
  }
  const sum = (hours) => hours.reduce((total, h) => total + h.spent, 0);
  for (const hours of byDay.values()) hours.sort((a, b) => a.hour - b.hour);
  const hours = byDay.get(day) || [];
  const days = [...byDay]
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([date, list]) => ({ date, total: sum(list), from: list[0].hour, to: list[list.length - 1].hour + 1, hours: list.map((h) => [h.hour, h.spent]) }));
  return { today: { day, total: sum(hours), hours }, days };
}

// Mỗi lần đọc thấy tổng trong ngày đổi thì ghi một mốc, để biết số tăng thêm lúc nào. Chỉ giữ mốc của hôm nay.
export function observeSpend(ticks = [], today, at = vnTime()) {
  const list = ticks.filter((t) => t.at.startsWith(today.day));
  const before = list.at(-1)?.total ?? 0;
  if (today.total === before) return list;
  return [...list, { at, total: today.total, delta: list.length ? today.total - before : null }].slice(-200);
}

export function parseBudget(b) {
  const approved = amount(b.approvedSpendingLimitMicros);
  const adjusted = amount(b.adjustedSpendingLimitMicros);
  // Hạn mức "không giới hạn" thì Google trả về kiểu INFINITE, không có số.
  const limit = b.approvedSpendingLimitType === 'INFINITE' || b.adjustedSpendingLimitType === 'INFINITE' ? null : adjusted ?? approved;
  return {
    id: String(b.id || b.resourceName || ''),
    resource: b.resourceName || '',
    name: b.name || '',
    status: b.status || '',
    limit,
    approved,
    spent: amount(b.amountServedMicros) ?? 0,
    adjustments: amount(b.totalAdjustmentsMicros) ?? 0,
    start: b.approvedStartDateTime || b.proposedStartDateTime || '',
    end: b.approvedEndDateTime || '',
    po: b.purchaseOrderNumber || '',
  };
}

export function parseProposal(p) {
  return {
    id: String(p.id || ''),
    budget: p.accountBudget || '',
    type: p.proposalType || '',
    status: p.status || '',
    name: p.proposedName || '',
    limit: amount(p.approvedSpendingLimitMicros) ?? amount(p.proposedSpendingLimitMicros),
    at: p.approvalDateTime || p.creationDateTime || '',
  };
}

// Ngân sách đang chạy: đã duyệt, đã tới ngày bắt đầu và chưa hết hạn (lấy cái bắt đầu muộn nhất).
export function currentBudget(budgets = [], now = vnTime()) {
  return budgets
    .filter((b) => b.status === 'APPROVED' && (!b.start || b.start <= now) && (!b.end || b.end > now))
    .sort((a, b) => b.start.localeCompare(a.start))[0] || null;
}

// Mỗi đề xuất đã duyệt làm hạn mức tăng/giảm bao nhiêu = một lần nạp (hoặc rút).
export function topupsFromProposals(proposals = []) {
  const approved = proposals
    .filter((p) => (p.status === 'APPROVED' || p.status === 'APPROVED_HELD') && (p.type === 'CREATE' || p.type === 'UPDATE') && p.limit !== null)
    .sort((a, b) => a.at.localeCompare(b.at));
  const limits = new Map();
  let last = 0;
  const out = [];
  for (const p of approved) {
    const before = p.type === 'CREATE' ? 0 : limits.get(p.budget) ?? last;
    const delta = p.limit - before;
    if (p.budget) limits.set(p.budget, p.limit);
    last = p.limit;
    if (delta) out.push({ at: p.at, amount: delta, total: p.limit, name: p.name, kind: p.type === 'CREATE' ? 'new' : delta > 0 ? 'add' : 'cut' });
  }
  return out;
}

// Dự phòng khi Google không trả lịch sử: tự ghi lại mỗi lần thấy hạn mức đổi.
export function observeLimits(log = [], budgets = [], now = vnTime()) {
  const out = [...log];
  for (const b of budgets) {
    if (b.limit === null || b.status !== 'APPROVED') continue;
    const seen = out.filter((x) => x.budget === b.id).at(-1);
    if (!seen) out.push({ budget: b.id, at: b.start || now, amount: b.limit, total: b.limit, name: b.name, kind: 'new' });
    else if (seen.total !== b.limit) {
      const delta = b.limit - seen.total;
      out.push({ budget: b.id, at: now, amount: delta, total: b.limit, name: b.name, kind: delta > 0 ? 'add' : 'cut' });
    }
  }
  return out.slice(-200);
}

const PROPOSAL_TTL = 6 * 3600000;
const inflight = new Map();

// Đọc ngân sách của một tài khoản rồi lưu lại. Lỗi cũng ghi mốc giờ để không gọi dồn dập.
function refresh(account, owners, { forceHistory = false } = {}) {
  const key = String(account._id);
  if (inflight.has(key)) return inflight.get(key);
  const job = (async () => {
    const doc = await AccountBudget.findOne({ account: account._id }).lean();
    try {
      const auth = await googleAuth(account, owners);
      try {
        const day = vnTime().slice(0, 10);
        const from = vnTime(Date.now() - (SPEND_DAYS - 1) * 86400000).slice(0, 10);
        const spend = parseSpend(await search(spendQuery(from, day), auth), day);
        await AccountBudget.updateOne({ account: account._id }, { $set: { ...spend, ticks: observeSpend(doc?.ticks, spend.today) } }, { upsert: true });
      } catch (err) {
        console.warn(`Đọc chi tiêu hôm nay ${account.actId}:`, err.message);
      }
      const budgets = (await search(BUDGET_QUERY, auth)).map((r) => parseBudget(r.accountBudget || {}));
      const limits = (list) => JSON.stringify(list.map((b) => [b.id, b.limit, b.status]).sort());
      const set = { budgets, checkedAt: new Date(), error: '', log: observeLimits(doc?.log, budgets) };
      // Lịch sử nạp ít đổi: chỉ đọc lại khi hạn mức thay đổi hoặc sau vài giờ (đỡ tốn hạn mức API).
      const old = !doc?.proposalsAt || Date.now() - new Date(doc.proposalsAt).getTime() > PROPOSAL_TTL;
      if (budgets.length && (forceHistory || old || limits(budgets) !== limits(doc?.budgets || []))) {
        try {
          set.proposals = (await search(PROPOSAL_QUERY, auth)).map((r) => parseProposal(r.accountBudgetProposal || {}));
          set.historyError = '';
        } catch (err) {
          set.historyError = err.message;
        }
        set.proposalsAt = new Date();
      }
      await AccountBudget.updateOne({ account: account._id }, { $set: set }, { upsert: true });
    } catch (err) {
      await AccountBudget.updateOne({ account: account._id }, { $set: { checkedAt: new Date(), error: err.message } }, { upsert: true });
    }
  })()
    .catch((err) => console.warn(`Đọc ngân sách tài khoản ${account.actId}:`, err.message))
    .finally(() => inflight.delete(key));
  inflight.set(key, job);
  return job;
}

// Chạy nền tối đa 3 tài khoản cùng lúc.
const queued = new Set();
let queue = [];
let workers = 0;
function enqueue(account, owners, options) {
  const key = String(account._id);
  if (queued.has(key) || inflight.has(key)) return;
  queued.add(key);
  queue.push({ account, owners, options });
  while (workers < 3 && workers < queue.length) drain();
}
async function drain() {
  workers += 1;
  for (let next = queue.shift(); next; next = queue.shift()) {
    const key = String(next.account._id);
    const job = refresh(next.account, next.owners, next.options);
    queued.delete(key);
    await job;
  }
  workers -= 1;
}

const ownerMap = async (accounts) => {
  const users = await User.find({ _id: { $in: [...new Set(accounts.map((a) => String(a.owner)))] } })
    .select('name username role googleToken googleLogins')
    .lean();
  return new Map(users.map((u) => [String(u._id), u]));
};

// Cùng một tài khoản quảng cáo có thể được nhiều người thêm: gom theo ID.
const byActId = (accounts) => {
  const groups = new Map();
  for (const a of accounts) groups.set(a.actId, [...(groups.get(a.actId) || []), a]);
  return [...groups.values()];
};

function refreshStale(groups, owners, docs, maxAge, options) {
  for (const group of groups) {
    const newest = Math.max(0, ...group.map((a) => new Date(docs.get(String(a._id))?.checkedAt || 0).getTime()));
    if (Date.now() - newest < maxAge) continue;
    // Ưu tiên người đã kết nối Google và lần đọc trước không lỗi.
    const rank = (a) => (loginFor(owners.get(String(a.owner)), a)?.token ? 0 : 2) + (docs.get(String(a._id))?.error ? 1 : 0);
    enqueue([...group].sort((a, b) => rank(a) - rank(b))[0], owners, options);
  }
}

const docMap = async (accounts) => {
  const docs = await AccountBudget.find({ account: { $in: accounts.map((a) => a._id) } }).lean();
  return new Map(docs.map((d) => [String(d.account), d]));
};

export function accountRow(group, docs, owners, now = vnTime()) {
  const time = (a) => new Date(docs.get(String(a._id))?.checkedAt || 0).getTime();
  const score = (a) => {
    const d = docs.get(String(a._id));
    return d?.budgets?.length ? (d.error ? 2 : 3) : d ? 1 : 0;
  };
  const account = [...group].sort((a, b) => score(b) - score(a) || time(b) - time(a))[0];
  const doc = docs.get(String(account._id));
  const budgets = [...(doc?.budgets || [])].sort((a, b) => b.start.localeCompare(a.start));
  const budget = currentBudget(budgets, now);
  const fromGoogle = topupsFromProposals(doc?.proposals || []);
  const topups = (fromGoogle.length ? fromGoogle : doc?.log || []).map(({ at, amount: value, total, name, kind }) => ({ at, amount: value, total, name, kind }));
  return {
    id: String(account._id),
    actId: account.actId,
    name: account.name || account.actId,
    currency: account.currency || 'VND',
    owners: group.map((a) => {
      const user = owners.get(String(a.owner));
      return { id: String(a.owner), name: user?.name || user?.username || '—' };
    }),
    budget: budget && {
      ...budget,
      remaining: budget.limit === null ? null : budget.limit - budget.spent,
      pct: budget.limit ? (budget.spent / budget.limit) * 100 : null,
    },
    budgets: budgets.map(({ id, name, status, limit, spent, start, end }) => ({ id, name, status, limit, spent, start, end })),
    topups: topups.sort((a, b) => b.at.localeCompare(a.at)),
    topupSource: fromGoogle.length ? 'google' : 'observed',
    // Số của hôm trước thì không hiện thành "hôm nay".
    today: doc?.today?.day === now.slice(0, 10) ? doc.today : null,
    days: doc?.days || [],
    ticks: (doc?.ticks || []).filter((t) => t.at.startsWith(now.slice(0, 10))),
    checkedAt: doc?.checkedAt || null,
    error: doc?.error || '',
    loading: group.some((a) => queued.has(String(a._id)) || inflight.has(String(a._id))),
  };
}

// Admin xem tất cả (đang "xem như" ai thì theo người đó); người khác chỉ xem tài khoản của chính mình.
export function budgetScope(actor, user) {
  const viewing = String(actor._id) !== String(user._id);
  if (actor.role === 'admin') return { filter: viewing ? { owner: user._id } : {}, ownOnly: false };
  return { filter: { owner: actor._id }, ownOnly: viewing };
}

export async function accountBudgetReport({ user, actor, force = false }) {
  const { filter, ownOnly } = budgetScope(actor, user);
  const accounts = await AdAccount.find({ ...filter, platform: 'google' }).lean();
  const owners = await ownerMap(accounts);
  const docs = await docMap(accounts);
  const groups = byActId(accounts);
  const minutes = Math.max(await googleMinutes(), 10);
  refreshStale(groups, owners, docs, force ? 60000 : minutes * 60000, { forceHistory: force });
  const excluded = new Set((await BudgetExclusion.find().lean()).map((e) => e.actId));
  const rows = groups.map((group) => accountRow(group, docs, owners)).map((r) => ({ ...r, excluded: excluded.has(r.actId) }));
  return { rows, refreshing: rows.filter((r) => r.loading).length, minutes, ownOnly, canExclude: (actor ?? user).role === 'admin' };
}

/** Bỏ tài khoản khỏi số tổng, hoặc tính lại. */
export async function setBudgetExcluded(actId, excluded, by) {
  if (!(await AdAccount.exists({ actId, platform: 'google' }))) return false;
  if (excluded) await BudgetExclusion.updateOne({ actId }, { $set: { by } }, { upsert: true });
  else await BudgetExclusion.deleteOne({ actId });
  return true;
}

// Chạy nền mỗi 15 phút, tài khoản quá 1 giờ chưa đọc thì đọc lại: để ghi được giờ nạp dù không ai mở trang.
export function watchAccountBudgets() {
  const tick = async () => {
    if (!config.googleClientId) return;
    const accounts = await AdAccount.find({ platform: 'google' }).lean();
    if (!accounts.length) return;
    const owners = await ownerMap(accounts);
    const connected = accounts.filter((a) => loginFor(owners.get(String(a.owner)), a)?.token);
    refreshStale(byActId(connected), owners, await docMap(connected), 3600000);
  };
  const run = () => tick().catch((err) => console.warn('Đọc ngân sách tài khoản lỗi:', err.message));
  setTimeout(run, 60000);
  setInterval(run, 15 * 60000);
}
