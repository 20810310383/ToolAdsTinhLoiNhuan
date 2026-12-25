import { config } from './config.js';
import { loadCare, loadPriceSheet } from './data.js';
import { today } from './dates.js';
import { User } from './models.js';
import { decrypt } from './secret.js';

export const fmt = (n) => Math.round(n).toLocaleString('vi-VN');
export const money = (n) => `${fmt(n)}đ`;
// Telegram parse_mode HTML: chỉ cần escape 3 ký tự này.
export const esc = (t) => String(t ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
export const b = (t) => `<b>${esc(t)}</b>`;
export const LINE = '━━━━━━━━━━━━━━';
const signed = (n) => `${n >= 0 ? '+' : '−'}${money(Math.abs(n))}`;

export const vnHour = (now = new Date()) =>
  Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', hourCycle: 'h23' }).format(now));

/** Giờ `h` có nằm trong khoảng im lặng [from, to) không (qua nửa đêm cũng được). */
export function inQuiet(h, from, to) {
  if (from == null || to == null || from === to) return false;
  return from < to ? h >= from && h < to : h >= from || h < to;
}

const keyOf = (r) => `a_${r.adsetId}`;

/**
 * So số lead hôm nay với lần trước, gom theo mã sản phẩm.
 * `prev` là bản ghi nhớ { date, leads: { a_<adsetId>: số } } hoặc null.
 * Trả về { messages, next }: next luôn là số lead hiện tại (lần đầu chỉ ghi mốc, không báo).
 */
export function leadMessages(rows, prev, date, codes = []) {
  const next = { date, leads: {} };
  for (const r of rows) next.leads[keyOf(r)] = r.leads;
  if (!prev || prev.date !== date) return { messages: [], next };
  const byCode = new Map();
  for (const r of rows) {
    const before = prev.leads?.[keyOf(r)] ?? 0;
    if (r.leads <= before) continue;
    if (codes.length && !codes.includes(r.code)) continue;
    if (!byCode.has(r.code)) byCode.set(r.code, { added: 0, sets: [] });
    const g = byCode.get(r.code);
    g.added += r.leads - before;
    g.sets.push(`${r.name} (+${r.leads - before})`);
  }
  const messages = [];
  for (const [code, g] of byCode) {
    const same = rows.filter((r) => r.code === code);
    const spend = same.reduce((s, r) => s + r.spend, 0);
    const leads = same.reduce((s, r) => s + r.leads, 0);
    const breakeven = same.find((r) => r.breakeven != null)?.breakeven ?? null;
    const price = leads ? Math.round(spend / leads) : null;
    const lines = [`🎯 ${b(`+${g.added} lead · Mã ${code || '(chưa gắn mã)'}`)}`, LINE, '📢 Nhóm quảng cáo:', ...g.sets.slice(0, 5).map((x) => `   • ${esc(x)}`)];
    if (g.sets.length > 5) lines.push(`   … và ${g.sets.length - 5} nhóm khác`);
    lines.push('', `📈 Hôm nay: ${b(`${leads} lead`)} · chi ${b(money(spend))}`);
    if (price != null) lines.push(`💰 Giá số: ${b(money(price))}`);
    if (breakeven != null && price != null) lines.push(`🎚 Hòa vốn: ${money(breakeven)} → ${price <= breakeven ? '✅ lãi' : '🔻 lỗ'} ${b(`${money(Math.abs(breakeven - price))}/lead`)}`);
    messages.push(lines.join('\n'));
  }
  return { messages, next };
}

const OVER_MIN_LEADS = 2; // ít nhất 2 lead hôm nay mới đánh giá, tránh báo oan khi mới có 1 lead
const OVER_REPEAT_MS = 3 * 3600 * 1000; // còn vượt thì nhắc lại sau 3 giờ

/**
 * Cảnh báo giá số hôm nay (theo mã sản phẩm) vượt hòa vốn.
 * `prev` là { date, at: { <mã>: thời điểm đã báo (ms) } } hoặc null. Trả về { messages, next }.
 * Báo khi mới vượt, nhắc lại sau 3 giờ nếu còn vượt, và báo khi đã về dưới hòa vốn.
 */
export function overMessages(rows, prev, date, codes = [], nowMs = Date.now()) {
  const at = prev && prev.date === date ? { ...prev.at } : {};
  const next = { date, at };
  const messages = [];
  const codeList = [...new Set(rows.map((r) => r.code))];
  for (const code of codeList) {
    if (codes.length && !codes.includes(code)) continue;
    const same = rows.filter((r) => r.code === code);
    const breakeven = same.find((r) => r.breakeven != null)?.breakeven ?? null;
    const spend = same.reduce((s, r) => s + r.spend, 0);
    const leads = same.reduce((s, r) => s + r.leads, 0);
    if (breakeven == null || leads < OVER_MIN_LEADS) continue;
    const price = Math.round(spend / leads);
    const label = code || '(chưa gắn mã)';
    const was = at[code];
    if (price > breakeven) {
      if (was && nowMs - was < OVER_REPEAT_MS) continue;
      at[code] = nowMs;
      messages.push([`⚠️ ${b(`Giá số vượt hòa vốn · Mã ${label}`)}`, LINE, `💰 Giá số: ${b(money(price))}`, `🎚 Hòa vốn: ${money(breakeven)}`, `🔻 Vượt: ${b(`${money(price - breakeven)}/lead`)}`, '', `📈 Hôm nay: ${leads} lead · chi ${money(spend)}`, `💸 Lỗ khoảng: ${b(money(Math.round((price - breakeven) * leads)))}`].join('\n'));
    } else if (was) {
      delete at[code];
      messages.push([`✅ ${b(`Giá số đã về dưới hòa vốn · Mã ${label}`)}`, LINE, `💰 Giá số: ${b(money(price))}`, `🎚 Hòa vốn: ${money(breakeven)}`].join('\n'));
    }
  }
  return { messages, next };
}

const NOLEAD_MIN_SPEND = 100000; // mã chưa có hòa vốn: chi từ 100.000đ mà 0 lead thì báo

/**
 * Nhóm quảng cáo hôm nay đã chi từ mức hòa vốn của mã (hoặc 100.000đ nếu chưa có) mà chưa ra lead nào.
 * `prev` là { date, ids: { a_<adsetId>: true } } hoặc null. Mỗi nhóm chỉ báo một lần trong ngày.
 */
export function noLeadMessages(rows, prev, date, codes = []) {
  const ids = prev && prev.date === date ? { ...prev.ids } : {};
  const byCode = new Map();
  for (const r of rows) {
    if (r.leads > 0 || ids[keyOf(r)]) continue;
    if (codes.length && !codes.includes(r.code)) continue;
    if (r.spend < (r.breakeven ?? NOLEAD_MIN_SPEND)) continue;
    ids[keyOf(r)] = true;
    if (!byCode.has(r.code)) byCode.set(r.code, []);
    byCode.get(r.code).push(r);
  }
  const messages = [];
  for (const [code, list] of byCode) {
    const total = list.reduce((s, r) => s + r.spend, 0);
    const shown = list.slice(0, 5).map((r) => `   • ${esc(r.name)}: chi ${b(money(r.spend))}`);
    if (list.length > 5) shown.push(`   … và ${list.length - 5} nhóm khác`);
    messages.push([`💸 ${b(`Chi tiêu chưa ra lead · Mã ${code || '(chưa gắn mã)'}`)}`, LINE, '📢 Nhóm quảng cáo:', ...shown, '', `💰 Tổng đã chi: ${b(money(total))} · 0 lead hôm nay`, '👉 Nên kiểm tra hoặc tắt các nhóm này.'].join('\n'));
  }
  return { messages, next: { date, ids } };
}

/** Tóm tắt cuối ngày từ bảng Care (theo mã) và bảng nhóm quảng cáo. */
export function summaryMessage(date, careRows, adsetRows) {
  const spend = careRows.reduce((s, r) => s + r.spend, 0);
  const leads = careRows.reduce((s, r) => s + r.leads, 0);
  const profit = careRows.reduce((s, r) => s + (r.profit ?? 0), 0);
  const known = careRows.some((r) => r.profit != null);
  const lines = [`📊 ${b(`Tóm tắt ngày ${date}`)}`, LINE, `💸 Chi tiêu: ${b(money(spend))}`, `🎯 Lead: ${b(leads)}${leads ? ` · giá số ${money(spend / leads)}` : ''}`];
  if (known) lines.push(`${profit >= 0 ? '✅ Lãi' : '🔻 Lỗ'}: ${b(money(Math.abs(profit)))} (các mã đã có hòa vốn)`);
  const scored = adsetRows.filter((r) => r.breakeven != null && r.spend > 0)
    .map((r) => ({ name: r.name, code: r.code, profit: Math.round(r.breakeven * r.leads - r.spend) }));
  const top = [...scored].filter((x) => x.profit > 0).sort((a, b) => b.profit - a.profit).slice(0, 3);
  const bad = [...scored].filter((x) => x.profit < 0).sort((a, b) => a.profit - b.profit).slice(0, 3);
  const row = (x) => `   • ${esc(x.code || '?')} · ${esc(x.name)}: ${b(signed(x.profit))}`;
  if (top.length) lines.push('', '🏆 Top lãi:', ...top.map(row));
  if (bad.length) lines.push('', '⚠️ Top lỗ:', ...bad.map(row));
  if (!careRows.length) lines.push('', 'Hôm nay chưa có số liệu.');
  return lines.join('\n');
}

/** Giờ Việt Nam dạng 14:05 19/12/2026. */
export const vnStamp = (now = new Date()) => new Intl.DateTimeFormat('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric', hour12: false }).format(now);

// Chỉ gồm lỗi xảy ra khi chưa nối được tới máy chủ (tin chắc chắn chưa đi), nên gửi lại không bị trùng tin.
const NOT_SENT = ['ETIMEDOUT', 'UND_ERR_CONNECT_TIMEOUT', 'ENOTFOUND', 'EAI_AGAIN', 'ECONNREFUSED', 'ENETUNREACH', 'EHOSTUNREACH'];

async function postRetry(url, init, wait) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await fetch(url, { ...init, signal: AbortSignal.timeout(15000) });
    } catch (err) {
      const code = err.cause?.code;
      if (attempt < 3 && NOT_SENT.includes(code)) await new Promise((r) => setTimeout(r, wait * attempt));
      else throw new Error(`Không gọi được Telegram (${code || err.name}: ${err.message})`, { cause: err });
    }
  }
}

export async function sendTelegram(token, chatId, text, wait = 2000) {
  text = `${text}\n\n🕐 <i>${vnStamp()}</i>`;
  const res = await postRetry(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: chatId, text, parse_mode: 'HTML', disable_web_page_preview: true }),
  }, wait);
  const body = await res.json().catch(() => ({}));
  if (!res.ok || !body.ok) throw new Error(body.description || `Telegram trả mã ${res.status}`);
}

export const tokenOf = (u) => { try { return decrypt(u.tgToken, config.jwtSecret); } catch { return ''; } };

/** Gọi sau mỗi lần đồng bộ: báo lead mới (gom theo phút) và tóm tắt cuối ngày. */
export async function runNotifications(now = new Date()) {
  const users = await User.find({ tgEnabled: true, tgToken: { $ne: '' }, tgChatId: { $ne: '' } });
  const date = today();
  const hour = vnHour(now);
  for (const u of users) {
    try {
      const token = tokenOf(u);
      if (!token) continue;
      const state = u.tgState || {};
      const quiet = inQuiet(hour, u.tgQuietFrom, u.tgQuietTo);
      const rows = (await loadPriceSheet({ date, ownerId: u._id })).rows;
      const { messages, next } = leadMessages(rows, state.leadDate === date ? { date, leads: state.leads } : null, date, u.tgCodes || []);
      const patch = {};
      if (!quiet) {
        for (const m of messages) await sendTelegram(token, u.tgChatId, m);
        patch.leadDate = next.date; patch.leads = next.leads;
      } else if (state.leadDate !== date) {
        patch.leadDate = next.date; patch.leads = next.leads;
      }
      if (u.tgAlertOver !== false && !quiet) {
        const o = overMessages(rows, state.overDate === date ? { date, at: state.over } : null, date, u.tgCodes || [], now.getTime());
        for (const m of o.messages) await sendTelegram(token, u.tgChatId, m);
        patch.overDate = date; patch.over = o.next.at;
      }
      if (u.tgAlertNoLead !== false && !quiet) {
        const n = noLeadMessages(rows, state.noLeadDate === date ? { date, ids: state.noLead } : null, date, u.tgCodes || []);
        for (const m of n.messages) await sendTelegram(token, u.tgChatId, m);
        patch.noLeadDate = date; patch.noLead = n.next.ids;
      }
      const sh = u.tgSummaryHour;
      if (sh != null && sh >= 0 && hour >= sh && state.summaryDate !== date) {
        const care = (await loadCare({ date, ownerId: u._id })).rows;
        await sendTelegram(token, u.tgChatId, summaryMessage(date, care, rows));
        patch.summaryDate = date;
      }
      if (Object.keys(patch).length) {
        await User.updateOne({ _id: u._id }, { $set: { tgState: { ...state, ...patch } } });
      }
    } catch (err) {
      console.warn(`Telegram ${u.username}: ${String(err.message).replace(/bot\d+:[\w-]+/g, 'bot***')}`);
    }
  }
}
