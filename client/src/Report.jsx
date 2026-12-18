import { useCallback, useEffect, useState } from 'react';
import { api, day, money } from './api.js';

const GROUPS = [['daily', 'Ngày + chiến dịch'], ['campaign', 'Chiến dịch'], ['product', 'Sản phẩm'], ['day', 'Ngày']];
const PRESETS = [['Hôm nay', 0, 0], ['Hôm qua', -1, -1], ['7 ngày', -6, 0], ['30 ngày', -29, 0]];

const tone = (n) => (n === null ? '' : n >= 0 ? 'gain' : 'loss');
// Có dấu +/− để không chỉ dựa vào màu.
const signed = (n) => (n === null ? '—' : `${n > 0 ? '+' : ''}${money(n)}`);
const viDate = (d) => d.split('-').reverse().join('/');

function stamp(value) {
  if (!value) return '—';
  const d = new Date(value);
  const time = d.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  return d.toDateString() === new Date().toDateString() ? time : `${time} ${d.toLocaleDateString('vi-VN')}`;
}

export default function Report({ me, reload }) {
  const [filter, setFilter] = useState({ from: day(), to: day(), group: 'daily', accountId: '' });
  const [accounts, setAccounts] = useState([]);
  const [data, setData] = useState(null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState('');
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(20);
  const set = (patch) => { setPage(1); setFilter((f) => ({ ...f, ...patch })); };

  const load = useCallback(async (quiet) => {
    try {
      const [report, list] = await Promise.all([api(`/report?${new URLSearchParams(filter)}`), api('/accounts')]);
      setData(report);
      setAccounts(list);
      if (!quiet) setMessage('');
    } catch (err) {
      setData(null);
      setMessage(err.message);
    }
  }, [filter]);

  useEffect(() => {
    load();
    const timer = setInterval(() => load(true), 20000);
    return () => clearInterval(timer);
  }, [load]);

  async function run(name, job) {
    setBusy(name);
    setMessage('');
    try {
      setMessage(await job());
      await load(true);
    } catch (err) {
      setMessage(err.message);
    } finally {
      setBusy('');
    }
  }

  const sync = () => run('sync', async () => {
    const results = await api('/sync', { method: 'POST', body: filter });
    const failed = results.filter((r) => r.error);
    if (!results.length) return 'Chưa có tài khoản quảng cáo nào. Vào mục Cài đặt để thêm.';
    return failed.length ? failed.map((r) => `${r.account}: ${r.error}`).join(' · ') : 'Đã lấy số mới từ Meta.';
  });

  const push = () => run('sheet', async () => {
    await api('/sheet', { method: 'POST', body: filter });
    return 'Đã ghi vào tab "Báo cáo" của Google Sheet.';
  });

  const { group } = filter;
  const show = { date: group === 'daily' || group === 'day', campaign: group !== 'day', product: group !== 'day' };
  const lastSync = accounts.map((a) => a.lastSyncAt).filter(Boolean).sort().at(-1);
  const syncByName = Object.fromEntries(accounts.map((a) => [a.name, a.lastSyncAt]));
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const left = lastSync ? Math.round((new Date(lastSync).getTime() + (data?.refreshMinutes || 5) * 60000 - now) / 1000) : 0;
  const errors = accounts.filter((a) => a.lastError);
  const t = data?.total;
  const pages = Math.max(1, Math.ceil((data?.rows.length || 0) / size));
  const curPage = Math.min(page, pages);

  return (
    <>
      <section className="card filters">
        <label>Từ ngày<input type="date" value={filter.from} max={filter.to} onChange={(e) => set({ from: e.target.value })} /></label>
        <label>Đến ngày<input type="date" value={filter.to} min={filter.from} onChange={(e) => set({ to: e.target.value })} /></label>
        <div className="chips">
          {PRESETS.map(([label, a, b]) => (
            <button key={label} className={filter.from === day(a) && filter.to === day(b) ? 'active' : ''} onClick={() => set({ from: day(a), to: day(b) })}>{label}</button>
          ))}
        </div>
        <label>Xem theo
          <select value={group} onChange={(e) => set({ group: e.target.value })}>
            {GROUPS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </label>
        <label>Tài khoản
          <select value={filter.accountId} onChange={(e) => set({ accountId: e.target.value })}>
            <option value="">Tất cả</option>
            {accounts.map((a) => <option key={a._id} value={a._id}>{a.name}</option>)}
          </select>
        </label>
        <div className="actions">
          <button className="primary" disabled={!!busy} onClick={sync}>{busy === 'sync' ? 'Đang lấy…' : 'Lấy số mới'}</button>
          {me.sheet && (
            <>
              <select value={me.sheetMode} title="Cách tính trên Google Sheet" onChange={async (e) => { await api('/me/sheet-mode', { method: 'PUT', body: { mode: e.target.value } }); reload?.(); }}>
                <option value="server">Sheet: số cố định (máy chủ tính)</option>
                <option value="formula">Sheet: công thức (Sheet tự tính)</option>
              </select>
              <button disabled={!!busy} onClick={push}>{busy === 'sheet' ? 'Đang ghi…' : 'Đẩy sang Google Sheet'}</button>
            </>
          )}
        </div>
      </section>

      {message && <p className="notice">{message}</p>}
      {errors.map((a) => <p className="notice error" key={a._id}>{a.name}: {a.lastError}</p>)}

      {t && (
        <>
          <section className="tiles">
            <div className="card"><span>Chi tiêu</span><b>{money(t.spend)}</b></div>
            <div className="card"><span>Số lead</span><b>{money(t.leads)}</b></div>
            <div className="card"><span>Giá số</span><b>{money(t.costPerLead)}</b></div>
            <div className={`card ${tone(t.profit)}`}><span>Tổng lợi nhuận</span><b>{signed(t.profit)}</b></div>
          </section>
          {t.missingSpend > 0 && (
            <p className="notice">Có {money(t.missingSpend)} đ chi tiêu chưa xác định được giá hòa vốn nên chưa tính vào lợi nhuận (khai báo ở mục Hòa vốn hoặc gán ở mục Chiến dịch).</p>
          )}
          <section className="card table stack">
            <table>
              <thead>
                <tr>
                  {show.date && <th>Ngày</th>}
                  {show.campaign && <th>Chiến dịch</th>}
                  <th>Tk fb ads</th>
                  {show.product && <th>Mã SP</th>}
                  <th className="num">Chi tiêu</th><th className="num">Số lead</th><th className="num">Giá số</th>
                  <th className="num">Hòa vốn</th><th className="num">Lãi/lead</th><th className="num">Tổng lợi nhuận</th>
                  <th>Cập nhật lúc</th>
                </tr>
              </thead>
              <tbody>
                {data.rows.slice((curPage - 1) * size, curPage * size).map((r) => (
                  <tr key={`${r.date}|${r.campaignId}|${r.product}|${r.campaign}`}>
                    {show.date && <td data-label="Ngày">{viDate(r.date)}</td>}
                    {show.campaign && <td className="name">{r.campaign}</td>}
                    <td data-label="Tk fb ads">{r.account}</td>
                    {show.product && <td data-label="Mã SP">{r.product || <em>chưa rõ</em>}</td>}
                    <td data-label="Chi tiêu" className="num">{money(r.spend)}</td>
                    <td data-label="Số lead" className="num">{money(r.leads)}</td>
                    <td data-label="Giá số" className="num">{money(r.costPerLead)}</td>
                    <td data-label="Hòa vốn" className="num">{money(r.breakeven)}</td>
                    <td data-label="Lãi/lead" className={`num ${tone(r.profitPerLead)}`}>{signed(r.profitPerLead)}</td>
                    <td data-label="Tổng lợi nhuận" className={`num ${tone(r.profit)}`}>{signed(r.profit)}{r.profit !== null && !r.complete && ' *'}</td>
                    <td data-label="Cập nhật lúc">{stamp(syncByName[r.account])}</td>
                  </tr>
                ))}
                {!data.rows.length && <tr><td colSpan="11" className="empty">Chưa có số trong khoảng này. Bấm "Lấy số mới".</td></tr>}
              </tbody>
              {data.rows.length > 0 && (
                <tfoot>
                  <tr>
                    <td className="name" colSpan={1 + show.date + show.campaign + show.product}>TỔNG</td>
                    <td data-label="Chi tiêu" className="num">{money(t.spend)}</td>
                    <td data-label="Số lead" className="num">{money(t.leads)}</td>
                    <td data-label="Giá số" className="num">{money(t.costPerLead)}</td>
                    <td />
                    <td data-label="Lãi/lead" className={`num ${tone(t.profitPerLead)}`}>{signed(t.profitPerLead)}</td>
                    <td data-label="Tổng lợi nhuận" className={`num ${tone(t.profit)}`}>{signed(t.profit)}</td>
                    <td />
                  </tr>
                </tfoot>
              )}
            </table>
          </section>
          {data.rows.length > 10 && (
            <div className="pager">
              <span>{(curPage - 1) * size + 1}–{Math.min(curPage * size, data.rows.length)} / {data.rows.length} dòng</span>
              <button disabled={curPage <= 1} onClick={() => setPage(curPage - 1)}>‹ Trước</button>
              <b>Trang {curPage}/{pages}</b>
              <button disabled={curPage >= pages} onClick={() => setPage(curPage + 1)}>Sau ›</button>
              <select value={size} onChange={(e) => { setSize(Number(e.target.value)); setPage(1); }}>
                {[20, 50, 100].map((n) => <option key={n} value={n}>{n} dòng/trang</option>)}
              </select>
            </div>
          )}
          <div className="live-bar">
            <span className={`live-dot ${left > 0 ? '' : 'wait'}`} />
            {lastSync ? (
              <>
                <b>{left > 0 ? `Số mới sau ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` : 'Đang chờ số mới từ Meta…'}</b>
                <span>Lấy lần cuối {stamp(lastSync)} · trang tự làm mới mỗi 20 giây</span>
              </>
            ) : <b>Chưa lấy số lần nào</b>}
          </div>
          {data.rows.some((r) => r.profit !== null && !r.complete) && <p className="hint">* Dòng có một phần chi tiêu chưa rõ hòa vốn.</p>}
        </>
      )}
    </>
  );
}
