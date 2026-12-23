import { useCallback, useEffect, useMemo, useState } from 'react';
import { CheckCircleOutlined, WarningOutlined } from '@ant-design/icons';
import { api, copyText, day, money } from './api.js';

const STATUS = {
  ok: ['good', <><CheckCircleOutlined /> Trong hòa vốn</>],
  over: ['bad', <><WarningOutlined /> Vượt hòa vốn</>],
  unknown: ['', 'Chưa đặt hòa vốn'],
  empty: ['', 'Chưa có số'],
};
const hh = (h) => `${String(h).padStart(2, '0')}h`;
const viDate = (d) => d.split('-').reverse().join('/');
const pct = (n) => (n === null ? '—' : `${n > 0 ? '+' : ''}${(n * 100).toFixed(1).replace('.', ',')}%`);

// Chia các giờ có số thành từng đoạn liền nhau; giờ trống làm đứt đường.
function segments(hours) {
  const out = [];
  let cur = [];
  for (const h of hours) {
    if (h.price === null) { if (cur.length) out.push(cur); cur = []; } else cur.push(h);
  }
  if (cur.length) out.push(cur);
  return out;
}

function niceMax(v) {
  const step = 10 ** Math.floor(Math.log10(Math.max(v, 1)));
  return Math.ceil(v / (step / 2)) * (step / 2);
}

function Chart({ hours, breakeven, title }) {
  const [hover, setHover] = useState(null);
  const W = 900, H = 360, L = 64, R = 18, T = 20, B = 44;
  const prices = hours.filter((h) => h.price !== null).map((h) => h.price);
  const top = niceMax(Math.max(breakeven ?? 0, ...prices, 1) * 1.12);
  const x = (h) => L + (h / 23) * (W - L - R);
  const y = (v) => T + (1 - v / top) * (H - T - B);
  const ticks = [0, 1, 2, 3, 4].map((i) => (top / 4) * i);
  const segs = segments(hours);
  const last = [...hours].reverse().find((h) => h.price !== null);
  const shown = hover !== null ? hours[hover] : null;

  function move(e) {
    const box = e.currentTarget.getBoundingClientRect();
    const px = ((e.clientX - box.left) / box.width) * W;
    setHover(Math.max(0, Math.min(23, Math.round(((px - L) / (W - L - R)) * 23))));
  }

  return (
    <div className="trend-chart">
      <div className="legend">
        <span><i className="sw price" />Giá số</span>
        {breakeven !== null && <span><i className="sw be" />Hòa vốn</span>}
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={title} onPointerMove={move} onPointerLeave={() => setHover(null)}>
        {ticks.map((t) => (
          <g key={t}>
            <line className="grid" x1={L} x2={W - R} y1={y(t)} y2={y(t)} />
            <text className="tick" x={L - 8} y={y(t) + 4} textAnchor="end">{money(t)}</text>
          </g>
        ))}
        {hours.filter((h) => h.hour % 2 === 0).map((h) => (
          <text key={h.hour} className="tick" x={x(h.hour)} y={H - B + 18} textAnchor="middle">{hh(h.hour)}</text>
        ))}
        <text className="axis" x={(L + W - R) / 2} y={H - 6} textAnchor="middle">Giờ trong ngày</text>
        <text className="axis" transform={`translate(14 ${(T + H - B) / 2}) rotate(-90)`} textAnchor="middle">Giá số (VND)</text>

        {breakeven !== null && <line className="be-line" x1={L} x2={W - R} y1={y(breakeven)} y2={y(breakeven)} />}
        {segs.map((seg, i) => (
          seg.length > 1 && (
            <path key={`${seg[0].hour}-${seg.length}`} className="price-line" pathLength="1" style={{ animationDelay: `${i * 0.15}s` }}
              d={seg.map((p, j) => `${j ? 'L' : 'M'}${x(p.hour).toFixed(1)} ${y(p.price).toFixed(1)}`).join('')} />
          )
        ))}
        {hours.filter((h) => h.price !== null).map((h) => (
          <circle key={h.hour} className="dot" cx={x(h.hour)} cy={y(h.price)} r={h === last ? 5 : 3.5} style={{ animationDelay: `${0.3 + h.hour * 0.03}s` }} />
        ))}
        {last && <circle className="pulse" cx={x(last.hour)} cy={y(last.price)} r="5" />}

        {shown && (
          <g className="cross">
            <line x1={x(shown.hour)} x2={x(shown.hour)} y1={T} y2={H - B} />
            {shown.price !== null && <circle cx={x(shown.hour)} cy={y(shown.price)} r="6" />}
          </g>
        )}
        <rect x={L} y={T} width={W - L - R} height={H - T - B} fill="transparent" />
      </svg>
      {shown && (
        <div className="trend-tip" style={{ left: `${(x(shown.hour) / W) * 100}%` }}>
          <b>{hh(shown.hour)}</b>
          <span>Giá số: {shown.price === null ? 'chưa có' : money(shown.price)}</span>
          {breakeven !== null && <span>Hòa vốn: {money(breakeven)}</span>}
        </div>
      )}
    </div>
  );
}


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

export default function PriceTrend() {
  const users = useUsers();
  const [filter, setFilter] = useState({ date: day(), productCode: '', accountId: '', campaignId: '', userId: '', leadSource: '' });
  const [data, setData] = useState(null);
  const [message, setMessage] = useState('');
  const set = (patch) => setFilter((f) => ({ ...f, ...patch }));

  const load = useCallback(async () => {
    try {
      const result = await api(`/trend?${new URLSearchParams(filter)}`);
      setData(result);
      setMessage('');
    } catch (err) {
      setData(null);
      setMessage(err.message);
    }
  }, [filter]);

  useEffect(() => {
    load();
    const timer = setInterval(load, 60000);
    return () => clearInterval(timer);
  }, [load]);

  const s = data?.stats;
  const account = (data?.accounts || []).find((a) => a.id === filter.accountId)?.name || 'Tất cả tài khoản';
  const title = `${account} - Facebook - ${filter.productCode || 'Tất cả sản phẩm'} - ${viDate(filter.date)}`;
  const [tone, label] = STATUS[s?.status || 'empty'];
  const updated = useMemo(() => (data?.updatedAt ? new Date(data.updatedAt).toLocaleTimeString('vi-VN') : '—'), [data]);
  const chartKey = `${filter.date}|${filter.productCode}|${filter.accountId}|${filter.campaignId}`;

  return (
    <>
      <section className="card filters">
        <label>Ngày theo dõi<input type="date" value={filter.date} max={day()} onChange={(e) => set({ date: e.target.value })} /></label>
        <UserSelect users={users} value={filter.userId} onChange={(v) => set({ userId: v, accountId: '', productCode: '', campaignId: '' })} />
        <label>Mã sản phẩm
          <select value={filter.productCode} onChange={(e) => set({ productCode: e.target.value, campaignId: '' })}>
            <option value="">Tất cả</option>
            {(data?.products || []).map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </label>
        <label>Tài khoản ads
          <select value={filter.accountId} onChange={(e) => set({ accountId: e.target.value, campaignId: '' })}>
            <option value="">Tất cả</option>
            {(data?.accounts || []).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
        </label>
        <label>Chiến dịch
          <select value={filter.campaignId} onChange={(e) => set({ campaignId: e.target.value })}>
            <option value="">Tất cả chiến dịch</option>
            {(data?.campaigns || []).map((c) => <option key={`${c.account}:${c.id}`} value={c.id}>{c.name}</option>)}
          </select>
        </label>
        <label>Nguồn lead<select value={filter.leadSource} onChange={(e) => set({ leadSource: e.target.value })}><option value="">Mặc định (theo cài đặt)</option><option value="meta">Meta</option><option value="orders">Đơn hàng</option></select></label>
        <label>Nền tảng<input value="Facebook" disabled /></label>
      </section>

      {data?.updatedAt && Date.now() - new Date(data.updatedAt).getTime() > 5 * 60000 && <p className="notice error">Chưa có số mới từ {updated} ({Math.round((Date.now() - new Date(data.updatedAt).getTime()) / 60000)} phút trước). Máy chủ không lấy được dữ liệu Meta — kiểm tra token Meta ở tab Tài khoản và log máy chủ.</p>}
      {message && <p className="notice">{message}</p>}
      {data && (
        <>
          <p className="notice soft">Biểu đồ ghi lại giá số (chi tiêu ÷ lead lũy kế trong ngày) mỗi lần hệ thống lấy số mới. Những giờ chưa có số sẽ để trống. Số chỉ được ghi từ lúc bật tính năng này.</p>
          <section className="trend-stats">
            <div className="card hero"><span>Giá số gần nhất</span><b className={tone}>{money(s.latest)}</b></div>
            <div className="card"><span>Mức hòa vốn</span><b>{money(data.breakeven)}</b></div>
            <div className="card"><span>Giá số thấp nhất</span><b>{money(s.min)}</b></div>
            <div className="card"><span>Giá số cao nhất</span><b>{money(s.max)}</b></div>
            <div className="card"><span>Biến động trong ngày</span><b className={s.changePct === null ? '' : s.changePct <= 0 ? 'good' : 'bad'}>{pct(s.changePct)}</b></div>
            <div className="card"><span>Giờ ghi gần nhất</span><b>{s.lastHour === null ? '—' : hh(s.lastHour)}</b></div>
            <div className="card"><span>Trạng thái</span><b className={`state ${tone}`}>{label}</b></div>
          </section>

          <section className="trend-body">
            <div className="card">
              <h3 className="trend-title">{title}</h3>
              <Chart key={chartKey} hours={data.hours} breakeven={data.breakeven} title={title} />
              <p className="muted-line">Cập nhật lúc {updated} · tự làm mới mỗi 1 phút</p>
            </div>
            <div className="card table trend-table">
              <table>
                <thead><tr><th>Giờ</th><th className="num">Giá số</th><th className="num">Hòa vốn</th></tr></thead>
                <tbody>
                  {data.hours.map((h) => (
                    <tr key={h.hour} className={h.price !== null && data.breakeven !== null ? (h.price <= data.breakeven ? 'ok' : 'over') : ''}>
                      <td>{hh(h.hour)}</td>
                      <td className="num">{h.price === null ? '' : money(h.price)}</td>
                      <td className="num">{data.breakeven === null ? '' : money(data.breakeven)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
          {filter.campaignId && (
            <section className="card table">
              <h3 className="trend-title adset-title">Giá số theo nhóm quảng cáo ({data.adsets?.length || 0})</h3>
              {data.adsets?.length ? (
                <div className="grid-scroll">
                  <table className="price-grid adset-grid">
                    <thead><tr><th className="s2">Nhóm quảng cáo</th>{Array.from({ length: 24 }, (_, h) => <th key={h} className="h">{hh(h)}</th>)}<th className="last-h">Mới nhất</th></tr></thead>
                    <tbody>
                      {data.adsets.map((a) => (
                        <tr key={a.id}>
                          <td className="s2" title={`ID nhóm: ${a.id}`}>{a.name}</td>
                          {a.prices.map((p, h) => (
                            <td key={h} className={`c ${p === null ? 'none' : data.breakeven == null ? 'neutral' : p <= data.breakeven ? 'ok' : p <= data.breakeven * 1.15 ? 'warn' : 'over'}`} title={p === null ? '' : `${a.name} · ${hh(h)} · giá số ${money(p)}`}>
                              {p === null ? '' : p >= 1000 ? `${(p / 1000).toFixed(p >= 100000 ? 0 : 1).replace('.', ',')}k` : Math.round(p)}
                            </td>
                          ))}
                          <td className={`num last ${a.stats.latest === null || data.breakeven === null ? '' : a.stats.latest <= data.breakeven ? 'ok' : 'over'}`}>{a.stats.latest === null ? '—' : money(a.stats.latest)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : <p className="muted-line adset-empty">Chưa có số theo nhóm cho chiến dịch này trong ngày (chỉ ghi từ lúc bật tính năng).</p>}
            </section>
          )}
          {data.campaigns?.length > 0 && (
            <section className="card camp-list">
              <h3 className="trend-title">Chiến dịch trong biểu đồ ({data.campaigns.length})</h3>
              <ul>
                {data.campaigns.map((c) => (
                  <li key={`${c.account}:${c.id}`}>
                    <span className="nm">{c.name}<small>{c.account}</small></span>
                    <button type="button" className="id-chip" title="Bấm để sao chép ID chiến dịch" onClick={() => copyText(c.id, 'ID chiến dịch')}>ID: {c.id}</button>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
    </>
  );
}
