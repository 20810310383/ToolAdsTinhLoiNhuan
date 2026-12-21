import { useEffect, useRef, useState } from 'react';
import { api, day } from './api.js';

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
  ['QUẢNG CÁO', [['ID chiến dịch', (o) => o.campaignId], ['Tên chiến dịch', (o) => o.campaignName], ['ID nhóm quảng cáo', (o) => o.adsetId], ['ID quảng cáo', (o) => o.adId], ['Nguồn', (o) => o.source], ['Loại', (o) => o.type], ['Link khách vào', (o) => o.landingUrl]]],
  ['KHÁC', [['IP', (o) => o.ip], ['ID hệ thống', (o) => o.systemId], ['Mã đơn', (o) => o.orderCode]]],
];

const FIELDS = [
  ['name', 'Họ tên'], ['phone', 'Số điện thoại'], ['address', 'Địa chỉ'], ['state|district|ward', 'Tỉnh|Quận|Phường (ghép vào địa chỉ)'], ['message', 'Ghi chú của khách (dạng "SP: sản phẩm khác | ghi chú" thì tách cả sản phẩm)'],
  ['product', 'Sản phẩm'], ['sku', 'Mã SKU'], ['color', 'Màu (hoặc form_item573)'], ['size', 'Size (hoặc form_item574)'], ['qty', 'Số lượng (hoặc form_item555 – gói "✔ 2 ĐÔI : 318K + FREE SHIP", tự tách số lượng/tạm tính/ship)'], ['unitPrice', 'Đơn giá'],
  ['bundle', 'Mua kèm (hoặc form_item100)'], ['subtotal', 'Tạm tính'], ['ship', 'Phí ship (hoặc shipping)'], ['bundleAmount', 'Tiền mua kèm (hoặc addonTotal)'], ['total', 'Tổng thu'],
  ['orderCode', 'Mã đơn (chống trùng)'], ['systemId', 'ID hệ thống'], ['time', 'Thời gian đặt'], ['landingUrl', 'Link khách vào'],
];

export default function Orders() {
  const [q, setQ] = useState({ from: day(), to: day(), adsetId: '', search: '' });
  const [page, setPage] = useState(1);
  const [data, setData] = useState({ items: [], total: 0, size: 50, cod: 0, qty: 0 });
  const [info, setInfo] = useState(null);
  const [msg, setMsg] = useState('');
  const [bad, setBad] = useState(false);

  const last = useRef(''); // truy vấn gần nhất đã bấm Tìm, để tự làm mới đúng bộ lọc đó
  function loadList(p = page, silent = false) {
    let qs = last.current;
    if (!silent) {
      const u = new URLSearchParams({ page: p, size: 50 });
      Object.entries(q).forEach(([k, v]) => { if (v) u.set(k, v.trim()); });
      qs = last.current = u.toString();
    }
    api(`/orders?${qs}`).then(setData).catch((e) => { if (!silent) { setBad(true); setMsg(e.message); } });
  }
  const loadInfo = () => api('/me/orders-api').then(setInfo).catch((e) => { setBad(true); setMsg(e.message); });
  useEffect(() => { loadInfo(); }, []);
  useEffect(() => { loadList(page); }, [page]);
  useEffect(() => { // realtime: 5 giây tự tải lại danh sách đang xem
    const t = setInterval(() => { if (!document.hidden) loadList(page, true); }, 5000);
    return () => clearInterval(t);
  }, [page]);

  const set = (k) => (e) => setQ((s) => ({ ...s, [k]: e.target.value }));
  const search = (e) => { e.preventDefault(); if (page === 1) loadList(1); else setPage(1); };
  const say = (m, b = false) => { setMsg(m); setBad(b); };

  async function copy() {
    try { await navigator.clipboard.writeText(info.url); say('Đã copy URL.'); } catch { say('Không copy được, hãy bôi đen và copy thủ công.', true); }
  }
  async function regenerate() {
    if (!confirm('Tạo URL mới? URL cũ sẽ ngừng nhận đơn, các web đang dùng phải đổi sang URL mới.')) return;
    try { await api('/me/orders-api/regenerate', { method: 'POST' }); await loadInfo(); say('Đã tạo URL mới.'); } catch (e) { say(e.message, true); }
  }
  async function setSource(leadSource) {
    try { await api('/me/lead-source', { method: 'PUT', body: { leadSource } }); await loadInfo(); say(leadSource === 'orders' ? 'Đã chuyển: lead tính theo đơn hàng.' : 'Đã chuyển: lead lấy từ Meta.'); } catch (e) { say(e.message, true); }
  }
  async function remove(o) {
    if (!confirm(`Xóa đơn của ${o.name || o.phone}?`)) return;
    try { await api(`/orders/${o._id}`, { method: 'DELETE' }); loadList(); } catch (e) { say(e.message, true); }
  }

  const pages = Math.max(1, Math.ceil(data.total / data.size));
  const sample = info ? `curl -X POST "${info.url}" -H "Content-Type: application/json" -d '{"name":"Nguyễn Văn A","phone":"0900000000","address":"...","product":"Dép K255","sku":"K255","qty":1,"unitPrice":159000,"ship":0,"utm_id":"<ID chiến dịch>","utm_term":"<ID nhóm quảng cáo>"}'` : '';

  return (
    <>
      <section className="card">
        <h3 className="card-title">API nhận đơn hàng</h3>
        <p className="hint">Dán URL này vào web bán hàng của khách (gửi POST JSON mỗi khi đặt đơn thành công). Đơn đổ về đây và có thể dùng để tính lead theo ngày và ID nhóm quảng cáo.</p>
        {info && (
          <>
            <div className="tg-actions">
              <input className="ord-url" readOnly value={info.url} onFocus={(e) => e.target.select()} />
              <button type="button" onClick={copy}>Copy URL</button>
              <button type="button" onClick={regenerate}>Tạo URL mới</button>
            </div>
            <div className="tg-actions">
              <span>Nguồn lead cho báo cáo:</span>
              <button type="button" className={info.leadSource === 'orders' ? 'primary' : ''} onClick={() => setSource('orders')}>Đơn hàng (API này) – khuyến nghị</button>
              <button type="button" className={info.leadSource === 'meta' ? 'primary' : ''} onClick={() => setSource('meta')}>Meta – không khuyến khích</button>
            </div>
            <p className="hint"><b>Đơn hàng (khuyến nghị):</b> lead là số đơn thật đổ về qua URL API ở trên, đếm theo ngày, số điện thoại và ID nhóm quảng cáo (cùng SĐT trong cùng ngày + nhóm chỉ tính 1 lead). Sát thực tế hơn, nhưng chỉ đúng khi web bán hàng đã gửi đơn về đây.<br /><b>Meta (không khuyến khích):</b> lead đếm theo số Meta trả về, có thể lệch so với đơn thật.</p>
          </>
        )}
        {msg && <p className={bad ? 'error' : 'hint'}>{msg}</p>}
        <details className="ord-doc">
          <summary>Các trường dữ liệu gửi lên</summary>
          <p className="hint">Bắt buộc có tên hoặc số điện thoại. Mọi trường khác tùy chọn; tracking có thể gửi phẳng hoặc trong object <code>tracking</code>.</p>
          <p>{FIELDS.map(([k, l]) => <code key={k} title={l}>{k}</code>)}</p>
          <p className="hint">Tracking quảng cáo: <code>campaign_id</code> / <code>utm_id</code> → ID chiến dịch · <code>utm_campaign</code> → tên chiến dịch · <code>adset_id</code> / <code>utm_term</code> → ID nhóm quảng cáo · <code>ad_id</code> / <code>utm_content</code> → ID quảng cáo · <code>utm_source</code> → Nguồn · <code>utm_medium</code> → Loại.</p>
          <pre className="ord-code">{sample}</pre>
        </details>
      </section>

      <section className="card">
        <form className="tg-actions" onSubmit={search}>
          <label>Từ ngày<input type="date" value={q.from} onChange={set('from')} /></label>
          <label>Đến ngày<input type="date" value={q.to} onChange={set('to')} /></label>
          <label>ID nhóm quảng cáo<input value={q.adsetId} onChange={set('adsetId')} /></label>
          <label>Tìm kiếm<input placeholder="Tên, SĐT, SKU, mã đơn…" value={q.search} onChange={set('search')} /></label>
          <button className="primary">Lọc</button>
        </form>
        <p className="hint"><b>{data.total}</b> đơn · <b>{data.qty}</b> sản phẩm · Tổng thu <b>{vnd(data.cod)}</b></p>
      </section>

      <section className="card ord-sheet">
        <table className="ord-table">
          <thead>
            <tr>
              {GROUPS.map(([g, cols]) => <th key={g} colSpan={cols.length} className="ord-group">{g}</th>)}
              <th rowSpan={2} className="ord-act" />
            </tr>
            <tr>{GROUPS.flatMap(([, cols]) => cols.map(([n]) => <th key={n} className={NUM.has(n) ? 'ord-num' : ''}>{n}</th>))}</tr>
          </thead>
          <tbody>
            {data.items.map((o) => (
              <tr key={o._id}>
                {GROUPS.flatMap(([, cols]) => cols.map(([n, f]) => {
                  const v = f(o);
                  const s = v === undefined || v === null || v === '' || v === 0 || v === '0 ₫' ? '' : String(v);
                  const cls = (NUM.has(n) ? 'ord-num ' : '') + (CUT.has(n) ? 'ord-cut ' : '') + (n === 'TỔNG THU (COD)' ? 'ord-total' : '') + (n === 'Họ tên' ? ' ord-strong' : '');
                  return <td key={n} className={cls.trim()} title={CUT.has(n) ? s : undefined}>{s || <i className="ord-empty">–</i>}</td>;
                }))}
                <td><button type="button" className="ord-del" onClick={() => remove(o)} title="Xóa đơn">✕</button></td>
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
