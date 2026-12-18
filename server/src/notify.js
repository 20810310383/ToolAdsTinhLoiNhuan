import { config } from './config.js';
import { loadCare, loadPriceSheet } from './data.js';
import { today } from './dates.js';
import { User } from './models.js';
import { decrypt } from './secret.js';

const fmt = (n) => Math.round(n).toLocaleString('vi-VN');
const money = (n) => `${fmt(n)}đ`;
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
    const lines = [`🎯 +${g.added} lead · Mã ${code || '(chưa gắn mã)'}`, `Nhóm QC: ${g.sets.slice(0, 5).join(', ')}${g.sets.length > 5 ? ` … (+${g.sets.length - 5} nhóm)` : ''}`];
    let today = `Hôm nay: ${leads} lead, chi ${money(spend)}`;
    if (price != null) today += `, giá số ${money(price)}`;
    lines.push(today);
    if (breakeven != null && price != null) lines.push(`Hòa vốn ${money(breakeven)} → ${price <= breakeven ? 'lãi' : 'lỗ'} ${money(Math.abs(breakeven - price))}/lead`);
    messages.push(lines.join('\n'));
  }
  return { messages, next };
}

/** Tóm tắt cuối ngày từ bảng Care (theo mã) và bảng nhóm quảng cáo. */
export function summaryMessage(date, careRows, adsetRows) {
  const spend = careRows.reduce((s, r) => s + r.spend, 0);
  const leads = careRows.reduce((s, r) => s + r.leads, 0);
  const profit = careRows.reduce((s, r) => s + (r.profit ?? 0), 0);
  const known = careRows.some((r) => r.profit != null);
  const lines = [`📊 Tóm tắt ${date}`, `Chi tiêu ${money(spend)} · ${leads} lead${leads ? ` · giá số ${money(spend / leads)}` : ''}`];
  if (known) lines.push(`${profit >= 0 ? '✅ Lãi' : '🔻 Lỗ'} ${money(Math.abs(profit))} (các mã đã có hòa vốn)`);
  const scored = adsetRows.filter((r) => r.breakeven != null && r.spend > 0)
    .map((r) => ({ name: r.name, code: r.code, profit: Math.round(r.breakeven * r.leads - r.spend) }));
  const top = [...scored].filter((x) => x.profit > 0).sort((a, b) => b.profit - a.profit).slice(0, 3);
  const bad = [...scored].filter((x) => x.profit < 0).sort((a, b) => a.profit - b.profit).slice(0, 3);
  const row = (x) => `• ${x.code || '?'} · ${x.name}: ${signed(x.profit)}`;
  if (top.length) lines.push('', 'Top lãi:', ...top.map(row));
  if (bad.length) lines.push('', 'Top lỗ:', ...bad.map(row));
  if (!careRows.length) lines.push('Hôm nay chưa có số liệu.');
  return lines.join('\n');
}

/** Giờ Việt Nam dạng 14:05 19/12/2026. */
export const vnStamp = (now = new Date()) => new Intl.DateTimeFormat('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric', hour12: false }).format(now);

export async function sendTelegram(token, chatId, text) {
  text = `${text}\n\n🕐 ${vnStamp()}`;
  const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: chatId, text, disable_web_page_preview: true }),
    signal: AbortSignal.timeout(15000),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || !body.ok) throw new Error(body.description || `Telegram trả mã ${res.status}`);
}

const tokenOf = (u) => { try { return decrypt(u.tgToken, config.jwtSecret); } catch { return ''; } };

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
