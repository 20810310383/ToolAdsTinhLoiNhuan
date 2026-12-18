import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, day, money } from './api.js';

const HOURS = Array.from({ length: 24 }, (_, i) => i);
const hh = (h) => `${String(h).padStart(2, '0')}h`;
const viDate = (d) => d.split('-').reverse().join('/');
const PAGE = 30;
const nowHour = () => Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', hour12: false }).format(new Date())) % 24;

// Màu ô theo giá số so với hòa vốn: xanh (đạt) → vàng (vượt ≤15%) → đỏ (vượt hơn).
function tone(price, breakeven) {
  if (price === null) return 'none';
  if (breakeven == null) return 'neutral';
  if (price <= breakeven) return 'ok';
  return price <= breakeven * 1.15 ? 'warn' : 'over';
}
const short = (n) => (n >= 1000 ? `${(n / 1000).toFixed(n >= 100000 ? 0 : 1).replace('.', ',')}k` : String(Math.round(n)));

export default function PriceGrid() {
  const [filter, setFilter] = useState({ from: day(-6), to: day(), productCode: '', accountId: '' });
  const [status, setStatus] = useState('');
  const [compact, setCompact] = useState(true);
  const [page, setPage] = useState(1);
  const [accounts, setAccounts] = useState([]);
  const [data, setData] = useState(null);
  const [message, setMessage] = useState('');
  const set = (patch) => { setFilter((f) => ({ ...f, ...patch })); setPage(1); };

  const load = useCallback(async () => {
    try {
      const [result, list] = await Promise.all([api(`/trend-grid?${new URLSearchParams(filter)}`), api('/accounts')]);
      setData(result);
      setAccounts(list);
      setMessage('');
    } catch (err) {
      setData(null);
      setMessage(err.message);
    }
  }, [filter]);

  useEffect(() => {
    load();
    const timer = setInterval(load, 20000);
    return () => clearInterval(timer);
  }, [load]);

  const rows = useMemo(() => (data?.rows || []).filter((r) => !status || r.stats.status === status), [data, status]);
  const counts = useMemo(() => {
    const c = { ok: 0, over: 0 };
    for (const r of data?.rows || []) if (r.stats.status in c) c[r.stats.status]++;
    return c;
  }, [data]);
  const pages = Math.max(1, Math.ceil(rows.length / PAGE));
  const current = Math.min(page, pages);
  const shown = rows.slice((current - 1) * PAGE, current * PAGE);
  const updated = data?.updatedAt ? new Date(data.updatedAt).toLocaleTimeString('vi-VN') : '—';
  const hourNow = nowHour();
  const today = day();
  const quick = (days) => set({ from: day(-days), to: day() });

  return (
    <>
      <section className="card filters">
        <label>Từ ngày<input type="date" value={filter.from} max={filter.to} onChange={(e) => set({ from: e.target.value })} /></label>
        <label>Đến ngày<input type="date" value={filter.to} min={filter.from} max={today} onChange={(e) => set({ to: e.target.value })} /></label>
        <label>Tài khoản ads
          <select value={filter.accountId} onChange={(e) => set({ accountId: e.target.value })}>
            <option value="">Tất cả tài khoản</option>
            {accounts.map((a) => <option key={a._id} value={a._id}>{a.name}</option>)}
          </select>
        </label>
        <label>Mã sản phẩm
          <select value={filter.productCode} onChange={(e) => set({ productCode: e.target.value })}>
            <option value="">Tất cả</option>
            {(data?.products || []).map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </label>
        <label>Trạng thái
          <select value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
            <option value="">Tất cả</option>
            <option value="ok">Trong hòa vốn</option>
            <option value="over">Vượt hòa vốn</option>
          </select>
        </label>
        <div className="quick">
          <button type="button" className={filter.from === today ? 'on' : ''} onClick={() => quick(0)}>Hôm nay</button>
          <button type="button" onClick={() => quick(6)}>7 ngày</button>
          <button type="button" onClick={() => quick(29)}>30 ngày</button>
        </div>
      </section>

      {message && <p className="notice">{message}</p>}
      {data && (
        <section className="card grid-card">
          <div className="grid-head">
            <div className="grid-sum">
              <span><b>{data.rows.length}</b> dòng</span>
              <span className="good"><i className="dot-ok" /> <b>{counts.ok}</b> trong hòa vốn</span>
              <span className="bad"><i className="dot-over" /> <b>{counts.over}</b> vượt hòa vốn</span>
            </div>
            <div className="grid-legend">
              <span><i className="cell-key ok" />≤ hòa vốn</span>
              <span><i className="cell-key warn" />vượt ≤ 15%</span>
              <span><i className="cell-key over" />vượt &gt; 15%</span>
              <label className="check"><input type="checkbox" checked={compact} onChange={(e) => setCompact(e.target.checked)} /> Rút gọn (k)</label>
            </div>
          </div>

          <div className="grid-scroll">
            <table className="price-grid">
              <thead>
                <tr>
                  <th className="s1">Ngày</th>
                  <th className="s2">Tài khoản</th>
                  <th className="s3">Mã SP</th>
                  <th className="num">Hòa vốn</th>
                  {HOURS.map((h) => <th key={h} className={`h ${filter.to === today && h === hourNow ? 'now' : ''}`}>{hh(h)}</th>)}
                  <th className="num">Mới nhất</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((r, i) => {
                  const prev = shown[i - 1];
                  const newDay = !prev || prev.date !== r.date;
                  const latest = r.stats.latest;
                  return (
                    <tr key={`${r.date}|${r.accountId}|${r.productCode}`} className={newDay ? 'day-start' : ''}>
                      <td className="s1">{newDay ? <b>{viDate(r.date)}</b> : ''}</td>
                      <td className="s2">{r.account}</td>
                      <td className="s3"><span className="code">{r.productCode || '—'}</span></td>
                      <td className="num be">{r.breakeven == null ? '—' : money(r.breakeven)}</td>
                      {r.prices.map((p, h) => (
                        <td key={h} className={`c ${tone(p, r.breakeven)} ${r.date === today && h === hourNow ? 'now' : ''}`}
                          title={p === null ? '' : `${viDate(r.date)} ${hh(h)} · giá số ${money(p)}${r.breakeven == null ? '' : ` · hòa vốn ${money(r.breakeven)}`}`}>
                          {p === null ? '' : compact ? short(p) : money(p)}
                        </td>
                      ))}
                      <td className={`num last ${tone(latest, r.breakeven)}`}>{latest === null ? '—' : money(latest)}</td>
                    </tr>
                  );
                })}
                {!shown.length && <tr><td colSpan={29} className="empty">Chưa có dữ liệu trong khoảng này. Số được ghi mỗi lần hệ thống lấy số mới, từ lúc bật tính năng.</td></tr>}
              </tbody>
            </table>
          </div>

          <div className="grid-foot">
            <span className="muted-line">Cập nhật lúc {updated} · tự làm mới mỗi 20 giây · rê chuột vào ô để xem chi tiết</span>
            {pages > 1 && (
              <span className="pager">
                <button type="button" disabled={current <= 1} onClick={() => setPage(current - 1)}>‹</button>
                <span>{current} / {pages}</span>
                <button type="button" disabled={current >= pages} onClick={() => setPage(current + 1)}>›</button>
              </span>
            )}
          </div>
        </section>
      )}
    </>
  );
}
