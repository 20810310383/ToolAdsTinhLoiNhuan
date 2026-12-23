import MoneyInput from './MoneyInput.jsx';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { CheckCircleOutlined, ClockCircleOutlined, CloseOutlined, EditOutlined, QuestionCircleOutlined, RiseOutlined, SettingOutlined, StopOutlined, WarningOutlined } from '@ant-design/icons';
import { api, copyText, day, loadOverride, money, saveOverride } from './api.js';

const PRESETS = [['Hôm nay', 0, 0], ['Hôm qua', -1, -1], ['3 ngày', -2, 0], ['7 ngày', -6, 0], ['30 ngày', -29, 0]];

export const VERDICTS = {
  kill: { label: 'Nên tắt', icon: <StopOutlined /> },
  scale: { label: 'Nuôi / tăng ngân sách', icon: <RiseOutlined /> },
  keep: { label: 'Giữ', icon: <CheckCircleOutlined /> },
  watch: { label: 'Chưa đủ dữ liệu', icon: <ClockCircleOutlined /> },
  unknown: { label: 'Chưa rõ hòa vốn', icon: <QuestionCircleOutlined /> },
};
const FILTERS = [['all', 'Tất cả'], ['kill', 'Nên tắt'], ['scale', 'Nuôi'], ['keep', 'Giữ'], ['warn', 'Có cảnh báo'], ['watch', 'Chưa đủ số']];
export const FLAGS = { lowCtr: 'CTR thấp', highFrequency: 'Tần suất cao', highCpm: 'CPM cao', highCpl: 'Giá số cao' };
const STATUS = { ACTIVE: 'Đang chạy', PAUSED: 'Đã tắt', CAMPAIGN_PAUSED: 'Chiến dịch tắt', ADSET_PAUSED: 'Nhóm tắt', ARCHIVED: 'Lưu trữ', DELETED: 'Đã xóa', WITH_ISSUES: 'Có vấn đề', IN_PROCESS: 'Đang xử lý', PENDING_REVIEW: 'Chờ duyệt', DISAPPROVED: 'Bị từ chối' };

// [khóa, nhãn, đơn vị, giải thích]
const FIELDS = [
  ['Khi nào mới đánh giá', [
    ['minSpend', 'Chi tiêu tối thiểu', 'đ', 'Dưới mức này chỉ ghi "Chưa đủ dữ liệu", không kết luận vội.'],
  ]],
  ['Khi nào nên tắt', [
    ['killSpend', 'Tiêu bao nhiêu mà chưa có số thì tắt', 'đ', 'Đã tiêu từng này mà 0 lead thì nên tắt.'],
    ['killLossPct', 'Lỗ quá bao nhiêu % thì tắt', '%', 'Lỗ so với chi tiêu. Ví dụ 30 nghĩa là tiêu 100k mà lỗ từ 30k trở lên thì tắt.'],
    ['maxCostPerLead', 'Giá mỗi số tối đa', 'đ', 'Cảnh báo khi giá số vượt mức này. Để 0 là không dùng.'],
    ['budgetKillPct', 'Tiêu tới bao nhiêu % ngân sách ngày thì tắt', '%', 'Chỉ áp dụng khi chưa lãi (0 lead hoặc đang lỗ) và ngân sách đặt theo ngày. Ví dụ 80 nghĩa là tiêu từ 80% ngân sách ngày mà chưa lãi thì đề xuất tắt. Để 0 là không dùng.'],
  ]],
  ['Khi nào nên nuôi', [
    ['scaleRoiPct', 'Lãi tối thiểu để nuôi', '%', 'Lãi so với chi tiêu. Ví dụ 30 nghĩa là tiêu 100k lãi từ 30k trở lên.'],
    ['scaleMinLeads', 'Số lead tối thiểu để nuôi', 'lead', 'Ít lead quá có thể chỉ là may mắn nên chưa nên tăng ngân sách.'],
  ]],
  ['Cảnh báo chất lượng quảng cáo', [
    ['minCtr', 'CTR thấp nhất', '%', 'Dưới mức này nên đổi hình hoặc nội dung. Chỉ xét khi đã có ít nhất 1.000 lượt hiển thị.'],
    ['maxFrequency', 'Tần suất cao nhất', 'lần', 'Một người thấy quảng cáo quá số lần này thì dễ chán. Để 0 là không dùng.'],
    ['maxCpm', 'CPM cao nhất', 'đ', 'Chi phí cho 1.000 lượt hiển thị. Để 0 là không dùng.'],
  ]],
];

const pct = (n) => (n === null || n === undefined ? '—' : `${n.toFixed(2)}%`);
const dec = (n) => (n === null || n === undefined ? '—' : n.toFixed(2));
const signed = (n) => (n === null || n === undefined ? '—' : `${n > 0 ? '+' : ''}${money(n)}`);
const tone = (n) => (n === null || n === undefined ? '' : n >= 0 ? 'gain' : 'loss');

export function Settings({ initial, onSaved, onClose }) {
  const [values, setValues] = useState(initial);
  const [note, setNote] = useState('');
  useEffect(() => setValues(initial), [initial]);

  async function save(next) {
    setNote('');
    try {
      const saved = await api('/advisor/settings', { method: 'PUT', body: next });
      setValues(saved);
      setNote('Đã lưu. Bảng bên trên đã được đánh giá lại theo ngưỡng mới.');
      onSaved();
    } catch (err) {
      setNote(err.message);
    }
  }

  const reset = () => save({});

  return (
    <section className="card settings settings-panel">
      <div className="settings-head">
        <h3><SettingOutlined /> Cài đặt ngưỡng đánh giá</h3>
        {onClose && <button onClick={onClose}>Đóng <CloseOutlined /></button>}
      </div>
      <p className="hint">Đây chỉ là mức gợi ý ban đầu. Mỗi sản phẩm có biên lợi nhuận khác nhau nên bạn hãy chỉnh cho hợp với mình.</p>
      {FIELDS.map(([title, list]) => (
        <fieldset key={title}>
          <legend>{title}</legend>
          <div className="grid">
            {list.map(([key, label, unit, help]) => (
              <label key={key}>
                {label}
                <span className="with-unit">
                  {unit === 'đ'
                    ? <MoneyInput value={values[key] ?? ''} onChange={(v) => setValues({ ...values, [key]: v })} />
                    : <input type="number" inputMode="decimal" min="0" value={values[key] ?? ''} onChange={(e) => setValues({ ...values, [key]: e.target.value })} />}
                  <i>{unit}</i>
                </span>
                <small>{help}</small>
              </label>
            ))}
          </div>
        </fieldset>
      ))}
      <div className="actions-row">
        <button className="primary" onClick={() => save(values)}>Lưu cài đặt</button>
        <button onClick={reset}>Về mặc định</button>
      </div>
      {note && <p className="notice">{note}</p>}
    </section>
  );
}

function stamp(value) {
  const d = new Date(value);
  const time = d.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  return d.toDateString() === new Date().toDateString() ? time : `${time} ${d.toLocaleDateString('vi-VN')}`;
}

export default function Advisor() {
  const [filter, setFilter] = useState({ from: day(), to: day(), level: 'campaign', accountId: '', onlyActive: '1' });
  const [verdict, setVerdict] = useState('all');
  const [accounts, setAccounts] = useState([]);
  const [raw, setData] = useState(null);
  // % cộng thêm vào chi tiêu theo từng dòng (giống tab Báo cáo), lưu trên trình duyệt.
  const [sadj, setSadj] = useState(() => { try { return JSON.parse(localStorage.getItem('advSpendAdj1')) || {}; } catch { return {}; } });
  const saveSadj = (next) => { setSadj(next); try { localStorage.setItem('advSpendAdj1', JSON.stringify(next)); } catch {} saveOverride('advSpendAdj1', next); };
  useEffect(() => { loadOverride('advSpendAdj1').then((v) => { if (v && Object.keys(v).length) { setSadj(v); try { localStorage.setItem('advSpendAdj1', JSON.stringify(v)); } catch {} } }); }, []);
  const ek = (r) => `${filter.from}|${filter.to}|${filter.level}|${r.id}`;
  const data = useMemo(() => {
    if (!raw) return raw;
    let dSpend = 0, dProfit = 0;
    const rows = raw.rows.map((r) => {
      const p = Number(sadj[ek(r)]);
      if (!p) return r;
      const spend = r.spend * (1 + p / 100), d = spend - r.spend;
      dSpend += d; if (r.profit != null) dProfit += d;
      return { ...r, spend, costPerLead: r.leads ? spend / r.leads : r.costPerLead, profit: r.profit == null ? r.profit : r.profit - d, adjPct: p };
    });
    const tt = raw.totals;
    const spend = tt.spend + dSpend;
    const totals = dSpend ? { ...tt, spend, costPerLead: tt.leads ? spend / tt.leads : tt.costPerLead, profit: tt.profit == null ? tt.profit : tt.profit - dProfit } : tt;
    return { ...raw, rows, totals };
  }, [raw, sadj, filter.from, filter.to, filter.level]); // eslint-disable-line react-hooks/exhaustive-deps
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [page, setPage] = useState(1);
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const [size, setSize] = useState(20);
  useEffect(() => { setPage(1); }, [filter, verdict]);
  const set = (patch) => setFilter((f) => ({ ...f, ...patch }));

  const load = useCallback(async () => {
    try {
      const [result, list] = await Promise.all([api(`/advisor?${new URLSearchParams(filter)}`), api('/accounts')]);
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

  async function sync() {
    setBusy(true);
    setMessage('');
    try {
      const results = await api('/sync', { method: 'POST', body: { from: filter.from, to: filter.to } });
      const failed = results.filter((r) => r.error);
      setMessage(!results.length ? 'Chưa có tài khoản quảng cáo nào. Vào mục Cài đặt để thêm.' : failed.length ? failed.map((r) => `${r.account}: ${r.error}`).join(' · ') : 'Đã lấy số mới từ Meta.');
      await load();
    } catch (err) {
      setMessage(err.message);
    } finally {
      setBusy(false);
    }
  }

  function editSpend(r) {
    const cur = Number(sadj[ek(r)]) || 0;
    const v = window.prompt(`CHI TIÊU của "${r.name}"\nCộng thêm bao nhiêu % so với số hiện tại?\n\n• Nhập 10  → chi tiêu tăng 10%\n• Nhập -5  → chi tiêu giảm 5%\n• Nhập 0 hoặc để trống → giữ nguyên\n\nChỉ áp dụng cho dòng này; lãi/lỗ tự trừ phần chênh lệch.`, cur ? String(cur) : '');
    if (v === null) return;
    const n = String(v).trim() === '' ? 0 : Number(String(v).replace(',', '.').replace(/[%\s]/g, ''));
    if (!Number.isFinite(n) || n <= -100) { setMessage('Nhập số % cộng thêm (VD 10, -5, 0). Không được nhỏ hơn hoặc bằng -100.'); return; }
    const next = { ...sadj };
    if (!n) delete next[ek(r)]; else next[ek(r)] = n;
    saveSadj(next);
    setMessage(`Đã đặt chi tiêu ${n > 0 ? '+' : ''}${n}% cho "${r.name}".`);
  }

  const [sel, setSel] = useState(() => new Set());
  function bulkEdit() {
    const list = (data?.rows ?? []).filter((r) => sel.has(r.id));
    if (!list.length) return;
    const v = window.prompt(`CHI TIÊU của ${list.length} dòng đã chọn\nCộng thêm bao nhiêu % so với số hiện tại?\n\n• Nhập 10  → tăng 10%\n• Nhập -5  → giảm 5%\n• Nhập 0 → về số gốc`, '');
    if (v === null) return;
    const n = String(v).trim() === '' ? 0 : Number(String(v).replace(',', '.').replace(/[%\s]/g, ''));
    if (!Number.isFinite(n) || n <= -100) { setMessage('Nhập số % cộng thêm (VD 10, -5, 0). Không được nhỏ hơn hoặc bằng -100.'); return; }
    const next = { ...sadj };
    for (const r of list) { if (!n) delete next[ek(r)]; else next[ek(r)] = n; }
    saveSadj(next);
    setMessage(`Đã đặt chi tiêu ${n > 0 ? '+' : ''}${n}% cho ${list.length} dòng.`);
  }
  const lastSync = accounts.map((a) => a.lastSyncAt).filter(Boolean).sort().at(-1);
  const left = lastSync ? Math.round((new Date(lastSync).getTime() + (data?.refreshMinutes || 5) * 60000 - now) / 1000) : 0;
  const s = data?.summary;
  const t = data?.totals;
  const allRows = (data?.rows ?? []).filter((r) => (verdict === 'all' ? true : verdict === 'warn' ? r.flags.length : r.verdict === verdict));
  const pages = Math.max(1, Math.ceil(allRows.length / size));
  const curPage = Math.min(page, pages);
  const rows = allRows.slice((curPage - 1) * size, curPage * size);
  const noMetrics = data && data.rows.length > 0 && data.totals.impressions === 0;
  const adset = filter.level === 'adset';
  const count = (key) => (key === 'all' ? data?.rows.length : s?.[key]);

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
        <label>Tài khoản
          <select value={filter.accountId} onChange={(e) => set({ accountId: e.target.value })}>
            <option value="">Tất cả</option>
            {accounts.map((a) => <option key={a._id} value={a._id}>{a.name}</option>)}
          </select>
        </label>
        <label>Hiển thị
          <select value={filter.onlyActive} onChange={(e) => set({ onlyActive: e.target.value })}>
            <option value="1">Chỉ đang chạy</option>
            <option value="0">Cả đã tắt</option>
          </select>
        </label>
        <div className="segmented wide" role="group" aria-label="Cấp xem">
          <button className={!adset ? 'active' : ''} onClick={() => set({ level: 'campaign' })}>Chiến dịch</button>
          <button className={adset ? 'active' : ''} onClick={() => set({ level: 'adset' })}>Nhóm quảng cáo</button>
        </div>
        <div className="actions">
          <button className="primary" disabled={busy} onClick={sync}>{busy ? 'Đang lấy…' : 'Lấy số mới'}</button>
        </div>
      </section>

      {message && <p className="notice">{message}</p>}
      {noMetrics && <p className="notice">Các ngày này chưa có số hiển thị/lượt bấm. Bấm "Lấy số mới" để kéo lại từ Meta, các chỉ số CTR, CPM, tần suất sẽ hiện ra.</p>}

      {data && (
        <>
          <section className="tiles verdicts">
            <button className={`card kill${verdict === 'kill' ? ' on' : ''}`} onClick={() => setVerdict('kill')}><span><StopOutlined /> Nên tắt</span><b>{s.kill}</b></button>
            <button className={`card scale${verdict === 'scale' ? ' on' : ''}`} onClick={() => setVerdict('scale')}><span><RiseOutlined /> Nên nuôi</span><b>{s.scale}</b></button>
            <button className={`card keep${verdict === 'keep' ? ' on' : ''}`} onClick={() => setVerdict('keep')}><span><CheckCircleOutlined /> Giữ</span><b>{s.keep}</b></button>
            <button className={`card warn${verdict === 'warn' ? ' on' : ''}`} onClick={() => setVerdict('warn')}><span><WarningOutlined /> Có cảnh báo</span><b>{s.warn}</b></button>
          </section>

          <div className="chips filter-chips">
            {FILTERS.map(([key, label]) => (
              <button key={key} className={verdict === key ? 'active' : ''} onClick={() => setVerdict(key)}>{label} <em>{count(key) ?? 0}</em></button>
            ))}
          </div>

          {sel.size > 0 && (
            <div className="chips filter-chips">
              <button className="primary" onClick={bulkEdit}><EditOutlined /> Sửa chi tiêu {sel.size} dòng đã chọn</button>
              <button onClick={() => setSel(new Set())}>Bỏ chọn</button>
            </div>
          )}
          <section className="card table stack advisor">
            <table>
              <thead>
                <tr>
                  <th><input type="checkbox" title="Chọn tất cả các dòng đang lọc" checked={allRows.length > 0 && allRows.every((r) => sel.has(r.id))} onChange={(e) => setSel(e.target.checked ? new Set(allRows.map((r) => r.id)) : new Set())} /></th>
                  <th>{adset ? 'Nhóm quảng cáo' : 'Chiến dịch'}</th>
                  <th>Đề xuất</th>
                  <th className="num">Ngân sách</th><th className="num">Chi tiêu</th><th className="num">Lead</th><th className="num">Giá số</th>
                  <th className="num">Lãi/lỗ</th><th className="num">CTR</th><th className="num">CPM</th><th className="num">CPC</th><th className="num">Tần suất</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} className={`v-${r.verdict}`}>
                    <td><input type="checkbox" checked={sel.has(r.id)} onChange={() => setSel((o) => { const n = new Set(o); if (n.has(r.id)) n.delete(r.id); else n.add(r.id); return n; })} /></td>
                    <td className="name">
                      {r.name}
                      <small className="ids">{adset
                        ? <><span title="Bấm để sao chép ID nhóm" onClick={() => copyText(r.id, 'ID nhóm quảng cáo')}>ID nhóm: {r.id}</span><span title="Bấm để sao chép ID chiến dịch" onClick={() => copyText(r.campaignId, 'ID chiến dịch')}>ID chiến dịch: {r.campaignId}</span></>
                        : <span title="Bấm để sao chép ID chiến dịch" onClick={() => copyText(r.id, 'ID chiến dịch')}>ID: {r.id}</span>}</small>
                      <small>{adset && `${r.campaignName} · `}{r.account}{r.productCode ? ` · ${r.productCode}` : ''}{r.status && r.status !== 'ACTIVE' ? ` · ${STATUS[r.status] || r.status}` : ''}</small>
                    </td>
                    <td data-label="Đề xuất" className="advice">
                      <span className={`badge ${r.verdict}`}>{VERDICTS[r.verdict].icon} {VERDICTS[r.verdict].label}</span>
                      {r.flags.map((f) => <span key={f} className="badge flag">{FLAGS[f]}</span>)}
                      <ul>{r.reasons.map((x) => <li key={x}>{x}</li>)}</ul>
                    </td>
                    <td data-label="Ngân sách" className="num budget">{r.budget ? <>{money(r.budget)}<small>{r.budgetType === 'lifetime' ? 'trọn đời' : '/ngày'}</small></> : '—'}</td>
                    <td data-label="Chi tiêu" className="num">{money(r.spend)}<button className="edit-be" title="Sửa % chi tiêu của riêng dòng này" onClick={() => editSpend(r)}><EditOutlined /></button>{r.adjPct ? <small className="pc" title="% cộng thêm vào chi tiêu">{r.adjPct > 0 ? '+' : ''}{r.adjPct}%</small> : null}</td>
                    <td data-label="Lead" className="num">{money(r.leads)}</td>
                    <td data-label="Giá số" className="num">{money(r.costPerLead)}</td>
                    <td data-label="Lãi/lỗ" className={`num ${tone(r.profit)}`}>{signed(r.profit)}</td>
                    <td data-label="CTR" className="num">{pct(r.ctr)}</td>
                    <td data-label="CPM" className="num">{money(r.cpm)}</td>
                    <td data-label="CPC" className="num">{money(r.cpc)}</td>
                    <td data-label="Tần suất" className="num">{dec(r.frequency)}</td>
                  </tr>
                ))}
                {!allRows.length && <tr><td colSpan="12" className="empty">{data.rows.length ? 'Không có mục nào ở nhóm này.' : 'Chưa có số trong khoảng này. Bấm "Lấy số mới".'}</td></tr>}
              </tbody>
              {rows.length > 0 && (
                <tfoot>
                  <tr>
                    <td className="name" colSpan="3">TỔNG ({data.rows.length})</td>
                    <td />
                    <td data-label="Chi tiêu" className="num">{money(t.spend)}</td>
                    <td data-label="Lead" className="num">{money(t.leads)}</td>
                    <td data-label="Giá số" className="num">{money(t.costPerLead)}</td>
                    <td />
                    <td data-label="CTR" className="num">{pct(t.ctr)}</td>
                    <td data-label="CPM" className="num">{money(t.cpm)}</td>
                    <td data-label="CPC" className="num">{money(t.cpc)}</td>
                    <td />
                  </tr>
                </tfoot>
              )}
            </table>
          </section>
          {allRows.length > 10 && (<div className="pager"><span>{(curPage - 1) * size + 1}–{Math.min(curPage * size, allRows.length)} / {allRows.length} dòng</span><button disabled={curPage <= 1} onClick={() => setPage(curPage - 1)}>‹ Trước</button><b>Trang {curPage}/{pages}</b><button disabled={curPage >= pages} onClick={() => setPage(curPage + 1)}>Sau ›</button><select value={size} onChange={(e) => { setSize(Number(e.target.value)); setPage(1); }}>{[20, 50, 100].map((n) => <option key={n} value={n}>{n} dòng/trang</option>)}</select></div>)}
          <div className="live-bar">
            <span className={`live-dot ${left > 0 ? '' : 'wait'}`} />
            {lastSync ? (<><b>{left > 0 ? `Số mới sau ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` : 'Đang chờ số mới từ Meta…'}</b><span>Lấy lần cuối {stamp(lastSync)} · trang tự làm mới mỗi 20 giây</span></>) : <b>Chưa lấy số lần nào</b>}
          </div>
          <p className="hint">Đề xuất chỉ mang tính tham khảo, dựa trên ngưỡng bạn đặt bên dưới. Tần suất trong nhiều ngày là số ước tính (trung bình theo lượt hiển thị từng ngày), có thể thấp hơn con số thật trong Meta. Lãi/lỗ chỉ tính được khi sản phẩm đã có giá hòa vốn.</p>
          <Settings initial={data.settings} onSaved={load} />
        </>
      )}
    </>
  );
}
