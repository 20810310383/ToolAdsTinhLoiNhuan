import { useState } from 'react';
import Pager, { usePaged } from './Pager.jsx';
import ViewOnly from './ViewOnly.jsx';
import { useList } from './useList.js';
import Pick from './Pick.jsx';

export default function Campaigns({ can }) {
  const edit = can('campaigns.edit');
  const { items, error, send } = useList('/campaigns');
  const products = useList('/products').items;
  const [q, setQ] = useState('');
  const [onlyMissing, setOnlyMissing] = useState(false);
  const text = q.trim().toLowerCase();
  const list = items.filter((c) => (!text || `${c.name} ${c.account || ''}`.toLowerCase().includes(text)) && (!onlyMissing || !(c.productCode || c.detected)));
  const paged = usePaged(list);
  const missing = items.filter((c) => !(c.productCode || c.detected)).length;
  return (
    <>
      {!edit && <ViewOnly />}
      <p className="hint">Chiến dịch tự xuất hiện sau khi lấy số. Chỉ cần gán tay khi tên không chứa mã sản phẩm.</p>
      {error && <p className="notice error">{error}</p>}
      <section className="card table stack">
        <div className="list-head">
          <b>Chiến dịch <span className="count">{items.length}</span></b>
          <label className="check"><input type="checkbox" checked={onlyMissing} onChange={(e) => { setOnlyMissing(e.target.checked); paged.reset(); }} />Chưa có mã{missing ? ` (${missing})` : ''}</label>
          <input className="search" type="search" placeholder="Tìm chiến dịch hoặc tài khoản…" value={q} onChange={(e) => { setQ(e.target.value); paged.reset(); }} />
        </div>
        <table>
          <thead><tr><th>Chiến dịch</th><th>Tk fb ads</th><th>Mã sản phẩm</th></tr></thead>
          <tbody>
            {paged.shown.map((c) => (
              <tr key={c._id}>
                <td className="name">{c.name}</td>
                <td data-label="Tk fb ads"><span className="chip fb">{c.account}</span></td>
                <td data-label="Mã sản phẩm">
                  {!edit ? (c.productCode || c.detected ? <span className="chip">{c.productCode || c.detected}</span> : <span className="muted">chưa rõ</span>) : <Pick value={c.productCode} onChange={(e) => send(`/campaigns/${c._id}`, 'PUT', { productCode: e.target.value })}>
                    <option value="">Tự nhận: {c.detected || 'chưa rõ'}</option>
                    {products.map((p) => <option key={p._id}>{p.code}</option>)}
                  </Pick>}
                </td>
              </tr>
            ))}
            {!list.length && <tr><td colSpan="3" className="empty">{items.length ? 'Không có chiến dịch nào khớp.' : 'Chưa có chiến dịch nào. Vào mục Báo cáo, bấm "Lấy số mới".'}</td></tr>}
          </tbody>
        </table>
        <Pager paged={paged} />
      </section>
    </>
  );
}
