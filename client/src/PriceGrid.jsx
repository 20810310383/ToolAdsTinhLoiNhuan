import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { EnterOutlined, FacebookFilled, GoogleOutlined } from '@ant-design/icons';
import { InputNumber, Switch } from 'antd';
import { api, copyText, day, money } from './api.js';

const PLATFORMS = [['facebook', 'Facebook Ads', <FacebookFilled />], ['google', 'Google Ads', <GoogleOutlined />]];
const HOURS = Array.from({ length: 24 }, (_, i) => i);
const hh = (h) => `${String(h).padStart(2, '0')}h`;
const viDate = (d) => d.split('-').reverse().join('/');
const nowHour = () => Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', hour12: false }).format(new Date())) % 24;

// Màu ô theo giá số so với hòa vốn: xanh (đạt) → vàng (vượt ≤15%) → đỏ (vượt hơn).
function tone(price, breakeven) {
  if (price === null) return 'none';
  if (breakeven == null) return 'neutral';
  if (price <= breakeven) return 'ok';
  return price <= breakeven * 1.15 ? 'warn' : 'over';
}
const rowKey = (r) => `${r.date}|${r.accountId}|${r.productCode}`;
const short = (n) => (n >= 1000 ? `${(n / 1000).toFixed(n >= 100000 ? 0 : 1).replace('.', ',')}k` : String(Math.round(n)));


// Nhân mọi giá số với (1 + %) rồi xét lại đạt/vượt hòa vốn; hòa vốn giữ nguyên.
function markup(row, factor) {
  const up = (p) => (p === null ? null : p * factor);
  const apply = (r) => {
    const latest = up(r.stats.latest);
    const status = latest === null || row.breakeven == null ? r.stats.status : latest <= row.breakeven ? 'ok' : 'over';
    return { ...r, prices: r.prices.map(up), stats: { ...r.stats, latest, status } };
  };
  return { ...apply(row), adsets: row.adsets.map(apply) };
}

// % cộng thêm: lưu theo từng tài khoản đăng nhập, mở máy nào cũng còn.
function usePct(onError) {
  const [value, setValue] = useState({ on: false, pct: 0 });
  const timer = useRef(null);
  const touched = useRef(false);
  useEffect(() => { api('/grid-pct').then((v) => { if (!touched.current) setValue(v); }).catch(() => {}); }, []);
  const save = (patch) => {
    touched.current = true;
    const next = { ...value, ...patch };
    setValue(next);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => api('/grid-pct', { method: 'PUT', body: next }).catch((e) => onError(`Chưa lưu được % cộng thêm: ${e.message}`)), 500);
  };
  return [value, save];
}

// Chỉ admin gọi được /users: lỗi quyền => không hiện ô chọn người dùng.
function useUsers() {
  const [users, setUsers] = useState(null);
  useEffect(() => { api('/users').then(setUsers).catch(() => setUsers(null)); }, []);
  return users;
}

function UserSelect({ users, value, onChange }) {
  if (!users) return null;
  return (
    <label>Người dùng
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">Của tôi</option>
        <option value="all">Tất cả người dùng</option>
        {users.map((u) => <option key={u.id} value={u.id}>{u.name || u.username}</option>)}
      </select>
    </label>
  );
}

const PHONE = '(max-width: 760px)';

// Điện thoại dựng bảng khác: chỉ một cột ghim bên trái, còn lại dành hết cho 24 giờ.
function useMobile() {
  const [mobile, setMobile] = useState(() => window.matchMedia(PHONE).matches);
  useEffect(() => {
    const query = window.matchMedia(PHONE);
    const change = () => setMobile(query.matches);
    query.addEventListener('change', change);
    return () => query.removeEventListener('change', change);
  }, []);
  return mobile;
}

export default function PriceGrid({ goTo, can }) {
  const users = useUsers();
  const [filter, setFilter] = useState({ from: day(), to: day(), productCode: '', accountId: '', userId: '', leadSource: '', platform: 'facebook' });
  const [status, setStatus] = useState('');
  const [compact, setCompact] = useState(true);
  const [page, setPage] = useState(1);
    const [data, setData] = useState(null);
  const [message, setMessage] = useState('');
  const [size, setSize] = useState(30);
  const [open, setOpen] = useState(null);
  // Mặc định hiện giá số theo giờ của từng nhóm; adsetOpen chứa các dòng bị đảo ngược so với mặc định.
  const [allAdsets, setAllAdsets] = useState(true);
  const [adsetOpen, setAdsetOpen] = useState(() => new Set());
  const toggleAdsets = (k) => setAdsetOpen((s) => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n; });
  const set = (patch) => { setFilter((f) => ({ ...f, ...patch })); setPage(1); };
  const [extra, setExtra] = usePct(setMessage);
  const factor = extra.on && extra.pct > 0 ? 1 + extra.pct / 100 : 1;
  const pctText = String(extra.pct).replace('.', ',');

  // Đổi tab/bộ lọc nhanh: câu trả lời của lần hỏi cũ về muộn thì bỏ, không đè lên số mới.
  const asked = useRef(0);
  const load = useCallback(async () => {
    const seq = ++asked.current;
    try {
      const result = await api(`/trend-grid?${new URLSearchParams(filter)}`);
      if (seq !== asked.current) return;
      setData(result);
      setMessage('');
    } catch (err) {
      if (seq !== asked.current) return;
      setData(null);
      setMessage(err.message);
    }
  }, [filter]);

  useEffect(() => {
    load();
    const timer = setInterval(load, 60000);
    return () => clearInterval(timer);
  }, [load]);

  const all = useMemo(() => (factor === 1 ? data?.rows || [] : (data?.rows || []).map((r) => markup(r, factor))), [data, factor]);
  const rows = useMemo(() => all.filter((r) => !status || r.stats.status === status), [all, status]);
  const counts = useMemo(() => {
    const c = { ok: 0, over: 0 };
    for (const r of all) if (r.stats.status in c) c[r.stats.status]++;
    return c;
  }, [all]);
  const pages = Math.max(1, Math.ceil(rows.length / size));
  const current = Math.min(page, pages);
  const shown = rows.slice((current - 1) * size, current * size);
  const updated = data?.updatedAt ? new Date(data.updatedAt).toLocaleTimeString('vi-VN') : '—';
  const hourNow = nowHour();
  const today = day();
  const mobile = useMobile();
  const box = useRef(null);
  const scrolled = useRef('');
  // Đưa cột giờ hiện tại về sát mép phải để thấy luôn các giờ vừa qua.
  const toNow = useCallback((behavior) => {
    const el = box.current;
    if (!el) return;
    const th = el.querySelector('th.now');
    el.scrollTo({ left: th ? th.offsetLeft + th.offsetWidth - el.clientWidth : 0, behavior });
  }, []);
  const stepHours = (dir) => box.current?.scrollBy({ left: dir * Math.max(56, box.current.clientWidth - 160), behavior: 'smooth' });
  // Chỉ tự cuộn khi mở trang hoặc đổi nền tảng/ngày, không giật bảng mỗi lần làm mới.
  useEffect(() => {
    const key = `${filter.platform}|${filter.to}`;
    if (!mobile) { scrolled.current = ''; return; }
    if (!data || scrolled.current === key) return;
    scrolled.current = key;
    toNow('auto');
  }, [data, mobile, filter.platform, filter.to, toNow]);
  const quick = (days) => set({ from: day(-days), to: day() });
  const google = filter.platform === 'google';
  const [, platLabel, platIcon] = PLATFORMS.find(([key]) => key === filter.platform);
  const noAccounts = data?.platforms?.[filter.platform] === 0;
  const lateMinutes = data?.updatedAt ? Math.round((Date.now() - new Date(data.updatedAt).getTime()) / 60000) : 0;
  const late = lateMinutes > (data?.staleMinutes || 5);

  return (
    <>
      <nav className="plat-tabs" aria-label="Nền tảng quảng cáo">
        {PLATFORMS.map(([key, label, icon]) => (
          <button key={key} type="button" className={`${key}${filter.platform === key ? ' active' : ''}`} aria-pressed={filter.platform === key}
            onClick={() => { if (filter.platform === key) return; setData(null); setOpen(null); set({ platform: key, accountId: '', productCode: '' }); }}>
            {icon}<span>{label}</span>{data?.platforms && <em title="Số tài khoản quảng cáo đã kết nối">{data.platforms[key]}</em>}
          </button>
        ))}
      </nav>
      <section className="card filters">
        <label>Từ ngày<input type="date" value={filter.from} max={filter.to} onChange={(e) => set({ from: e.target.value })} /></label>
        <label>Đến ngày<input type="date" value={filter.to} min={filter.from} max={today} onChange={(e) => set({ to: e.target.value })} /></label>
        <UserSelect users={users} value={filter.userId} onChange={(v) => set({ userId: v, accountId: '', productCode: '' })} />
        <label>Tài khoản ads
          <select value={filter.accountId} onChange={(e) => set({ accountId: e.target.value })}>
            <option value="">Tất cả tài khoản</option>
            {(data?.accounts || []).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
        </label>
        <label>Mã sản phẩm
          <select value={filter.productCode} onChange={(e) => set({ productCode: e.target.value })}>
            <option value="">Tất cả</option>
            {(data?.products || []).map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </label>
        <label>Nguồn lead<select value={filter.leadSource} onChange={(e) => set({ leadSource: e.target.value })}><option value="">Mặc định (theo cài đặt)</option><option value="meta">{google ? 'Google Ads' : 'Meta'}</option><option value="orders">Đơn hàng</option></select></label>
        <label>Trạng thái
          <select value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
            <option value="">Tất cả</option>
            <option value="ok">Trong hòa vốn</option>
            <option value="over">Vượt hòa vốn</option>
          </select>
        </label>
        <div className={`grid-pct ${extra.on ? 'on' : ''}`}>
          <span>Cộng thêm vào giá số</span>
          <div>
            <Switch checked={extra.on} onChange={(on) => setExtra({ on })} aria-label="Bật/tắt % cộng thêm" />
            <InputNumber variant="borderless" controls={false} min={0} max={1000} step={1} decimalSeparator="," value={extra.pct} onChange={(v) => setExtra({ pct: Number(v) || 0 })} suffix="%" aria-label="% cộng thêm" />
          </div>
        </div>
        <div className="quick">
          <button type="button" className={filter.from === today ? 'on' : ''} onClick={() => quick(0)}>Hôm nay</button>
          <button type="button" onClick={() => quick(6)}>7 ngày</button>
          <button type="button" onClick={() => quick(29)}>30 ngày</button>
        </div>
      </section>

      {!noAccounts && late && <p className="notice error">Chưa có số mới từ {updated} ({lateMinutes} phút trước). {google
        ? 'Chưa lấy được dữ liệu Google Ads — kiểm tra Script (chạy mỗi giờ) hoặc kết nối API ở mục Cài đặt và log máy chủ.'
        : 'Máy chủ không lấy được dữ liệu Meta — kiểm tra token Meta ở tab Tài khoản và log máy chủ.'}</p>}
      {message && <p className="notice">{message}</p>}
      {noAccounts && (
        <section className={`card plat-empty ${filter.platform}`}>
          <i>{platIcon}</i>
          <h3>Chưa có tài khoản {platLabel} nào</h3>
          <p>Kết nối tài khoản trong mục Cài đặt, giá số theo giờ sẽ hiện ở đây.</p>
          {can?.('setup.view') && <button type="button" className="primary" onClick={() => goTo('setup')}>Mở Cài đặt</button>}
        </section>
      )}
      {data && !noAccounts && (
        <section className="card grid-card">
          <div className="grid-head">
            <div className="grid-sum">
              <span><b>{data.rows.length}</b> dòng</span>
              <span className="good"><i className="dot-ok" /> <b>{counts.ok}</b> trong hòa vốn</span>
              <span className="bad"><i className="dot-over" /> <b>{counts.over}</b> vượt hòa vốn</span>
            </div>
            {factor !== 1 && <span className="grid-pct-note">Giá số đang hiển thị đã cộng thêm <b>{pctText}%</b> (giá gốc × {String(Math.round(factor * 10000) / 10000).replace('.', ',')}), màu so hòa vốn tính theo giá mới</span>}
            <div className="grid-legend">
              <span><i className="cell-key ok" />≤ hòa vốn</span>
              <span><i className="cell-key warn" />vượt ≤ 15%</span>
              <span><i className="cell-key over" />vượt &gt; 15%</span>
              {shown.some((r) => r.estimated?.some((e, h) => e && r.prices[h] !== null)) && <span title="Google Ads gửi chi phí theo đợt: giờ chưa có đợt mới thì tính bằng chi phí gần nhất, lead vẫn đếm theo đơn hàng"><i className="est-key">123</i> tạm tính</span>}
              <label className="check"><input type="checkbox" checked={allAdsets} onChange={(e) => { setAllAdsets(e.target.checked); setAdsetOpen(new Set()); }} /> Hiện từng nhóm</label>
              <label className="check"><input type="checkbox" checked={compact} onChange={(e) => setCompact(e.target.checked)} /> Rút gọn (k)</label>
            </div>
          </div>

          {mobile && (
            <div className="grid-nav">
              <button type="button" onClick={() => stepHours(-1)}>‹ Giờ trước</button>
              <button type="button" className="now" onClick={() => toNow('smooth')} disabled={filter.to !== today}>Giờ hiện tại</button>
              <button type="button" onClick={() => stepHours(1)}>Giờ sau ›</button>
            </div>
          )}
          <div className="grid-scroll" ref={box}>
            <table className={`price-grid ${mobile ? 'm' : ''}`}>
              <thead>
                <tr>
                  {mobile ? <th className="m-id">Sản phẩm</th> : <>
                    <th className="s1">Ngày</th>
                    <th className="s2">{filter.userId === 'all' ? 'Người dùng · Tài khoản' : 'Tài khoản'}</th>
                    <th className="s3">Mã SP</th>
                    <th className="num">Hòa vốn</th>
                  </>}
                  {HOURS.map((h) => <th key={h} className={`h ${filter.to === today && h === hourNow ? 'now' : ''}`}>{hh(h)}</th>)}
                  {!mobile && <th className="num">Mới nhất</th>}
                </tr>
              </thead>
              <tbody>
                {shown.map((r, i) => {
                  const prev = shown[i - 1];
                  const newDay = !prev || prev.date !== r.date;
                  const latest = r.stats.latest;
                  const k = rowKey(r);
                  const showAdsets = allAdsets !== adsetOpen.has(k);
                  const account = filter.userId === 'all' && r.owner ? `${r.owner} · ${r.account}` : r.account;
                  const ids = rowKey(r) === open && <div className="camp-ids">{r.campaigns.map((c) => <span key={c.id} title="Bấm để sao chép ID chiến dịch" onClick={() => copyText(c.id, 'ID chiến dịch')}>{c.name}<small>ID: {c.id}</small></span>)}</div>;
                  const toggles = <>{r.campaigns?.length > 0 && <button type="button" className="camp-toggle" onClick={() => setOpen(rowKey(r) === open ? null : rowKey(r))}>{rowKey(r) === open ? 'Ẩn' : `${r.campaigns.length} chiến dịch`}</button>}{r.adsets?.length > 0 && <button type="button" className="camp-toggle" onClick={() => toggleAdsets(k)}>{showAdsets ? 'Ẩn nhóm' : `${r.adsets.length} nhóm`}</button>}</>;
                  return (
                    <Fragment key={k}>
                    <tr className={newDay ? 'day-start' : ''}>
                      {mobile ? (
                        <td className="m-id">
                          {newDay && <span className="m-date">{viDate(r.date)}</span>}
                          <span className="code">{r.productCode || '—'}</span>
                          <small className="m-acc">{account}</small>
                          <small className="m-num">Hòa vốn <b>{r.breakeven == null ? '—' : short(r.breakeven)}</b></small>
                          <small className={`m-num ${tone(latest, r.breakeven)}`}>Mới nhất <b>{latest === null ? '—' : short(latest)}</b></small>
                          {ids}{toggles}
                        </td>
                      ) : <>
                        <td className="s1">{newDay ? <b>{viDate(r.date)}</b> : ''}</td>
                        <td className="s2">{account}</td>
                        <td className="s3"><span className="code">{r.productCode || '—'}</span>{ids}{toggles}</td>
                        <td className="num be">{r.breakeven == null ? '—' : money(r.breakeven)}</td>
                      </>}
                      {r.prices.map((p, h) => (
                        <td key={h} className={`c ${tone(p, r.breakeven)} ${r.date === today && h === hourNow ? 'now' : ''} ${r.estimated?.[h] ? 'est' : ''}`}
                          title={p === null ? '' : `${viDate(r.date)} ${hh(h)} · giá số ${money(p)}${r.breakeven == null ? '' : ` · hòa vốn ${money(r.breakeven)}`}${r.estimated?.[h] ? ' · tạm tính: chi phí theo lần lấy số gần nhất' : ''}`}>
                          {p === null ? '' : <>{compact ? short(p) : money(p)}<small className="lead-n">{r.leads?.[h] ?? 0} lead</small></>}
                        </td>
                      ))}
                      {!mobile && <td className={`num last ${tone(latest, r.breakeven)}`}>{latest === null ? '—' : money(latest)}</td>}
                    </tr>
                    {showAdsets && r.adsets.map((a) => (
                      <tr key={a.id} className="adset-row">
                        {mobile ? (
                          <td className="m-id adset-m" onClick={() => copyText(a.id, 'ID nhóm')} title={`Chiến dịch: ${a.campaignName} · ID nhóm: ${a.id}`}>
                            <span className="an-name"><EnterOutlined className="sub-ico" /> {a.name}</span>
                            <small className={`m-num ${tone(a.stats.latest, r.breakeven)}`}>Mới nhất <b>{a.stats.latest === null ? '—' : short(a.stats.latest)}</b></small>
                          </td>
                        ) : <>
                          <td className="s1" />
                          <td className="s2 adset-name" colSpan={3} title={`Chiến dịch: ${a.campaignName} · ID nhóm: ${a.id}`}><span className="an-name"><EnterOutlined className="sub-ico" /> {a.name}</span><small className="an-camp">{a.campaignName}</small></td>
                        </>}
                        {a.prices.map((p, h) => (
                          <td key={h} className={`c ${tone(p, r.breakeven)} ${a.estimated?.[h] ? 'est' : ''}`}
                            title={p === null ? '' : `${a.name} · ${hh(h)} · giá số ${money(p)}${a.estimated?.[h] ? ' · tạm tính' : ''}`}>
                            {p === null ? '' : <>{compact ? short(p) : money(p)}<small className="lead-n">{a.leads?.[h] ?? 0} lead</small></>}
                          </td>
                        ))}
                        {!mobile && <td className={`num last ${tone(a.stats.latest, r.breakeven)}`}>{a.stats.latest === null ? '—' : money(a.stats.latest)}</td>}
                      </tr>
                    ))}
                    </Fragment>
                  );
                })}
                {!shown.length && <tr><td colSpan={mobile ? 25 : 29} className="empty">Chưa có dữ liệu trong khoảng này. Số được ghi mỗi lần hệ thống lấy số mới, từ lúc bật tính năng.</td></tr>}
              </tbody>
            </table>
          </div>

          <div className="grid-foot">
            <span className="muted-line">Cập nhật lúc {updated} · tự làm mới mỗi 1 phút{mobile ? '' : ' · rê chuột vào ô để xem chi tiết'}</span>
            <span className="pager">
              <select value={size} onChange={(e) => { setSize(Number(e.target.value)); setPage(1); }} aria-label="Số dòng mỗi trang">
                {[20, 30, 50, 100].map((n) => <option key={n} value={n}>{n} dòng/trang</option>)}
              </select>
            </span>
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
