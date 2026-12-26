import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import { EnterOutlined } from '@ant-design/icons';
import { api, day, money } from './api.js';
import Pick from './Pick.jsx';

const viDate = (d) => d.split('-').reverse().join('/');
const signed = (n) => (n === null ? '' : `${n > 0 ? '+' : ''}${money(n)}`);
const tone = (n) => (n === null ? '' : n >= 0 ? 'gain' : 'loss');

export default function Care({ me }) {
  const [filter, setFilter] = useState({ date: day(), userId: '' });
  const [users, setUsers] = useState(null);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(20);
  const [left, setLeft] = useState(120);
  const nextAt = useRef(Date.now() + 120000);
  const [open, setOpen] = useState(() => new Set());
  const toggle = (k) => setOpen((s) => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n; });

  useEffect(() => { if (me.role === 'admin') api('/users').then(setUsers).catch(() => setUsers(null)); }, [me.role]);

  const load = useCallback(async () => {
    nextAt.current = Date.now() + 120000;
    setLeft(120);
    try {
      setData(await api(`/care?${new URLSearchParams(filter)}`));
      setError('');
    } catch (err) { setError(err.message); }
  }, [filter]);

  useEffect(() => {
    load();
    const timer = setInterval(() => { // đếm ngược từng giây, hết 2 phút thì tự tải lại
      const s = Math.max(0, Math.ceil((nextAt.current - Date.now()) / 1000));
      if (s <= 0) load(); else setLeft(s);
    }, 1000);
    return () => clearInterval(timer);
  }, [load]);

  const rows = data?.rows || [];
  const total = rows.reduce((s, r) => ({ spend: s.spend + r.spend, leads: s.leads + r.leads, profit: s.profit + (r.profit || 0) }), { spend: 0, leads: 0, profit: 0 });
  const avg = total.leads ? Math.round(total.spend / total.leads) : null;
  const badCount = rows.filter((r) => r.leads === 0 || (r.breakeven !== null && r.costPerLead > r.breakeven)).length;
  const pages = Math.max(1, Math.ceil(rows.length / size));
  const current = Math.min(page, pages);
  const shown = rows.slice((current - 1) * size, current * size);
  const stale = data?.updatedAt && Date.now() - new Date(data.updatedAt).getTime() > 7 * 60000;
  const timeOf = (v) => (v ? new Date(v).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }) : '');

  return (
    <>
      <section className="care-kpis">
        <div className="kpi"><span>Chi tiêu</span><b>{money(total.spend)}</b><small>{rows.length} dòng · {viDate(filter.date)}</small></div>
        <div className="kpi"><span>Số lead</span><b>{money(total.leads)}</b><small>tổng các mã sản phẩm</small></div>
        <div className="kpi"><span>Giá số trung bình</span><b>{avg === null ? '—' : money(avg)}</b><small>{badCount ? `${badCount} dòng đang vượt hòa vốn / chưa có lead` : 'không có dòng nào vượt hòa vốn'}</small></div>
        <div className={`kpi ${tone(rows.length ? total.profit : null)}`}><span>Lợi nhuận/ngày</span><b>{rows.length ? signed(total.profit) : '—'}</b><small>hòa vốn × lead − chi tiêu</small></div>
      </section>

      <section className="card filters care-filters">
        <label>Ngày<input type="date" value={filter.date} max={day()} onChange={(e) => { setFilter((f) => ({ ...f, date: e.target.value })); setPage(1); }} /></label>
        {me.role === 'admin' && users && (
          <label>Người dùng
            <Pick value={filter.userId} onChange={(e) => { setFilter((f) => ({ ...f, userId: e.target.value })); setPage(1); }}>
              <option value="">Của tôi</option>
              <option value="all">Tất cả người dùng</option>
              {users.map((u) => <option key={u.id} value={u.id}>{u.name || u.username}</option>)}
            </Pick>
          </label>
        )}
        <div className="actions">
          <span className="live"><i className={stale ? 'dot off' : 'dot'} />{data?.updatedAt ? `Cập nhật ${timeOf(data.updatedAt)}` : 'Đang tải…'}</span>
          <span className="countdown">Làm mới sau <b>{Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')}</b></span>
          <button onClick={load}>Làm mới</button>
        </div>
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
              const none = r.leads === 0;
              const bad = none || (r.breakeven !== null && r.costPerLead > r.breakeven);
              const k = `${r.staff}|${r.code}`;
              return (
                <Fragment key={k}>
                <tr className={bad ? 'row-bad' : 'row-ok'}>
                  <td data-label="Ngày" className="muted">{viDate(r.date)}</td>
                  <td data-label="Giờ" className="muted">{timeOf(r.time)}</td>
                  <td data-label="Nhân viên"><span className="who-cell"><span className="mini-avatar">{(r.staff || '?').slice(0, 1)}</span>{r.staff}</span></td>
                  <td data-label="Nền tảng"><span className="chip fb">{r.platform}</span></td>
                  <td data-label="Mã sản phẩm">{r.code ? <span className="chip">{r.code}</span> : <em>chưa rõ</em>}{r.adsets?.length > 0 && <button type="button" className="camp-toggle" onClick={() => toggle(k)}>{open.has(k) ? 'Ẩn nhóm' : `${r.adsets.length} nhóm`}</button>}</td>
                  <td data-label="Chi tiêu" className="num">{money(r.spend)}</td>
                  <td data-label="Số lead" className="num">{money(r.leads)}</td>
                  <td data-label="Giá số" className="num">{r.costPerLead === null ? <span className="pill none">chưa có lead</span> : <span className={`pill ${bad ? 'bad' : 'good'}`}>{money(r.costPerLead)}</span>}</td>
                  <td data-label="Hòa vốn" className="num">{r.breakeven === null ? '' : money(r.breakeven)}</td>
                  <td data-label="Lợi nhuận" className={`num ${tone(r.profitPerLead)}`}>{signed(r.profitPerLead)}</td>
                  <td data-label="Lợi nhuận/ngày" className={`num strong ${tone(r.profit)}`}>{signed(r.profit)}</td>
                </tr>
                {open.has(k) && r.adsets.map((a) => {
                  const abad = a.leads === 0 || (r.breakeven !== null && a.costPerLead > r.breakeven);
                  return (
                    <tr key={a.id} className={`adset-row ${abad ? 'row-bad' : 'row-ok'}`}>
                      <td colSpan="5" data-label="Nhóm QC" title={`ID ${a.id}`}><EnterOutlined className="sub-ico" /> {a.name} <span className="muted">· {a.campaignName}</span></td>
                      <td data-label="Chi tiêu" className="num">{money(a.spend)}</td>
                      <td data-label="Số lead" className="num">{money(a.leads)}</td>
                      <td data-label="Giá số" className="num">{a.costPerLead === null ? <span className="pill none">chưa có lead</span> : <span className={`pill ${abad ? 'bad' : 'good'}`}>{money(a.costPerLead)}</span>}</td>
                      <td data-label="Hòa vốn" className="num">{r.breakeven === null ? '' : money(r.breakeven)}</td>
                      <td data-label="Lợi nhuận" className={`num ${tone(a.profitPerLead)}`}>{signed(a.profitPerLead)}</td>
                      <td data-label="Lợi nhuận/ngày" className={`num strong ${tone(a.profit)}`}>{signed(a.profit)}</td>
                    </tr>
                  );
                })}
                </Fragment>
              );
            })}
            {!rows.length && <tr><td colSpan="11" className="empty">Chưa có số trong ngày này.</td></tr>}
          </tbody>
          {rows.length > 0 && (
            <tfoot>
              <tr>
                <td className="name" colSpan="5">TỔNG</td>
                <td className="num">{money(total.spend)}</td><td className="num">{money(total.leads)}</td>
                <td className="num">{avg === null ? '' : money(avg)}</td><td /><td />
                <td className={`num ${tone(total.profit)}`}>{signed(total.profit)}</td>
              </tr>
            </tfoot>
          )}
        </table>
      </section>
      {rows.length > 0 && (
        <div className="grid-foot">
          <span className="muted-line">{rows.length} dòng · TỔNG tính trên tất cả các trang</span>
          <span className="pager">
            <Pick value={size} onChange={(e) => { setSize(Number(e.target.value)); setPage(1); }} aria-label="Số dòng mỗi trang">
              {[20, 30, 50, 100].map((n) => <option key={n} value={n}>{n} dòng/trang</option>)}
            </Pick>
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
      <p className="hint">Giá số xanh = thấp hơn hòa vốn, đỏ = cao hơn hòa vốn hoặc chưa có lead. Lợi nhuận = Hòa vốn − Giá số (mỗi lead); Lợi nhuận/ngày = tổng cả ngày.</p>
    </>
  );
}
