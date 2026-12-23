import nodemailer from 'nodemailer';
import { config } from './config.js';

// Gửi mail cảnh báo qua hộp thư trung gian khai trong .env (EMAIL_USER và mật khẩu ứng dụng EMAIL_PASS của Gmail).
export const mailReady = () => Boolean(config.emailUser && config.emailPass);

export const isEmail = (s) => s.length <= 254 && /^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>"]{2,}$/.test(s);

/** Tin Telegram (thẻ <b>, <i>, <code>, chữ đã escape) đổi thành nội dung mail. */
export function mailBody(subject, message) {
  const text = message.replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
  const html = `<div style="font-family:Arial,sans-serif;font-size:14px;line-height:1.6;white-space:pre-wrap">${message}</div>`;
  return { subject, text, html };
}

let transport = null;

export async function sendMail(to, subject, message, html) {
  if (!mailReady()) throw new Error('Máy chủ chưa khai EMAIL_USER và EMAIL_PASS trong .env');
  transport ??= nodemailer.createTransport({
    service: 'gmail',
    // Google hiển thị mật khẩu ứng dụng kèm dấu cách, bỏ đi trước khi đăng nhập.
    auth: { user: config.emailUser, pass: config.emailPass.replace(/\s/g, '') },
    connectionTimeout: 15_000,
    greetingTimeout: 15_000,
    socketTimeout: 20_000,
  });
  const body = mailBody(subject, message);
  const info = await transport.sendMail({ from: { name: 'Cảnh báo ngân sách', address: config.emailUser }, to, ...body, html: html || body.html });
  console.log(`Mail: đã gửi "${subject}" tới ${to} (${info.response})`);
}
