import { useCallback, useEffect, useState } from 'react';
import { api, day, money } from './api.js';

const viDate = (d) => d.split('-').reverse().join('/');
const signed = (n) => (n === null ? '' : `${n > 0 ? '+' : ''}${money(n)}`);

export default function Care({ me }) {
  const [filter, setFilter] = useState({ date: day(), userId: '' });
  const [users, setUsers] = useState(null);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(20);

  useEffect(() => { if (me.role === 'admin') api('/users').then(setUsers).catch(() => setUsers(null)); }, [me.role]);

  const load = useCallback(async () => {
    try {
      setData(await api(`/care?${new URLSearchParams(filter)}`));
      setError('');
    } catch (err) { setError(err.message); }
  }, [filter]);

  useEffect(() => {
    load();
    const timer = setInterval(load, 120000); // 2 phút một lần
    return () => clearInterval(timer);
  }, [load]);

  const rows = data?.rows || [];
  const total = rows.reduce((s, r) => ({ spend: s.spend + r.spend, leads: s.leads + r.leads, profit: s.profit + (r.profit || 0) }), { spend: 0, leads: 0, profit: 0 });
  const pages = Math.max(1, Math.ceil(rows.length / size));
  const current = Math.min(page, pages);
  const shown = rows.slice((current - 1) * size, current * size);
  const stale = data?.updatedAt && Date.now() - new Date(data.updatedAt).getTime() > 7 * 60000;
  const timeOf = (v) => (v ? new Date(v).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }) : '');

  return (
    <>
      <section className="card filters">
        <label>Ngày<input type="date" value={filter.date} max={day()} onChange={(e) => { setFilter((f) => ({ ...f, date: e.target.value })); setPage(1); }} /></label>
        {me.role === 'admin' && users && (
          <label>Người dùng
            <select value={filter.userId} onChange={(e) => { setFilter((f) => ({ ...f, userId: e.target.value })); setPage(1); }}>
              <option value="">Của tôi</option>
              <option value="all">Tất cả người dùng</option>
              {users.map((u) => <option key={u.id} value={u.id}>{u.name || u.username}</option>)}
            </select>
          </label>
        )}
        <div className="actions"><button onClick={load}>Làm mới</button></div>
      </section>
      {error && <p className="notice error">{error}</p>}
      {stale && <p className="notice error">Chưa có số mới từ {timeOf(data.updatedAt)}. Kiểm tra token Meta ở tab Cài đặt.</p>}
      <section className="card table stack care">
        <table>
          <thead>
            <tr><th>Ngày</th><th>Giờ</th><th>Nhân viên</th><th>Nền tảng</th><th>Mã sản phẩm</th><th className="num">Chi tiêu</th><th className="num">Số lead</th><th className="num">Giá số</th><th className="num">Hòa vốn</th><th className="num">Lợi nhuận</th><th className="num">Lợi nhuận/ngày</th></tr>
          </thead>
          <tbody>
            {shown.map((r) => {
              const bad = r.leads === 0 || (r.breakeven !== null && r.costPerLead > r.breakeven);
              return (
                <tr key={`${r.staff}|${r.code}`}>
                  <td data-label="Ngày">{viDate(r.date)}</td>
                  <td data-label="Giờ">{timeOf(r.time)}</td>
                  <td data-label="Nhân viên">{r.staff}</td>
                  <td data-label="Nền tảng">{r.platform}</td>
                  <td data-label="Mã sản phẩm">{r.code || <em>chưa rõ</em>}</td>
                  <td data-label="Chi tiêu" className="num">{money(r.spend)}</td>
                  <td data-label="Số lead" className="num">{money(r.leads)}</td>
                  <td data-label="Giá số" className={`num ${bad ? 'bad-cell' : ''}`}>{r.costPerLead === null ? '' : money(r.costPerLead)}</td>
                  <td data-label="Hòa vốn" className="num">{r.breakeven === null ? '' : money(r.breakeven)}</td>
                  <td data-label="Lợi nhuận" className={`num ${r.profitPerLead === null ? '' : r.profitPerLead >= 0 ? 'gain' : 'loss'}`}>{signed(r.profitPerLead)}</td>
                  <td data-label="Lợi nhuận/ngày" className={`num ${r.profit === null ? '' : r.profit >= 0 ? 'gain' : 'loss'}`}>{signed(r.profit)}</td>
                </tr>
              );
            })}
            {!rows.length && <tr><td colSpan="11" className="empty">Chưa có số trong ngày này.</td></tr>}
          </tbody>
          {rows.length > 0 && (
            <tfoot>
              <tr>
                <td className="name" colSpan="5">TỔNG</td>
                <td className="num">{money(total.spend)}</td><td className="num">{money(total.leads)}</td>
                <td className="num">{total.leads ? money(Math.round(total.spend / total.leads)) : ''}</td><td /><td />
                <td className={`num ${total.profit >= 0 ? 'gain' : 'loss'}`}>{signed(total.profit)}</td>
              </tr>
            </tfoot>
          )}
        </table>
      </section>
      {rows.length > 0 && (
        <div className="grid-foot">
          <span className="muted-line">{rows.length} dòng · TỔNG tính trên tất cả các trang</span>
          <span className="pager">
            <select value={size} onChange={(e) => { setSize(Number(e.target.value)); setPage(1); }} aria-label="Số dòng mỗi trang">
              {[20, 30, 50, 100].map((n) => <option key={n} value={n}>{n} dòng/trang</option>)}
            </select>
          </span>
          {pages > 1 && (
            <span className="pager">
              <button type="button" disabled={current <= 1} onClick={() => setPage(current - 1)}>‹</button>
              <span>{current} / {pages}</span>
              <button type="button" disabled={current >= pages} onClick={() => setPage(current + 1)}>›</button>
            </span>
          )}
        </div>
      )}
      <p className="hint">Tự cập nhật mỗi 2 phút. Ô Giá số đỏ = chưa có lead hoặc cao hơn giá hòa vốn. Lợi nhuận = Hòa vốn − Giá số (mỗi lead); Lợi nhuận/ngày = tổng cả ngày.</p>
    </>
  );
}
