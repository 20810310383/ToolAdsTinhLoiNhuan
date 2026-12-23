import { useState } from 'react';
import MoneyInput from './MoneyInput.jsx';
import Pager, { usePaged } from './Pager.jsx';
import ViewOnly from './ViewOnly.jsx';
import { money } from './api.js';
import { useList } from './useList.js';

export default function Products({ can }) {
  const canEdit = can('products.edit', 'setup.edit', 'report.edit');
  const { items, error, send } = useList('/products');
  const [q, setQ] = useState('');
  const empty = { code: '', breakeven: '', name: '' };
  const [form, setForm] = useState(empty);
  const [editing, setEditing] = useState(false);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target ? e.target.value : e }));
  async function save(e) {
    e.preventDefault();
    if (await send('/products', 'PUT', form)) { setForm(empty); setEditing(false); }
  }
  function edit(p) {
    setForm({ code: p.code, breakeven: String(p.breakeven), name: p.name || '' });
    setEditing(true);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
  const text = q.trim().toLowerCase();
  const list = items.filter((p) => !text || `${p.code} ${p.name || ''}`.toLowerCase().includes(text));
  const paged = usePaged(list);
  return (
    <>
      {!canEdit && <ViewOnly />}
      {canEdit && <form className="card filters" onSubmit={save}>
        <h3 className="card-title">{editing ? `Đang sửa mã ${form.code}` : 'Thêm mã mới'}</h3>
        <label>Mã sản phẩm<input required placeholder="K226" value={form.code} onChange={set('code')} readOnly={editing} /></label>
        <label>Giá hòa vốn / lead (đ)<MoneyInput required placeholder="80.000" value={form.breakeven} onChange={set('breakeven')} /></label>
        <label>Ghi chú<input value={form.name} onChange={set('name')} /></label>
        <button className="primary">{editing ? 'Cập nhật' : 'Lưu'}</button>
        {editing && <button type="button" onClick={() => { setForm(empty); setEditing(false); }}>Hủy</button>}
      </form>}
      {canEdit && <p className="hint">Đặt tên chiến dịch có chứa mã (ví dụ "K226 - video 2") để hệ thống tự nhận. Bấm Sửa ở dòng muốn đổi; giá mới áp dụng cho cả số ngày trước.</p>}
      {error && <p className="notice error">{error}</p>}
      <section className="card table stack">
        <div className="list-head">
          <b>Mã sản phẩm <span className="count">{items.length}</span></b>
          <input className="search" type="search" placeholder="Tìm mã hoặc ghi chú…" value={q} onChange={(e) => { setQ(e.target.value); paged.reset(); }} />
        </div>
        <table>
          <thead><tr><th>Mã</th><th className="num">Hòa vốn / lead</th><th>Ghi chú</th>{canEdit && <th />}</tr></thead>
          <tbody>
            {paged.shown.map((p) => (
              <tr key={p._id}>
                <td className="name"><span className="chip">{p.code}</span></td>
                <td data-label="Hòa vốn" className="num"><span className="pill good">{money(p.breakeven)} đ</span></td>
                <td data-label="Ghi chú">{p.name || <span className="muted">—</span>}</td>
                {canEdit && <td className="num"><button type="button" onClick={() => edit(p)}>Sửa</button> <button className="danger" onClick={() => window.confirm(`Xóa mã ${p.code}?`) && send(`/products/${p._id}`, 'DELETE')}>Xóa</button></td>}
              </tr>
            ))}
            {!list.length && <tr><td colSpan="4" className="empty">{items.length ? 'Không có mã nào khớp.' : 'Chưa có mã nào.' + (canEdit ? ' Thêm mã đầu tiên ở ô phía trên.' : '')}</td></tr>}
          </tbody>
        </table>
        <Pager paged={paged} />
      </section>
    </>
  );
}
