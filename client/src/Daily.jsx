import { useCallback, useEffect, useRef, useState } from 'react';
import { toPng } from 'html-to-image';
import { Button, message, Switch } from 'antd';
import { CameraOutlined, CloudDownloadOutlined, ReloadOutlined, UndoOutlined } from '@ant-design/icons';
import { CheckOutlined, CloseOutlined } from '@ant-design/icons';
import { api, day, loadOverride, money, readLocal, saveOverride, writeLocal } from './api.js';

const viDate = (d) => d.split('-').reverse().join('/');
const PRESETS = [['Hôm nay', 0, 0], ['Hôm qua', -1, -1], ['7 ngày', -6, 0], ['30 ngày', -29, 0], ['Tháng này', null]];
const SLIGHT = 0.1; // vượt hòa vốn tới 10% = hơi lỗ (tím), hơn nữa = lỗ (đỏ)

/** '' = bình thường, 'warn' = hơi lỗ, 'bad' = lỗ. */
function level(c) {
  if (!c || c.spend === null || c.spend <= 0 && !c.leads) return '';
  if (c.breakeven === null || c.breakeven === undefined || c.breakeven <= 0) return '';
  if (!c.leads) return c.spend > 0 ? 'bad' : '';
  const ratio = c.costPerLead / c.breakeven;
  return ratio <= 1 ? '' : ratio <= 1 + SLIGHT ? 'warn' : 'bad';
}

/** Ô sửa số: gõ xong hiện dấu ✓ xanh để xác nhận (Enter cũng được), ✗ hoặc Esc để hủy. */
function EditCell({ text, onSave }) {
  const [draft, setDraft] = useState(text);
  const dirty = draft !== text;
  const ok = () => onSave(draft);
  return (
    <span className="editcell">
      <input className="dcell" value={draft} inputMode="numeric" title="Sửa số rồi bấm dấu ✓ xanh (hoặc Enter) để xác nhận"
        onChange={(e) => setDraft(e.target.value)} onFocus={(e) => e.target.select()}
        onKeyDown={(e) => { if (e.key === 'Enter' && dirty) ok(); if (e.key === 'Escape') setDraft(text); }} />
      {dirty && (
        <>
          <Button size="small" type="primary" shape="circle" style={{ background: '#16a34a' }} icon={<CheckOutlined />} onClick={ok} title="Xác nhận" />
          <Button size="small" shape="circle" icon={<CloseOutlined />} onClick={() => setDraft(text)} title="Hủy" />
        </>
      )}
    </span>
  );
}

// Hiện chỉ có Facebook; thêm nền tảng khác sau thì thêm cột/dòng ở đây.
const PLATFORM = 'Facebook';

export default function Daily({ can }) {
  const edit = can('report.edit');
  const [filter, setFilter] = useState({ from: day(), to: day() });
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [compact, setCompact] = useState(true); // cột gọn cho dễ chụp
  const [shot, setShot] = useState(false); // đang chụp: ô hiện chữ thường thay vì ô nhập
  const tableRef = useRef(null);

  const load = useCallback(async () => {
    setBusy(true);
    try {
      setData(await api(`/report/matrix?${new URLSearchParams(filter)}`));
      setError('');
    } catch (err) { setError(err.message); }
    setBusy(false);
  }, [filter]);

  useEffect(() => { load(); }, [load]);

  // Kéo số từ Meta cho đúng khoảng đang chọn (mỗi lượt tối đa 90 ngày vì server giới hạn 3 tháng).
  async function pull() {
    setBusy(true);
    const errs = [];
    try {
      const add = (d, n) => { const t = new Date(`${d}T00:00:00Z`); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
      for (let from = filter.from; from <= filter.to; from = add(from, 91)) {
        const to = add(from, 90) < filter.to ? add(from, 90) : filter.to;
        const results = await api('/sync', { method: 'POST', body: { from, to } });
        if (!results.length) { errs.push('Chưa có tài khoản quảng cáo nào. Vào mục Cài đặt để thêm.'); break; }
        errs.push(...results.filter((r) => r.error).map((r) => `${r.account}: ${r.error}`));
      }
      if (errs.length) message.error(errs.join(' · ')); else message.success('Đã kéo số mới từ Meta');
    } catch (err) { message.error(err.message); }
    await load();
  }

  // Bật/tắt tính lead không thuộc nhóm nào: máy chủ nhớ lựa chọn rồi tính lại bảng.
  const orphan = data?.orphan;
  async function toggleOrphan(on) {
    setBusy(true);
    try {
      await api('/daily-orphan', { method: 'PUT', body: { on } });
      message.success(on ? 'Đã tính cả lead không thuộc nhóm nào' : 'Chỉ tính lead thuộc nhóm');
    } catch (err) { message.error(err.message); }
    await load();
  }

  const products = data?.products || [];
  const KEY = 'dailyEdits1';
  const [edits, setEdits] = useState(() => (edit ? readLocal(KEY) : {}));
  useEffect(() => { loadOverride(KEY).then((v) => { if (v && Object.keys(v).length) { setEdits(v); writeLocal(KEY, v); } }); }, []);
  const save = (next) => { setEdits(next); writeLocal(KEY, next); saveOverride(KEY, next); };
  const setEdit = (k, text) => {
    const t = String(text).trim();
    const next = { ...edits };
    const n = Number(t.replace(/\./g, '').replace(',', '.'));
    if (t === '' || !Number.isFinite(n) || n < 0) delete next[k]; else next[k] = n;
    save(next);
    message.success(t === '' || !Number.isFinite(n) || n < 0 ? 'Đã trả ô về số gốc' : 'Đã cập nhật, giá số và dòng Tổng đã tính lại');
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
      return { spend, leads, breakeven, costPerLead: leads > 0 ? (spend / leads) * 11 / 10 : null }; // giá số = chi tiêu/lead + 10%
    }) }));
    const total = data.total.map((c, i) => ({ spend: sum[i].spend, leads: sum[i].leads, breakeven: c.breakeven, costPerLead: sum[i].leads > 0 ? (sum[i].spend / sum[i].leads) * 11 / 10 : null }));
    return { days, total };
  })();
  const editCount = Object.keys(edits).length;
  const cell = (c, k, date, code, sk = '') => {
    const lv = k === 'costPerLead' ? level(c) : ''; // chỉ tô ô giá số
    const cls = `num dl ${sk}${k === 'spend' ? ' first' : ''}`;
    const v = c[k];
    const text = v === null || v === undefined ? '' : money(v);
    const ek = `${date}|${code}|${k}`;
    if (!date || k === 'costPerLead' || shot || !edit) return <td key={k} className={`${cls} ${lv}${!shot && date && ek in edits ? ' edited' : ''}`}>{text}</td>;
    return (
      <td key={k} className={`${cls} ${lv}${ek in edits ? ' edited' : ''}`}>
        <EditCell key={text} text={text} onSave={(v) => setEdit(ek, v)} />
      </td>
    );
  };

  const capture = async () => {
    setShot(true);
    await new Promise((r) => setTimeout(r, 120));
    try {
      const el = tableRef.current;
      const url = await toPng(el, { pixelRatio: 2, backgroundColor: '#ffffff', width: el.scrollWidth, height: el.scrollHeight });
      const a = document.createElement('a');
      a.href = url; a.download = `chi-tieu-hang-ngay_${filter.from}_${filter.to}.png`; a.click();
      message.success('Đã tải ảnh bảng về máy');
    } catch (err) { message.error(`Không chụp được ảnh: ${err.message || err}`); }
    setShot(false);
  };

  return (
    <>
      <section className="card filters daily-bar">
        <label>Từ ngày<input type="date" value={filter.from} max={filter.to} onChange={(e) => setFilter((f) => ({ ...f, from: e.target.value }))} /></label>
        <label>Đến ngày<input type="date" value={filter.to} min={filter.from} max={day()} onChange={(e) => setFilter((f) => ({ ...f, to: e.target.value }))} /></label>
        <div className="chips">
          {PRESETS.map(([label, a, b]) => {
            const [from, to] = a === null ? [`${day().slice(0, 8)}01`, day()] : [day(a), day(b)];
            return <button key={label} className={filter.from === from && filter.to === to ? 'active' : ''} onClick={() => setFilter((f) => ({ ...f, from, to }))}>{label}</button>;
          })}
        </div>
        <div className="daily-tools">
          <button disabled={busy || !data?.days?.length || shot} onClick={capture}><CameraOutlined /> {shot ? 'Đang chụp…' : 'Chụp ảnh bảng'}</button>
          {can('daily.sync', 'report.sync', 'setup.edit') && <button disabled={busy} onClick={pull} title="Lấy lại số của khoảng ngày đang chọn từ Meta rồi làm mới"><CloudDownloadOutlined /> Kéo dữ liệu Meta</button>}
          <button className="primary" disabled={busy} onClick={load}><ReloadOutlined spin={busy} /> {busy ? 'Đang tải…' : 'Làm mới'}</button>
        </div>
        <div className="daily-options">
          <label className={`daily-opt${orphan?.on ? ' on' : ''}`} title="Bật: số lead của mỗi mã cộng cả lead không thuộc nhóm nào, giá số = chi tiêu / tổng lead">
            <Switch size="small" checked={!!orphan?.on} disabled={!data} loading={busy} onChange={toggleOrphan} />
            <span>Tính cả lead không thuộc nhóm nào</span>
            {orphan?.on && <small>+{orphan.added} lead{orphan.skipped > 0 && `, bỏ qua ${orphan.skipped} lead không rõ mã`}</small>}
            {orphan && !orphan.on && orphan.total > 0 && <small>đang bỏ {orphan.total} lead</small>}
          </label>
          <label className={`daily-opt${compact ? ' on' : ''}`}>
            <Switch size="small" checked={compact} onChange={setCompact} />
            <span>Cột gọn</span>
          </label>
          {edit && editCount > 0 && <button className="daily-reset" onClick={() => window.confirm('Xóa hết số đã sửa, về số gốc?') && (save({}), message.success('Đã về số gốc'))}><UndoOutlined /> Về số gốc ({editCount} ô đã sửa)</button>}
          <div className="daily-keys">
            <span className="daily-legend"><i className="lg bad" />Lỗ: giá số vượt hòa vốn trên {SLIGHT * 100}%</span>
            <span className="daily-legend"><i className="lg warn" />Hơi lỗ: vượt tới {SLIGHT * 100}%</span>
          </div>
        </div>
      </section>
      {error && <p className="notice error">{error}</p>}
      <section className="card table stack daily-scroll">
        {!data ? <p className="muted">Đang tải…</p> : !data.days.length ? <p className="muted">Không có số liệu trong khoảng này.</p> : (
          <table className={`daily${compact ? ' compact' : ''}`} ref={tableRef}>
            <thead>
              <tr>
                <th rowSpan={2} className="c1">Ngày</th>
                <th rowSpan={2} className="c2">Nền tảng</th>
                {products.map((p, i) => <th key={p.code} colSpan={4} className={`grp sk${i % 6}`}>{p.code}</th>)}
              </tr>
              <tr>
                {products.map((p, i) => ['Chi tiêu', 'Số lead', 'Giá số', 'Hòa vốn'].map((h) => <th key={`${p.code}${h}`} className={`num sub sk${i % 6}`}>{h}</th>))}
              </tr>
            </thead>
            <tbody>
              {view.days.map((d) => (
                <tr key={d.date}>
                  <td className="c1">{viDate(d.date)}</td>
                  <td className="plat c2">{PLATFORM}</td>
                  {d.cells.map((c, i) => ['spend', 'leads', 'costPerLead', 'breakeven'].map((k) => cell(c, k, d.date, products[i].code, `sk${i % 6}`)))}
                </tr>
              ))}
              <tr className="total">
                <td className="c1">Tổng</td>
                <td className="plat c2">{PLATFORM}</td>
                {view.total.map((c, i) => ['spend', 'leads', 'costPerLead', 'breakeven'].map((k) => cell(c, k, null, null, `sk${i % 6}`)))}
              </tr>
            </tbody>
          </table>
        )}
      </section>
    </>
  );
}
