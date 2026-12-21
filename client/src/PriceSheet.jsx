import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Icon from './Icon.jsx';
import { api, copyText, day, money } from './api.js';

const REFRESH = 60;
const viDate = (d) => d.split('-').reverse().join('/');
const shift = (d, n) => { const t = new Date(d + 'T12:00:00'); t.setDate(t.getDate() + n); return t.toLocaleDateString('sv-SE'); };
const LEVELS = [['red', 'Cần xử lý'], ['orange', 'Chú ý'], ['info', 'Theo dõi'], ['ok', 'Ổn']];

export default function PriceSheet({ me }) {
  const [filter, setFilter] = useState({ date: day(), userId: '', leadSource: '' });
  const [users, setUsers] = useState(null);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [level, setLevel] = useState('');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(30);
  const [left, setLeft] = useState(REFRESH);
  const nextAt = useRef(Date.now() + REFRESH * 1000);

  useEffect(() => { if (me.role === 'admin') api('/users').then(setUsers).catch(() => setUsers(null)); }, [me.role]);

  const load = useCallback(async () => {
    nextAt.current = Date.now() + REFRESH * 1000;
    setLeft(REFRESH);
    try {
      setData(await api(`/price-sheet?${new URLSearchParams(filter)}`));
      setError('');
    } catch (err) { setError(err.message); }
  }, [filter]);

  useEffect(() => {
    load();
    const timer = setInterval(() => {
      const s = Math.max(0, Math.ceil((nextAt.current - Date.now()) / 1000));
      if (s <= 0) load(); else setLeft(s);
    }, 1000);
    return () => clearInterval(timer);
  }, [load]);

  const rows = useMemo(() => {
    const k = q.trim().toLowerCase();
    return (data?.rows || []).filter((r) => (!level || r.level === level)
      && (!k || [r.name, r.adsetId, r.code, r.staff, r.campaignName].some((v) => String(v || '').toLowerCase().includes(k))));
  }, [data, level, q]);
  const pages = Math.max(1, Math.ceil(rows.length / size));
  const current = Math.min(page, pages);
  const shown = rows.slice((current - 1) * size, current * size);
  const stale = data?.updatedAt && Date.now() - new Date(data.updatedAt).getTime() > 7 * 60000;
  const timeOf = (v) => (v ? new Date(v).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }) : '');
  const sum = data?.summary || {};
  const pick = (patch) => { setFilter((f) => ({ ...f, ...patch })); setPage(1); };
  const money0 = (n) => (n === null || n === undefined ? '—' : money(n));

  return (
    <>
      <section className="care-kpis">
        {LEVELS.map(([k, label]) => (
          <button type="button" key={k} className={`kpi ps-kpi ${k} ${level === k ? 'on' : ''}`} onClick={() => { setLevel(level === k ? '' : k); setPage(1); }}>
            <span>{label}</span><b>{sum[k] || 0}</b><small>nhóm quảng cáo</small>
          </button>
        ))}
      </section>

      <section className="card ps-filter">
        <div className="ps-row">
          <div className="ps-field">
            <span className="ps-lbl">1. Xem số liệu của ngày nào?</span>
            <div className="ps-chips">
              {[0, 1, 2].map((n) => {
                const d = shift(day(), -n);
                return <button type="button" key={n} className={`chip-btn ${filter.date === d ? 'on' : ''}`} onClick={() => pick({ date: d })}>{['Hôm nay', 'Hôm qua', 'Hôm kia'][n]}</button>;
              })}
              <input type="date" value={filter.date} max={day()} onChange={(e) => e.target.value && pick({ date: e.target.value })} aria-label="Chọn ngày khác" />
            </div>
          </div>
          {me.role === 'admin' && users && (
            <div className="ps-field">
              <span className="ps-lbl">2. Của ai?</span>
              <select value={filter.userId} onChange={(e) => pick({ userId: e.target.value })}>
                <option value="">Của tôi</option>
                <option value="all">Tất cả nhân viên</option>
                {users.map((u) => <option key={u.id} value={u.id}>{u.name || u.username}</option>)}
              </select>
            </div>
          )}
          <div className="ps-field">
            <span className="ps-lbl">Nguồn lead</span>
            <select value={filter.leadSource} onChange={(e) => pick({ leadSource: e.target.value })}><option value="">Mặc định (theo cài đặt)</option><option value="meta">Meta</option><option value="orders">Đơn hàng</option></select>
          </div>
          <div className="ps-field grow">
            <span className="ps-lbl">{me.role === 'admin' ? '3.' : '2.'} Tìm nhóm quảng cáo</span>
            <input type="search" placeholder="Gõ tên nhóm, ID, mã sản phẩm…" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
          </div>
        </div>
        <div className="ps-row">
          <div className="ps-field">
            <span className="ps-lbl">Chỉ hiện nhóm ở mức</span>
            <div className="ps-chips">
              <button type="button" className={`chip-btn ${level === '' ? 'on' : ''}`} onClick={() => { setLevel(''); setPage(1); }}>Tất cả</button>
              {LEVELS.map(([k, label]) => <button type="button" key={k} className={`chip-btn lv-${k} ${level === k ? 'on' : ''}`} onClick={() => { setLevel(level === k ? '' : k); setPage(1); }}>{label} ({sum[k] || 0})</button>)}
            </div>
          </div>
          <div className="actions">
            <span className="live"><i className={stale ? 'dot off' : 'dot'} />{data?.updatedAt ? `Cập nhật ${timeOf(data.updatedAt)}` : 'Đang tải…'}</span>
            <span className="countdown">Tự làm mới sau <b>{left}s</b></span>
            <button onClick={load}>Làm mới</button>
          </div>
        </div>
        <p className="ps-note">
          Đang xem <b>{filter.date === day() ? 'hôm nay' : viDate(filter.date)}</b>. Cột <b>hôm nay</b> = {viDate(filter.date)};
          {' '}<b>3 ngày</b> = {viDate(shift(filter.date, -2))} → {viDate(filter.date)};
          {' '}<b>7 ngày</b> = {viDate(shift(filter.date, -6))} → {viDate(filter.date)}.
        </p>
      </section>
      {error && <p className="notice error">{error}</p>}
      {stale && <p className="notice error">Chưa có số mới từ {timeOf(data.updatedAt)}. Kiểm tra token Meta ở tab Cài đặt.</p>}

      <section className="card table stack care pricesheet">
        <table>
          <thead>
            <tr><th>Mã sản phẩm</th><th className="num">Giá hòa vốn</th><th>Tên nhóm</th><th>ID nhóm</th><th className="num">Chi tiêu</th><th className="num">Lead</th><th className="num">CPM</th><th className="num">CPC</th><th className="num">Giá số hôm nay</th><th className="num">Giá số 3 ngày</th><th className="num">Giá số 7 ngày</th><th>Cảnh báo</th></tr>
          </thead>
          <tbody>
            {shown.map((r) => (
              <tr key={`${r.account}|${r.adsetId}`} className={`lv-${r.level}`}>
                <td data-label="Mã sản phẩm">{r.code ? <span className="chip">{r.code}</span> : <em>chưa rõ</em>}{me.role === 'admin' && filter.userId === 'all' && <small className="ps-staff">{r.staff}</small>}</td>
                <td data-label="Giá hòa vốn" className="num">{money0(r.breakeven)}</td>
                <td data-label="Tên nhóm" className="ps-name"><b>{r.name}</b><small>{r.campaignName}</small></td>
                <td data-label="ID nhóm"><button type="button" className="id-chip" title="Bấm để sao chép ID nhóm" onClick={() => copyText(r.adsetId, 'ID nhóm quảng cáo')}>{r.adsetId}</button></td>
                <td data-label="Chi tiêu" className="num">{money(r.spend)}</td>
                <td data-label="Lead" className="num">{money(r.leads)}</td>
                <td data-label="CPM" className={`num ${r.flags.cpm ? 'hot' : ''}`}>{money0(r.cpm)}</td>
                <td data-label="CPC" className={`num ${r.flags.cpc ? 'hot' : ''}`}>{money0(r.cpc)}</td>
                <td data-label="Giá số hôm nay" className={`num ${r.flags.today ? 'hot' : ''}`}>{r.priceToday === null ? <span className="pill none">chưa có lead</span> : money(r.priceToday)}</td>
                <td data-label="Giá số 3 ngày" className={`num ${r.flags.d3 ? 'hot' : ''}`}>{money0(r.price3)}</td>
                <td data-label="Giá số 7 ngày" className={`num ${r.flags.d7 ? 'hot' : ''}`}>{money0(r.price7)}</td>
                <td data-label="Cảnh báo" className="ps-warn">
                  {r.warnings.length === 0 && <span className="badge ok ps-ok"><Icon name="w_ok" /> Ổn</span>}
                  {r.warnings.map((w, i) => <span key={i} className={`ps-w ${w.level}`}><Icon name={`w_${w.icon}`} /><span>{w.text}</span></span>)}
                  {r.hint && <small className="ps-hint">{r.hint}</small>}
                  {r.lpvRatio !== null && r.lpvRatio !== undefined && <small className="ps-hint">LPV/click: {Math.round(r.lpvRatio * 100)}% ({r.lpv}/{r.clicks})</small>}
                </td>
              </tr>
            ))}
            {!rows.length && <tr><td colSpan="12" className="empty">{data ? 'Không có nhóm quảng cáo nào có chi tiêu.' : 'Đang tải…'}</td></tr>}
          </tbody>
        </table>
      </section>
      {rows.length > 0 && (
        <div className="grid-foot">
          <span className="muted-line">{rows.length} nhóm · {viDate(filter.date)}</span>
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
      <p className="hint">Ô hồng = vượt ngưỡng (CPM &gt; 70.000, CPC &gt; 4.500) hoặc giá số vượt hòa vốn. LPV/click dưới 70% (từ 10 click) nghi lỗi Ladipage. Cần "Lấy số mới" để có LPV. Trang đang thử nghiệm.</p>
    </>
  );
}
