import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, copyText, day, loadOverride, money, saveOverride } from './api.js';

const GROUPS = [['adset', 'Ngày + nhóm QC'], ['adsetAll', 'Nhóm QC'], ['daily', 'Ngày + chiến dịch'], ['campaign', 'Chiến dịch'], ['product', 'Sản phẩm'], ['day', 'Ngày']];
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

export default function Report({ me, reload, goTo }) {
  const [filter, setFilter] = useState({ from: day(), to: day(), group: 'adset', accountId: '', product: '', adset: '' });
  const [accounts, setAccounts] = useState([]);
  const pickedAcc = filter.accountId ? filter.accountId.split(',') : [];
  const [raw, setData] = useState(null);
  // Hệ số lợi nhuận (%) theo từng nhóm QC / chiến dịch (không đặt thì 100%), lưu trên trình duyệt.
  const [pcts, setPcts] = useState(() => { try { return JSON.parse(localStorage.getItem('profitPcts3')) || {}; } catch { return {}; } });
  // % cộng thêm vào chi tiêu theo từng dòng (chỉ dòng đó ăn theo), lưu trên trình duyệt.
  const [sadj, setSadj] = useState(() => { try { return JSON.parse(localStorage.getItem('spendAdj3')) || {}; } catch { return {}; } });
  // Giữ cache trình duyệt, đồng thời lưu DB mỗi lần người dùng sửa; khi mở trang thì lấy bản DB (nếu có).
  const savePcts = (next) => { setPcts(next); try { localStorage.setItem('profitPcts3', JSON.stringify(next)); } catch {} saveOverride('profitPcts3', next); };
  const saveSadj = (next) => { setSadj(next); try { localStorage.setItem('spendAdj3', JSON.stringify(next)); } catch {} saveOverride('spendAdj3', next); };
  useEffect(() => {
    loadOverride('profitPcts3').then((v) => { if (v && Object.keys(v).length) { setPcts(v); try { localStorage.setItem('profitPcts3', JSON.stringify(v)); } catch {} } });
    loadOverride('spendAdj3').then((v) => { if (v && Object.keys(v).length) { setSadj(v); try { localStorage.setItem('spendAdj3', JSON.stringify(v)); } catch {} } });
  }, []);
  const ek = (r) => `${r.date}|${r.adsetId}|${r.campaignId}|${r.product}|${r.campaign}|${r.account}`;
  const kOf = (r) => { const v = Number(pcts[ek(r)]); return v > 0 ? v / 100 : 1; };
  const data = useMemo(() => {
    if (!raw) return raw;
    // Chỉ nhân khi lợi nhuận dương; lỗ (âm) giữ nguyên 100%.
    const sc = (o, k) => { const g = o.profit > 0 ? k : 1; return { ...o, profitPct: k * 100, profit: o.profit === null ? null : o.profit * g, profitPerLead: o.profitPerLead == null ? o.profitPerLead : o.profitPerLead * g }; };
    // Bước 1: cộng thêm % chi tiêu của riêng dòng; lợi nhuận trừ phần chi tiêu tăng thêm.
    const withSpend = raw.rows.map((r) => {
      const p = Number(sadj[ek(r)]);
      if (!p) return r;
      const spend = r.spend * (1 + p / 100), d = spend - r.spend;
      const kl = r.profit !== null && r.profitPerLead ? r.profit / r.profitPerLead : null;
      const profit = r.profit === null ? null : r.profit - d;
      return { ...r, spend, costPerLead: r.leads ? spend / r.leads : r.costPerLead, profit, profitPerLead: profit !== null && kl ? profit / kl : r.profitPerLead };
    });
    const rows = withSpend.map((r) => sc(r, kOf(r)));
    let total = raw.total;
    if (total) {
      const dSpend = withSpend.reduce((a, r, n) => a + r.spend - raw.rows[n].spend, 0);
      const dProfit1 = withSpend.reduce((a, r, n) => a + (r.profit === null ? 0 : r.profit - raw.rows[n].profit), 0);
      if (dSpend) total = { ...total, spend: total.spend + dSpend, costPerLead: total.costPerLead == null || !total.spend ? total.costPerLead : total.costPerLead * (total.spend + dSpend) / total.spend, profit: total.profit === null ? null : total.profit + dProfit1, profitPerLead: total.profitPerLead == null || !total.profit ? total.profitPerLead : total.profitPerLead * (total.profit + dProfit1) / total.profit };
      const profit = total.profit === null ? null : total.profit + rows.reduce((a, r, n) => a + (r.profit === null ? 0 : r.profit - withSpend[n].profit), 0);
      const ratio = total.profit ? profit / total.profit : 1;
      total = { ...total, profit, profitPerLead: total.profitPerLead == null ? total.profitPerLead : total.profitPerLead * ratio };
    }
    return { ...raw, rows, total };
  }, [raw, pcts, sadj]); // eslint-disable-line react-hooks/exhaustive-deps
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState('');
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(20);
  const [sort, setSort] = useState({ key: '', dir: 'desc' });
  // Bấm lần 1: giảm dần (số) / A→Z (chữ); lần 2: đảo chiều; lần 3: về thứ tự mặc định.
  const sortBy = (key, text) => {
    setPage(1);
    setSort((s) => (s.key !== key ? { key, dir: text ? 'asc' : 'desc' } : s.dir === (text ? 'asc' : 'desc') ? { key, dir: text ? 'desc' : 'asc' } : { key: '', dir: 'desc' }));
  };
  const [picked, setPicked] = useState(() => new Set());
  const set = (patch) => { setPage(1); setPicked(new Set()); setFilter((f) => ({ ...f, ...patch })); };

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

  // Bấm ra ngoài thì đóng các ô chọn nhiều (details.multi).
  useEffect(() => {
    const close = (e) => document.querySelectorAll('details.multi[open]').forEach((d) => { if (!d.contains(e.target)) d.removeAttribute('open'); });
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);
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

  const [mktOpen, setMktOpen] = useState(false);
  const [mktUrl, setMktUrl] = useState(() => localStorage.getItem('mktSheetUrl') || '');
  const pushMatrix = () => run('matrix', async () => {
    const r = await api('/sheet/matrix', { method: 'POST', body: { from: filter.from, to: filter.to } });
    if (r?.url) { setMktUrl(r.url); localStorage.setItem('mktSheetUrl', r.url); }
    return `Đã ghi tab "Thống kê ngày" (${filter.from} → ${filter.to}) vào Google Sheet.`;
  });

  const { group } = filter;
  const isAdset = group === 'adset' || group === 'adsetAll';
  const show = { date: group === 'daily' || group === 'day' || group === 'adset', campaign: group !== 'day', adset: isAdset, product: group !== 'day' };
  const pickedProd = filter.product ? filter.product.split(',') : [];
  const pickedAdset = filter.adset ? filter.adset.split(',') : [];
  const optProducts = data?.options?.products || [];
  const optAdsets = (data?.options?.adsets || []).filter((a) => !pickedProd.length || pickedProd.includes(a.product));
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
  const sorted = useMemo(() => {
    const rows = data?.rows || [];
    if (!sort.key) return rows;
    const val = (r) => (sort.key === 'updated' ? (syncByName[r.account] ? new Date(syncByName[r.account]).getTime() : null) : r[sort.key]);
    const k = sort.dir === 'asc' ? 1 : -1;
    return [...rows].sort((a, b) => {
      const x = val(a), y = val(b);
      if (x === null || x === undefined || x === '') return (y === null || y === undefined || y === '') ? 0 : 1; // ô trống luôn xuống cuối
      if (y === null || y === undefined || y === '') return -1;
      return (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'vi', { numeric: true })) * k;
    });
  }, [data, sort, accounts]); // eslint-disable-line react-hooks/exhaustive-deps
  const PLATFORMS = { facebook: 'Facebook', google: 'Google', zalo: 'Zalo', tiktok: 'TikTok' };
  // Hiển thị/nhập theo "% cộng thêm": +10 là tăng 10%, -5 là giảm 5%, 0 là giữ nguyên.
  const adj = (f) => Math.round((f - 1) * 10000) / 100;
  const adjText = (f) => { const a = adj(f); return (a > 0 ? '+' : '') + a + '%'; };
  const parseAdj = (v) => { if (String(v).trim() === '') return 0; const n = Number(String(v).replace(',', '.').replace(/[%\s]/g, '')); return Number.isFinite(n) && n > -100 ? n : null; };
  const spendPct = (r) => [...new Set(String(r.account || '').split(', ').map((n) => { const a = accounts.find((x) => x.name === n); return a ? (a.currency && a.currency !== 'VND' ? 'tỷ giá ' + (a.spendFactor ?? 1) : adjText(a.spendFactor ?? 1)) : null; }).filter((v) => v !== null))].join(' / ');
  const platOf = (name) => { const a = accounts.find((x) => x.name === name); return PLATFORMS[a?.platform || 'facebook'] || a?.platform; };
  const keyOf = (r) => `${r.date}|${r.adsetId}|${r.campaignId}|${r.product}|${r.campaign}|${r.account}`;
  const pageRows = sorted.slice((curPage - 1) * size, curPage * size);
  const chosen = sorted.filter((r) => picked.has(keyOf(r)));
  const pageAll = sorted.length > 0 && sorted.every((r) => picked.has(keyOf(r)));
  const pageSome = sorted.some((r) => picked.has(keyOf(r)));
  const toggle = (r) => setPicked((p) => { const n = new Set(p); const k = keyOf(r); if (n.has(k)) n.delete(k); else n.add(k); return n; });
  const togglePage = () => setPicked((p) => { const n = new Set(p); sorted.forEach((r) => (pageAll ? n.delete(keyOf(r)) : n.add(keyOf(r)))); return n; });
  const sel = chosen.reduce((s, r) => ({ spend: s.spend + (r.spend || 0), leads: s.leads + (r.leads || 0), profit: s.profit + (r.profit || 0), known: s.known + (r.profit === null ? 0 : 1) }), { spend: 0, leads: 0, profit: 0, known: 0 });
  const cols = [
    show.date && ['Ngày', (r) => viDate(r.date)], show.campaign && ['Chiến dịch', (r) => r.campaign], show.campaign && ['Tk fb ads', (r) => r.account], show.adset && ['Nhóm quảng cáo', (r) => r.adset], show.adset && ['Ngân sách nhóm', (r) => r.adsetBudget || ''],
    show.product && ['Mã SP', (r) => r.product || ''], ['Chi tiêu', (r) => r.spend], ['Số lead', (r) => r.leads], ['Giá số', (r) => r.costPerLead],
    ['Hòa vốn', (r) => r.breakeven], ['Lãi/lead', (r) => r.profitPerLead], ['Tổng lợi nhuận', (r) => r.profit],
  ].filter(Boolean);
  async function editBreakeven(codes) {
    codes = [...new Set(codes.filter(Boolean))];
    if (!codes.length) { setMessage('Các dòng này chưa có mã SP nên chưa sửa được giá hòa vốn.'); return; }
    const cur = data?.rows.find((r) => codes.includes(r.product))?.breakeven;
    const v = window.prompt(`Giá hòa vốn mới cho ${codes.length > 1 ? codes.length + ' mã (' + codes.join(', ') + ')' : codes[0]}:`, cur ?? '');
    if (v === null) return;
    const n = Number(String(v).replace(/[.,\s]/g, ''));
    if (!(n > 0)) { setMessage('Giá hòa vốn phải là số lớn hơn 0.'); return; }
    try {
      for (const code of codes) await api('/products', { method: 'PUT', body: { code, breakeven: n } });
      setMessage(`Đã cập nhật hòa vốn ${money(n)} cho ${codes.join(', ')}.`);
      load(true);
    } catch (e) { setMessage(e.message); }
  }
  // Chi tiêu: cộng thêm % cho đúng những dòng được chọn (không đụng tới các dòng khác).
  function editSpend(rows) {
    const keys = [...new Set(rows.map(ek))];
    const cur = new Set(rows.map((r) => Number(sadj[ek(r)]) || 0));
    const label = keys.length > 1 ? `${keys.length} dòng đã chọn` : 'dòng này';
    const v = window.prompt(`CHI TIÊU của ${label}\nCộng thêm bao nhiêu % so với số hiện tại?\n\n• Nhập 10  → chi tiêu tăng 10% (VD 1.000.000 thành 1.100.000)\n• Nhập -5  → chi tiêu giảm 5%\n• Nhập 0 hoặc để trống → giữ nguyên\n\nChỉ áp dụng cho ${label}; lợi nhuận tự trừ phần chênh lệch.`, cur.size === 1 ? String([...cur][0]) : '');
    if (v === null) return;
    const pct = parseAdj(v);
    if (pct === null) { setMessage('Nhập số % cộng thêm (VD 10, -5, 0). Không được nhỏ hơn hoặc bằng -100.'); return; }
    const next = { ...sadj };
    for (const k of keys) { if (!pct) delete next[k]; else next[k] = pct; }
    saveSadj(next);
    setMessage(`Đã đặt chi tiêu ${pct > 0 ? '+' : ''}${pct}% cho ${keys.length} dòng.`);
  }
  function editProfitPct(rows) {
    const keys = [...new Set(rows.map(ek))];
    const cur = new Set(rows.map((r) => Math.round(kOf(r) * 10000) / 100));
    const v = window.prompt(`TỔNG LỢI NHUẬN của ${keys.length} dòng\nChỉ lấy bao nhiêu % tổng lợi nhuận?\n\n• Nhập 80  → lấy 80% (lợi nhuận 100.000 hiển thị 80.000)\n• Nhập 100, 0 hoặc để trống → giữ nguyên\n• Nhập 120 → lấy 120%\n\nChỉ áp dụng khi lợi nhuận DƯƠNG; dòng đang lỗ (âm) luôn giữ nguyên.\nChỉ đổi cách hiển thị trong bảng này (lưu trên trình duyệt), không ảnh hưởng Google Sheet/Telegram.`, cur.size === 1 ? [...cur][0] : '100');
    if (v === null) return;
    let n = String(v).trim() === '' ? 100 : Number(String(v).replace(',', '.').replace(/[%\s]/g, ''));
    if (n === 0) n = 100; // bỏ trống hoặc 0 = giữ nguyên
    if (!(n > 0)) { setMessage('Nhập số % lớn hơn 0 (VD 80), hoặc để trống/0 để giữ nguyên.'); return; }
    const next = { ...pcts };
    for (const k of keys) { if (n === 100) delete next[k]; else next[k] = n; }
    savePcts(next);
    setMessage(`Đã đặt tổng lợi nhuận lấy ${n}% cho ${keys.length} dòng.`);
  }
  const grid = () => [cols.map(([h]) => h), ...chosen.map((r) => cols.map(([, f]) => { const v = f(r); return v === null || v === undefined ? '' : v; }))];
  async function copyPicked() {
    const text = grid().map((row) => row.map((v) => String(v).replace(/[\t\r\n]+/g, ' ')).join('\t')).join('\n');
    try { await navigator.clipboard.writeText(text); } catch {
      const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove();
    }
    setMessage(`Đã sao chép ${chosen.length} dòng. Dán thẳng vào Excel / Google Sheet.`);
  }
  function csvPicked() {
    const csv = grid().map((row) => row.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' }));
    a.download = `bao-cao-${filter.from}_${filter.to}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  }
  const Th = ({ k, text, num, children }) => (
    <th className={`sortable ${num ? 'num' : ''} ${sort.key === k ? 'sorted' : ''}`} aria-sort={sort.key === k ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}>
      <button type="button" onClick={() => sortBy(k, text)} title="Bấm để sắp xếp">
        {children}<i className="arrow">{sort.key === k ? (sort.dir === 'asc' ? '▲' : '▼') : '↕'}</i>
      </button>
    </th>
  );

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
        <div className="field">Tài khoản
          <details className="multi">
            <summary>{pickedAcc.length === 0 || pickedAcc.length === accounts.length ? 'Tất cả' : pickedAcc.length === 1 ? (accounts.find((a) => a._id === pickedAcc[0])?.name || '1 tài khoản') : `${pickedAcc.length} tài khoản`}</summary>
            <div className="multi-list">
              <label><input type="checkbox" checked={pickedAcc.length === 0} onChange={() => set({ accountId: '' })} /> Tất cả</label>
              {accounts.map((a) => (
                <label key={a._id}><input type="checkbox" checked={pickedAcc.includes(a._id)} onChange={() => set({ accountId: (pickedAcc.includes(a._id) ? pickedAcc.filter((x) => x !== a._id) : [...pickedAcc, a._id]).join(',') })} /> {a.name}</label>
              ))}
            </div>
          </details>
        </div>
        <div className="field">Mã SP
          <details className="multi">
            <summary>{pickedProd.length === 0 ? 'Tất cả' : pickedProd.length === 1 ? pickedProd[0] : `${pickedProd.length} mã`}</summary>
            <div className="multi-list">
              <label><input type="checkbox" checked={pickedProd.length === 0} onChange={() => set({ product: '', adset: '' })} /> Tất cả</label>
              {optProducts.map((p) => (
                <label key={p}><input type="checkbox" checked={pickedProd.includes(p)} onChange={() => set({ adset: '', product: (pickedProd.includes(p) ? pickedProd.filter((x) => x !== p) : [...pickedProd, p]).join(',') })} /> {p}</label>
              ))}
            </div>
          </details>
        </div>
        <div className="field">Nhóm QC
          <details className="multi">
            <summary>{pickedAdset.length === 0 ? 'Tất cả' : pickedAdset.length === 1 ? (optAdsets.find((a) => a.id === pickedAdset[0])?.name || '1 nhóm') : `${pickedAdset.length} nhóm`}</summary>
            <div className="multi-list">
              <label><input type="checkbox" checked={pickedAdset.length === 0} onChange={() => set({ adset: '' })} /> Tất cả</label>
              {optAdsets.map((a) => (
                <label key={a.id}><input type="checkbox" checked={pickedAdset.includes(a.id)} onChange={() => set({ adset: (pickedAdset.includes(a.id) ? pickedAdset.filter((x) => x !== a.id) : [...pickedAdset, a.id]).join(',') })} /> {a.name}</label>
              ))}
            </div>
          </details>
        </div>
        <div className="actions">
          <button className="primary" disabled={!!busy} onClick={sync}>{busy === 'sync' ? 'Đang lấy…' : 'Lấy số mới'}</button>
          {me.sheet && (
            <>
              <select value={me.sheetMode} title="Cách tính trên Google Sheet" onChange={async (e) => { await api('/me/sheet-mode', { method: 'PUT', body: { mode: e.target.value } }); reload?.(); }}>
                <option value="server">Sheet: số cố định (máy chủ tính)</option>
                <option value="formula">Sheet: công thức (Sheet tự tính)</option>
              </select>
              {/* Tạm ẩn nút đẩy báo cáo: <button disabled={!!busy} onClick={push}>{busy === 'sheet' ? 'Đang ghi…' : 'Đẩy sang Google Sheet'}</button> */}
              <span className="mkt">
                <button onClick={() => setMktOpen((v) => !v)}>Xem báo cáo MKT</button>
                {mktOpen && (
                  <div className="mkt-pop">
                    <p>Bảng mỗi ngày một dòng, mỗi mã sản phẩm có chi tiêu, lead, giá số, hòa vốn. Tự cập nhật lúc 00:15 hằng ngày.</p>
                    {goTo && <button className="primary" onClick={() => goTo('daily')}>Xem trên web</button>}
                    {mktUrl && <a className="button primary" href={mktUrl} target="_blank" rel="noreferrer">Mở Google Sheet</a>}
                    <button disabled={!!busy} title="Ghi đè các ngày trong khoảng Từ ngày – Đến ngày, giữ nguyên các ngày khác" onClick={pushMatrix}>{busy === 'matrix' ? 'Đang ghi…' : `Cập nhật bảng (${filter.from} → ${filter.to})`}</button>
                    {!mktUrl && <small>Bấm “Cập nhật bảng” một lần để hiện nút mở Google Sheet.</small>}
                  </div>
                )}
              </span>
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
          {data.unattributed > 0 && (
            <p className="notice">Có {money(data.unattributed)} đơn chưa rõ nguồn (thiếu ID chiến dịch / nhóm quảng cáo, ví dụ đơn đặt thử) nên không tính vào chiến dịch nào ở bảng dưới.</p>
          )}
          {t.missingSpend > 0 && (
            <p className="notice">Có {money(t.missingSpend)} đ chi tiêu chưa xác định được giá hòa vốn nên chưa tính vào lợi nhuận (khai báo ở mục Hòa vốn hoặc gán ở mục Chiến dịch).</p>
          )}
          <section className="card table stack">
            <table>
              <thead>
                <tr>
                  <th className="pick"><input type="checkbox" aria-label="Chọn tất cả các trang" checked={pageAll} ref={(el) => { if (el) el.indeterminate = pageSome && !pageAll; }} onChange={togglePage} /></th>
                  {show.date && <Th k="date" text>Ngày</Th>}
                  {show.campaign && <Th k="campaign" text>Chiến dịch</Th>}
                  {show.adset && <Th k="adset" text>Nhóm quảng cáo</Th>}
                  {show.product && <Th k="product" text>Mã SP</Th>}
                  <Th k="spend" num>Chi tiêu</Th><Th k="leads" num>Số lead</Th><Th k="costPerLead" num>Giá số</Th>
                  <Th k="breakeven" num>Hòa vốn</Th><Th k="profitPerLead" num>Lãi/lead</Th><Th k="profit" num>Tổng lợi nhuận</Th>
                  <Th k="updated">Cập nhật lúc</Th>
                </tr>
              </thead>
              <tbody>
                {pageRows.map((r) => (
                  <tr key={keyOf(r)} className={picked.has(keyOf(r)) ? 'picked' : ''}>
                    <td className="pick" data-label="Chọn"><input type="checkbox" aria-label="Chọn dòng" checked={picked.has(keyOf(r))} onChange={() => toggle(r)} /></td>
                    {show.date && <td data-label="Ngày">{viDate(r.date)}</td>}
                    {show.campaign && <td className="name">{r.campaign}{r.campaignId && <small className="ids" title="Bấm để sao chép ID chiến dịch" onClick={() => copyText(r.campaignId, 'ID chiến dịch')}>ID: {r.campaignId}</small>}{r.account && <small className="ids">{platOf(r.account)} · TK: {r.account}</small>}</td>}
                    {show.adset && <td className="name">{r.adset || <em>chưa rõ</em>}{r.adsetBudget > 0 && <small className="ids">Ngân sách: {money(r.adsetBudget)}/{r.adsetBudgetType === 'lifetime' ? 'trọn đời' : 'ngày'}{r.adsetStatus && r.adsetStatus !== 'ACTIVE' ? ' · tắt' : ''}</small>}{r.adsetId && <small className="ids" title="Bấm để sao chép ID nhóm" onClick={() => copyText(r.adsetId, 'ID nhóm quảng cáo')}>ID: {r.adsetId}</small>}</td>}
                    {show.product && <td data-label="Mã SP">{r.product || <em>chưa rõ</em>}</td>}
                    <td data-label="Chi tiêu" className="num">{money(r.spend)}{r.account && <button className="edit-be" title="Sửa % chi tiêu của riêng dòng này" onClick={() => editSpend([r])}>✎</button>}{r.account && <small className="pc" title="% cộng thêm vào chi tiêu">{sadj[ek(r)] ? adjText(1 + sadj[ek(r)] / 100) : '0%'}</small>}</td>
                    <td data-label="Số lead" className="num">{money(r.leads)}</td>
                    <td data-label="Giá số" className="num">{money(r.costPerLead)}</td>
                    <td data-label="Hòa vốn" className="num">{money(r.breakeven)}{r.product && <button className="edit-be" title={`Sửa giá hòa vốn của ${r.product}`} onClick={() => editBreakeven([r.product])}>✎</button>}</td>
                    <td data-label="Lãi/lead" className={`num ${tone(r.profitPerLead)}`}>{signed(r.profitPerLead)}</td>
                    <td data-label="Tổng lợi nhuận" className={`num ${tone(r.profit)}`}>{signed(r.profit)}{r.profit !== null && !r.complete && ' *'}<button className="edit-be" title="Sửa % nhân tổng lợi nhuận" onClick={() => editProfitPct([r])}>✎</button><small className="pc" title="Chỉ lấy % này của lợi nhuận khi dương, lỗ giữ nguyên">{r.profit < 0 ? 'lỗ: giữ nguyên' : Math.round(r.profitPct * 100) / 100 + '%'}</small></td>
                    <td data-label="Cập nhật lúc">{stamp(syncByName[r.account])}</td>
                  </tr>
                ))}
                {!data.rows.length && <tr><td colSpan="13" className="empty">Chưa có số trong khoảng này. Bấm "Lấy số mới".</td></tr>}
              </tbody>
              {data.rows.length > 0 && (
                <tfoot>
                  <tr>
                    <td className="name" colSpan={1 + show.date + show.campaign + show.adset + show.product}>TỔNG</td>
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
          {chosen.length > 0 && (
            <div className="pick-bar" role="region" aria-label="Các dòng đã chọn">
              <b>Đã chọn {chosen.length} dòng</b>
              <span>Chi tiêu <b>{money(sel.spend)}</b></span>
              <span>Lead <b>{money(sel.leads)}</b></span>
              <span>Giá số <b>{sel.leads ? money(Math.round(sel.spend / sel.leads)) : '—'}</b></span>
              <span className={sel.known ? tone(sel.profit) : ''}>Lợi nhuận <b>{sel.known ? signed(sel.profit) : '—'}</b></span>
              <div className="pick-actions">
                {chosen.length < sorted.length && <button onClick={() => setPicked(new Set(sorted.map(keyOf)))}>Chọn cả {sorted.length} dòng</button>}
                <button onClick={() => editProfitPct(chosen)}>Sửa % lợi nhuận</button>
                <button onClick={() => editSpend(chosen)}>Sửa % chi tiêu</button>
                <button onClick={() => editBreakeven(chosen.map((r) => r.product))}>Sửa hòa vốn</button>
                <button onClick={copyPicked}>Sao chép</button>
                <button onClick={csvPicked}>Tải CSV</button>
                <button onClick={() => setPicked(new Set())}>Bỏ chọn</button>
              </div>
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
