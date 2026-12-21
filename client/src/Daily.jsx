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

// Hiện chỉ có Facebook; thêm nền tảng khác sau thì thêm cột/dòng ở đây.
const PLATFORM = 'Facebook';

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
  const KEY = 'dailyEdits1';
  const [edits, setEdits] = useState(() => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } });
  const save = (next) => { setEdits(next); try { localStorage.setItem(KEY, JSON.stringify(next)); } catch {} };
  const setEdit = (k, text) => {
    const t = String(text).trim();
    const next = { ...edits };
    const n = Number(t.replace(/\./g, '').replace(',', '.'));
    if (t === '' || !Number.isFinite(n) || n < 0) delete next[k]; else next[k] = n;
    save(next);
  };
  // Áp số đã sửa rồi tính lại giá số; dòng Tổng cộng lại từ các ô đã sửa.
  const view = (() => {
    if (!data) return null;
    const sum = products.map(() => ({ spend: 0, leads: 0 }));
    const days = data.days.map((d) => ({ date: d.date, cells: d.cells.map((c, i) => {
      const code = products[i].code;
      const pick = (k, v) => edits[`${d.date}|${code}|${k}`] ?? v;
      const spend = pick('spend', c.spend), leads = pick('leads', c.leads), breakeven = pick('breakeven', c.breakeven);
      sum[i].spend += spend || 0;
      sum[i].leads += leads || 0;
      return { spend, leads, breakeven, costPerLead: leads > 0 ? spend / leads : null };
    }) }));
    const total = data.total.map((c, i) => ({ spend: sum[i].spend, leads: sum[i].leads, breakeven: c.breakeven, costPerLead: sum[i].leads > 0 ? sum[i].spend / sum[i].leads : null }));
    return { days, total };
  })();
  const editCount = Object.keys(edits).length;
  const cell = (c, k, date, code) => {
    const lv = k === 'spend' ? level(c) : ''; // chỉ tô ô số tiền chi tiêu
    const v = c[k];
    const text = v === null || v === undefined ? '' : money(v);
    if (!date || k === 'costPerLead') return <td key={k} className={`num dl ${lv}`}>{text}</td>;
    const ek = `${date}|${code}|${k}`;
    return (
      <td key={k} className={`num dl ${lv}${ek in edits ? ' edited' : ''}`}>
        <input className="dcell" key={text} defaultValue={text} inputMode="numeric" title="Sửa số, Enter để lưu; xóa trống để về số gốc"
          onFocus={(e) => e.target.select()} onKeyDown={(e) => { if (e.key === 'Enter') e.target.blur(); }}
          onBlur={(e) => { if (e.target.value !== text) setEdit(ek, e.target.value); }} />
      </td>
    );
  };

  return (
    <>
      <section className="card filters">
        <label>Từ ngày<input type="date" value={filter.from} max={filter.to} onChange={(e) => setFilter((f) => ({ ...f, from: e.target.value }))} /></label>
        <label>Đến ngày<input type="date" value={filter.to} min={filter.from} max={day()} onChange={(e) => setFilter((f) => ({ ...f, to: e.target.value }))} /></label>
        <div className="actions">
          <span className="daily-legend"><i className="lg bad" />Lỗ (số tiền chi tiêu, giá số vượt hòa vốn trên {SLIGHT * 100}%)</span>
          <span className="daily-legend"><i className="lg warn" />Hơi lỗ (vượt tới {SLIGHT * 100}%)</span>
          {editCount > 0 && <button onClick={() => window.confirm('Xóa hết số đã sửa, về số gốc?') && save({})}>Về số gốc ({editCount} ô đã sửa)</button>}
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
                <th rowSpan={2}>Nền tảng</th>
                {products.map((p) => <th key={p.code} colSpan={4} className="grp">{p.code}</th>)}
              </tr>
              <tr>
                {products.map((p) => ['Chi tiêu', 'Số lead', 'Giá số', 'Hòa vốn'].map((h) => <th key={`${p.code}${h}`} className="num sub">{h}</th>))}
              </tr>
            </thead>
            <tbody>
              {view.days.map((d) => (
                <tr key={d.date}>
                  <td>{viDate(d.date)}</td>
                  <td className="plat">{PLATFORM}</td>
                  {d.cells.map((c, i) => ['spend', 'leads', 'costPerLead', 'breakeven'].map((k) => cell(c, k, d.date, products[i].code)))}
                </tr>
              ))}
              <tr className="total">
                <td>Tổng</td>
                <td className="plat">{PLATFORM}</td>
                {view.total.map((c) => ['spend', 'leads', 'costPerLead', 'breakeven'].map((k) => cell(c, k)))}
              </tr>
            </tbody>
          </table>
        )}
      </section>
    </>
  );
}
