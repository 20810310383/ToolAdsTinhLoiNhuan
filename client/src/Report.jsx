import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { AppstoreOutlined, ArrowDownOutlined, ArrowUpOutlined, FacebookFilled, GoogleOutlined, CaretDownOutlined, CaretUpOutlined, CheckCircleOutlined, ClockCircleOutlined, DownOutlined, EditOutlined, EyeInvisibleOutlined, EyeOutlined, HolderOutlined, InfoCircleOutlined, RightOutlined, RiseOutlined, SettingOutlined, StopOutlined, SwapOutlined, WarningOutlined, WarningFilled } from '@ant-design/icons';
import { Button, Checkbox, Drawer, Popover, Tooltip } from 'antd';
import { api, copyText, day, getViewAs, loadOverride, money, readLocal, saveOverride, writeLocal } from './api.js';
import { addSpend, rowKey, scaleProfit } from './rows.js';
import { mergeDays } from './mergeDays.js';
import { FLAGS, Settings, VERDICTS } from './Advisor.jsx';

const PRESETS = [['Hôm nay', 0, 0], ['Hôm qua', -1, -1], ['3 ngày', -2, 0], ['7 ngày', -6, 0], ['30 ngày', -29, 0]];

// Thẻ đề xuất phía trên bảng: bấm để lọc, bấm lại để bỏ lọc. "Có cảnh báo" độc lập với đề xuất nên có thể trùng dòng với thẻ khác.
const VCARDS = [['kill', 'Nên tắt', <StopOutlined key="i" />], ['scale', 'Nên nuôi', <RiseOutlined key="i" />], ['keep', 'Giữ', <CheckCircleOutlined key="i" />], ['warn', 'Có cảnh báo', <WarningOutlined key="i" />], ['watch', 'Chưa đủ dữ liệu', <ClockCircleOutlined key="i" />]];
// Các cột có thể ẩn/hiện bằng nút "Cột hiển thị" (chiến dịch, nhóm quảng cáo, ngày luôn hiện). Lưu trên trình duyệt.
const COLS = [['product', 'Mã SP'], ['verdict', 'Đề xuất'], ['spend', 'Chi tiêu'], ['budgetHistory', 'Lịch sử ngân sách'], ['leads', 'Số lead'], ['costPerLead', 'Giá số'], ['breakeven', 'Hòa vốn'], ['profitPerLead', 'Lãi/lead'], ['profit', 'Tổng lợi nhuận'], ['impressions', 'Lượt hiển thị'], ['clicks', 'Lượt click vào liên kết'], ['cpm', 'CPM'], ['cpc', 'CPC'], ['ctr', 'CTR'], ['frequency', 'Tần suất']];
// Độ rộng cột người dùng tự kéo: { tên cột: số px }, cột không có trong này thì tự co giãn.
const WIDTH_KEY = 'reportColWidths';
const MAX_WIDTH = 800;
const minWidth = (key) => (['campaign', 'adset'].includes(key) ? 120 : 60);
const loadWidths = () => {
  try {
    const v = JSON.parse(localStorage.getItem(WIDTH_KEY)) ?? {};
    return Object.fromEntries(Object.entries(v).filter(([k, w]) => w >= minWidth(k) && w <= MAX_WIDTH));
  } catch { return {}; }
};
// Đếm cột từ phải sang vì mọi dòng (kể cả dòng gộp, dòng tổng) đều đủ ô ở phía bên phải. `active` là cột đang kéo.
const widthCss = (cols, widths, active) => {
  const cell = (i) => `.rp-table tr > :nth-last-child(${cols.length - i}):not([colspan])`;
  const rules = cols.map((k, i) => (widths[k] ? `${cell(i)}{width:${widths[k]}px!important;min-width:${widths[k]}px!important;max-width:${widths[k]}px!important;overflow:hidden;text-overflow:ellipsis}` : '')).join('');
  const i = cols.indexOf(active);
  const mark = i < 0 ? '' : `${cell(i)}{box-shadow:inset -2px 0 0 var(--brand)!important}.rp-table thead tr > :nth-last-child(${cols.length - i}){background:var(--brand-soft)!important;color:var(--brand)}`;
  return `@media (min-width:761px){${rules}${mark}}`;
};
const PAGE_SIZES = [50, 100, 150];
const HIDDEN_KEY = 'reportHiddenCols';
const ORGANIC_KEY = 'reportShowOrganic';
const loadShowOrganic = () => {
  try { return localStorage.getItem(ORGANIC_KEY) !== '0'; } catch { return true; }
};
const loadHidden = () => {
  try {
    const v = JSON.parse(localStorage.getItem(HIDDEN_KEY));
    return Array.isArray(v) ? v.filter((k) => k === 'stt' || COLS.some(([c]) => c === k)) : [];
  } catch { return []; }
};
// Thứ tự cột do người dùng kéo. Cột chưa có trong bản đã lưu (thêm sau này) được chèn ngay sau cột đứng trước nó theo mặc định.
const ORDER_KEY = 'reportColOrder';
const DEFAULT_ORDER = COLS.map(([k]) => k);
const loadOrder = () => {
  try {
    const v = JSON.parse(localStorage.getItem(ORDER_KEY));
    if (!Array.isArray(v)) return DEFAULT_ORDER;
    const out = [...new Set(v)].filter((k) => DEFAULT_ORDER.includes(k));
    DEFAULT_ORDER.forEach((k, i) => { if (!out.includes(k)) out.splice(i ? out.indexOf(DEFAULT_ORDER[i - 1]) + 1 : 0, 0, k); });
    return out;
  } catch { return DEFAULT_ORDER; }
};
const isVerdict = (r, v) => (v === 'warn' ? r.flags?.length > 0 : r.verdict === v);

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

// Tên dài chỉ hiện 1 dòng; rê chuột vào thì hiện đủ tên trong khung xanh lá nhạt.
function Clamp({ text }) {
  return (
    <Tooltip title={text} color="#d9f7be" styles={{ container: { color: '#135200', fontWeight: 500 } }} mouseEnterDelay={0.15}>
      <span className="clamp1">{text}</span>
    </Tooltip>
  );
}

// Lead từ đơn không nằm ở nhóm nào trong bảng: vẫn tính vào tổng, ghi chú nhỏ bên dưới + dấu i mở Drawer xem chi tiết từng đơn.
const bhStamp = (at) => new Date(at).toLocaleString('vi-VN', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
const budgetStep = (i) => (
  <span className="bh-step">{money(i.from)} → <b className={i.to > i.from ? 'up' : 'down'}>{money(i.to)}</b></span>
);

// Ô lịch sử ngân sách: hiện lần đổi gần nhất, bấm để xem toàn bộ.
function BudgetHistory({ items }) {
  if (!items?.length) return <span className="bh-none">—</span>;
  return (
    <Popover trigger="click" placement="bottom" title="Lịch sử thay đổi ngân sách (2 ngày qua)" content={(
      <ul className="bh-list">
        {items.map((i, n) => (
          <li key={n}><small>{bhStamp(i.at)}{i.by ? ` · ${i.by}` : ''}</small>{budgetStep(i)}</li>
        ))}
      </ul>
    )}>
      <button type="button" className="bh-cell">
        {budgetStep(items[0])}
        <small>{bhStamp(items[0].at)}{items.length > 1 && ` · ${items.length} lần đổi`}</small>
      </button>
    </Popover>
  );
}

function NoGroup({ list }) {
  const [open, setOpen] = useState(false);
  if (!list?.length) return null;
  return (
    <small className="pc nogrp">
      {list.length} lead ngoài nhóm{' '}
      <span className="nogrp-i" role="button" tabIndex={0} onClick={() => setOpen(true)} onKeyDown={(e) => e.key === 'Enter' && setOpen(true)}><InfoCircleOutlined /></span>
      <Drawer title={`${list.length} đơn không thuộc nhóm quảng cáo nào`} open={open} onClose={() => setOpen(false)} size="default" styles={{ header: { background: '#e6f4ff' }, body: { background: '#f5faff' } }}>
        <p className="nogrp-note">Tổng lead gồm cả lead không thuộc nhóm nào. Cùng SĐT và cùng SKU trong một ngày chỉ tính 1 lead; nếu bật lọc trùng ở trang Đơn hàng thì đặt lại trong 2 ngày cũng không tính thêm. Giá số = Chi tiêu ÷ Tổng lead.<br />Khi lọc sản phẩm, đơn được xếp theo SKU, không có SKU thì theo link khách bấm vào.</p>
        {list.map((o, i) => (
          <div key={i} className="nogrp-item">
            <div>SĐT: <b>{o.phone || '—'}</b></div>
            <div>Khách: <b>{o.name || '—'}</b>{o.date ? ` · ${viDate(o.date)}` : ''}</div>
            <div>SKU: <b>{o.sku || 'không xác định'}</b></div>
            {/^https?:\/\//i.test(o.landingUrl || '') && <div className="nogrp-link">Link: <a href={o.landingUrl} target="_blank" rel="noreferrer">{o.landingUrl.replace(/^https?:\/\//i, '').split(/[?#]/)[0]}</a></div>}
            <div className="nogrp-why">{o.why}</div>
          </div>
        ))}
      </Drawer>
    </small>
  );
}

export default function Report({ me, reload, goTo, can: canAll, owners }) {
  // Xem gộp nhiều người (owners = 'all' hoặc 'id,id'): chỉ xem, không sửa / đồng bộ.
  const can = owners ? (...keys) => {
    const k = keys.filter((x) => !/^(report\.edit|report\.sync|setup\.|daily\.)/.test(x));
    return k.length > 0 && canAll(...k);
  } : canAll;
  const edit = can('report.edit');
  const [filter, setFilter] = useState({ from: day(), to: day(), group: 'adset', platform: '', accountId: '', product: '', campaign: '', adset: '' });
  const [showSettings, setShowSettings] = useState(false);
  const [accounts, setAccounts] = useState([]);
  const pickedAcc = filter.accountId ? filter.accountId.split(',') : [];
  const [raw, setData] = useState(null);
  // Hệ số lợi nhuận (%) theo từng nhóm QC / chiến dịch (không đặt thì 100%), lưu trên trình duyệt.
  const [pcts, setPcts] = useState(() => (edit ? readLocal('profitPcts3') : {}));
  // % cộng thêm vào chi tiêu theo từng dòng (chỉ dòng đó ăn theo), lưu trên trình duyệt.
  const [sadj, setSadj] = useState(() => (edit ? readLocal('spendAdj3') : {}));
  // Giữ cache trình duyệt, đồng thời lưu DB mỗi lần người dùng sửa; khi mở trang thì lấy bản DB (nếu có).
  const savePcts = (next) => { setPcts(next); writeLocal('profitPcts3', next); saveOverride('profitPcts3', next); };
  const saveSadj = (next) => { setSadj(next); writeLocal('spendAdj3', next); saveOverride('spendAdj3', next); };
  useEffect(() => {
    if (owners) return;
    loadOverride('profitPcts3').then((v) => { if (v && Object.keys(v).length) { setPcts(v); writeLocal('profitPcts3', v); } });
    loadOverride('spendAdj3').then((v) => { if (v && Object.keys(v).length) { setSadj(v); writeLocal('spendAdj3', v); } });
  }, [owners]);
  const ek = rowKey;
  // Xem gộp thì mỗi dòng ăn theo % đã đặt của chính người phụ trách dòng đó.
  const pctOf = (r) => (owners ? raw?.overrides?.[r.owner]?.profitPcts3 : pcts)?.[ek(r)];
  const adjOf = (r) => Number((owners ? raw?.overrides?.[r.owner]?.spendAdj3 : sadj)?.[ek(r)]) || 0;
  const who = (r) => r.ownerName && <small className="own-tag">{r.ownerName}</small>;
  // Dòng "Khách tự nhiên": lead không thuộc nhóm quảng cáo nào, ẩn/hiện được (nhớ trên máy).
  const [showOrganic, setShowOrganic] = useState(loadShowOrganic);
  const toggleOrganic = () => {
    try { localStorage.setItem(ORGANIC_KEY, showOrganic ? '0' : '1'); } catch { /* bỏ qua */ }
    setShowOrganic(!showOrganic);
  };
  const data = useMemo(() => {
    if (!raw) return raw;
    const organic = (showOrganic && raw.organic) || [];
    const source = organic.length ? [...raw.rows, ...organic] : raw.rows; // khách tự nhiên đứng cuối
    const merged = raw.merged && organic.length ? [...raw.merged, ...(raw.organicMerged || [])] : raw.merged;
    const withSpend = source.map((r) => addSpend(r, adjOf(r)));
    const rows = withSpend.map((r) => scaleProfit(r, pctOf(r)));
    let total = raw.total;
    if (total) {
      // Lead tự nhiên đã nằm trong tổng lead sẵn, ở đây chỉ cộng thêm lợi nhuận của chúng.
      const known = organic.filter((r) => r.profit !== null);
      if (known.length) {
        const profit = (total.profit || 0) + known.reduce((a, r) => a + r.profit, 0);
        const ratio = total.profit ? profit / total.profit : 1;
        total = { ...total, profit, profitPerLead: total.profitPerLead == null ? total.profitPerLead : total.profitPerLead * ratio };
      }
      const dSpend = withSpend.reduce((a, r, n) => a + r.spend - source[n].spend, 0);
      const dProfit1 = withSpend.reduce((a, r, n) => a + (r.profit === null ? 0 : r.profit - source[n].profit), 0);
      if (dSpend) total = { ...total, spend: total.spend + dSpend, costPerLead: total.costPerLead == null || !total.spend ? total.costPerLead : total.costPerLead * (total.spend + dSpend) / total.spend, profit: total.profit === null ? null : total.profit + dProfit1, profitPerLead: total.profitPerLead == null || !total.profit ? total.profitPerLead : total.profitPerLead * (total.profit + dProfit1) / total.profit };
      const profit = total.profit === null ? null : total.profit + rows.reduce((a, r, n) => a + (r.profit === null ? 0 : r.profit - withSpend[n].profit), 0);
      const ratio = total.profit ? profit / total.profit : 1;
      total = { ...total, profit, profitPerLead: total.profitPerLead == null ? total.profitPerLead : total.profitPerLead * ratio };
    }
    return { ...raw, rows: merged ? mergeDays(rows, merged) : rows, total };
  }, [raw, pcts, sadj, showOrganic]); // eslint-disable-line react-hooks/exhaustive-deps
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState('');
  const [page, setPage] = useState(1);
  // Số dòng/trang được nhớ trên máy.
  const [size, setSize] = useState(() => { try { const n = Number(localStorage.getItem('reportPageSize')); return PAGE_SIZES.includes(n) ? n : PAGE_SIZES[0]; } catch { return PAGE_SIZES[0]; } });
  const changeSize = (n) => { setSize(n); setPage(1); try { localStorage.setItem('reportPageSize', String(n)); } catch {} };
  const [sort, setSort] = useState({ key: '', dir: 'desc' });
  // Bấm lần 1: giảm dần (số) / A→Z (chữ); lần 2: đảo chiều; lần 3: về thứ tự mặc định.
  const sortBy = (key, text) => {
    setPage(1);
    setSort((s) => (s.key !== key ? { key, dir: text ? 'asc' : 'desc' } : s.dir === (text ? 'asc' : 'desc') ? { key, dir: text ? 'desc' : 'asc' } : { key: '', dir: 'desc' }));
  };
  const [hidden, setHidden] = useState(loadHidden);
  const on = (key) => !hidden.includes(key);
  const saveHidden = (next) => {
    setHidden(next);
    try { localStorage.setItem(HIDDEN_KEY, JSON.stringify(next)); } catch { /* trình duyệt chặn lưu: vẫn áp dụng cho lần xem này */ }
    if (next.includes(sort.key)) setSort({ key: '', dir: 'desc' }); // ẩn cột đang sắp xếp thì về thứ tự mặc định
  };
  const [order, setOrder] = useState(loadOrder);
  const saveOrder = (next) => {
    setOrder(next);
    try { localStorage.setItem(ORDER_KEY, JSON.stringify(next)); } catch { /* như trên */ }
  };
  const moveCol = (key, over, after) => {
    const next = order.filter((k) => k !== key);
    next.splice(next.indexOf(over) + (after ? 1 : 0), 0, key);
    saveOrder(next);
  };
  const [widths, setWidths] = useState(loadWidths);
  const widthStyle = useRef(null);
  const saveWidths = (next) => {
    setWidths(next);
    try { localStorage.setItem(WIDTH_KEY, JSON.stringify(next)); } catch { /* như trên */ }
  };
  const resetWidth = (key) => { const { [key]: _, ...rest } = widths; saveWidths(rest); };
  // Kéo mép phải tiêu đề để đổi độ rộng. Lúc kéo chỉ ghi thẳng vào thẻ <style> cho mượt, thả tay mới lưu.
  const startResize = (e, key, cols) => {
    e.stopPropagation();
    if (e.button !== 0) return;
    e.preventDefault();
    const x0 = e.clientX;
    const w0 = e.currentTarget.closest('th').getBoundingClientRect().width;
    const style = widthStyle.current;
    const tip = document.createElement('div');
    tip.className = 'col-tip';
    let width = 0;
    const move = (ev) => {
      if (!width && Math.abs(ev.clientX - x0) < 3) return;
      if (!width) { document.body.classList.add('col-resizing'); document.body.append(tip); }
      width = Math.round(Math.min(MAX_WIDTH, Math.max(minWidth(key), w0 + ev.clientX - x0)));
      style.textContent = widthCss(cols, { ...widths, [key]: width }, key);
      tip.textContent = `${width}px`;
      tip.style.transform = `translate(${ev.clientX + 14}px, ${ev.clientY + 16}px)`;
    };
    const stop = (save) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancel);
      window.removeEventListener('keydown', esc, true);
      document.body.classList.remove('col-resizing');
      tip.remove();
      if (!width) return;
      const next = save ? { ...widths, [key]: width } : widths;
      style.textContent = widthCss(cols, next);
      if (save) saveWidths(next);
    };
    const up = (ev) => { if (ev.pointerId === e.pointerId) stop(true); };
    const cancel = (ev) => { if (ev.pointerId === e.pointerId) stop(false); };
    const esc = (ev) => { if (ev.key === 'Escape') { ev.stopPropagation(); stop(false); } };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
    window.addEventListener('keydown', esc, true);
  };
  // Kéo cột: axis 'x' = kéo tiêu đề trong bảng, 'y' = kéo trong danh sách "Cột hiển thị".
  // Cả cột nhấc lên đi theo chuột, các cột khác trượt sang nhường chỗ. Chỉ dịch hình bằng transform, thả tay mới đổi thứ tự thật.
  // Trên điện thoại: vuốt tiêu đề vẫn là cuộn bảng, giữ yên một chút rồi mới kéo cột. '' | 'wait' (đang giữ) | 'lift' (đã nhấc cột).
  const holding = useRef('');
  useEffect(() => {
    // Phải gắn sẵn với passive:false thì lúc đã nhấc cột mới chặn được trình duyệt cuộn trang.
    const noScroll = (ev) => { if (holding.current === 'lift') ev.preventDefault(); };
    const noMenu = (ev) => { if (holding.current) ev.preventDefault(); };
    document.addEventListener('touchmove', noScroll, { passive: false });
    document.addEventListener('contextmenu', noMenu);
    return () => { document.removeEventListener('touchmove', noScroll); document.removeEventListener('contextmenu', noMenu); };
  }, []);
  const startDrag = (e, key, axis) => {
    if (e.button !== 0) return;
    const hold = axis === 'x' && e.pointerType === 'touch';
    const start = { x: e.clientX, y: e.clientY };
    let last = start;
    let timer = 0;
    let frame = 0;
    const isX = axis === 'x';
    const at = (ev) => (isX ? ev.clientX : ev.clientY);
    const span = (el) => { const b = el.getBoundingClientRect(); return isX ? [b.left, b.right] : [b.top, b.bottom]; };
    const box = e.currentTarget.closest('[data-cols]');
    const base = () => span(box)[0] - (isX ? 0 : box.scrollTop); // gốc tọa độ, để cuộn giữa lúc kéo vẫn đúng
    const from = at(e) - base();
    const shift = (el, d) => { el.style.transform = d ? `translate${isX ? 'X' : 'Y'}(${d}px)` : ''; };
    let items = null; // [{ key, start, end, els, d }] theo thứ tự đang hiện
    let me = -1;
    let to = -1;
    const lift = () => {
      const o = base();
      items = [...box.querySelectorAll('[data-col]')].map((el) => { const [s, n] = span(el); return { key: el.dataset.col, start: s - o, end: n - o, els: [el], d: 0 }; });
      me = to = items.findIndex((x) => x.key === key);
      // Ô thuộc cột nào thì khớp mép với tiêu đề cột đó (ô gộp nhiều cột thì đứng yên).
      if (isX) {
        for (const c of box.closest('table').querySelectorAll('tbody td, tfoot td, tfoot th')) {
          const [s, n] = span(c);
          items.find((x) => Math.abs(x.start + o - s) < 1.5 && Math.abs(x.end + o - n) < 1.5)?.els.push(c);
        }
      }
      items.forEach((x, i) => x.els.forEach((el) => el.classList.add(i === me ? 'col-lift' : 'col-slide')));
      document.body.classList.add('col-dragging');
    };
    const move = (ev) => {
      if (ev.pointerId !== undefined && ev.pointerId !== e.pointerId) return; // ngón tay thứ hai
      last = { x: ev.clientX, y: ev.clientY };
      const raw = at(ev) - base() - from;
      if (!items) {
        if (hold) { // còn đang giữ mà ngón tay đã đi xa: người dùng đang cuộn
          if (Math.hypot(last.x - start.x, last.y - start.y) > 10) stop(false);
          return;
        }
        if (Math.abs(raw) < 6) return;
        lift();
      }
      const my = items[me];
      const d = Math.min(Math.max(raw, items[0].start - my.start), items[items.length - 1].end - my.end);
      my.els.forEach((el) => shift(el, d));
      to = me;
      items.forEach((x, i) => {
        if (i === me) return;
        const mid = (x.start + x.end) / 2;
        const pass = i > me ? my.end + d > mid : my.start + d < mid;
        if (pass) to = i > me ? Math.max(to, i) : Math.min(to, i);
        const nd = pass ? (i > me ? -1 : 1) * (my.end - my.start) : 0;
        if (nd !== x.d) { x.d = nd; x.els.forEach((el) => shift(el, nd)); }
      });
    };
    const stop = (drop, held) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancel);
      window.removeEventListener('keydown', esc, true);
      clearTimeout(timer);
      cancelAnimationFrame(frame);
      holding.current = '';
      if (!items) return;
      document.body.classList.remove('col-dragging');
      // Trình duyệt bắn thêm 1 click sau khi thả: chặn để không thành bấm sắp xếp.
      const block = (ev) => { ev.preventDefault(); ev.stopPropagation(); };
      window.addEventListener('click', block, true);
      const free = () => setTimeout(() => window.removeEventListener('click', block, true), hold ? 400 : 0);
      if (held) window.addEventListener('pointerup', free, { once: true }); // bấm Esc khi chưa nhả chuột: chặn tới lúc nhả
      else free();
      const seen = items.map((x) => span(x.els[0])[0]);
      items.forEach((x) => x.els.forEach((el) => { el.classList.remove('col-slide'); shift(el, 0); }));
      if (drop && to !== me) flushSync(() => moveCol(key, items[to].key, to > me));
      // Trượt nốt từ chỗ đang thấy về chỗ thật, rồi nháy màu cột vừa chuyển.
      const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      items.forEach((x, i) => {
        const d = seen[i] - span(x.els[0])[0];
        if (!calm && Math.abs(d) > 1) x.els.forEach((el) => el.animate([{ transform: `translate${isX ? 'X' : 'Y'}(${d}px)` }, { transform: 'none' }], { duration: 180, easing: 'ease-out' }));
      });
      setTimeout(() => items[me].els.forEach((el) => {
        el.classList.remove('col-lift');
        if (drop && to !== me) el.animate([{ backgroundColor: '#c7d7fe' }, {}], { duration: 900, easing: 'ease-out' });
      }), calm ? 0 : 180);
    };
    const up = () => stop(true);
    const cancel = () => stop(false);
    const esc = (ev) => { if (ev.key === 'Escape' && items) { ev.stopPropagation(); stop(false, true); } };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
    window.addEventListener('keydown', esc, true);
    if (!hold) return;
    // Đưa cột tới sát mép thì bảng tự cuộn theo, để kéo được sang cột đang khuất.
    const scroller = box.closest('.rp-table');
    const autoScroll = () => {
      const r = scroller.getBoundingClientRect();
      const step = last.x > r.right - 48 ? 8 : last.x < r.left + r.width * 0.25 ? -8 : 0;
      const before = scroller.scrollLeft;
      if (step) scroller.scrollLeft += step;
      if (scroller.scrollLeft !== before) move({ clientX: last.x, clientY: last.y });
      frame = requestAnimationFrame(autoScroll);
    };
    holding.current = 'wait';
    timer = setTimeout(() => {
      holding.current = 'lift';
      lift();
      to = me;
      navigator.vibrate?.(15);
      // Chỉ tự cuộn sau khi ngón tay đã kéo đi, không thì giữ cột ở mép là bảng trôi ngay.
      const wait = () => { frame = Math.hypot(last.x - start.x, last.y - start.y) > 12 ? requestAnimationFrame(autoScroll) : requestAnimationFrame(wait); };
      if (scroller) wait();
    }, 300);
  };
  const [verdict, setVerdict] = useState('');
  const pickVerdict = (v) => { setPage(1); setPicked(new Set()); setVerdict((old) => (old === v ? '' : v)); };
  const [picked, setPicked] = useState(() => new Set());
  const [folded, setFolded] = useState(() => new Set());
  const set = (patch) => {
    setPage(1);
    // Chỉ đổi ngày thì giữ dấu tích theo nhóm/chiến dịch để so sánh; đổi bộ lọc khác thì bỏ chọn.
    const datesOnly = Object.keys(patch).every((k) => k === 'from' || k === 'to');
    setPicked((p) => new Set(datesOnly ? [...[...p].filter((k) => k[0] === '*'), ...(data?.rows || []).filter(isPicked).map(baseOf).filter(Boolean)] : []));
    setFilter((f) => ({ ...f, ...patch }));
  };

  const load = useCallback(async (quiet) => {
    try {
      const [report, list] = await Promise.all([
        api(`/report?${new URLSearchParams(owners ? { ...filter, owners } : filter)}`),
        api(owners ? `/accounts?${new URLSearchParams({ owners })}` : '/accounts'),
      ]);
      setData(report);
      setAccounts(list);
      if (!quiet) setMessage('');
    } catch (err) {
      setData(null);
      setMessage(err.message);
    }
  }, [filter, owners]);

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
    return failed.length ? failed.map((r) => `${r.account}: ${r.error}`).join(' · ') : 'Đã lấy số mới.';
  });

  const push = () => run('sheet', async () => {
    await api('/sheet', { method: 'POST', body: filter });
    return 'Đã ghi vào tab "Báo cáo" của Google Sheet.';
  });

  const [mktOpen, setMktOpen] = useState(false);
  const [mktUrl, setMktUrl] = useState(() => (getViewAs() ? '' : localStorage.getItem('mktSheetUrl') || ''));
  const pushMatrix = () => run('matrix', async () => {
    const r = await api('/sheet/matrix', { method: 'POST', body: { from: filter.from, to: filter.to } });
    if (r?.url) { setMktUrl(r.url); if (!getViewAs()) localStorage.setItem('mktSheetUrl', r.url); }
    return `Đã ghi tab "Thống kê ngày" (${filter.from} → ${filter.to}) vào Google Sheet.`;
  });

  const { group } = filter;
  const isAdset = group === 'adset' || group === 'adsetAll';
  const show = { date: group === 'daily' || group === 'day' || (group === 'adset' && !data?.merged), campaign: group !== 'day', adset: isAdset, product: group !== 'day' };
  const pickedProd = filter.product ? filter.product.split(',') : [];
  const pickedCamp = filter.campaign ? filter.campaign.split(',') : [];
  const optCampaigns = (data?.options?.campaigns || []).filter((c) => !pickedProd.length || pickedProd.includes(c.product));
  const pickedAdset = filter.adset ? filter.adset.split(',') : [];
  const optProducts = data?.options?.products || [];
  const optAdsets = (data?.options?.adsets || []).filter((a) => (!pickedProd.length || pickedProd.includes(a.product)) && (!pickedCamp.length || pickedCamp.includes(a.campaignId)));
  // Tài khoản thuộc tab đang xem (Tất cả / Facebook / Google).
  const inPlat = (a, p) => !p || (a.platform || 'facebook') === p;
  const tabAccounts = accounts.filter((a) => inPlat(a, filter.platform));
  const clickLabel = filter.platform === 'google' ? 'Lượt click' : 'Lượt click vào liên kết';
  const lastSync = tabAccounts.map((a) => a.lastSyncAt).filter(Boolean).sort().at(-1);
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const left = lastSync ? Math.round((new Date(lastSync).getTime() + (data?.refreshMinutes || 5) * 60000 - now) / 1000) : 0;
  const errors = tabAccounts.filter((a) => a.lastError);
  const t = data?.total;
  const lostList = data?.unattributedList || [];
  const sorted = useMemo(() => {
    const rows = (data?.rows || []).filter((r) => !verdict || isVerdict(r, verdict));
    if (!sort.key) return rows;
    const val = (r) => (sort.key === 'budgetHistory' ? r.budgetHistory?.items?.[0]?.at : r[sort.key]);
    const k = sort.dir === 'asc' ? 1 : -1;
    return [...rows].sort((a, b) => {
      if (!a.organic !== !b.organic) return a.organic ? 1 : -1; // khách tự nhiên luôn ở cuối
      const x = val(a), y = val(b);
      if (x === null || x === undefined || x === '') return (y === null || y === undefined || y === '') ? 0 : 1; // ô trống luôn xuống cuối
      if (y === null || y === undefined || y === '') return -1;
      return (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'vi', { numeric: true })) * k;
    });
  }, [data, sort, accounts, verdict]); // eslint-disable-line react-hooks/exhaustive-deps
  const PLATFORMS = { facebook: 'Facebook', google: 'Google', zalo: 'Zalo', tiktok: 'TikTok' };
  // Hiển thị/nhập theo "% cộng thêm": +10 là tăng 10%, -5 là giảm 5%, 0 là giữ nguyên.
  const adj = (f) => Math.round((f - 1) * 10000) / 100;
  const adjText = (f) => { const a = adj(f); return (a > 0 ? '+' : '') + a + '%'; };
  const parseAdj = (v) => { if (String(v).trim() === '') return 0; const n = Number(String(v).replace(',', '.').replace(/[%\s]/g, '')); return Number.isFinite(n) && n > -100 ? n : null; };
  // Khớp với server/src/markup.js: hệ số 1 thì hiện mức phụ phí tự cộng.
  const SURCHARGE = { facebook: 1.111, google: 1.125 };
  const spendPct = (r) => [...new Set(String(r.account || '').split(', ').map((n) => { const a = accounts.find((x) => x.name === n); return a ? (a.currency && a.currency !== 'VND' ? 'tỷ giá ' + (a.spendFactor ?? 1) : adjText((a.spendFactor || 1) === 1 ? SURCHARGE[a.platform || 'facebook'] : a.spendFactor)) : null; }).filter((v) => v !== null))].join(' / ');
  const platOf = (name) => { const a = accounts.find((x) => x.name === name); return PLATFORMS[a?.platform || 'facebook'] || a?.platform; };
  const keyOf = (r) => `${r.owner || ''}|${r.date}|${r.adsetId}|${r.campaignId}|${r.product}|${r.campaign}|${r.account}`;
  // Khóa không kèm ngày ("*..."): dấu tích giữ lại khi chuyển ngày, khớp cùng nhóm/chiến dịch ở mọi ngày đang xem.
  const baseOf = (r) => { const id = filter.group === 'day' ? '' : r.adsetId || r.campaignId || r.product || r.campaign; return id ? `*${r.owner || ''}|${id}` : ''; };
  const isPicked = (r) => picked.has(keyOf(r)) || picked.has(baseOf(r));
  const pick = (n, r, yes) => {
    if (yes) { n.add(keyOf(r)); return; }
    // Bỏ tích một ngày thì các ngày khác của cùng nhóm vẫn giữ nguyên.
    const b = baseOf(r);
    if (n.delete(b)) data.rows.forEach((x) => { if (baseOf(x) === b) n.add(keyOf(x)); });
    n.delete(keyOf(r));
  };
  // Xem theo nhóm QC: các dòng cùng ngày + cùng chiến dịch gộp thành 1 dòng cha, nhóm QC nằm bên dưới.
  const nested = !!show.adset;
  // Khi gộp theo chiến dịch, mã SP nằm luôn trong ô chiến dịch thay vì cột riêng.
  const prodAvail = !!show.product && !(nested && show.campaign);
  // Ngày không còn là cột riêng: hiện thành thanh tiêu đề phía trên mỗi nhóm ngày.
  const dateBar = nested && show.date;
  const dateCol = show.date && !dateBar;
  // Cột cố định bên trái: ô chọn, ngày, chiến dịch, nhóm QC. Các cột còn lại (vis) hiện theo thứ tự người dùng kéo.
  const fixedCols = 1 + on('stt') + dateCol + show.campaign + show.adset;
  const colOptions = order.filter((k) => k !== 'product' || prodAvail).map((k) => COLS.find(([c]) => c === k));
  const vis = colOptions.map(([k]) => k).filter(on);
  const nCols = fixedCols + vis.length;
  const cells = (map) => vis.map((k) => <Fragment key={k}>{map[k]}</Fragment>);
  // Lead chỉ có ID chiến dịch (không xác định được nhóm): cộng vào dòng chiến dịch và dòng TỔNG.
  const lostKey = (o) => `${show.date ? o.date : ''}|${o.campaignId}`;
  const lost = new Map();
  if (nested && !(showOrganic && raw?.organic?.length)) lostList.forEach((o) => { if (o.campaignId && o.google) lost.set(lostKey(o), (lost.get(lostKey(o)) || 0) + 1); });
  // Chỉ tính khi rs chứa đủ mọi nhóm đang hiện của chiến dịch đó.
  const lostIn = (rs) => {
    const inRs = new Set(rs);
    return [...new Set(rs.map(lostKey))].reduce((n, k) => (sorted.every((r) => lostKey(r) !== k || inRs.has(r)) ? n + (lost.get(k) || 0) : n), 0);
  };
  const withLost = (a, extra) => (extra ? { ...a, leads: a.leads + extra, costPerLead: Math.round(a.spend / (a.leads + extra)) } : a);
  const lostNote = (n) => n > 0 && <small className="pc lost-note" title="Đơn có ID chiến dịch nhưng không xác định được nhóm quảng cáo">gồm {n} chưa rõ nhóm</small>;
  // Ô "TỔNG" kéo dài qua các cột chữ đứng liền ngay sau phần cố định.
  const firstNum = vis.findIndex((k) => k !== 'product' && k !== 'verdict');
  const footSpan = fixedCols + (firstNum < 0 ? vis.length : firstNum);
  const blocks = useMemo(() => {
    if (!nested) return sorted.map((r) => [r]);
    const m = new Map();
    for (const r of sorted) {
      const k = `${r.owner || ''}|${show.date ? r.date : ''}|${r.campaignId || r.campaign}|${r.account}`;
      if (!m.has(k)) m.set(k, []);
      m.get(k).push(r);
    }
    const out = [...m.values()];
    // Ngày hiển thị thành thanh tiêu đề phía trên: xếp theo ngày (mới nhất trước), trong mỗi ngày giữ thứ tự đang sắp xếp.
    if (dateBar) out.sort((a, b) => String(b[0].date).localeCompare(String(a[0].date)));
    return out;
  }, [sorted, nested, show.date, dateBar]);
  const pages = Math.max(1, Math.ceil(blocks.length / size));
  const curPage = Math.min(page, pages);
  const pageBlocks = blocks.slice((curPage - 1) * size, curPage * size);
  const agg = (rs) => {
    const spend = rs.reduce((s, r) => s + (r.spend || 0), 0);
    const leads = rs.reduce((s, r) => s + (r.leads || 0), 0);
    const known = rs.filter((r) => r.profit !== null && r.profit !== undefined);
    const profit = known.length ? known.reduce((s, r) => s + r.profit, 0) : null;
    const bes = [...new Set(rs.map((r) => r.breakeven).filter((v) => v !== null && v !== undefined))];
    const impressions = rs.reduce((s, r) => s + (r.impressions || 0), 0);
    const clicks = rs.reduce((s, r) => s + (r.clicks || 0), 0);
    const freq = impressions ? rs.reduce((s, r) => s + (r.frequency || 0) * (r.impressions || 0), 0) / impressions : 0;
    const daily = rs.filter((r) => r.adsetBudget > 0 && r.adsetBudgetType !== 'lifetime').reduce((s, r) => s + r.adsetBudget, 0);
    return {
      spend, leads, profit, daily, bes, impressions, clicks, frequency: freq,
      ctr: impressions ? (clicks / impressions) * 100 : null, cpm: impressions ? Math.round((spend / impressions) * 1000) : null, cpc: clicks ? Math.round(spend / clicks) : null,
      costPerLead: leads ? Math.round(spend / leads) : null,
      profitPerLead: profit !== null && leads ? Math.round(profit / leads) : null,
      complete: known.length === rs.length && rs.every((r) => r.complete),
      products: [...new Set(rs.map((r) => r.product).filter(Boolean))],
      active: rs.filter((r) => !r.adsetStatus || r.adsetStatus === 'ACTIVE').length,
    };
  };
  // Dòng TỔNG: khi đang lọc theo thẻ đề xuất thì chỉ cộng các dòng đang hiện.
  const foot = verdict ? agg(sorted) : t;
  const vLabel = VCARDS.find(([k]) => k === verdict)?.[1];
  const toggleMany = (rs) => setPicked((p) => {
    const n = new Set(p); const all = rs.every(isPicked);
    rs.forEach((r) => pick(n, r, !all));
    return n;
  });
  const toggleFold = (k) => setFolded((f) => { const n = new Set(f); if (n.has(k)) n.delete(k); else n.add(k); return n; });
  const chosen = sorted.filter(isPicked);
  // Mục đã tích từ ngày khác nhưng không có dòng nào trong bảng đang xem.
  const shownBases = new Set(sorted.map(baseOf));
  const missing = [...picked].filter((k) => k[0] === '*' && !shownBases.has(k)).length;
  const pageAll = sorted.length > 0 && sorted.every(isPicked);
  const pageSome = sorted.some(isPicked);
  const toggle = (r) => setPicked((p) => { const n = new Set(p); pick(n, r, !isPicked(r)); return n; });
  const togglePage = () => setPicked((p) => { const n = new Set(p); sorted.forEach((r) => pick(n, r, !pageAll)); return n; });
  const sel = chosen.reduce((s, r) => ({ spend: s.spend + (r.spend || 0), leads: s.leads + (r.leads || 0), profit: s.profit + (r.profit || 0), known: s.known + (r.profit === null ? 0 : 1) }), { spend: 0, leads: 0, profit: 0, known: 0 });
  const cols = [
    owners && ['Người phụ trách', (r) => r.ownerName || ''], show.date && ['Ngày', (r) => viDate(r.date)], show.campaign && ['Chiến dịch', (r) => r.campaign], show.campaign && ['Tk ads', (r) => r.account], show.adset && ['Nhóm quảng cáo', (r) => r.adset], show.adset && ['Ngân sách nhóm', (r) => r.adsetBudget || ''], show.adset && ['ID nhóm', (r) => r.adsetId || ''], show.campaign && ['ID chiến dịch', (r) => r.campaignId || ''], ['Đề xuất', (r) => (r.verdict ? VERDICTS[r.verdict].label + (r.reasons?.length ? ': ' + r.reasons.join('; ') : '') : '')],
    show.product && ['Mã SP', (r) => r.product || ''], ['Chi tiêu', (r) => r.spend], ['Số lead', (r) => r.leads], ['Giá số', (r) => r.costPerLead],
    ['Hòa vốn', (r) => r.breakeven], ['Lãi/lead', (r) => r.profitPerLead], ['Tổng lợi nhuận', (r) => r.profit], ['Lượt hiển thị', (r) => r.impressions ?? ''], [clickLabel, (r) => r.clicks ?? ''], ['CPM', (r) => r.cpm ?? ''], ['CPC', (r) => r.cpc ?? ''], ['CTR (%)', (r) => (r.ctr == null ? '' : r.ctr.toFixed(2))], ['Tần suất', (r) => (r.frequency ? r.frequency.toFixed(2) : '')],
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
  // Dòng gộp nhiều ngày: % vẫn lưu cho từng ngày bên trong.
  const dayRowsOf = (r) => r.parts || [r];
  const spendAdjText = (r) => { const s = new Set(dayRowsOf(r).map(adjOf)); return s.size > 1 ? 'nhiều mức' : adjText(1 + [...s][0] / 100); };
  function editSpend(picks) {
    const rows = picks.flatMap(dayRowsOf);
    const keys = [...new Set(rows.map(ek))];
    const cur = new Set(rows.map((r) => Number(sadj[ek(r)]) || 0));
    const label = picks.length > 1 ? `${picks.length} dòng đã chọn` : 'dòng này';
    const v = window.prompt(`CHI TIÊU của ${label}\nCộng thêm bao nhiêu % so với số hiện tại?\n\n• Nhập 10  → chi tiêu tăng 10% (VD 1.000.000 thành 1.100.000)\n• Nhập -5  → chi tiêu giảm 5%\n• Nhập 0 hoặc để trống → giữ nguyên\n\nChỉ áp dụng cho ${label}; lợi nhuận tự trừ phần chênh lệch.`, cur.size === 1 ? String([...cur][0]) : '');
    if (v === null) return;
    const pct = parseAdj(v);
    if (pct === null) { setMessage('Nhập số % cộng thêm (VD 10, -5, 0). Không được nhỏ hơn hoặc bằng -100.'); return; }
    const next = { ...sadj };
    for (const k of keys) { if (!pct) delete next[k]; else next[k] = pct; }
    saveSadj(next);
    setMessage(`Đã đặt chi tiêu ${pct > 0 ? '+' : ''}${pct}% cho ${picks.length} dòng.`);
  }
  function editProfitPct(picks) {
    const rows = picks.flatMap(dayRowsOf);
    const keys = [...new Set(rows.map(ek))];
    const cur = new Set(rows.map((r) => (Number(pctOf(r)) > 0 ? Math.round(Number(pctOf(r)) * 100) / 100 : 100)));
    const v = window.prompt(`TỔNG LỢI NHUẬN của ${picks.length} dòng\nChỉ lấy bao nhiêu % tổng lợi nhuận?\n\n• Nhập 80  → lấy 80% (lợi nhuận 100.000 hiển thị 80.000)\n• Nhập 100, 0 hoặc để trống → giữ nguyên\n• Nhập 120 → lấy 120%\n\nÁp dụng cho cả dòng lãi lẫn dòng lỗ (lỗ 100.000 với 80% hiển thị -80.000).\nChỉ đổi cách hiển thị trong bảng này (lưu trên trình duyệt), không ảnh hưởng Google Sheet/Telegram.`, cur.size === 1 ? [...cur][0] : '100');
    if (v === null) return;
    let n = String(v).trim() === '' ? 100 : Number(String(v).replace(',', '.').replace(/[%\s]/g, ''));
    if (n === 0) n = 100; // bỏ trống hoặc 0 = giữ nguyên
    if (!(n > 0)) { setMessage('Nhập số % lớn hơn 0 (VD 80), hoặc để trống/0 để giữ nguyên.'); return; }
    const next = { ...pcts };
    for (const k of keys) { if (n === 100) delete next[k]; else next[k] = n; }
    savePcts(next);
    setMessage(`Đã đặt tổng lợi nhuận lấy ${n}% cho ${picks.length} dòng.`);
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
  const pctTxt = (n) => (n === null || n === undefined ? '—' : `${n.toFixed(2)}%`);
  const decTxt = (n) => (n ? n.toFixed(2) : '—');
  const advCell = (r) => (r.verdict ? (
    <td data-label="Đề xuất" className="adv-cell">
      <span className={`badge ${r.verdict}`}>{VERDICTS[r.verdict].icon} {VERDICTS[r.verdict].label}</span>
      {(r.flags || []).map((f) => <span key={f} className="badge flag">{FLAGS[f]}</span>)}
      {r.reasons?.length > 0 && <ul>{r.reasons.map((x) => <li key={x}>{x}</li>)}</ul>}
    </td>
  ) : <td data-label="Đề xuất" />);
  const metricMap = (r) => ({
    impressions: <td data-label="Lượt hiển thị" className="num">{money(r.impressions)}</td>,
    clicks: <td data-label={clickLabel} className="num">{money(r.clicks)}</td>,
    cpm: <td data-label="CPM" className="num">{r.cpm ? money(r.cpm) : '—'}</td>,
    cpc: <td data-label="CPC" className="num">{r.cpc ? money(r.cpc) : '—'}</td>,
    ctr: <td data-label="CTR" className="num">{pctTxt(r.ctr)}</td>,
    frequency: <td data-label="Tần suất" className="num">{decTxt(r.frequency)}</td>,
  });
  // Một dòng số liệu: 'solo' = dòng thường, 'child' = nhóm QC nằm dưới dòng chiến dịch.
  const renderRow = (r, kind, campCell, multiProd, extra = 0, no) => {
    const child = kind.startsWith('child');
    return (
      <tr key={keyOf(r)} className={`${child ? 'grp-child ' + kind : ''} ${isPicked(r) ? 'picked' : ''} ${r.organic ? 'organic' : ''}`}>
        <td className="pick" data-label="Chọn"><input type="checkbox" aria-label="Chọn dòng" checked={isPicked(r)} onChange={() => toggle(r)} /></td>
        {on('stt') && <td className="stt" data-label="STT">{no}</td>}
        {child
          ? (dateCol || show.campaign) && <td className="grp-rail" colSpan={dateCol + show.campaign} />
          : <>
            {dateCol && <td data-label="Ngày">{viDate(r.date)}{!show.campaign && !show.product && who(r)}</td>}
            {show.campaign && <td className="name">{campCell}{campCell && who(r)}</td>}
          </>}
        {show.adset && <td className={`name ${child ? 'grp-adset' : ''}`} data-label="Nhóm QC">{r.adset ? <Clamp text={r.adset} /> : <em>chưa rõ</em>}{!show.campaign && who(r)}{r.adsetStatus && (r.adsetStatus === 'ACTIVE' ? <span className="on-tag" title="Trạng thái: ACTIVE">Bật</span> : <span className="off-tag" title={`Trạng thái: ${r.adsetStatus}`}>Tắt</span>)}{multiProd && r.product && <span className="grp-sp sm">{r.product}</span>}{overBudget(r) && !(show.campaign && r.budgetLevel === 'campaign') ? budgetWarn(r) : r.adsetBudget > 0 && <small className="ids">Ngân sách: {money(r.adsetBudget)}/{r.adsetBudgetType === 'lifetime' ? 'trọn đời' : 'ngày'}</small>}{r.adsetId && !r.organic && <small className="ids" title="Bấm để sao chép ID nhóm" onClick={() => copyText(r.adsetId, 'ID nhóm quảng cáo')}>ID: {r.adsetId}</small>}</td>}
        {cells({
          product: <td data-label="Mã SP">{r.product || <em>chưa rõ</em>}{!show.campaign && who(r)}</td>,
          verdict: advCell(r),
          spend: <td data-label="Chi tiêu" className="num">{money(r.spend)}{r.account && edit && <button className="edit-be" title="Sửa % chi tiêu của riêng dòng này" onClick={() => editSpend([r])}><EditOutlined /></button>}{r.account && <small className="pc" title="% cộng thêm vào chi tiêu">{spendAdjText(r)}</small>}</td>,
          budgetHistory: <td data-label="Lịch sử ngân sách" className="bh">{r.budgetHistory?.level === 'campaign' && (kind === 'child' || kind === 'child last') ? <span className="bh-none">theo chiến dịch</span> : <BudgetHistory items={r.budgetHistory?.items} />}</td>,
          leads: <td data-label="Số lead" className="num">{money(withLost(r, extra).leads)}{lostNote(extra)}</td>,
          costPerLead: <td data-label="Giá số" className="num">{money(withLost(r, extra).costPerLead)}</td>,
          breakeven: <td data-label="Hòa vốn" className="num">{money(r.breakeven)}{r.product && edit && <button className="edit-be" title={`Sửa giá hòa vốn của ${r.product}`} onClick={() => editBreakeven([r.product])}><EditOutlined /></button>}</td>,
          profitPerLead: <td data-label="Lãi/lead" className={`num ${tone(r.profitPerLead)}`}>{signed(r.profitPerLead)}</td>,
          profit: <td data-label="Tổng lợi nhuận" className={`num ${tone(r.profit)}`}>{signed(r.profit)}{r.profit !== null && !r.complete && ' *'}{edit && <button className="edit-be" title="Sửa % nhân tổng lợi nhuận" onClick={() => editProfitPct([r])}><EditOutlined /></button>}<small className="pc" title="Chỉ lấy % này của tổng lợi nhuận (cả lãi lẫn lỗ)">{r.profitPct === null ? 'nhiều mức' : Math.round(r.profitPct * 100) / 100 + '%'}</small></td>,
          ...metricMap(r),
        })}
      </tr>
    );
  };
  // Ngân sách vượt hạn mức admin đặt (trang Cài đặt): báo đỏ để người chạy sửa lại, kể cả đang tắt (đã xóa/lưu trữ thì thôi).
  const overBudget = (r) => data.budgetLimit > 0 && r.budgetVnd > data.budgetLimit && (r.budgetLevel === 'campaign' || !['DELETED', 'ARCHIVED'].includes(r.adsetStatus));
  const budgetWarn = (r) => {
    const camp = r.budgetLevel === 'campaign';
    return (
      <span className="bud-over">
        <b><WarningFilled /> Ngân sách{camp && ' chiến dịch'}: {money(camp ? r.budgetVnd : r.adsetBudget)}/{r.budgetType === 'lifetime' ? 'trọn đời' : 'ngày'}</b>
        <small>Vượt hạn mức {money(data.budgetLimit)}đ, kiểm tra lại</small>
      </span>
    );
  };
  // Cột chiến dịch: ngân sách chiến dịch, vượt hạn mức thì thành khung đỏ. Ngân sách ở nhóm thì tổng nhóm chỉ hiện khi không có cột nhóm.
  const campBudget = (rs) => {
    const over = rs.find((r) => r.budgetLevel === 'campaign' && overBudget(r));
    if (over) return budgetWarn(over);
    const r = rs[0];
    if (!(r.campaignBudget > 0) || (!r.campaignOwnBudget && show.adset)) return null;
    return <small className="ids">{r.campaignOwnBudget ? 'Ngân sách chiến dịch' : 'Tổng ngân sách nhóm'}: {money(r.campaignBudget)}/{r.campaignBudgetType === 'lifetime' ? 'trọn đời' : 'ngày'}</small>;
  };
  const colButton = (
    <Popover trigger="click" placement="bottomRight" title="Cột hiển thị" content={(
      <div className="col-pick" data-cols>
        <small>Kéo <HolderOutlined /> hoặc bấm mũi tên để đổi vị trí cột</small>
        <div className="col-row">
          <span className="col-grip" aria-hidden="true" style={{ visibility: 'hidden' }}><HolderOutlined /></span>
          <Checkbox checked={on('stt')} onChange={(e) => saveHidden(e.target.checked ? hidden.filter((x) => x !== 'stt') : [...hidden, 'stt'])}>STT</Checkbox>
        </div>
        {colOptions.map(([k, label], i) => (
          <div key={k} data-col={k} className="col-row">
            <button type="button" className="col-grip" aria-label={`Đổi vị trí cột ${label}: kéo hoặc bấm phím mũi tên lên, xuống`} onPointerDown={(e) => startDrag(e, k, 'y')} onKeyDown={(e) => {
              const step = { ArrowUp: -1, ArrowDown: 1 }[e.key];
              if (!step) return;
              e.preventDefault();
              const el = e.currentTarget;
              if (colOptions[i + step]) moveCol(k, colOptions[i + step][0], step > 0);
              requestAnimationFrame(() => el.focus());
            }}><HolderOutlined /></button>
            <Checkbox checked={on(k)} onChange={(e) => saveHidden(e.target.checked ? hidden.filter((x) => x !== k) : [...hidden, k])}>{label}</Checkbox>
            <span className="col-move">
              <button type="button" title="Lên trước" aria-label={`Đưa cột ${label} lên trước`} disabled={!i} onClick={() => moveCol(k, colOptions[i - 1][0], false)}><ArrowUpOutlined /></button>
              <button type="button" title="Ra sau" aria-label={`Đưa cột ${label} ra sau`} disabled={i === colOptions.length - 1} onClick={() => moveCol(k, colOptions[i + 1][0], true)}><ArrowDownOutlined /></button>
            </span>
          </div>
        ))}
        <div className="col-acts">
          <Button size="small" disabled={!hidden.length} onClick={() => saveHidden([])}>Hiện tất cả</Button>
          <Button size="small" disabled={order.join() === DEFAULT_ORDER.join()} onClick={() => saveOrder(DEFAULT_ORDER)}>Thứ tự mặc định</Button>
          <Button size="small" className="col-wreset" disabled={!Object.keys(widths).length} onClick={() => saveWidths({})}>Độ rộng mặc định</Button>
        </div>
      </div>
    )}>
      <button type="button" className="col-btn" aria-label="Cài đặt cột hiển thị" title="Chọn cột hiển thị, đổi vị trí cột"><SettingOutlined /></button>
    </Popover>
  );
  const organicCount = raw?.organic?.length || 0;
  const colTools = (
    <span className="col-tools">
      {organicCount > 0 && (
        <button type="button" className="col-btn org-btn" aria-pressed={showOrganic} onClick={toggleOrganic} title={showOrganic ? 'Ẩn dòng Khách tự nhiên (lợi nhuận không tính phần này)' : 'Hiện dòng Khách tự nhiên và tính vào lợi nhuận'}>
          {showOrganic ? <EyeOutlined /> : <EyeInvisibleOutlined />} Khách tự nhiên
        </button>
      )}
      {colButton}
    </span>
  );
  const widthCols = [dateCol && 'date', show.campaign && 'campaign', show.adset && 'adset', ...vis].filter(Boolean);
  // Hàm thường (không phải component) để ô tiêu đề giữ nguyên khi vẽ lại lúc đang kéo.
  const th = (k, text, label) => (
    <th key={k} data-col={DEFAULT_ORDER.includes(k) ? k : undefined} className={`sortable ${k === 'leads' ? 'col-lead' : k === 'clicks' ? 'col-clicks' : ''} ${text ? '' : 'num'} ${sort.key === k ? 'sorted' : ''}`} aria-sort={sort.key === k ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}>
      <button type="button" onClick={() => sortBy(k, text)} onPointerDown={DEFAULT_ORDER.includes(k) ? (e) => startDrag(e, k, 'x') : undefined} title={DEFAULT_ORDER.includes(k) ? 'Bấm để sắp xếp, giữ và kéo để đổi vị trí cột (trên điện thoại: giữ yên một chút rồi kéo)' : 'Bấm để sắp xếp'}>
        {label}<i className="arrow">{sort.key === k ? (sort.dir === 'asc' ? <CaretUpOutlined /> : <CaretDownOutlined />) : <SwapOutlined rotate={90} />}</i>
      </button>
      <span className="col-size" aria-hidden="true" title="Kéo để chỉnh độ rộng cột, bấm đúp để về mặc định" onPointerDown={(e) => startResize(e, k, widthCols)} onDoubleClick={() => resetWidth(k)} />
    </th>
  );

  const platTabs = (
    <nav className="plat-tabs" aria-label="Nền tảng quảng cáo">
      {[['', 'Tất cả', <AppstoreOutlined />], ['facebook', 'Facebook Ads', <FacebookFilled />], ['google', 'Google Ads', <GoogleOutlined />]].map(([key, label, icon]) => (
        <button key={key} type="button" className={`${key || 'all'}${filter.platform === key ? ' active' : ''}`} aria-pressed={filter.platform === key}
          onClick={() => filter.platform !== key && set({ platform: key, accountId: '', campaign: '', adset: '' })}>
          {icon}<span>{label}</span><em title="Số tài khoản quảng cáo đã kết nối">{accounts.filter((a) => inPlat(a, key)).length}</em>
        </button>
      ))}
    </nav>
  );
  // Tab chưa có tài khoản nào: hướng dẫn kết nối thay vì hiện bảng trống.
  if (filter.platform && data && !tabAccounts.length) {
    const google = filter.platform === 'google';
    return (
      <>
        {platTabs}
        <section className={`card plat-empty ${filter.platform}`}>
          <i>{google ? <GoogleOutlined /> : <FacebookFilled />}</i>
          <h3>Chưa có tài khoản {google ? 'Google Ads' : 'Facebook Ads'} nào</h3>
          <p>Kết nối tài khoản trong mục Cài đặt, sau đó bấm “Lấy số mới” để xem chiến dịch, nhóm quảng cáo, chi tiêu và lead ở đây.</p>
          {google && <p className="note">Nếu mã nhà phát triển Google Ads còn ở mức Test thì chỉ đọc được tài khoản thử. Cần được duyệt mức Explorer để đọc tài khoản thật.</p>}
          {can('setup.view') && <button type="button" className="primary" onClick={() => goTo('setup')}>Mở Cài đặt</button>}
        </section>
      </>
    );
  }

  return (
    <>
      {platTabs}
      <section className="card filters">
        <label>Từ ngày<input type="date" value={filter.from} max={filter.to} onChange={(e) => set({ from: e.target.value })} /></label>
        <label>Đến ngày<input type="date" value={filter.to} min={filter.from} onChange={(e) => set({ to: e.target.value })} /></label>
        <div className="chips">
          {PRESETS.map(([label, a, b]) => (
            <button key={label} className={filter.from === day(a) && filter.to === day(b) ? 'active' : ''} onClick={() => set({ from: day(a), to: day(b) })}>{label}</button>
          ))}
        </div>
        <div className="field">Tài khoản
          <details className="multi">
            <summary>{pickedAcc.length === 0 || pickedAcc.length === tabAccounts.length ? 'Tất cả' : pickedAcc.length === 1 ? (accounts.find((a) => a._id === pickedAcc[0])?.name || '1 tài khoản') : `${pickedAcc.length} tài khoản`}</summary>
            <div className="multi-list">
              <label><input type="checkbox" checked={pickedAcc.length === 0} onChange={() => set({ accountId: '' })} /> Tất cả</label>
              {tabAccounts.map((a) => (
                <label key={a._id}><input type="checkbox" checked={pickedAcc.includes(a._id)} onChange={() => set({ accountId: (pickedAcc.includes(a._id) ? pickedAcc.filter((x) => x !== a._id) : [...pickedAcc, a._id]).join(',') })} /> {a.name}{a.ownerName ? ` · ${a.ownerName}` : ''}</label>
              ))}
            </div>
          </details>
        </div>
        <div className="field">Mã SP
          <details className="multi">
            <summary>{pickedProd.length === 0 ? 'Tất cả' : pickedProd.length === 1 ? pickedProd[0] : `${pickedProd.length} mã`}</summary>
            <div className="multi-list">
              <label><input type="checkbox" checked={pickedProd.length === 0} onChange={() => set({ product: '', campaign: '', adset: '' })} /> Tất cả</label>
              {optProducts.map((p) => (
                <label key={p}><input type="checkbox" checked={pickedProd.includes(p)} onChange={() => set({ campaign: '', adset: '', product: (pickedProd.includes(p) ? pickedProd.filter((x) => x !== p) : [...pickedProd, p]).join(',') })} /> {p}</label>
              ))}
            </div>
          </details>
        </div>
        <div className="field">Chiến dịch
          <details className="multi">
            <summary>{pickedCamp.length === 0 ? 'Tất cả' : pickedCamp.length === 1 ? (optCampaigns.find((c) => c.id === pickedCamp[0])?.name || '1 chiến dịch') : `${pickedCamp.length} chiến dịch`}</summary>
            <div className="multi-list">
              <label><input type="checkbox" checked={pickedCamp.length === 0} onChange={() => set({ campaign: '', adset: '' })} /> Tất cả</label>
              {optCampaigns.map((c) => (
                <label key={c.id}><input type="checkbox" checked={pickedCamp.includes(c.id)} onChange={() => set({ adset: '', campaign: (pickedCamp.includes(c.id) ? pickedCamp.filter((x) => x !== c.id) : [...pickedCamp, c.id]).join(',') })} /> {c.name}</label>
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
          {edit && <button className={showSettings ? 'active' : ''} title="Chỉnh ngưỡng để cột Đề xuất đánh giá" onClick={() => setShowSettings((v) => !v)}><SettingOutlined /> Cài đặt ngưỡng</button>}
          {can('report.sync', 'setup.edit') && <button className="primary" disabled={!!busy} onClick={sync}>{busy === 'sync' ? 'Đang lấy…' : 'Lấy số mới'}</button>}
          {me.sheet && can('daily.view', 'daily.sync') && (
            <>
              {false && <select value={me.sheetMode} title="Cách tính trên Google Sheet" onChange={async (e) => { await api('/me/sheet-mode', { method: 'PUT', body: { mode: e.target.value } }); reload?.(); }}>
                <option value="server">Sheet: số cố định (máy chủ tính)</option>
                <option value="formula">Sheet: công thức (Sheet tự tính)</option>
              </select>}
              {/* Tạm ẩn nút đẩy báo cáo: <button disabled={!!busy} onClick={push}>{busy === 'sheet' ? 'Đang ghi…' : 'Đẩy sang Google Sheet'}</button> */}
              <span className="mkt">
                <button onClick={() => setMktOpen((v) => !v)}>Xem báo cáo MKT</button>
                {mktOpen && (
                  <div className="mkt-pop">
                    <p>Bảng mỗi ngày một dòng, mỗi mã sản phẩm có chi tiêu, lead, giá số, hòa vốn. Tự cập nhật lúc 00:15 hằng ngày.</p>
                    {goTo && can('daily.view') && <button className="primary" onClick={() => goTo('daily')}>Xem trên web</button>}
                    {mktUrl && <a className="button primary" href={mktUrl} target="_blank" rel="noreferrer">Mở Google Sheet</a>}
                    {can('daily.sync') && <button disabled={!!busy} title="Ghi đè các ngày trong khoảng Từ ngày – Đến ngày, giữ nguyên các ngày khác" onClick={pushMatrix}>{busy === 'matrix' ? 'Đang ghi…' : `Cập nhật bảng (${filter.from} → ${filter.to})`}</button>}
                    {!mktUrl && can('daily.sync') && <small>Bấm “Cập nhật bảng” một lần để hiện nút mở Google Sheet.</small>}
                  </div>
                )}
              </span>
            </>
          )}
        </div>
      </section>
      {edit && showSettings && data?.settings && <Settings initial={data.settings} onSaved={() => load(true)} onClose={() => setShowSettings(false)} />}

      {message && <p className="notice">{message}</p>}
      {owners && data && <p className="notice">Đang xem gộp dữ liệu của {data.people?.length || 0} người (chỉ xem). Muốn sửa % hoặc đồng bộ, hãy chọn một người.</p>}
      {owners && data?.shared?.length > 0 && <p className="notice error">Tài khoản quảng cáo được nhiều người cùng kết nối, chi tiêu có thể bị cộng trùng: {data.shared.join(', ')}</p>}
      {errors.map((a) => <p className="notice error" key={a._id}>{a.name}{a.ownerName ? ` (${a.ownerName})` : ''}: {a.lastError}</p>)}

      {t && (
        <>
          <div className="report-tiles">
          <section className="tiles">
            <div className="card"><span>Chi tiêu</span><b>{money(t.spend)}</b></div>
            <div className="card"><span>Số lead</span><b>{money(t.leads)}</b><NoGroup list={[...(t.orphans || []), ...lostList]} /></div>
            <div className="card"><span>Giá số</span><b>{money(t.leads ? t.spend / t.leads : null)}</b></div>
            <div className={`card ${tone(t.profit)}`}><span>Tổng lợi nhuận</span><b>{signed(t.profit)}</b></div>
          </section>
          <section className="tiles verdicts" aria-label="Lọc bảng theo đề xuất">
            {VCARDS.map(([k, label, icon]) => (
              <button key={k} type="button" className={`card ${k}${verdict === k ? ' on' : ''}`} aria-pressed={verdict === k} title={verdict === k ? 'Bấm lại để bỏ lọc' : `Chỉ xem các dòng: ${label}`} onClick={() => pickVerdict(k)}>
                <span>{icon} {label}</span><b>{data.rows.filter((r) => isVerdict(r, k)).length}</b>
              </button>
            ))}
          </section>
          </div>
          {t.missingSpend > 0 && (
            <p className="notice">Có {money(t.missingSpend)} đ chi tiêu chưa xác định được giá hòa vốn nên chưa tính vào lợi nhuận (khai báo ở mục Hòa vốn hoặc gán ở mục Chiến dịch).</p>
          )}
          {(() => {
            // Chia các khối của trang hiện tại theo ngày: mỗi ngày một thanh tiêu đề (nằm ngoài bảng) + một bảng.
            const days = [];
            // STT đánh theo chiến dịch, nối tiếp qua các trang; dòng khách tự nhiên không phải chiến dịch nên bỏ trống.
            const sttOf = new Map();
            for (const rs of blocks) if (!rs[0].organic) sttOf.set(rs, sttOf.size + 1);
            for (const rs of pageBlocks) {
              const d = dateBar ? rs[0].date : '';
              if (!days.length || days[days.length - 1].date !== d) days.push({ date: d, blocks: [] });
              days[days.length - 1].blocks.push(rs);
            }
            if (!days.length) days.push({ date: '', blocks: [] });
            const head = (
              <thead>
                <tr data-cols>
                  <th className="pick"><input type="checkbox" aria-label="Chọn tất cả các trang" checked={pageAll} ref={(el) => { if (el) el.indeterminate = pageSome && !pageAll; }} onChange={togglePage} /></th>
                  {on('stt') && <th className="stt">STT</th>}
                  {dateCol && th('date', true, 'Ngày')}
                  {show.campaign && th('campaign', true, 'Chiến dịch')}
                  {show.adset && th('adset', true, 'Nhóm quảng cáo')}
                  {colOptions.filter(([k]) => on(k)).map(([k, label]) => th(k, ['product', 'verdict', 'budgetHistory'].includes(k), k === 'clicks' ? (filter.platform === 'google' ? clickLabel : <span>Lượt click<br />vào liên kết</span>) : label))}
                </tr>
              </thead>
            );
            // Dòng tổng của các dòng đã tích, nằm ngay đầu bảng.
            const pickRow = () => {
              const a = withLost(agg(chosen), lostIn(chosen));
              const range = filter.from === filter.to ? viDate(filter.from) : `${viDate(filter.from)} – ${viDate(filter.to)}`;
              return (
                <tr className="pick-sum">
                  <td className="name" colSpan={footSpan}>
                    <input type="checkbox" aria-label="Bỏ tích tất cả" title="Bỏ tích tất cả" checked onChange={() => setPicked(new Set())} />
                    <span>TỔNG ĐÃ TÍCH · {chosen.length} {show.adset ? 'nhóm quảng cáo' : 'dòng'}</span>
                    <small>{range}{missing > 0 && ` · ${missing} mục đã tích không có số liệu`}</small>
                  </td>
                  {cells({
                    spend: <td data-label="Chi tiêu" className="num">{money(a.spend)}</td>,
                    budgetHistory: <td />,
                    leads: <td data-label="Số lead" className="num">{money(a.leads)}</td>,
                    costPerLead: <td data-label="Giá số" className="num">{money(a.costPerLead)}</td>,
                    product: firstNum >= 0 && vis.indexOf('product') > firstNum && <td />,
                    verdict: firstNum >= 0 && vis.indexOf('verdict') > firstNum && <td />,
                    breakeven: <td data-label="Hòa vốn" className="num">{a.bes.length === 1 ? money(a.bes[0]) : a.bes.length ? <small className="pc">nhiều mức</small> : '—'}</td>,
                    profitPerLead: <td data-label="Lãi/lead" className={`num ${tone(a.profitPerLead)}`}>{signed(a.profitPerLead)}</td>,
                    profit: <td data-label="Tổng lợi nhuận" className={`num ${tone(a.profit)}`}>{signed(a.profit)}{a.profit !== null && !a.complete && ' *'}</td>,
                    ...metricMap(a),
                  })}
                </tr>
              );
            };
            const renderBlock = (rs) => {
                  const r0 = rs[0];
                  const solo = !nested || rs.length === 1;
                  const body = (() => {
                  const prods = [...new Set(rs.map((r) => r.product).filter(Boolean))];
                  const campCell = (
                    <><Clamp text={r0.campaign} />{show.product && !prodAvail && (prods.length ? prods.map((p) => <span key={p} className="grp-sp">{p}</span>) : <span className="grp-sp none">chưa rõ mã SP</span>)}{r0.account && <small className="ids">{platOf(r0.account)} · TK: {r0.account}</small>}{r0.campaignId && !r0.organic && <small className="ids" title="Bấm để sao chép ID chiến dịch" onClick={() => copyText(r0.campaignId, 'ID chiến dịch')}>ID: {r0.campaignId}</small>}{campBudget(rs)}</>
                  );
                  if (solo) return renderRow(r0, 'solo', campCell, false, lostIn(rs), sttOf.get(rs));
                  const gk = `${r0.owner || ''}|${show.date ? r0.date : ''}|${r0.campaignId || r0.campaign}|${r0.account}`;
                  const open = !folded.has(gk);
                  const extra = lostIn(rs);
                  const a = withLost(agg(rs), extra);
                  const allOn = rs.every(isPicked);
                  const overs = rs.filter(overBudget);
                  const someOn = rs.some(isPicked);
                  const foldBtn = <button type="button" className="grp-fold" aria-expanded={open} title={open ? 'Thu gọn các nhóm' : 'Mở các nhóm'} onClick={() => toggleFold(gk)}>{open ? <DownOutlined /> : <RightOutlined />}</button>;
                  return [
                    <tr key={'g' + gk} className={`grp-head ${open ? 'open' : ''} ${allOn ? 'picked' : ''} ${r0.organic ? 'organic' : ''}`}>
                      <td className="pick" data-label="Chọn"><input type="checkbox" aria-label="Chọn cả chiến dịch" checked={allOn} ref={(el) => { if (el) el.indeterminate = someOn && !allOn; }} onChange={() => toggleMany(rs)} /></td>
                      {on('stt') && <td className="stt" data-label="STT">{sttOf.get(rs)}</td>}
                      {dateCol && <td data-label="Ngày"><span className="grp-date">{viDate(r0.date)}</span></td>}
                      {show.campaign && <td className="name grp-camp">{foldBtn}<div className="grp-camp-body">{campCell}{who(r0)}</div></td>}
                      <td className="name grp-sum">
                        {!show.campaign && foldBtn}
                        <span className="grp-badge">{rs.length} {r0.organic ? 'sản phẩm' : 'nhóm quảng cáo'}</span>
                        {!r0.organic && <small className="grp-meta">{a.active < rs.length ? `${a.active} đang chạy · ${rs.length - a.active} tắt` : 'Tất cả đang chạy'}</small>}
                        {a.daily > 0 && <small className="grp-meta">Tổng ngân sách: {money(a.daily)}/ngày</small>}
                        {overs.length > 0 && (overs[0].budgetLevel === 'campaign' ? !show.campaign && budgetWarn(overs[0]) : <span className="bud-over"><b><WarningFilled /> {overs.length} nhóm vượt hạn mức ngân sách</b></span>)}
                      </td>
                      {cells({
                        product: <td data-label="Mã SP">{prods.join(', ') || <em>chưa rõ</em>}</td>,
                        verdict: <td data-label="Đề xuất" />,
                        spend: <td data-label="Chi tiêu" className="num"><b>{money(a.spend)}</b>{edit && <button className="edit-be" title="Sửa % chi tiêu cho cả chiến dịch này" onClick={() => editSpend(rs)}><EditOutlined /></button>}</td>,
                        budgetHistory: <td data-label="Lịch sử ngân sách" className="bh">{r0.budgetHistory?.level === 'campaign' && <BudgetHistory items={r0.budgetHistory.items} />}</td>,
                        leads: <td data-label="Số lead" className="num"><b>{money(a.leads)}</b>{lostNote(extra)}</td>,
                        costPerLead: <td data-label="Giá số" className="num"><b>{money(a.costPerLead)}</b></td>,
                        breakeven: <td data-label="Hòa vốn" className="num">{a.bes.length === 1 ? money(a.bes[0]) : a.bes.length ? <small className="pc">nhiều mức</small> : '—'}{a.products.length > 0 && edit && <button className="edit-be" title={`Sửa giá hòa vốn của ${a.products.join(', ')}`} onClick={() => editBreakeven(a.products)}><EditOutlined /></button>}</td>,
                        profitPerLead: <td data-label="Lãi/lead" className={`num ${tone(a.profitPerLead)}`}><b>{signed(a.profitPerLead)}</b></td>,
                        profit: <td data-label="Tổng lợi nhuận" className={`num ${tone(a.profit)}`}><b>{signed(a.profit)}</b>{a.profit !== null && !a.complete && ' *'}{edit && <button className="edit-be" title="Sửa % lợi nhuận cho cả chiến dịch này" onClick={() => editProfitPct(rs)}><EditOutlined /></button>}</td>,
                        ...metricMap(a),
                      })}
                    </tr>,
                    ...(open ? rs.map((r, i) => renderRow(r, i === rs.length - 1 ? 'child last' : 'child', null, show.product && prods.length > 1)) : []),
                  ];
                  })();
                  return body;
            };
            return days.map((day, di) => {
              const last = di === days.length - 1;
              const dayRows = dateBar ? sorted.filter((r) => r.date === day.date) : [];
              const d = dateBar && agg(dayRows);
              const camps = dateBar && new Set(dayRows.filter((r) => !r.organic).map((r) => `${r.owner || ''}|${r.campaignId || r.campaign}|${r.account}`)).size;
              return (
                <div key={'day' + day.date} className={`day-sec ${dateBar ? 'has-bar' : ''}`}>
                  {dateBar && day.blocks.length > 0 && (
                    <div className="date-bar-in">
                      <span className="date-bar-day">{viDate(day.date)}</span>
                      <span className="date-bar-sub">{camps} chiến dịch</span>
                      <span className="date-bar-stats">
                        <span>Chi tiêu <b>{money(d.spend)}</b></span>
                        <span>Lead <b>{money(d.leads)}</b></span>
                        <span>Lợi nhuận <b className={tone(d.profit)}>{signed(d.profit)}</b></span>
                      </span>
                      {colTools}
                    </div>
                  )}
                  {!dateBar && di === 0 && <div className="col-bar">{colTools}</div>}
          <section className="card table rp-table">
            <style ref={widthStyle}>{widthCss(widthCols, widths)}</style>
            <table>
              {head}
              <tbody>
                {di === 0 && chosen.length > 0 && pickRow()}
                {day.blocks.map(renderBlock)}
                {!data.rows.length && <tr><td colSpan={nCols} className="empty">Chưa có số trong khoảng này. Bấm "Lấy số mới".</td></tr>}
                {data.rows.length > 0 && !sorted.length && <tr><td colSpan={nCols} className="empty">Không có dòng nào thuộc "{vLabel}". <button type="button" onClick={() => pickVerdict(verdict)}>Xem tất cả</button></td></tr>}
              </tbody>
              {last && sorted.length > 0 && (
                <tfoot>
                  <tr>
                    <td className="name" colSpan={footSpan}>TỔNG{verdict && ` (${vLabel})`}</td>
                    {cells({
                      spend: <td data-label="Chi tiêu" className="num">{money(foot.spend)}</td>,
                      budgetHistory: <td />,
                      leads: <td data-label="Số lead" className="num">{money(withLost(agg(sorted), lostIn(sorted)).leads)}</td>,
                      costPerLead: <td data-label="Giá số" className="num">{money(withLost(agg(sorted), lostIn(sorted)).costPerLead)}</td>,
                      product: firstNum >= 0 && vis.indexOf('product') > firstNum && <td />,
                      verdict: firstNum >= 0 && vis.indexOf('verdict') > firstNum && <td />,
                      breakeven: <td />,
                      profitPerLead: <td data-label="Lãi/lead" className={`num ${tone(foot.profitPerLead)}`}>{signed(foot.profitPerLead)}</td>,
                      profit: <td data-label="Tổng lợi nhuận" className={`num ${tone(foot.profit)}`}>{signed(foot.profit)}</td>,
                      ...metricMap(agg(sorted)),
                    })}
                  </tr>
                </tfoot>
              )}
            </table>
          </section>
                </div>
              );
            });
          })()}
          {blocks.length > 0 && (
            <div className="pager">
              <span>{(curPage - 1) * size + 1}–{Math.min(curPage * size, blocks.length)} / {blocks.length} {nested ? 'chiến dịch' : 'dòng'}</span>
              <button disabled={curPage <= 1} onClick={() => setPage(curPage - 1)}>‹ Trước</button>
              <b>Trang {curPage}/{pages}</b>
              <button disabled={curPage >= pages} onClick={() => setPage(curPage + 1)}>Sau ›</button>
              <select aria-label="Số dòng mỗi trang" value={size} onChange={(e) => changeSize(Number(e.target.value))}>
                {PAGE_SIZES.map((n) => <option key={n} value={n}>{n} {nested ? 'chiến dịch' : 'dòng'}/trang</option>)}
              </select>
            </div>
          )}
          {!chosen.length && missing > 0 && (
            <div className="pick-bar" role="status">
              <span>{missing} mục đã tích không có số liệu trong khoảng ngày này. Dấu tích vẫn được giữ khi chuyển sang ngày khác.</span>
              <div className="pick-actions"><button onClick={() => setPicked(new Set())}>Bỏ chọn</button></div>
            </div>
          )}
          {chosen.length > 0 && (
            <div className="pick-bar" role="region" aria-label="Các dòng đã chọn">
              <b>Đã chọn {chosen.length} dòng</b>
              {missing > 0 && <span>{missing} mục đã tích không có số liệu ngày này</span>}
              <span>Chi tiêu <b>{money(sel.spend)}</b></span>
              <span>Lead <b>{money(sel.leads)}</b></span>
              <span>Giá số <b>{sel.leads ? money(Math.round(sel.spend / sel.leads)) : '—'}</b></span>
              <span className={sel.known ? tone(sel.profit) : ''}>Lợi nhuận <b>{sel.known ? signed(sel.profit) : '—'}</b></span>
              <div className="pick-actions">
                {chosen.length < sorted.length && <button onClick={() => setPicked((p) => new Set([...p, ...sorted.map(keyOf)]))}>Chọn cả {sorted.length} dòng</button>}
                {edit && <button onClick={() => editProfitPct(chosen)}>Sửa % lợi nhuận</button>}
                {edit && <button onClick={() => editSpend(chosen)}>Sửa % chi tiêu</button>}
                {edit && <button onClick={() => editBreakeven(chosen.map((r) => r.product))}>Sửa hòa vốn</button>}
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
                <b>{left > 0 ? `Số mới sau ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` : 'Đang chờ số mới…'}</b>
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
