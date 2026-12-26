// Lời văn cảnh báo ngân sách riêng cho Google Ads (tin Telegram và mail). Việc dò và gửi nằm ở budgetAlert.js.
import { b, esc, LINE, money } from './notify.js';
import { cut, overText, person, stateText } from './budgetAlert.js';

const MAX_CHARS = 3600;
const ADS_URL = 'https://ads.google.com/aw/campaigns';
// Google được tiêu tối đa 2 lần ngân sách ngày trong một ngày, và 30,4 lần trong một tháng.
const DAY_FACTOR = 2;
const MONTH_FACTOR = 30.4;

/** Mã khách hàng viết như trên giao diện Google Ads: 123-456-7890. */
export const customerId = (actId) => {
  const digits = String(actId || '').replace(/\D/g, '');
  return digits.length === 10 ? `${digits.slice(0, 3)}-${digits.slice(3, 6)}-${digits.slice(6)}` : String(actId || '');
};

const isDaily = (item) => item.budgetType !== 'lifetime';
const origin = (item) => (item.currency.toUpperCase() !== 'VND' ? ` (${item.budget.toLocaleString('vi-VN')} ${esc(item.currency)})` : '');
const owners = (item) => item.owners.map(person).join(', ');
const OFF_NOTE = 'Chiến dịch đang tắt nên chưa phát sinh chi phí mới, nhưng khi bật lại sẽ chạy theo ngân sách này.';
const RULE_NOTE = `Với đa số chiến dịch, Google được tiêu tới ${DAY_FACTOR} lần ngân sách ngày trong ngày nhiều lượt tìm kiếm, nhưng cả tháng không quá 30,4 lần ngân sách ngày.`;
const SHARED_NOTE = 'Nếu là ngân sách dùng chung, con số trên là của tất cả chiến dịch dùng chung ngân sách đó.';
const STEPS = [
  'Mở Google Ads, chọn đúng tài khoản theo mã khách hàng ở trên.',
  'Tìm chiến dịch theo tên, kiểm tra cột "Ngân sách".',
  'Cài nhầm thì sửa về mức đúng hoặc tạm dừng chiến dịch. Cố ý tăng thì báo lại admin.',
  'Xem "Lịch sử thay đổi" để biết ai sửa và sửa lúc nào.',
];

export function googleItemText(item) {
  return [
    `📁 <b>CHIẾN DỊCH</b>  |  ${stateText(item)}`,
    b(cut(item.campaign)),
    `<blockquote>💰 ${isDaily(item) ? 'Ngân sách ngày đang cài' : 'Tổng ngân sách đang cài'}: <b>${money(item.vnd)}</b>${origin(item)}`,
    `🚫 Hạn mức cho phép: ${money(item.limit)}`,
    `🔺 Phần vượt: <b>+${money(item.vnd - item.limit)}</b> (${overText(item, item.limit)})</blockquote>`,
    ...(isDaily(item) ? [
      '📊 <b>Google có thể tiêu tới</b>',
      `• Trong 1 ngày: <b>${money(Math.round(item.vnd * DAY_FACTOR))}</b>`,
      `• Trong 1 tháng: <b>${money(Math.round(item.vnd * MONTH_FACTOR))}</b>`,
    ] : []),
    ...(item.off ? [`<i>${OFF_NOTE}</i>`] : []),
    '',
    `👤 Người phụ trách: ${b(owners(item))}`,
    `💼 Tài khoản: ${esc(cut(item.account))}`,
    `🔢 Mã khách hàng: <code>${esc(customerId(item.actId))}</code>`,
    `🆔 ID chiến dịch: <code>${esc(item.campaignId)}</code>`,
  ].join('\n');
}

const FOOTER = [
  '📌 <b>Việc cần làm ngay</b>',
  ...STEPS.map((s, i) => `${i + 1}. ${s}`),
  `👉 <a href="${ADS_URL}">Mở Google Ads</a>`,
  '',
  `<i>ℹ️ ${RULE_NOTE} ${SHARED_NOTE}</i>`,
].join('\n');

/** Gom các chiến dịch Google thành tin nhắn không quá dài. Trả về [{ text, items }]. */
export function googleMessages(items, again = false) {
  const chunks = [];
  let size = Infinity;
  for (const item of items) {
    const body = googleItemText(item);
    if (size + body.length > MAX_CHARS) { chunks.push([]); size = 200 + FOOTER.length; }
    chunks.at(-1).push({ item, body });
    size += body.length + 40;
  }
  let n = 0;
  return chunks.map((list) => ({
    items: list.map((x) => x.item),
    text: [
      again ? '🔁 <b>GOOGLE ADS · NGÂN SÁCH VẪN ĐANG VƯỢT HẠN MỨC</b>' : '🚨 <b>GOOGLE ADS · CẢNH BÁO NGÂN SÁCH CHIẾN DỊCH</b>',
      `Phát hiện <b>${items.length} chiến dịch</b> đặt ngân sách cao hơn hạn mức <b>${money(items[0].limit)}</b>.`,
      ...list.map((x) => { n += 1; return `${LINE}\n${items.length > 1 ? `<b>▶️ CHIẾN DỊCH ${n}/${items.length}</b>\n` : ''}${x.body}`; }),
      LINE,
      FOOTER,
    ].join('\n'),
  }));
}

function mailCard(item, color) {
  const [stateColor, stateBg] = item.off ? ['#595959', '#f0f0f0'] : ['#237804', '#ecf9e4'];
  const pill = (text, tone, bg) => `<span style="display:inline-block;margin:0 6px 6px 0;padding:4px 12px;border-radius:20px;background:${bg};color:${tone};font-size:12px;font-weight:bold">${text}</span>`;
  const row = (label, value) => `<tr><td width="130" valign="top" style="padding:4px 0;color:#8a8f98">${label}</td><td style="padding:4px 0;color:#1f2329">${value}</td></tr>`;
  const spend = (label, value) => `<td width="50%" valign="top" style="padding:10px 14px;color:#6b7079">${label}<div style="font-size:17px;font-weight:bold;color:#1f2329">${value}</div></td>`;
  return `<div style="margin:0 0 18px;border:1px solid #dfe2e8;border-top:4px solid #1a73e8;border-radius:12px;padding:16px">
<div>${pill('CHIẾN DỊCH GOOGLE ADS', '#1558d6', '#e8f0fe')}${pill(stateText(item), stateColor, stateBg)}</div>
<div style="font-size:18px;font-weight:bold;line-height:1.35;color:#1f2329;margin-top:4px">${esc(cut(item.campaign))}</div>
<div style="margin:14px 0;padding:14px 16px;background:#fff1f0;border:1px solid #ffccc7;border-radius:10px">
<div style="font-size:12px;color:#6b7079">${isDaily(item) ? 'Ngân sách ngày đang cài' : 'Tổng ngân sách đang cài'}</div>
<div style="font-size:28px;font-weight:bold;line-height:1.3;color:${color}">${money(item.vnd)}</div>
<div style="font-size:12px;color:#8a8f98">${origin(item)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:10px;border-top:1px solid #ffccc7;font-size:13px;line-height:1.5"><tr>
<td width="50%" valign="top" style="padding-top:10px;color:#6b7079">Hạn mức cho phép<div style="font-size:16px;font-weight:bold;color:#1f2329">${money(item.limit)}</div></td>
<td valign="top" style="padding-top:10px;color:#6b7079">Phần vượt (${overText(item, item.limit)})<div style="font-size:16px;font-weight:bold;color:${color}">+${money(item.vnd - item.limit)}</div></td>
</tr></table>
</div>
${isDaily(item) ? `<div style="margin:0 0 14px;background:#fffbe6;border:1px solid #ffe58f;border-radius:10px;font-size:13px">
<div style="padding:10px 14px 0;font-weight:bold;color:#ad6800">Google có thể tiêu tới</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>${spend('Trong 1 ngày', money(Math.round(item.vnd * DAY_FACTOR)))}${spend('Trong 1 tháng', money(Math.round(item.vnd * MONTH_FACTOR)))}</tr></table>
</div>` : ''}
${item.off ? `<div style="margin:0 0 12px;font-size:12px;color:#6b7079">${OFF_NOTE}</div>` : ''}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font-size:13px;line-height:1.5">
${row('Người phụ trách', `<b>${esc(owners(item))}</b>`)}
${row('Tài khoản', esc(cut(item.account)))}
${row('Mã khách hàng', `<b>${esc(customerId(item.actId))}</b>`)}
${row('ID chiến dịch', esc(item.campaignId))}
</table>
</div>`;
}

export function googleMailHtml(items, { again = false, test = false } = {}) {
  const color = again ? '#d46b08' : '#cf1322';
  const title = again ? 'Ngân sách chiến dịch vẫn đang vượt hạn mức' : 'Cảnh báo ngân sách chiến dịch vượt hạn mức';
  const at = new Date().toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' });
  return `<div style="background:#f0f2f5;padding:24px 12px;font-family:Arial,Helvetica,sans-serif">
<table role="presentation" align="center" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;margin:0 auto;background:#ffffff;border-radius:16px;overflow:hidden">
<tr><td style="background:${color};padding:20px 24px;color:#ffffff">
<div style="font-size:12px;font-weight:bold;letter-spacing:1px">GOOGLE ADS</div>
<div style="font-size:19px;font-weight:bold;margin-top:4px">${title}</div>
<div style="font-size:13px;margin-top:4px">${items.length} chiến dịch đặt ngân sách cao hơn ${money(items[0]?.limit)} · Phát hiện lúc ${at}</div>
</td></tr>
<tr><td style="padding:20px 20px 4px">
${test ? '<div style="margin:0 0 14px;padding:10px 14px;background:#e6f4ff;border-radius:8px;font-size:13px;color:#0958d9">Đây là mail gửi thử, số liệu không có thật.</div>' : ''}
${items.map((item) => mailCard(item, color)).join('\n')}
</td></tr>
<tr><td style="padding:0 24px 22px;font-size:13px;color:#4b5058;line-height:1.6">
<div style="font-weight:bold;color:#1f2329">Việc cần làm ngay</div>
<ol style="margin:6px 0 14px;padding-left:20px">${STEPS.map((s) => `<li>${s}</li>`).join('')}</ol>
<a href="${ADS_URL}" style="display:inline-block;padding:10px 22px;border-radius:8px;background:#1a73e8;color:#ffffff;font-weight:bold;text-decoration:none">Mở Google Ads</a>
<div style="margin-top:14px;font-size:12px;color:#8a8f98">${RULE_NOTE} ${SHARED_NOTE}</div>
</td></tr>
</table>
</div>`;
}

export const googleSubject = (items, again = false) => {
  const what = items.length > 1 ? `${items.length} chiến dịch` : cut(items[0]?.campaign, 60);
  return `${again ? '🔁 [Google Ads] Vẫn còn vượt' : '🚨 [Google Ads] Vượt'} hạn mức ${money(items[0]?.limit)}: ${what}`;
};
