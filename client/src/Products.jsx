import { useState } from 'react';
import MoneyInput from './MoneyInput.jsx';
import Pager, { usePaged } from './Pager.jsx';
import { money } from './api.js';
import { submitForm, useList } from './useList.js';

export default function Products() {
  const { items, error, send } = useList('/products');
  const [q, setQ] = useState('');
  const text = q.trim().toLowerCase();
  const list = items.filter((p) => !text || `${p.code} ${p.name || ''}`.toLowerCase().includes(text));
  const paged = usePaged(list);
  return (
    <>
      <form className="card filters" onSubmit={(e) => submitForm(e, (b) => send('/products', 'PUT', b))}>
        <h3 className="card-title">Thêm hoặc sửa mã</h3>
        <label>Mã sản phẩm<input name="code" required placeholder="K226" /></label>
        <label>Giá hòa vốn / lead (đ)<MoneyInput name="breakeven" required placeholder="80.000" /></label>
        <label>Ghi chú<input name="name" /></label>
        <button className="primary">Lưu</button>
      </form>
      <p className="hint">Đặt tên chiến dịch có chứa mã (ví dụ "K226 - video 2") để hệ thống tự nhận. Nhập lại mã cũ để sửa giá; giá mới áp dụng cho cả số ngày trước.</p>
      {error && <p className="notice error">{error}</p>}
      <section className="card table stack">
        <div className="list-head">
          <b>Mã sản phẩm <span className="count">{items.length}</span></b>
          <input className="search" type="search" placeholder="Tìm mã hoặc ghi chú…" value={q} onChange={(e) => { setQ(e.target.value); paged.reset(); }} />
        </div>
        <table>
          <thead><tr><th>Mã</th><th className="num">Hòa vốn / lead</th><th>Ghi chú</th><th /></tr></thead>
          <tbody>
            {paged.shown.map((p) => (
              <tr key={p._id}>
                <td className="name"><span className="chip">{p.code}</span></td>
                <td data-label="Hòa vốn" className="num"><span className="pill good">{money(p.breakeven)} đ</span></td>
                <td data-label="Ghi chú">{p.name || <span className="muted">—</span>}</td>
                <td className="num"><button className="danger" onClick={() => window.confirm(`Xóa mã ${p.code}?`) && send(`/products/${p._id}`, 'DELETE')}>Xóa</button></td>
              </tr>
            ))}
            {!list.length && <tr><td colSpan="4" className="empty">{items.length ? 'Không có mã nào khớp.' : 'Chưa có mã nào. Thêm mã đầu tiên ở ô phía trên.'}</td></tr>}
          </tbody>
        </table>
        <Pager paged={paged} />
      </section>
    </>
  );
}
