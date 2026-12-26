import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CaretDownOutlined, CaretUpOutlined, FacebookFilled, GoogleOutlined, ReloadOutlined } from '@ant-design/icons';
import { api, day, loadOverride, money, readLocal } from './api.js';
import { addSpend, byProduct, rowKey, scaleProfit, sumRows } from './rows.js';

const PRESETS = [['Hôm nay', 0, 0], ['Hôm qua', -1, -1], ['3 ngày', -2, 0], ['7 ngày', -6, 0], ['30 ngày', -29, 0]];
const PLATFORMS = [['facebook', 'Facebook Ads', <FacebookFilled />], ['google', 'Google Ads', <GoogleOutlined />]];
const ORGANIC_KEY = 'reportShowOrganic'; // dùng chung lựa chọn với trang Báo cáo
const tone = (n) => (n === null ? '' : n >= 0 ? 'gain' : 'loss');
const signed = (n) => (n === null ? '—' : `${n > 0 ? '+' : ''}${money(n)}`);
const viDate = (d) => d.split('-').reverse().join('/');
const COLUMNS = [
  ['product', 'Mã sản phẩm'], [null, 'Tài khoản quảng cáo'], ['spend', 'Chi tiêu', true], ['leads', 'Số lead', true],
  ['costPerLead', 'Giá số', true], ['breakeven', 'Hòa vốn', true], ['profitPerLead', 'Lợi nhuận / số', true], ['profit', 'Tổng tiền lợi nhuận', true],
];

// Thanh so giá số với hòa vốn: đầy thanh là chạm hòa vốn, vượt thì đỏ.
function Meter({ cost, breakeven }) {
  if (cost === null || !breakeven) return null;
  const ratio = cost / breakeven;
  return <i className={`sm-meter ${ratio > 1 ? 'over' : ''}`} title={`Giá số bằng ${Math.round(ratio * 100)}% hòa vốn`}><i style={{ width: `${Math.min(ratio, 1) * 100}%` }} /></i>;
}

function Numbers({ x }) {
  return (
    <>
      <td className="num">{money(x.spend)}</td>
      <td className="num">{money(x.leads)}{x.organic > 0 && <small>{x.organic} tự nhiên</small>}</td>
      <td className="num">{money(x.costPerLead)}<Meter cost={x.costPerLead} breakeven={x.breakeven} /></td>
      <td className="num">{money(x.breakeven)}</td>
      <td className="num"><span className={`sm-pill ${tone(x.profitPerLead)}`}>{signed(x.profitPerLead)}</span></td>
      <td className="num"><span className={`sm-pill strong ${tone(x.profit)}`}>{signed(x.profit)}</span></td>
    </>
  );
}

export default function Summary({ can, owners }) {
  const edit = !owners && can('report.edit');
  const [range, setRange] = useState({ from: day(), to: day() });
  const [platform, setPlatform] = useState('facebook');
  const [accounts, setAccounts] = useState([]);
  const [raw, setRaw] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sort, setSort] = useState({ key: 'spend', dir: -1 });
  const [pcts, setPcts] = useState(() => (edit ? readLocal('profitPcts3') : {}));
  const [sadj, setSadj] = useState(() => (edit ? readLocal('spendAdj3') : {}));
  const [showOrganic, setShowOrganic] = useState(() => { try { return localStorage.getItem(ORGANIC_KEY) !== '0'; } catch { return true; } });
  const latest = useRef(0);

  useEffect(() => {
    api(owners ? `/accounts?${new URLSearchParams({ owners })}` : '/accounts').then((v) => setAccounts(v)).catch(() => {});
    if (owners) return;
    loadOverride('profitPcts3').then((v) => { if (v && Object.keys(v).length) setPcts(v); });
    loadOverride('spendAdj3').then((v) => { if (v && Object.keys(v).length) setSadj(v); });
  }, [owners]);

  const load = useCallback(async (quiet) => {
    const ticket = ++latest.current;
    if (!quiet) { setBusy(true); setRaw(null); }
    try {
      const query = { ...range, group: 'adset', platform, surcharge: 1, ...(owners ? { owners } : {}) };
      const next = await api(`/report?${new URLSearchParams(query)}`);
      if (ticket === latest.current) { setRaw(next); setError(''); }
    } catch (e) {
      if (ticket === latest.current) setError(e.message);
    } finally {
      if (ticket === latest.current) setBusy(false);
    }
  }, [range, platform, owners]);

  useEffect(() => {
    load();
    const timer = setInterval(() => { if (!document.hidden) load(true); }, 60000);
    return () => clearInterval(timer);
  }, [load]);

  const toggleOrganic = () => {
    try { localStorage.setItem(ORGANIC_KEY, showOrganic ? '0' : '1'); } catch { /* bỏ qua */ }
    setShowOrganic(!showOrganic);
  };

  const { list, total } = useMemo(() => {
    if (!raw) return { list: [], total: null };
    const source = [...raw.rows, ...((showOrganic && raw.organic) || [])];
    const rows = source.map((r) => {
      const set = owners ? raw.overrides?.[r.owner] : { profitPcts3: pcts, spendAdj3: sadj };
      const key = rowKey(r);
      return scaleProfit(addSpend(r, Number(set?.spendAdj3?.[key]) || 0), set?.profitPcts3?.[key]);
    });
    return { list: byProduct(rows), total: sumRows(rows) };
  }, [raw, pcts, sadj, showOrganic, owners]);

  const sorted = useMemo(() => [...list].sort((a, b) => {
    const x = a[sort.key], y = b[sort.key];
    if (sort.key === 'product') return x.localeCompare(y) * sort.dir;
    if (x === null || y === null) return (x === null) - (y === null); // dòng chưa có số luôn ở cuối
    return (x - y) * sort.dir;
  }), [list, sort]);
  const sortBy = (key) => setSort((s) => ({ key, dir: s.key === key ? -s.dir : key === 'product' ? 1 : -1 }));

  const winners = list.filter((x) => x.profit !== null && x.profit >= 0).length;
  const losers = list.filter((x) => x.profit !== null && x.profit < 0).length;
  const title = range.from === range.to ? `Ngày ${viDate(range.from)}` : `${viDate(range.from)} – ${viDate(range.to)}`;

  return (
    <>
      <nav className="plat-tabs" aria-label="Nền tảng quảng cáo">
        {PLATFORMS.map(([key, label, icon]) => (
          <button key={key} type="button" className={`${key}${platform === key ? ' active' : ''}`} aria-pressed={platform === key} onClick={() => setPlatform(key)}>
            {icon}<span>{label}</span><em title="Số tài khoản quảng cáo đã kết nối">{accounts.filter((a) => (a.platform || 'facebook') === key).length}</em>
          </button>
        ))}
      </nav>

      <section className="card filters">
        <label>Từ ngày<input type="date" value={range.from} max={range.to} onChange={(e) => e.target.value && setRange((r) => ({ ...r, from: e.target.value }))} /></label>
        <label>Đến ngày<input type="date" value={range.to} min={range.from} onChange={(e) => e.target.value && setRange((r) => ({ ...r, to: e.target.value }))} /></label>
        <div className="chips">
          {PRESETS.map(([label, a, b]) => (
            <button key={label} type="button" className={range.from === day(a) && range.to === day(b) ? 'active' : ''} onClick={() => setRange({ from: day(a), to: day(b) })}>{label}</button>
          ))}
        </div>
        <label className="sm-check"><input type="checkbox" checked={showOrganic} onChange={toggleOrganic} /> Tính khách tự nhiên</label>
        <button type="button" onClick={() => load()} disabled={busy}><ReloadOutlined spin={busy} /> Làm mới</button>
      </section>

      {error && <p className="notice error">{error}</p>}

      {total && (
        <section className="tiles">
          <div className="card"><span>Chi tiêu</span><b>{money(total.spend)}</b></div>
          <div className="card"><span>Số lead</span><b>{money(total.leads)}</b></div>
          <div className="card"><span>Giá số trung bình</span><b>{money(total.costPerLead)}</b></div>
          <div className={`card ${tone(total.profit)}`}><span>Tổng tiền lợi nhuận</span><b>{signed(total.profit)}</b></div>
        </section>
      )}

      <section className="card table sm-card">
        <header className="sm-head">
          <div><h3>Hiệu quả chiến dịch {platform === 'google' ? 'Google Ads' : 'Facebook Ads'}</h3><p>{title}</p></div>
          {total && list.length > 0 && <div className="sm-count"><span className="sm-pill gain">{winners} mã lãi</span><span className="sm-pill loss">{losers} mã lỗ</span></div>}
        </header>
        {!raw ? <p className="sm-empty">{busy ? 'Đang tải…' : 'Chưa có dữ liệu.'}</p> : !list.length ? <p className="sm-empty">Không có chi tiêu hoặc lead trong khoảng ngày này.</p> : (
          <table className="sm-table">
            <thead>
              <tr>
                <th>STT</th>
                {COLUMNS.map(([key, label, num]) => (
                  <th key={label} className={num ? 'num' : ''} aria-sort={sort.key === key ? (sort.dir > 0 ? 'ascending' : 'descending') : undefined}>
                    {key ? <button type="button" onClick={() => sortBy(key)}>{label}{sort.key === key && (sort.dir > 0 ? <CaretUpOutlined /> : <CaretDownOutlined />)}</button> : label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              <tr className="sm-total"><td colSpan={3}>Tổng cộng · {list.length} mã</td><Numbers x={total} /></tr>
              {sorted.map((x, n) => (
                <tr key={x.product || '?'}>
                  <td className="sm-stt">{n + 1}</td>
                  <td>
                    <b className="sm-code" title={x.campaigns.join('\n')}>{x.product || 'Chưa rõ mã'}</b>
                    {owners && x.owners.length > 0 && <small>{x.owners.join(', ')}</small>}
                  </td>
                  <td className="sm-acc" title={x.accounts.join('\n')}>
                    {!x.accounts.length ? '—' : x.accounts.length === 1 ? x.accounts[0] : <>Gộp {x.accounts.length} tài khoản<small>{x.accounts.join(', ')}</small></>}
                  </td>
                  <Numbers x={x} />
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
      {total?.missing > 0 && <p className="note">Có {money(total.missing)} chi tiêu thuộc mã chưa điền giá hòa vốn nên chưa tính vào lợi nhuận.</p>}
      <p className="note">Giá số = chi tiêu ÷ số lead · Lợi nhuận / số = lợi nhuận ÷ số lead (hòa vốn − giá số) · Tổng tiền lợi nhuận = hòa vốn × số lead − chi tiêu, đã gồm % chỉnh bên trang Báo cáo. Dòng tổng là trung bình theo lead, không cộng dồn các số trên mỗi lead.</p>
    </>
  );
}
