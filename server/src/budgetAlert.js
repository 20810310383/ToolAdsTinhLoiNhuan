import { Adset, AdAccount, AppSetting, Campaign, User } from './models.js';
import { b, esc, LINE, money, sendTelegram, tokenOf } from './notify.js';
import { mailReady, sendMail } from './mail.js';
import { googleMailHtml, googleMessages, googleSubject } from './budgetGoogle.js';

export const DEFAULT_LIMIT = 10_000_000;
// Google Ads có hạn mức riêng cho ngân sách chiến dịch.
export const DEFAULT_GOOGLE_LIMIT = 20_000_000;
/** Hạn mức áp cho tài khoản theo nền tảng. */
export const limitFor = (account, { limit, googleLimit }) => (account?.platform === 'google' ? googleLimit ?? limit : limit);
// Telegram nhận tối đa 4096 ký tự một tin, chừa chỗ cho dòng giờ ở cuối.
const MAX_CHARS = 3600;
// Số phút giữa hai lần nhắc khi vẫn còn vượt: 0 = không nhắc lại, 1 = mỗi lần dò.
export const REPEATS = [0, 1, 5, 10, 30, 60];
// Vòng dò không chạy đúng từng giây, đến sớm chừng này vẫn coi là tới lượt nhắc.
const EARLY_MS = 45000;
// Lần gần nhất lấy được trạng thái + ngân sách của từng tài khoản (id → mốc thời gian).
export const fetchedAt = new Map();

/** Ngân sách quy ra đồng. Tài khoản VNĐ giữ nguyên số đã cài (không cộng thuế), ngoại tệ nhân tỷ giá của tài khoản. */
export const budgetVnd = (budget, account) => {
  const foreign = account?.currency && String(account.currency).toUpperCase() !== 'VND';
  return (budget || 0) * (foreign ? account.spendFactor || 1 : 1);
};

/** Đã xóa hoặc lưu trữ thì không bật lại được nên không cảnh báo; đang tắt thì vẫn báo. */
export const isGone = (status) => status === 'DELETED' || status === 'ARCHIVED';

/** Trạng thái lấy từ Meta/Google → các trường lưu vào chiến dịch hoặc nhóm. `unit`: số chia để ra tiền thật. */
export function statusFields(s, unit = 1) {
  const lifetime = !s.daily && s.lifetime > 0;
  return { status: s.status, budget: (lifetime ? s.lifetime : s.daily) / unit, budgetType: s.daily ? 'daily' : lifetime ? 'lifetime' : '' };
}

/**
 * Trường lưu cho chiến dịch. `ownBudget`: Meta/Google trả ngân sách ngay trên chiến dịch (không phải số cộng từ các nhóm),
 * khi đó ngân sách cũ còn sót ở nhóm (vd nhóm đã xóa) không được che mất cảnh báo của chiến dịch.
 */
export function campaignFields(s, unit = 1) {
  const f = statusFields(s, unit);
  return { ...f, ownBudget: f.budget > 0 };
}

/**
 * Mục (đang chạy hay đang tắt) mà ngân sách vượt hạn mức, để lưu ngay cả khi vừa tạo và chưa tiêu đồng nào
 * (bình thường chiến dịch, nhóm chỉ được lưu khi đã có số liệu). Kèm chiến dịch chứa các nhóm đó để tin nhắn có tên.
 */
export function overToSave({ campaigns = new Map(), adsets = new Map(), unit = 1, account, limit }) {
  const over = (s) => !isGone(s.status) && budgetVnd(statusFields(s, unit).budget, account) > limit;
  const overAdsets = [...adsets].filter(([, s]) => s.campaignId && over(s));
  const parents = new Set(overAdsets.map(([, s]) => s.campaignId));
  return {
    adsets: overAdsets.map(([adsetId, s]) => ({ adsetId, campaignId: s.campaignId, name: s.name, ...statusFields(s, unit) })),
    campaigns: [...campaigns].filter(([id, s]) => parents.has(id) || over(s)).map(([campaignId, s]) => ({ campaignId, name: s.name, ...campaignFields(s, unit) })),
  };
}

/** Khóa `tài khoản:chiến dịch` của những chiến dịch đặt ngân sách ở nhóm (số ở chiến dịch chỉ là tổng cộng lại). */
export const campaignsWithAdsetBudget = (adsets) =>
  new Set(adsets.filter((a) => a.budget > 0).map((a) => `${a.account}:${a.campaignId}`));

/**
 * Các nhóm QC (hoặc chiến dịch, nếu ngân sách đặt ở chiến dịch) có ngân sách lớn hơn hạn mức, kể cả đang tắt.
 * Hai người cùng thêm một tài khoản quảng cáo thì gộp thành một mục, ghi đủ tên cả hai.
 */
export function findOver({ adsets, campaigns, accounts, limit, googleLimit }) {
  const accountOf = new Map(accounts.map((a) => [String(a._id), a]));
  const campaignOf = new Map(campaigns.map((c) => [`${c.account}:${c.campaignId}`, c]));
  const byAdset = campaignsWithAdsetBudget(adsets);
  const found = new Map();
  const add = (level, doc, campaign, off) => {
    const account = accountOf.get(String(doc.account));
    if (!account || !(doc.budget > 0)) return;
    const vnd = budgetVnd(doc.budget, account);
    const max = limitFor(account, { limit, googleLimit });
    if (!(max > 0) || vnd <= max) return;
    const key = level === 'adset' ? `a_${doc.adsetId}` : `c_${doc.campaignId}`;
    const same = found.get(key);
    if (same) {
      same.accounts.push(String(account._id));
      if (!same.owners.some((o) => String(o?._id) === String(account.owner?._id))) same.owners.push(account.owner);
      return;
    }
    found.set(key, {
      key, level, off, vnd, limit: max, budget: doc.budget, budgetType: doc.budgetType, currency: account.currency || 'VND',
      adset: level === 'adset' ? doc.name || doc.adsetId : '', adsetId: level === 'adset' ? doc.adsetId : '',
      campaign: campaign?.name || doc.campaignId, campaignId: doc.campaignId,
      account: account.name, actId: account.actId, platform: account.platform, owners: [account.owner], accounts: [String(account._id)],
    });
  };
  for (const s of adsets) {
    const campaign = campaignOf.get(`${s.account}:${s.campaignId}`);
    if (campaign?.ownBudget) continue;
    if (isGone(s.status) || isGone(campaign?.status)) continue;
    add('adset', s, campaign, s.status !== 'ACTIVE' || Boolean(campaign?.status && campaign.status !== 'ACTIVE'));
  }
  for (const c of campaigns) {
    if (!isGone(c.status) && (c.ownBudget || !byAdset.has(`${c.account}:${c.campaignId}`))) add('campaign', c, c, c.status !== 'ACTIVE');
  }
  return [...found.values()].sort((x, y) => y.vnd - x.vnd);
}

const PLATFORM = { facebook: 'Facebook', google: 'Google Ads', zalo: 'Zalo' };
export const cut = (t, n = 200) => (String(t).length > n ? `${String(t).slice(0, n)}…` : String(t));
export const stateText = (item) => (item.off ? '⏸ Đang tắt' : '🟢 Đang chạy');
export const person = (u) => (!u ? 'Chưa gán người dùng' : u.name && u.name !== u.username ? `${u.name} (${u.username})` : u.username);

const isCampaign = (item) => item.level === 'campaign';
const kindName = (item) => (isCampaign(item) ? 'CHIẾN DỊCH' : 'NHÓM QC');
const kindIcon = (item) => (isCampaign(item) ? '📁' : '📂');
const perOf = (item) => (item.budgetType === 'lifetime' ? 'trọn đời' : 'ngày');
const platformName = (item) => PLATFORM[item.platform] || item.platform || 'Facebook';
export const overText = (item, limit) => {
  const ratio = item.vnd / limit;
  return ratio >= 2 ? `gấp ${ratio.toLocaleString('vi-VN', { maximumFractionDigits: 1 })} lần hạn mức` : `hơn ${Math.max(1, Math.round((ratio - 1) * 100))}%`;
};
/** "2 chiến dịch · 1 nhóm QC" */
const countText = (items) => {
  const campaigns = items.filter(isCampaign).length;
  return [campaigns && `${campaigns} chiến dịch`, items.length - campaigns && `${items.length - campaigns} nhóm QC`].filter(Boolean).join(' · ');
};

/** Một mục trong tin nhắn: loại (chiến dịch hay nhóm), tên, ba con số tiền, rồi người chạy và mã. */
export function itemText(item, limit) {
  const origin = item.currency.toUpperCase() !== 'VND' ? ` (${item.budget.toLocaleString('vi-VN')} ${esc(item.currency)})` : '';
  return [
    `${kindIcon(item)} <b>NGÂN SÁCH ${kindName(item)}</b>  |  ${stateText(item)}`,
    b(cut(isCampaign(item) ? item.campaign : item.adset)),
    isCampaign(item) ? '<i>Ngân sách dùng chung cho các nhóm trong chiến dịch</i>' : `Thuộc chiến dịch: ${esc(cut(item.campaign))}`,
    `<blockquote>💰 Đang cài: <b>${money(item.vnd)}/${perOf(item)}</b>${origin}`,
    `🚫 Hạn mức: ${money(limit)}`,
    `🔺 Vượt: <b>+${money(item.vnd - limit)}</b> (${overText(item, limit)})</blockquote>`,
    `👤 Người chạy: ${b(item.owners.map(person).join(', '))}`,
    `💼 Tài khoản QC: ${esc(cut(item.account))} · ${esc(platformName(item))}`,
    '',
    `🆔 Tài khoản: <code>${esc(item.actId)}</code>`,
    `🆔 Chiến dịch: <code>${esc(item.campaignId)}</code>`,
    ...(item.adsetId ? [`🆔 Nhóm QC: <code>${esc(item.adsetId)}</code>`] : []),
  ].join('\n');
}

/** Một thẻ trong mail cảnh báo. Mail chỉ nhận CSS viết thẳng vào thẻ và chia cột bằng table. */
function mailCard(item, limit, color) {
  const origin = item.currency.toUpperCase() !== 'VND' ? `<div style="font-size:12px;color:#8a8f98">${item.budget.toLocaleString('vi-VN')} ${esc(item.currency)}</div>` : '';
  const [kindColor, kindBg] = isCampaign(item) ? ['#531dab', '#f4edff'] : ['#0958d9', '#e6f4ff'];
  const [stateColor, stateBg] = item.off ? ['#595959', '#f0f0f0'] : ['#237804', '#ecf9e4'];
  const pill = (text, tone, bg) => `<span style="display:inline-block;margin:0 6px 6px 0;padding:4px 12px;border-radius:20px;background:${bg};color:${tone};font-size:12px;font-weight:bold">${text}</span>`;
  const row = (label, value) => `<tr><td width="100" valign="top" style="padding:4px 0;color:#8a8f98">${label}</td><td style="padding:4px 0;color:#1f2329">${value}</td></tr>`;
  const ids = [['Tài khoản', item.actId], ['Chiến dịch', item.campaignId], ['Nhóm QC', item.adsetId]]
    .filter(([, id]) => id).map(([label, id]) => `${label}: ${esc(id)}`).join(' &nbsp;·&nbsp; ');
  return `<div style="margin:0 0 18px;border:1px solid #dfe2e8;border-top:4px solid ${kindColor};border-radius:12px;padding:16px">
<div>${pill(`NGÂN SÁCH ${kindName(item)}`, kindColor, kindBg)}${pill(stateText(item), stateColor, stateBg)}</div>
<div style="font-size:18px;font-weight:bold;line-height:1.35;color:#1f2329;margin-top:4px">${esc(cut(isCampaign(item) ? item.campaign : item.adset))}</div>
<div style="font-size:13px;color:#6b7079;margin-top:2px">${isCampaign(item) ? 'Ngân sách dùng chung cho các nhóm trong chiến dịch' : `Thuộc chiến dịch: <b style="color:#1f2329">${esc(cut(item.campaign))}</b>`}</div>
<div style="margin:14px 0;padding:14px 16px;background:#fff1f0;border:1px solid #ffccc7;border-radius:10px">
<div style="font-size:12px;color:#6b7079">Đang cài / ${perOf(item)}</div>
<div style="font-size:28px;font-weight:bold;line-height:1.3;color:${color}">${money(item.vnd)}</div>${origin}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:10px;border-top:1px solid #ffccc7;font-size:13px;line-height:1.5"><tr>
<td width="45%" valign="top" style="padding-top:10px;color:#6b7079">Hạn mức<div style="font-size:16px;font-weight:bold;color:#1f2329">${money(limit)}</div></td>
<td valign="top" style="padding-top:10px;color:#6b7079">Vượt (${overText(item, limit)})<div style="font-size:16px;font-weight:bold;color:${color}">+${money(item.vnd - limit)}</div></td>
</tr></table>
</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font-size:13px;line-height:1.5">
${row('Người chạy', `<b>${esc(item.owners.map(person).join(', '))}</b>`)}
${row('Tài khoản QC', `${esc(cut(item.account))} · ${esc(platformName(item))}`)}
</table>
<div style="margin-top:8px;padding-top:8px;border-top:1px dashed #e6e8ec;font-size:11px;color:#a0a5ad">${ids}</div>
</div>`;
}

/** Nội dung HTML của mail cảnh báo, cùng dữ liệu với tin Telegram. */
export function budgetMailHtml(items, limit, { again = false, test = false } = {}) {
  const color = again ? '#d46b08' : '#cf1322';
  const title = again ? 'Vẫn còn vượt hạn mức ngân sách' : 'Cảnh báo vượt hạn mức ngân sách';
  return `<div style="background:#f0f2f5;padding:24px 12px;font-family:Arial,Helvetica,sans-serif">
<table role="presentation" align="center" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;margin:0 auto;background:#ffffff;border-radius:16px;overflow:hidden">
<tr><td style="background:${color};padding:20px 24px;color:#ffffff">
<div style="font-size:19px;font-weight:bold">${title}</div>
<div style="font-size:13px;margin-top:4px">${countText(items)} đang cài quá hạn mức ${money(limit)}</div>
</td></tr>
<tr><td style="padding:20px 20px 8px">
${test ? '<div style="margin:0 0 14px;padding:10px 14px;background:#e6f4ff;border-radius:8px;font-size:13px;color:#0958d9">Đây là mail gửi thử, số liệu không có thật.</div>' : ''}
${items.map((item) => mailCard(item, limit, color)).join('\n')}
</td></tr>
<tr><td style="padding:0 24px 22px;font-size:13px;color:#4b5058;line-height:1.6">Kiểm tra lại ngay, nếu cài nhầm thì sửa ngân sách trong trình quản lý quảng cáo.</td></tr>
</table>
</div>`;
}

/** Gom các mục thành tin nhắn không quá dài. Trả về [{ text, items }]. */
export function budgetMessages(items, limit, again = false) {
  const chunks = [];
  let size = Infinity;
  for (const item of items) {
    const body = itemText(item, limit);
    if (size + body.length > MAX_CHARS) { chunks.push([]); size = 200; }
    chunks.at(-1).push({ item, body });
    size += body.length + 40;
  }
  let n = 0;
  return chunks.map((list) => ({
    items: list.map((x) => x.item),
    text: [
      again ? '🔁 <b>VẪN CÒN VƯỢT HẠN MỨC NGÂN SÁCH</b>' : '🚨 <b>CẢNH BÁO VƯỢT HẠN MỨC NGÂN SÁCH</b>',
      `Có <b>${countText(items)}</b> đang cài quá hạn mức <b>${money(limit)}</b>`,
      ...list.map((x) => { n += 1; return `${LINE}\n${items.length > 1 ? `<b>▶️ MỤC ${n}/${items.length}</b>\n` : ''}${x.body}`; }),
      LINE,
      '👉 Kiểm tra lại ngay, nếu cài nhầm thì sửa ngân sách trong trình quản lý quảng cáo.',
    ].join('\n'),
  }));
}

/**
 * Chia các mục đang vượt: `fresh` là mới vượt hoặc ngân sách đã đổi, `again` là đã báo nhưng tới lượt nhắc,
 * `keep` là những gì đã báo (`at`: lúc gửi gần nhất). `repeat` = 0 thì không nhắc.
 * Chỉ nhắc khi tài khoản đã lấy được số mới sau lần gửi trước, để không nhắc mãi theo số cũ (ví dụ token hỏng).
 */
export function splitSent(items, sent = {}, { repeat = 0, now = 0, fetched = new Map() } = {}) {
  const keep = {};
  const fresh = [];
  const again = [];
  for (const it of items) {
    const v = sent?.[it.key];
    const old = typeof v === 'number' ? { budget: v, at: 0 } : v; // bản trước chỉ lưu con số
    if (old?.budget !== it.budget) { fresh.push(it); continue; }
    keep[it.key] = old;
    if (repeat > 0 && now - old.at >= repeat * 60000 - EARLY_MS && it.accounts.some((id) => fetched.get(id) > old.at)) again.push(it);
  }
  return { fresh, again, keep };
}

/**
 * Dấu nhận biết "đã báo cho ai, ở đâu, theo mức nào". Đổi hạn mức, đổi bot, đổi Chat ID hoặc tắt rồi bật lại
 * thì dấu đổi theo, mọi mục đang vượt được báo lại. Chỉ dùng số id của bot, không chứa phần bí mật của token.
 */
export const sentMark = ({ limit, epoch, chatId, token }) => [limit, epoch || 0, chatId, String(token).split(':')[0]].join('|');

/** Các mục đã báo còn hiệu lực với dấu hiện tại. */
export const sentItems = (saved, mark) => (saved?.for === mark ? saved.items || {} : {});

export async function budgetSetting() {
  const s = await AppSetting.findOne({ key: 'budget' }).lean();
  return { enabled: Boolean(s?.enabled), limit: s?.limit ?? DEFAULT_LIMIT, googleLimit: s?.googleLimit ?? DEFAULT_GOOGLE_LIMIT, repeat: s?.repeat ?? 1, epoch: s?.epoch || 0, sent: s?.sent || {} };
}

/** Hạn mức đang áp dụng, hoặc null nếu chưa bật. */
export async function activeLimit(platform) {
  const s = await budgetSetting();
  const limit = limitFor({ platform }, s);
  return s.enabled && limit > 0 ? limit : null;
}

export const alertAdmins = () => User.find({ role: 'admin' }).sort('username');
export const hasTelegram = (u) => Boolean(u.tgToken && u.tgChatId);
export const hasMail = (u) => Boolean(u.alertEmail) && mailReady();
export const canReceive = (u) => hasTelegram(u) || hasMail(u);

export const mailSubject = (count, again = false) => `${again ? '🔁 Vẫn còn vượt' : '🚨 Vượt'} hạn mức ngân sách${count > 1 ? ` (${count} mục)` : ''}`;

/**
 * Các kênh nhận tin của một admin. Mỗi kênh có dấu "đã báo" riêng, nên kênh này lỗi không chặn kênh kia,
 * và kênh mới thêm (ví dụ vừa nhập mail) được báo ngay các mục đang vượt.
 */
function channelsOf(u, { limit, epoch }, google) {
  const list = [];
  // Google Ads đánh dấu "đã báo" riêng, đổi hạn mức bên này không làm bên kia báo lại.
  const suffix = google ? '_gg' : '';
  if (hasTelegram(u)) {
    const token = tokenOf(u);
    if (token) list.push({ name: 'Telegram', key: `${u._id}${suffix}`, mark: sentMark({ limit, epoch, chatId: u.tgChatId, token }), send: (m) => sendTelegram(token, u.tgChatId, m.text) });
    else console.warn(`Cảnh báo ngân sách ${u.username}: không đọc được token bot, hãy nhập lại token`);
  }
  if (hasMail(u)) {
    list.push({ name: 'mail', key: `${u._id}_mail${suffix}`, mark: [limit, epoch || 0, u.alertEmail].join('|'), send: (m, again) => sendMail(u.alertEmail, google ? googleSubject(m.items, again) : mailSubject(m.items.length, again), m.text, google ? googleMailHtml(m.items, { again }) : budgetMailHtml(m.items, limit, { again })) });
  }
  return list;
}

/** Gộp các lần gọi: đang chạy mà có số mới về thì chạy thêm đúng một lượt nữa, không bỏ sót và không gửi trùng. */
export function coalesce(fn) {
  let running = false;
  let again = false;
  return async () => {
    if (running) { again = true; return; }
    running = true;
    try {
      do { again = false; await fn(); } while (again);
    } finally {
      running = false;
    }
  };
}

/** Gọi ngay khi vừa lấy ngân sách của một tài khoản về (báo cáo tự cập nhật, bấm đồng bộ, vòng dò BUDGET_MINUTES) và khi admin lưu hạn mức. Báo cả trong giờ im lặng vì liên quan tới tiền. */
export const runBudgetAlerts = coalesce(sendBudgetAlerts);

// Nhắc lại chỉ làm ở cuối một vòng dò, để các mục còn vượt nằm chung một tin.
let remindDue = false;
export function remindBudgets() {
  remindDue = true;
  return runBudgetAlerts();
}

async function sendBudgetAlerts() {
  const remind = remindDue;
  remindDue = false;
  const { enabled, limit, googleLimit, repeat, epoch, sent } = await budgetSetting();
  if (!enabled) return;
  const admins = (await alertAdmins()).filter(canReceive);
  if (!admins.length) return;
  const accounts = await AdAccount.find({}, 'name actId platform currency spendFactor owner').populate('owner', 'name username').lean();
  const [adsets, campaigns] = await Promise.all([
    Adset.find({ budget: { $gt: 0 } }).lean(),
    Campaign.find({}, 'campaignId account name status budget budgetType ownBudget').lean(),
  ]);
  const items = findOver({ adsets, campaigns, accounts, limit, googleLimit });
  const groups = [
    { google: false, max: limit, items: items.filter((it) => it.platform !== 'google') },
    { google: true, max: googleLimit, items: items.filter((it) => it.platform === 'google') },
  ];
  for (const u of admins) {
    for (const { channel, group } of groups.flatMap((g) => channelsOf(u, { limit: g.max, epoch }, g.google).map((c) => ({ channel: c, group: g })))) {
      const { key, mark } = channel;
      const { fresh, again, keep } = splitSent(group.items, sentItems(sent[key], mark), { repeat: remind ? repeat : 0, now: Date.now(), fetched: fetchedAt });
      try {
        for (const [list, repeated] of [[fresh, false], [again, true]]) {
          for (const m of (group.google ? googleMessages(list, repeated) : budgetMessages(list, group.max, repeated))) {
            await channel.send(m, repeated);
            for (const it of m.items) keep[it.key] = { budget: it.budget, at: Date.now() };
            console.log(`Cảnh báo ngân sách: đã ${repeated ? 'nhắc lại' : 'gửi'} ${m.items.length} mục cho ${u.username} qua ${channel.name}`);
          }
        }
      } catch (err) {
        // Tin chưa gửi được thì không ghi là đã báo, lần dò sau gửi lại.
        console.warn(`Cảnh báo ngân sách ${u.username} (${channel.name}): ${String(err.message).replace(/bot\d+:[\w-]+/g, 'bot***')}`);
      } finally {
        const next = { for: mark, items: keep };
        if (JSON.stringify(next) !== JSON.stringify(sent[key])) await AppSetting.updateOne({ key: 'budget' }, { $set: { [`sent.${key}`]: next } });
      }
    }
  }
}
