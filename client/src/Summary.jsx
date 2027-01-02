import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Button, Checkbox, Popover } from 'antd';
import { AppstoreOutlined, ArrowDownOutlined, ArrowUpOutlined, CaretDownOutlined, CaretUpOutlined, CheckCircleOutlined, ClockCircleOutlined, EditOutlined, FacebookFilled, GoogleOutlined, ReloadOutlined, RiseOutlined, SettingOutlined, StopOutlined, ToolOutlined, WarningOutlined } from '@ant-design/icons';
import { api, day, loadOverride, money, readLocal, saveOverride, writeLocal } from './api.js';
import { askProfitPct, askSpendPct, signedPct } from './pctEdit.js';
import { addSpend, byProduct, rowKey, scaleProfit, sumRows } from './rows.js';
import { fitColPick } from './colPick.js';
import { BudgetHistory, NoGroup } from './Report.jsx';
import { FLAGS, VERDICTS } from './Advisor.jsx';

const PRESETS = [['Hôm nay', 0, 0], ['Hôm qua', -1, -1], ['3 ngày', -2, 0], ['7 ngày', -6, 0], ['30 ngày', -29, 0]];
const PLATFORMS = [['facebook', 'Facebook Ads', <FacebookFilled />], ['google', 'Google Ads', <GoogleOutlined />], ['all', 'Tất cả', <AppstoreOutlined />]];
const ORGANIC_KEY = 'reportShowOrganic'; // dùng chung lựa chọn với trang Báo cáo
const tone = (n) => (n === null ? '' : n >= 0 ? 'gain' : 'loss');
const signed = (n) => (n === null ? '—' : `${n > 0 ? '+' : ''}${money(n)}`);
const viDate = (d) => d.split('-').reverse().join('/');
// [khóa, tên cột, là cột số]. Mã sản phẩm luôn đứng đầu; các cột còn lại ẩn/hiện, đổi chỗ được.
const COLUMNS = [
  ['account', 'Tài khoản quảng cáo'], ['advice', 'Đề xuất'], ['spend', 'Chi tiêu', true], ['budget', 'Lịch sử ngân sách'],
  ['leads', 'Số lead', true], ['costPerLead', 'Giá số', true], ['breakeven', 'Hòa vốn', true], ['profitPerLead', 'Lợi nhuận / số', true],
  ['profit', 'Tổng tiền lợi nhuận', true], ['impressions', 'Lượt hiển thị', true], ['clicks', 'Lượt click', true], ['cpm', 'CPM', true],
  ['cpc', 'CPC', true], ['ctr', 'CTR', true], ['frequency', 'Tần suất', true],
];
const DEFAULT_ORDER = COLUMNS.map(([key]) => key);
const NO_SORT = ['account', 'advice'];
const HIDDEN_KEY = 'summaryHiddenCols';
const ORDER_KEY = 'summaryColOrder';
const readList = (key) => { try { const v = JSON.parse(localStorage.getItem(key)); return Array.isArray(v) ? v : []; } catch { return []; } };
const saveList = (key, v) => { try { localStorage.setItem(key, JSON.stringify(v)); } catch { /* trình duyệt chặn lưu: vẫn áp dụng cho lần xem này */ } };
const loadOrder = () => {
  const saved = readList(ORDER_KEY).filter((k) => DEFAULT_ORDER.includes(k));
  return [...saved, ...DEFAULT_ORDER.filter((k) => !saved.includes(k))];
};

// Thẻ đề xuất phía trên bảng như trang Báo cáo, ở đây đếm theo mã.
const VCARDS = [['kill', 'Nên tắt', <StopOutlined key="i" />], ['fix', 'Cần xử lý', <ToolOutlined key="i" />], ['scale', 'Nên nuôi', <RiseOutlined key="i" />], ['keep', 'Giữ', <CheckCircleOutlined key="i" />], ['warn', 'Có cảnh báo', <WarningOutlined key="i" />], ['watch', 'Chưa đủ dữ liệu', <ClockCircleOutlined key="i" />]];
const isVerdict = (a, v) => (v === 'warn' ? a?.flags?.length > 0 : a?.verdict === v);

// Gộp lịch sử đổi ngân sách của mọi chiến dịch / nhóm thuộc một mã, mới nhất trước.
function mergeHistory(rows) {
  const seen = new Map();
  for (const r of rows) {
    const h = r.budgetHistory;
    for (const i of h?.items || []) {
      const campaign = h.level === 'campaign';
      const key = `${campaign ? r.campaignId : r.adsetId}|${i.at}|${i.from}|${i.to}|${i.by}`;
      if (!seen.has(key)) seen.set(key, { ...i, name: campaign ? r.campaign : r.adsetName });
    }
  }
  return [...seen.values()].sort((a, b) => new Date(b.at) - new Date(a.at));
}

// Thanh so giá số với hòa vốn: đầy thanh là chạm hòa vốn, vượt thì đỏ.
function Meter({ cost, breakeven }) {
  if (cost === null || !breakeven) return null;
  const ratio = cost / breakeven;
  return <i className={`sm-meter ${ratio > 1 ? 'over' : ''}`} title={`Giá số bằng ${Math.round(ratio * 100)}% hòa vốn`}><i style={{ width: `${Math.min(ratio, 1) * 100}%` }} /></i>;
}

// Một mức % chung của các dòng gộp bên trong, khác nhau thì ghi "nhiều mức".
const oneLevel = (values, format) => { const s = new Set(values); return s.size > 1 ? 'nhiều mức' : format([...s][0]); };

// Các ô số liệu của một dòng, theo khóa cột. onSpend / onProfit: có quyền sửa thì hiện bút chì đặt % như trang Báo cáo.
function numberCells({ x, rows, label, adjOf, onSpend, onProfit, total }) {
  const spendRows = rows.filter((r) => r.account); // lead tự nhiên không có chi tiêu để chỉnh
  const cell = (key, children) => <td key={key} className="num">{children}</td>;
  const share = total > 0 ? Math.max(0, x.spend / total) : null; // dòng tổng không truyền total nên không vẽ thanh
  return {
    spend: cell('spend', <>
      {money(x.spend)}
      {onSpend && spendRows.length > 0 && (
        <>
          <button type="button" className="edit-be" title={`Sửa % chi tiêu của ${label}`} onClick={() => onSpend(spendRows, label)}><EditOutlined /></button>
          <small className="pc" title="% cộng thêm vào chi tiêu">{oneLevel(spendRows.map(adjOf), signedPct)}</small>
        </>
      )}
      {share !== null && <i className="sm-share" title={`Chiếm ${Math.round(share * 100)}% tổng chi tiêu đang xem`}><i style={{ width: `${Math.min(share, 1) * 100}%` }} /></i>}
    </>),
    leads: cell('leads', <>{money(x.leads)}{x.organic > 0 && <small>{x.organic} tự nhiên</small>}</>),
    costPerLead: cell('costPerLead', <>{money(x.costPerLead)}<Meter cost={x.costPerLead} breakeven={x.breakeven} /></>),
    breakeven: cell('breakeven', money(x.breakeven)),
    profitPerLead: cell('profitPerLead', <span className={`sm-pill ${tone(x.profitPerLead)}`}>{signed(x.profitPerLead)}</span>),
    profit: cell('profit', <>
      <span className={`sm-pill strong ${tone(x.profit)}`}>{signed(x.profit)}</span>
      {onProfit && rows.length > 0 && (
        <>
          <button type="button" className="edit-be" title={`Sửa % tổng lợi nhuận của ${label}`} onClick={() => onProfit(rows, label)}><EditOutlined /></button>
          <small className="pc" title="Chỉ lấy % này của tổng lợi nhuận (cả lãi lẫn lỗ)">{oneLevel(rows.map((r) => r.profitPct), (v) => `${Math.round(v * 100) / 100}%`)}</small>
        </>
      )}
    </>),
    impressions: cell('impressions', money(x.impressions)),
    clicks: cell('clicks', money(x.clicks)),
    cpm: cell('cpm', x.cpm ? money(x.cpm) : '—'),
    cpc: cell('cpc', x.cpc ? money(x.cpc) : '—'),
    ctr: cell('ctr', x.ctr == null ? '—' : `${x.ctr.toFixed(2)}%`),
    frequency: cell('frequency', x.frequency ? x.frequency.toFixed(2) : '—'),
  };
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
  const [hidden, setHidden] = useState(() => readList(HIDDEN_KEY));
  const [order, setOrder] = useState(loadOrder);
  const [verdict, setVerdict] = useState('');
  const [pcts, setPcts] = useState(() => (edit ? readLocal('profitPcts3') : {}));
  const [sadj, setSadj] = useState(() => (edit ? readLocal('spendAdj3') : {}));
  const [showOrganic, setShowOrganic] = useState(() => { try { return localStorage.getItem(ORGANIC_KEY) !== '0'; } catch { return true; } });
  const [message, setMessage] = useState('');
  const latest = useRef(0);

  useEffect(() => {
    api(owners ? `/accounts?${new URLSearchParams({ owners })}` : '/accounts').then((v) => setAccounts(v)).catch(() => {});
    if (owners) return;
    loadOverride('profitPcts3').then((v) => { if (v && Object.keys(v).length) { setPcts(v); writeLocal('profitPcts3', v); } });
    loadOverride('spendAdj3').then((v) => { if (v && Object.keys(v).length) { setSadj(v); writeLocal('spendAdj3', v); } });
  }, [owners]);

  const load = useCallback(async (quiet) => {
    const ticket = ++latest.current;
    if (!quiet) { setBusy(true); setRaw(null); }
    try {
      const query = { ...range, platform, group: 'adset', ...(owners ? { owners } : {}) };
      const next = await api(`/report?${new URLSearchParams(query)}`);
      if (ticket === latest.current) { setRaw(next); setError(''); }
    } catch (e) {
      if (ticket === latest.current) setError(e.message);
    } finally {
      if (ticket === latest.current) setBusy(false);
    }
  }, [range, platform, owners]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    load();
    const timer = setInterval(() => { if (!document.hidden) load(true); }, 60000);
    return () => clearInterval(timer);
  }, [load]);

  const toggleOrganic = () => {
    try { localStorage.setItem(ORGANIC_KEY, showOrganic ? '0' : '1'); } catch { /* bỏ qua */ }
    setShowOrganic(!showOrganic);
  };

  const adjOf = (r) => Number((owners ? raw?.overrides?.[r.owner]?.spendAdj3 : sadj)?.[rowKey(r)]) || 0;
  const { list, total, rows } = useMemo(() => {
    if (!raw) return { list: [], total: null, rows: [] };
    const source = [...raw.rows, ...((showOrganic && raw.organic) || [])];
    const rows = source.map((r) => {
      const set = owners ? raw.overrides?.[r.owner] : { profitPcts3: pcts, spendAdj3: sadj };
      const key = rowKey(r);
      return scaleProfit(addSpend(r, Number(set?.spendAdj3?.[key]) || 0), set?.profitPcts3?.[key]);
    });
    return { list: byProduct(rows), total: sumRows(rows), rows };
  }, [raw, pcts, sadj, showOrganic, owners]);

  const advice = useMemo(() => new Map((raw?.byCode || []).map((a) => [a.product, a])), [raw]);
  const codes = useMemo(() => list.map((x) => {
    const own = rows.filter((r) => (r.product || '') === x.product);
    return { ...x, own, history: mergeHistory(own) };
  }), [list, rows]);
  const picked = verdict ? codes.filter((x) => isVerdict(advice.get(x.product), verdict)) : codes;
  const sorted = useMemo(() => {
    if (!sort.key) return picked;
    const value = (x) => (sort.key === 'budget' ? (x.history.length ? new Date(x.history[0].at).getTime() : null) : x[sort.key]);
    return [...picked].sort((a, b) => {
      const x = value(a), y = value(b);
      if (sort.key === 'product') return x.localeCompare(y) * sort.dir;
      if (x === null || y === null) return (x === null) - (y === null); // dòng chưa có số luôn ở cuối
      return (x - y) * sort.dir;
    });
  }, [codes, advice, verdict, sort]);
  // Bấm lần 1: giảm dần (số) / A→Z (chữ); lần 2: đảo chiều; lần 3: về thứ tự mặc định.
  const sortBy = (key) => setSort((s) => {
    const first = key === 'product' ? 1 : -1;
    if (s.key !== key) return { key, dir: first };
    return s.dir === first ? { key, dir: -first } : { key: '', dir: -1 };
  });

  const on = (key) => !hidden.includes(key);
  const saveHidden = (next) => {
    setHidden(next);
    saveList(HIDDEN_KEY, next);
    if (next.includes(sort.key)) setSort({ key: '', dir: -1 });
  };
  const toggleCol = (key, show) => saveHidden(show ? hidden.filter((k) => k !== key) : [...hidden, key]);
  const saveOrder = (next) => { setOrder(next); saveList(ORDER_KEY, next); };
  const moveCol = (i, step) => {
    const next = [...order];
    [next[i], next[i + step]] = [next[i + step], next[i]];
    saveOrder(next);
  };
  const colName = (key) => (key === 'clicks' && platform === 'facebook' ? 'Lượt click vào liên kết' : COLUMNS.find((c) => c[0] === key)[1]);
  const isNum = (key) => !!COLUMNS.find((c) => c[0] === key)?.[2];
  const cols = order.filter(on);

  function editSpend(picks, label) {
    const res = askSpendPct(sadj, picks, label, label);
    if (!res) return;
    if (res.next) { setSadj(res.next); writeLocal('spendAdj3', res.next); saveOverride('spendAdj3', res.next); }
    setMessage(res.error || res.message);
  }
  function editProfitPct(picks, label) {
    const res = askProfitPct(pcts, picks, label, label);
    if (!res) return;
    if (res.next) { setPcts(res.next); writeLocal('profitPcts3', res.next); saveOverride('profitPcts3', res.next); }
    setMessage(res.error || res.message);
  }
  const editors = { adjOf, onSpend: edit ? editSpend : null, onProfit: edit ? editProfitPct : null };

  // Đang xem tất cả: tổng lead lấy như trang Báo cáo (gồm cả lead ngoài nhóm).
  const shownRows = verdict ? picked.flatMap((x) => x.own) : rows;
  const sum = total && (verdict ? sumRows(shownRows) : {
    ...total,
    leads: raw.total?.leads ?? total.leads,
    costPerLead: (raw.total?.leads ?? total.leads) ? total.spend / (raw.total?.leads ?? total.leads) : null,
  });
  const outside = verdict ? [] : [...(raw?.total?.orphans || []), ...(raw?.unattributedList || [])];
  const winners = picked.filter((x) => x.profit !== null && x.profit >= 0).length;
  const losers = picked.filter((x) => x.profit !== null && x.profit < 0).length;
  const title = range.from === range.to ? `Ngày ${viDate(range.from)}` : `${viDate(range.from)} – ${viDate(range.to)}`;

  const textCells = (x) => {
    const a = advice.get(x.product);
    return {
      account: (
        <td key="account" className="sm-acc" title={x.accounts.join('\n')}>
          {!x.accounts.length ? '—' : x.accounts.length === 1 ? x.accounts[0] : <>Gộp {x.accounts.length} tài khoản<small>{x.accounts.join(', ')}</small></>}
        </td>
      ),
      advice: (
        <td key="advice" className="adv-cell">
          {a && VERDICTS[a.verdict] ? (
            <>
              <span className={`badge ${a.verdict}`}>{VERDICTS[a.verdict].icon} {VERDICTS[a.verdict].label}</span>
              {(a.flags || []).map((f) => <span key={f} className="badge flag">{FLAGS[f]}</span>)}
              {a.reasons?.length > 0 && <ul>{a.reasons.map((t) => <li key={t}>{t}</li>)}</ul>}
            </>
          ) : '—'}
        </td>
      ),
      budget: <td key="budget"><BudgetHistory items={x.history} /></td>,
    };
  };

  const colSettings = (
    <div className="col-pick">
      <small>Bấm mũi tên để đổi vị trí cột</small>
      <div className="col-row"><Checkbox checked={on('stt')} onChange={(e) => toggleCol('stt', e.target.checked)}>STT</Checkbox></div>
      {order.map((k, i) => (
        <div key={k} className="col-row">
          <Checkbox checked={on(k)} onChange={(e) => toggleCol(k, e.target.checked)}>{colName(k)}</Checkbox>
          <span className="col-move">
            <button type="button" title="Lên trước" aria-label={`Đưa cột ${colName(k)} lên trước`} disabled={!i} onClick={() => moveCol(i, -1)}><ArrowUpOutlined /></button>
            <button type="button" title="Ra sau" aria-label={`Đưa cột ${colName(k)} ra sau`} disabled={i === order.length - 1} onClick={() => moveCol(i, 1)}><ArrowDownOutlined /></button>
          </span>
        </div>
      ))}
      <div className="col-acts">
        <Button size="small" disabled={!hidden.length} onClick={() => saveHidden([])}>Hiện tất cả</Button>
        <Button size="small" disabled={order.join() === DEFAULT_ORDER.join()} onClick={() => saveOrder(DEFAULT_ORDER)}>Thứ tự mặc định</Button>
      </div>
    </div>
  );

  const head = (key, label, num) => (
    <th key={key} className={num ? 'num' : ''} aria-sort={sort.key === key ? (sort.dir > 0 ? 'ascending' : 'descending') : undefined}>
      {NO_SORT.includes(key) ? label : <button type="button" onClick={() => sortBy(key)}>{label}{sort.key === key && (sort.dir > 0 ? <CaretUpOutlined /> : <CaretDownOutlined />)}</button>}
    </th>
  );

  return (
    <>
      <nav className="plat-tabs" aria-label="Nền tảng quảng cáo">
        {PLATFORMS.map(([key, label, icon]) => (
          <button key={key} type="button" className={`${key}${platform === key ? ' active' : ''}`} aria-pressed={platform === key} onClick={() => { setPlatform(key); setVerdict(''); }}>
            {icon}<span>{label}</span><em title="Số tài khoản quảng cáo đã kết nối">{accounts.filter((a) => key === 'all' || (a.platform || 'facebook') === key).length}</em>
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
      {message && <p className="notice">{message}</p>}

      {sum && (
        <div className="report-tiles">
          <section className="tiles">
            <div className="card"><span>Chi tiêu</span><b>{money(sum.spend)}</b></div>
            <div className="card"><span>Số lead</span><b>{money(sum.leads)}</b><NoGroup list={outside} /></div>
            <div className="card"><span>Giá số trung bình</span><b>{money(sum.costPerLead)}</b></div>
            <div className={`card ${tone(sum.profit)}`}><span>Tổng tiền lợi nhuận</span><b>{signed(sum.profit)}</b></div>
          </section>
          <section className="tiles verdicts">
            {VCARDS.map(([k, label, icon]) => (
              <button key={k} type="button" className={`card ${k}${verdict === k ? ' on' : ''}`} aria-pressed={verdict === k} onClick={() => setVerdict(verdict === k ? '' : k)}>
                <span>{icon} {label}</span><b>{list.filter((x) => isVerdict(advice.get(x.product), k)).length}</b>
              </button>
            ))}
          </section>
        </div>
      )}

      <section className="card table sm-card" style={{ '--cols': cols.length }}>
        <header className="sm-head">
          <div><h3>Hiệu quả chiến dịch {platform === 'all' ? 'tất cả nền tảng' : platform === 'google' ? 'Google Ads' : 'Facebook Ads'}</h3><p>{title}</p></div>
          <div className="sm-count">
            {picked.length > 0 && <><span className="sm-pill gain">{winners} mã lãi</span><span className="sm-pill loss">{losers} mã lỗ</span></>}
            <Popover trigger="click" placement="bottomRight" title="Cột hiển thị" content={colSettings}>
              <button type="button" className="col-btn" onClick={fitColPick} aria-label="Cài đặt cột hiển thị" title="Chọn cột hiển thị, đổi vị trí cột"><SettingOutlined /></button>
            </Popover>
          </div>
        </header>
        {!raw ? <p className="sm-empty">{busy ? 'Đang tải…' : 'Chưa có dữ liệu.'}</p> : !picked.length ? <p className="sm-empty">{verdict ? 'Không có mã nào thuộc nhóm đề xuất này.' : 'Không có chi tiêu hoặc lead trong khoảng ngày này.'}</p> : (
          <div className="sm-scroll">
            <table className="sm-table">
              <thead>
                <tr>
                  {on('stt') && <th className="sm-stt">STT</th>}
                  {head('product', 'Mã sản phẩm')}
                  {cols.map((k) => head(k, colName(k), isNum(k)))}
                </tr>
              </thead>
              <tbody>
                <tr className="sm-total">
                  <td colSpan={on('stt') ? 2 : 1}>Tổng cộng · {picked.length} mã</td>
                  {(() => {
                    const cells = numberCells({ x: sum, rows: shownRows, label: 'tất cả mã đang xem', ...editors });
                    return cols.map((k) => cells[k] || <td key={k} />);
                  })()}
                </tr>
                {sorted.map((x, n) => {
                  const cells = { ...numberCells({ x, rows: x.own, label: x.product ? `mã ${x.product}` : 'dòng chưa rõ mã', total: sum.spend, ...editors }), ...textCells(x) };
                  return (
                    <tr key={x.product || '?'}>
                      {on('stt') && <td className="sm-stt">{n + 1}</td>}
                      <td>
                        <b className="sm-code" title={x.campaigns.join('\n')}>{x.product || 'Chưa rõ mã'}</b>
                        {owners && x.owners.length > 0 && <small>{x.owners.join(', ')}</small>}
                      </td>
                      {cols.map((k) => cells[k])}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
      {sum?.missing > 0 && <p className="note">Có {money(sum.missing)} chi tiêu thuộc mã chưa điền giá hòa vốn nên chưa tính vào lợi nhuận.</p>}
      <p className="note">Mỗi dòng gộp mọi chiến dịch / nhóm quảng cáo cùng mã; Đề xuất xét trên số đã gộp của mã. Giá số = chi tiêu ÷ số lead · Lợi nhuận / số = lợi nhuận ÷ số lead (hòa vốn − giá số) · Tổng tiền lợi nhuận = hòa vốn × số lead − chi tiêu, Chi tiêu lấy đúng số từ nền tảng; bấm bút chì để đặt % chi tiêu và % tổng lợi nhuận (dùng chung với trang Báo cáo, lưu theo từng ngày). Dòng tổng là trung bình theo lead, không cộng dồn các số trên mỗi lead.</p>
    </>
  );
}
