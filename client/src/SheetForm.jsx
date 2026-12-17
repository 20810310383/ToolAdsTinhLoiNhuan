import { useState } from 'react';

const randomSecret = () => Array.from(crypto.getRandomValues(new Uint8Array(24)), (b) => b.toString(16).padStart(2, '0')).join('');

/** Cài Google Sheet riêng. Máy chủ không trả URL và mã ra nên chỉ hiện đã cài hay chưa. */
export default function SheetForm({ title, hasSheet, onSave, onClose }) {
  const [secret, setSecret] = useState('');

  async function submit(e) {
    e.preventDefault();
    await onSave({ url: new FormData(e.target).get('url').trim(), secret: secret.trim() });
  }

  return (
    <form className="card filters" onSubmit={submit}>
      <label>{title}
        <input name="url" type="url" autoComplete="off" required placeholder="https://script.google.com/macros/s/…/exec" />
      </label>
      <label>Mã bí mật (SHEET_SECRET)
        <input value={secret} onChange={(e) => setSecret(e.target.value)} minLength="8" autoComplete="off" required />
      </label>
      <button type="button" onClick={() => setSecret(randomSecret())}>Tạo mã</button>
      <button className="primary">Lưu Sheet</button>
      {hasSheet && <button type="button" className="danger" onClick={() => window.confirm('Gỡ Google Sheet này?') && onSave({ url: '', secret: '' })}>Gỡ Sheet</button>}
      <button type="button" onClick={onClose}>Đóng</button>
      <small>
        {hasSheet ? 'Đã cài Sheet; nhập lại cả hai ô để thay. ' : 'Chưa cài Sheet riêng. '}
        Cách làm: tạo Google Sheet → Tiện ích mở rộng → Apps Script, dán <a href="/api/report.gs" target="_blank" rel="noreferrer">đoạn mã này</a> →
        Cài đặt dự án → Thuộc tính tập lệnh: thêm SHEET_SECRET bằng mã ở ô trên → Triển khai → Ứng dụng web (thực thi: Tôi, quyền truy cập: Bất kỳ ai) → dán URL vào đây.
      </small>
    </form>
  );
}
