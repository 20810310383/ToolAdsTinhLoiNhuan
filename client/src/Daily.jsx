import { useCallback, useEffect, useState } from 'react';
import { api, day, money } from './api.js';

const viDate = (d) => d.split('-').reverse().join('/');
const SLIGHT = 0.1; // vượt hòa vốn tới 10% = hơi lỗ (tím), hơn nữa = lỗ (đỏ)

/** '' = bình thường, 'warn' = hơi lỗ, 'bad' = lỗ. */
function level(c) {
  if (!c || c.spend === null || c.spend <= 0 && !c.leads) return '';
  if (c.breakeven === null || c.breakeven === undefined || c.breakeven <= 0) return '';
  if (!c.leads) return c.spend > 0 ? 'bad' : '';
  const ratio = c.costPerLead / c.breakeven;
  return ratio <= 1 ? '' : ratio <= 1 + SLIGHT ? 'warn' : 'bad';
}

export default function Daily() {
  const [filter, setFilter] = useState({ from: `${day().slice(0, 8)}01`, to: day() });
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setBusy(true);
    try {
      setData(await api(`/report/matrix?${new URLSearchParams(filter)}`));
      setError('');
    } catch (err) { setError(err.message); }
    setBusy(false);
  }, [filter]);

  useEffect(() => { load(); }, [load]);

  const products = data?.products || [];
  const cell = (c, k) => {
    const lv = k === 'spend' ? level(c) : ''; // chỉ tô ô số tiền chi tiêu
    const v = k === 'spend' ? c.spend : k === 'leads' ? c.leads : k === 'costPerLead' ? c.costPerLead : c.breakeven;
    return <td key={k} className={`num dl ${lv}`}>{v === null || v === undefined ? '' : money(v)}</td>;
  };

  return (
    <>
      <section className="card filters">
        <label>Từ ngày<input type="date" value={filter.from} max={filter.to} onChange={(e) => setFilter((f) => ({ ...f, from: e.target.value }))} /></label>
        <label>Đến ngày<input type="date" value={filter.to} min={filter.from} max={day()} onChange={(e) => setFilter((f) => ({ ...f, to: e.target.value }))} /></label>
        <div className="actions">
          <span className="daily-legend"><i className="lg bad" />Lỗ (số tiền chi tiêu, giá số vượt hòa vốn trên {SLIGHT * 100}%)</span>
          <span className="daily-legend"><i className="lg warn" />Hơi lỗ (vượt tới {SLIGHT * 100}%)</span>
          <button disabled={busy} onClick={load}>{busy ? 'Đang tải…' : 'Làm mới'}</button>
        </div>
      </section>
      {error && <p className="notice error">{error}</p>}
      <section className="card table stack">
        {!data ? <p className="muted">Đang tải…</p> : !data.days.length ? <p className="muted">Không có số liệu trong khoảng này.</p> : (
          <table className="daily">
            <thead>
              <tr>
                <th rowSpan={2}>Ngày</th>
                {products.map((p) => <th key={p.code} colSpan={4} className="grp">{p.code}</th>)}
              </tr>
              <tr>
                {products.map((p) => ['Chi tiêu', 'Số lead', 'Giá số', 'Hòa vốn'].map((h) => <th key={`${p.code}${h}`} className="num sub">{h}</th>))}
              </tr>
            </thead>
            <tbody>
              {data.days.map((d) => (
                <tr key={d.date}>
                  <td>{viDate(d.date)}</td>
                  {d.cells.map((c) => ['spend', 'leads', 'costPerLead', 'breakeven'].map((k) => cell(c, k)))}
                </tr>
              ))}
              <tr className="total">
                <td>Tổng</td>
                {data.total.map((c) => ['spend', 'leads', 'costPerLead', 'breakeven'].map((k) => cell(c, k)))}
              </tr>
            </tbody>
          </table>
        )}
      </section>
    </>
  );
}
