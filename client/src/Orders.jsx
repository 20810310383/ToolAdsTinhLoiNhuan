import { useEffect, useRef, useState } from 'react';
import { ArrowRightOutlined, CheckCircleOutlined, CheckOutlined, DeleteOutlined, DownOutlined, StopOutlined, UpOutlined, WarningOutlined } from '@ant-design/icons';
import { Drawer, Empty, Modal, Tag } from 'antd';
import { api, day, monthPresets } from './api.js';
import ViewOnly from './ViewOnly.jsx';
import Pick from './Pick.jsx';
import SpamDrawer, { BlockModal, isExcluded, markSpam, SPAM_REASONS, SpamRules } from './SpamDrawer.jsx';

const vnd = (n) => `${Number(n || 0).toLocaleString('vi-VN')} ₫`;
const pad = (n) => String(n).padStart(2, '0');
function fmtTime(t) {
  const d = new Date(t);
  if (isNaN(d)) return '';
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())} ${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
}

const NUM = new Set(['Số lượng', 'Đơn giá', 'Tạm tính', 'Phí ship', 'Tiền mua kèm', 'TỔNG THU (COD)']);
const CUT = new Set(['Địa chỉ', 'Ghi chú của khách', 'Sản phẩm', 'Mua kèm', 'Tên chiến dịch', 'Link khách vào']);
const GROUPS = [
  ['ĐƠN HÀNG', [['Thời gian', (o) => fmtTime(o.time)]]],
  ['KHÁCH HÀNG', [['Họ tên', (o) => o.name], ['Số điện thoại', (o) => o.phone], ['Địa chỉ', (o) => o.address], ['Ghi chú của khách', (o) => o.note]]],
  ['SẢN PHẨM ĐẶT', [['Sản phẩm', (o) => o.product], ['Mã SKU', (o) => o.sku], ['Màu', (o) => o.color], ['Size', (o) => o.size], ['Số lượng', (o) => o.qty], ['Đơn giá', (o) => vnd(o.unitPrice)], ['Mua kèm', (o) => o.bundle]]],
  ['THANH TOÁN', [['Tạm tính', (o) => vnd(o.subtotal)], ['Phí ship', (o) => vnd(o.ship)], ['Tiền mua kèm', (o) => vnd(o.bundleAmount)], ['TỔNG THU (COD)', (o) => vnd(o.total)]]],
  ['QUẢNG CÁO', [['ID chiến dịch', (o) => o.campaignId], ['Tên chiến dịch', (o) => o.campaignName], ['ID nhóm quảng cáo', (o) => o.adsetId], ['Tên nhóm quảng cáo', (o) => o.adsetName], ['ID quảng cáo', (o) => o.adId], ['Nguồn', (o) => o.source], ['Loại', (o) => o.type], ['Link khách vào', (o) => o.landingUrl]]],
  ['KHÁC', [['IP', (o) => o.ip]]],
];

const FIELDS = [
  ['name', 'Họ tên'], ['phone', 'Số điện thoại'], ['address', 'Địa chỉ'], ['state|district|ward', 'Tỉnh|Quận|Phường (ghép vào địa chỉ)'], ['message', 'Ghi chú của khách (dạng "SP: sản phẩm khác | ghi chú" thì tách cả sản phẩm)'],
  ['product', 'Sản phẩm'], ['sku', 'Mã SKU'], ['color', 'Màu (hoặc form_item573)'], ['size', 'Size (hoặc form_item574)'], ['qty', 'Số lượng (hoặc form_item555 – gói "✔ 2 ĐÔI : 318K + FREE SHIP", tự tách số lượng/tạm tính/ship)'], ['unitPrice', 'Đơn giá'],
  ['bundle', 'Mua kèm (hoặc form_item100)'], ['subtotal', 'Tạm tính'], ['ship', 'Phí ship (hoặc shipping)'], ['bundleAmount', 'Tiền mua kèm (hoặc addonTotal)'], ['total', 'Tổng thu'],
  ['orderCode', 'Mã đơn (chống trùng)'], ['systemId', 'ID hệ thống'], ['time', 'Thời gian đặt'], ['landingUrl', 'Link khách vào'],
];

function ago(a, b) { // số ngày giữa hai ngày YYYY-MM-DD
  return Math.round((Date.UTC(+b.slice(0, 4), +b.slice(5, 7) - 1, +b.slice(8, 10)) - Date.UTC(+a.slice(0, 4), +a.slice(5, 7) - 1, +a.slice(8, 10))) / 86400000);
}

function DupOrder({ o, kept, base }) {
  const gap = kept ? 0 : ago(base.date, o.date);
  return (
    <div className={'dup-row ' + (kept ? 'keep' : 'drop')}>
      <Tag color={kept ? 'green' : 'red'}>{kept ? 'Giữ lại' : 'Bị loại'}</Tag>
      <span className="dup-time">{fmtTime(o.time)}</span>
      <span className="dup-gap">{kept ? 'đơn đầu tiên' : gap === 0 ? 'cùng ngày' : `sau ${gap} ngày`}</span>
      <div className="dup-sub">{o.name || '—'} · {o.product || o.sku} {o.color ? '· ' + o.color : ''} {o.size ? '· ' + o.size : ''} · SL {o.qty || 1} · {vnd(o.total)}{o.orderCode ? ' · #' + o.orderCode : ''}</div>
    </div>
  );
}

function DupList({ dups, from, to }) {
  if (!dups) return <p className="hint">Đang tải…</p>;
  return (
    <div className="dup-wrap">
      <div className="dup-calc">
        <div><b>{dups.total}</b><span>Tổng đơn / lead</span></div>
        <i>−</i>
        <div className="minus"><b>{dups.dupCount}</b><span>Trùng</span></div>
        <i>=</i>
        <div className="plus"><b>{dups.unique}</b><span>Không trùng</span></div>
        <i><ArrowRightOutlined /></i>
        <div className="now"><b>{dups.enabled ? dups.unique : dups.total}</b><span>Lead hiện tại {dups.enabled ? '(đã lọc)' : '(chưa lọc)'}</span></div>
      </div>
      <div className="dup-sum">
        <div><b>{dups.dupCount}</b><span>đơn trùng</span></div>
        <div><b>{dups.groups.length}</b><span>khách / SKU</span></div>
        <div><b className={dups.enabled ? 'on' : 'off'}>{dups.enabled ? 'BẬT' : 'TẮT'}</b><span>lọc trùng</span></div>
      </div>
      <p className="hint">Khoảng {from} → {to}. Cùng SĐT + cùng SKU trong {dups.days} ngày. {dups.enabled ? 'Đơn "Bị loại" không được tính lead.' : 'Lọc trùng đang tắt nên các đơn này vẫn được tính lead.'}</p>
      {!dups.groups.length && <Empty description="Không có đơn trùng" />}
      {dups.groups.map((g) => (
        <div className="dup-card" key={g.kept._id}>
          <div className="dup-head"><b>{g.phone}</b><Tag>{g.sku}</Tag><span>{g.dups.length + 1} đơn</span></div>
          <DupOrder o={g.kept} kept />
          {g.dups.map((o) => <DupOrder key={o._id} o={o} base={g.kept} />)}
        </div>
      ))}
    </div>
  );
}

// [nhãn, lùi bao nhiêu ngày cho "từ ngày", cho "đến ngày"]
const QUICK = [['Hôm nay', 0, 0], ['Hôm qua', -1, -1], ...[3, 7, 14, 30, 60].map((n) => [`${n} ngày`, 1 - n, 0])];

export default function Orders({ me, can }) {
  const setup = !me.readOnly; // mỗi người tự quản lý API nhận đơn; leader xem nhân viên thì chỉ xem
  const del = can('orders.delete');
  const [q, setQ] = useState({ from: day(), to: day(), adsetId: '', sku: '', source: '', noid: '', search: '' });
  const [page, setPage] = useState(1);
  const [data, setData] = useState({ items: [], total: 0, size: 50, cod: 0, qty: 0, skus: [] });
  const [info, setInfo] = useState(null);
  const [msg, setMsg] = useState('');
  const [bad, setBad] = useState(false);
  const [dupOpen, setDupOpen] = useState(false);
  const [apiOpen, setApiOpen] = useState(() => localStorage.getItem('ordersApiOpen') !== '0');
  const toggleApi = () => setApiOpen((v) => { localStorage.setItem('ordersApiOpen', v ? '0' : '1'); return !v; });
  const [pwOpen, setPwOpen] = useState(false);
  const [pwBusy, setPwBusy] = useState(false);
  const [pwErr, setPwErr] = useState('');
  const [dups, setDups] = useState(null);
  const [spamOpen, setSpamOpen] = useState(false);
  const [block, setBlock] = useState(null);
  const [marked, setMarked] = useState(0); // tăng sau mỗi lần chặn / khôi phục để ngăn kéo tải lại

  const last = useRef(''); // truy vấn gần nhất đã bấm Tìm, để tự làm mới đúng bộ lọc đó
  function loadList(p = page, silent = false, query = q) {
    let qs = last.current;
    if (!silent) {
      const u = new URLSearchParams({ page: p, size: 50 });
      Object.entries(query).forEach(([k, v]) => { if (v) u.set(k, v.trim()); });
      qs = last.current = u.toString();
    }
    api(`/orders?${qs}`).then((d) => { if (qs === last.current) setData(d); }).catch((e) => { if (!silent) { setBad(true); setMsg(e.message); } });
  }
  const loadInfo = () => api('/me/orders-api').then(setInfo).catch((e) => { setBad(true); setMsg(e.message); });
  useEffect(() => { loadInfo(); }, []);
  useEffect(() => { loadList(page); }, [page]);
  useEffect(() => { // realtime: 5 giây tự tải lại danh sách đang xem
    const t = setInterval(() => { if (!document.hidden) loadList(page, true); }, 5000);
    return () => clearInterval(t);
  }, [page]);

  const timer = useRef(0);
  useEffect(() => () => clearTimeout(timer.current), []);
  function apply(next) { // lọc ngay theo bộ lọc mới, về trang 1
    clearTimeout(timer.current);
    setQ(next);
    if (page === 1) loadList(1, false, next); else setPage(1);
  }
  function type(k) { // ô gõ chữ / ngày: chờ ngừng gõ rồi mới lọc
    return (e) => {
      const next = { ...q, [k]: e.target.value };
      clearTimeout(timer.current);
      setQ(next);
      timer.current = setTimeout(() => apply(next), 400);
    };
  }
  function pick(e) { // chọn trong ô là lọc ngay (name của ô = khóa lọc)
    apply({ ...q, [e.target.name]: e.target.value });
  }
  function quick(from, to) { // bấm nút là lọc ngay, về trang 1
    apply({ ...q, from, to });
  }
  const skus = data.skus || [];
  const skuOpts = q.sku && !skus.some((s) => s.sku === q.sku) ? [{ sku: q.sku, count: 0 }, ...skus] : skus; // giữ SKU đang chọn dù kỳ này không có đơn
  const say = (m, b = false) => { setMsg(m); setBad(b); };

  async function copy() {
    try { await navigator.clipboard.writeText(info.url); say('Đã copy URL.'); } catch { say('Không copy được, hãy bôi đen và copy thủ công.', true); }
  }
  function regenerate() { setPwErr(''); setPwOpen(true); }
  async function confirmRegenerate() {
    setPwBusy(true); setPwErr('');
    try { await api('/me/orders-api/regenerate', { method: 'POST' }); setPwOpen(false); await loadInfo(); say('Đã tạo URL mới.'); }
    catch (e) { setPwErr(e.message); }
    setPwBusy(false);
  }
  async function setDedupe(on) {
    try {
      await api('/me/order-dedupe', { method: 'PUT', body: { on } });
      await loadInfo();
      if (dupOpen) loadDups();
      say(on ? 'Đã bật lọc trùng: số lead trên toàn bộ web đã loại đơn trùng.' : 'Đã tắt lọc trùng: lead tính như ban đầu.');
    } catch (e) { say(e.message, true); }
  }
  function loadDups() {
    setDups(null);
    const p = new URLSearchParams({ from: q.from || day(), to: q.to || q.from || day() });
    api('/orders/duplicates?' + p).then(setDups).catch((e) => say(e.message, true));
  }
  function openDups() { setDupOpen(true); loadDups(); }
  const afterMark = () => { loadList(page, true); setMarked((n) => n + 1); };
  async function allow(o) {
    try { await markSpam('phone', o.phone, 'allow'); afterMark(); say(`Đã đánh dấu ${o.phone} không phải spam: đơn của số này được tính lead.`); } catch (e) { say(e.message, true); }
  }
  async function remove(o) {
    if (!confirm(`Xóa đơn của ${o.name || o.phone}?`)) return;
    try { await api(`/orders/${o._id}`, { method: 'DELETE' }); loadList(); } catch (e) { say(e.message, true); }
  }

  const pages = Math.max(1, Math.ceil(data.total / data.size));
  const sample = info ? `curl -X POST "${info.url}" -H "Content-Type: application/json" -d '{"name":"Nguyễn Văn A","phone":"0900000000","address":"...","product":"Dép K255","sku":"K255","qty":1,"unitPrice":159000,"ship":0,"campaign_id":"<ID chiến dịch>","campaignName":"<tên chiến dịch>","adset_id":"<ID nhóm quảng cáo>","adsetName":"<tên nhóm quảng cáo>","ad_id":"<ID quảng cáo>"}'` : '';

  return (
    <>
      <section className="card">
        <h3 className="card-title" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', cursor: 'pointer' }} onClick={toggleApi}>
          <span>{setup ? 'API nhận đơn hàng' : 'Nguồn đơn hàng'}</span>
          <button type="button" aria-expanded={apiOpen} onClick={(e) => { e.stopPropagation(); toggleApi(); }}>{apiOpen ? <>Thu gọn <UpOutlined /></> : <>Mở rộng <DownOutlined /></>}</button>
        </h3>
        {apiOpen && !setup && <ViewOnly>Địa chỉ API và lọc đơn trùng do chính nhân viên này quản lý.</ViewOnly>}
        {apiOpen && setup && <p className="hint">Dán URL này vào web bán hàng của khách (gửi POST JSON mỗi khi đặt đơn thành công). Đơn đổ về đây và có thể dùng để tính lead theo ngày và ID nhóm quảng cáo.</p>}
        {apiOpen && info && (
          <>
            {setup && <div className="tg-actions">
              <input className="ord-url" readOnly value={info.url} onFocus={(e) => e.target.select()} />
              <button type="button" onClick={copy}>Copy URL</button>
              <button type="button" onClick={regenerate}>Tạo URL mới</button>
            </div>}
            <p className="hint"><b>Lead trang tính:</b> lead là số đơn thật đổ về qua URL API ở trên, đếm theo ngày, số điện thoại và ID nhóm quảng cáo (cùng SĐT trong cùng ngày + nhóm chỉ tính 1 lead). Web bán hàng cần gửi đơn về đây thì báo cáo mới có lead.</p>
          </>
        )}
        {msg && <p className={bad ? 'error' : 'hint'}>{msg}</p>}
        <Modal title="Tạo URL mới" open={pwOpen} onCancel={() => setPwOpen(false)} onOk={confirmRegenerate} okText="Tạo URL mới" cancelText="Hủy" confirmLoading={pwBusy} okButtonProps={{ danger: true }} destroyOnHidden>
          <p>URL cũ sẽ ngừng nhận đơn, các web đang dùng phải đổi sang URL mới. Bạn chắc chắn muốn tạo URL mới?</p>
          {pwErr && <p style={{ color: '#dc2626', margin: '8px 0 0' }}>{pwErr}</p>}
        </Modal>
        <Drawer title="Đơn trùng" open={dupOpen} onClose={() => setDupOpen(false)} width={520}>
          <DupList dups={dups} from={q.from} to={q.to} />
        </Drawer>
        {setup && <details className="ord-doc">
          <summary>Các trường dữ liệu gửi lên</summary>
          <p className="hint">Bắt buộc có tên hoặc số điện thoại. Mọi trường khác tùy chọn; tracking có thể gửi phẳng hoặc trong object <code>tracking</code>.</p>
          <p>{FIELDS.map(([k, l]) => <code key={k} title={l}>{k}</code>)}</p>
          <p className="hint">Tracking quảng cáo: <code>campaign_id</code> / <code>utm_id</code> → ID chiến dịch · <code>utm_campaign</code> → tên chiến dịch · <code>adset_id</code> / <code>utm_term</code> → ID nhóm quảng cáo · <code>adsetName</code> / <code>adset_name</code> → tên nhóm quảng cáo · <code>ad_id</code> / <code>utm_content</code> → ID quảng cáo · <code>utm_source</code> → Nguồn · <code>utm_medium</code> → Loại. Thiếu trường nào thì đọc từ <code>landingUrl</code>; link có <code>gclid</code> / <code>gad_campaignid</code> (Google Ads tự gắn) được tính là Nguồn <code>google</code>, Loại <code>cpc</code>. Tên chiến dịch, tên nhóm còn thiếu được điền theo ID từ dữ liệu đã đồng bộ.</p>
          <pre className="ord-code">{sample}</pre>
        </details>}
      </section>

      <section className="card">
        <form className="ord-filter" onSubmit={(e) => e.preventDefault()}>
          <div className="chips ord-quick">
            {[...QUICK.map(([label, a, b]) => [label, day(a), day(b)]), ...monthPresets()].map(([label, from, to]) => (
              <button type="button" key={label} className={q.from === from && q.to === to ? 'active' : ''} onClick={() => quick(from, to)}>{label}</button>
            ))}
          </div>
          <label>Từ ngày<input type="date" value={q.from} onChange={type('from')} /></label>
          <label>Đến ngày<input type="date" value={q.to} onChange={type('to')} /></label>
          <label>ID nhóm quảng cáo<input value={q.adsetId} onChange={type('adsetId')} /></label>
          <label>Nguồn
            <Pick name="source" value={q.source} onChange={pick}>
              <option value="">Tất cả nguồn</option>
              <option value="google">Google</option>
              <option value="facebook">Facebook</option>
            </Pick>
          </label>
          <label title="Đơn không có cả ID nhóm quảng cáo lẫn ID chiến dịch">Nhóm / chiến dịch
            <Pick name="noid" value={q.noid} onChange={pick}>
              <option value="">Tất cả</option>
              <option value="1">Không có ID nào</option>
            </Pick>
          </label>
          <label title="Đơn không có SKU thì lấy SKU theo link khách bấm vào">SKU
            <Pick name="sku" value={q.sku} onChange={pick}>
              <option value="">Tất cả SKU</option>
              {skuOpts.map((s) => <option key={s.sku} value={s.sku}>{s.sku === '-' ? 'Không xác định' : s.sku.toUpperCase()} ({s.count})</option>)}
            </Pick>
          </label>
          <label className="ord-filter-wide">Tìm kiếm<input type="search" placeholder="Tên, SĐT, SKU, mã đơn…" value={q.search} onChange={type('search')} /></label>
        </form>
        {info && (
          <div className="ord-dedupe">
            <span className="ord-dedupe-label">Lọc đơn trùng</span>
            <button type="button" disabled={!setup} title={setup ? undefined : 'Chỉ xem'} className={info.dedupeOrders ? 'primary' : ''} onClick={() => setDedupe(!info.dedupeOrders)}>{info.dedupeOrders ? <><CheckOutlined /> Đang bật</> : 'Bật lọc trùng'}</button>
            <button type="button" onClick={openDups}>Xem đơn trùng</button>
            <span className="hint">Cùng SĐT + cùng SKU đặt lại trong {info.dedupeDays || 2} ngày chỉ tính đơn sớm nhất; đơn không bị xóa, chỉ không được đếm lead.</span>
          </div>
        )}
        <p className="hint"><b>{data.total}</b> đơn · <b>{data.qty}</b> sản phẩm · Tổng thu <b>{vnd(data.cod)}</b></p>
        <div className="ord-dedupe">
          <span className="ord-dedupe-label">Lọc đơn spam</span>
          <span className={'spam-count' + (data.excludedCount ? ' on' : '')}><StopOutlined /> Đã loại <b>{data.excludedCount || 0}</b> đơn</span>
          <span className={'spam-count' + (data.suspectCount ? ' sus' : '')}><WarningOutlined /> Nghi spam <b>{data.suspectCount || 0}</b> đơn</span>
          <button type="button" onClick={() => setSpamOpen(true)}>Xem đơn spam</button>
          <SpamRules />
          <span className="hint">Chỉ SĐT / IP trong danh sách đen bị loại khỏi lead. Đơn "Nghi spam" vẫn được tính.</span>
        </div>
        <SpamDrawer open={spamOpen} from={q.from || day()} to={q.to || q.from || day()} readOnly={!setup} version={marked} onClose={() => setSpamOpen(false)} onChanged={() => loadList(page, true)} />
        <BlockModal target={block} canTeam={me.role === 'admin'} onClose={() => setBlock(null)} onDone={afterMark} />
      </section>

      <section className="card ord-sheet">
        <table className="ord-table">
          <thead>
            <tr>
              {GROUPS.map(([g, cols], i) => <th key={g} colSpan={cols.length + (i ? 0 : 1)} className="ord-group">{g}</th>)}
              {del && <th rowSpan={2} className="ord-act" />}
            </tr>
            <tr><th className="ord-stt">STT</th>{GROUPS.flatMap(([, cols]) => cols.map(([n]) => <th key={n} className={NUM.has(n) ? 'ord-num' : ''}>{n}</th>))}</tr>
          </thead>
          <tbody>
            {data.items.map((o, i) => (
              <tr key={o._id} className={o.spam ? (isExcluded(o.spam) ? 'ord-spam' : 'ord-sus') : o.dup ? 'ord-dup' : ''}>
                <td className="ord-stt">{(page - 1) * data.size + i + 1}</td>
                {GROUPS.flatMap(([, cols]) => cols.map(([n, f]) => {
                  const v = f(o);
                  const s = v === undefined || v === null || v === '' || v === 0 || v === '0 ₫' ? '' : String(v);
                  const cls = (NUM.has(n) ? 'ord-num ' : '') + (CUT.has(n) ? 'ord-cut ' : '') + (n === 'TỔNG THU (COD)' ? 'ord-total' : '') + (n === 'Họ tên' ? ' ord-strong' : '');
                  return <td key={n} className={cls.trim()} title={CUT.has(n) ? s : undefined}>{n === 'Thời gian' && o.spam && <span className={'ord-dup-tag ' + (isExcluded(o.spam) ? 'ord-spam-tag' : 'ord-sus-tag')} title={`${SPAM_REASONS[o.spam].label}: ${SPAM_REASONS[o.spam].note} ${isExcluded(o.spam) ? 'Không tính lead.' : 'Vẫn tính lead.'}`}>{isExcluded(o.spam) ? 'Đơn phá' : 'Nghi spam'}</span>}{n === 'Thời gian' && !o.spam && o.ipWarn && <WarningOutlined className="spam-warn-icon ord-ipwarn" title={`Cùng IP với số bị chặn ${o.ipWarn} – vẫn tính lead, nên xem lại`} />}{n === 'Thời gian' && o.dup && <span className="ord-dup-tag" title={`Trùng với đơn lúc ${fmtTime(o.dupOf)}${info?.dedupeOrders ? ' – không tính lead' : ' – lọc trùng đang tắt nên vẫn tính lead'}`}>Trùng</span>}{s || <i className="ord-empty">–</i>}{n === 'Số điện thoại' && (s || o.ip) && setup && (isExcluded(o.spam)
                    ? <button type="button" className="ord-mark ok" title="Không phải spam (tính lead lại)" onClick={() => allow(o)}><CheckCircleOutlined /></button>
                    : <button type="button" className="ord-mark" title="Đơn phá – đưa SĐT / IP vào danh sách đen" onClick={() => setBlock({ phone: o.phone, ip: o.ip })}><StopOutlined /></button>)}</td>;
                }))}
                {del && <td><button type="button" className="ord-del" onClick={() => remove(o)} title="Xóa đơn"><DeleteOutlined /></button></td>}
              </tr>
            ))}
            {!data.items.length && <tr><td colSpan={30} className="hint">Chưa có đơn nào.</td></tr>}
          </tbody>
        </table>
      </section>

      <div className="pager">
        <span>Trang <b>{page}</b>/{pages}</span>
        <button disabled={page <= 1} onClick={() => setPage(page - 1)}>‹ Trước</button>
        <button disabled={page >= pages} onClick={() => setPage(page + 1)}>Sau ›</button>
      </div>
    </>
  );
}
