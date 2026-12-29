import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ConfigProvider, Drawer } from 'antd';
import {
  CheckCircleOutlined, CloseCircleOutlined, DollarOutlined, HistoryOutlined, MinusCircleOutlined,
  ReloadOutlined, SearchOutlined, WalletOutlined, WarningOutlined,
} from '@ant-design/icons';
import { api, day, money } from './api.js';
import Pager, { usePaged } from './Pager.jsx';
import Pick, { searchBy } from './Pick.jsx';
import { THEME } from './theme.js';

const WARN = 80;

const STATUS = {
  ok: { label: 'Đang chạy', Icon: CheckCircleOutlined },
  low: { label: 'Sắp hết', Icon: WarningOutlined },
  out: { label: 'Đã hết', Icon: CloseCircleOutlined },
  none: { label: 'Không có ngân sách', Icon: MinusCircleOutlined },
  error: { label: 'Lỗi đọc', Icon: WarningOutlined },
  wait: { label: 'Đang đọc…', Icon: ReloadOutlined },
};

const stateOf = (r) => {
  if (r.budget) {
    const pct = r.budget.pct;
    if (r.budget.limit === null) return 'ok';
    if (pct === null || pct >= 100) return 'out';
    return pct >= WARN ? 'low' : 'ok';
  }
  if (r.error) return 'error';
  return r.checkedAt ? 'none' : 'wait';
};

const cash = (n, currency = 'VND') => {
  if (n === null || n === undefined) return '—';
  if (currency === 'VND') return `${money(Math.round(n))} ₫`;
  return `${new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 }).format(n)} ${currency}`;
};
const signed = (n, currency) => `${n > 0 ? '+' : '−'}${cash(Math.abs(n), currency)}`;

// Giờ Google trả về dạng "2026-10-26 09:15:00".
const dmy = (s) => (s ? `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}` : '—');
const dmyTime = (s) => (s ? `${dmy(s)} ${s.slice(11, 16)}` : '—');
const clock = (d) => (d ? new Date(d).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', timeZone: 'Asia/Ho_Chi_Minh' }) : 'chưa đọc');

const KIND = { new: 'Cấp ngân sách', add: 'Nạp thêm', cut: 'Giảm hạn mức' };
const BUDGET_STATUS = { APPROVED: 'Đã duyệt', PENDING: 'Chờ duyệt', CANCELLED: 'Đã huỷ' };

const Badge = ({ state }) => {
  const { label, Icon } = STATUS[state];
  return <span className={`ab-badge ${state}`}><Icon /> {label}</span>;
};

function Meter({ budget, state }) {
  if (!budget || budget.limit === null) return <span className="hint">{budget ? 'Không giới hạn' : '—'}</span>;
  const pct = budget.pct ?? 100;
  return (
    <div className={`ab-meter ${state}`}>
      <span className="ab-track" role="meter" aria-label="Đã chi so với ngân sách" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(Math.round(pct), 100)}>
        <i style={{ width: `${Math.min(pct, 100)}%` }} />
      </span>
      <b>{pct >= 99.5 && pct < 100 ? 99 : Math.round(pct)}%</b>
    </div>
  );
}

// Tổng tiền: VND và ngoại tệ không cộng lẫn vào nhau.
const totals = (rows, pick) => {
  const map = new Map();
  for (const r of rows) {
    const v = pick(r);
    if (v !== null && v !== undefined) map.set(r.currency, (map.get(r.currency) || 0) + v);
  }
  if (!map.size) return ['—'];
  return [...map].sort(([a]) => (a === 'VND' ? -1 : 1)).map(([currency, v]) => cash(v, currency));
};

const Tile = ({ label, Icon, values, note, tone = '' }) => (
  <div className={`card ${tone}`}>
    <span><Icon /> {label}</span>
    <b>{values[0]}</b>
    {values.slice(1).map((v) => <em key={v}>{v}</em>)}
    {note && <small>{note}</small>}
  </div>
);

function Detail({ row, onClose }) {
  const state = row && stateOf(row);
  const b = row?.budget;
  return (
    <Drawer open={!!row} onClose={onClose} width="min(560px, 100vw)" title={row?.name}>
      {row && (
        <div className="ab-detail">
          <p className="hint">ID {row.actId} · {row.owners.map((o) => o.name).join(', ')} · cập nhật {clock(row.checkedAt)}</p>
          <Badge state={state} />
          {row.error && <p className="notice error">{row.error}</p>}
          {b && (
            <>
              <dl className="ab-facts">
                <div><dt>Ngân sách</dt><dd>{b.limit === null ? 'Không giới hạn' : cash(b.limit, row.currency)}</dd></div>
                <div><dt>Đã chi</dt><dd>{cash(b.spent, row.currency)}</dd></div>
                <div><dt>Còn lại</dt><dd>{b.remaining === null ? '—' : cash(b.remaining, row.currency)}</dd></div>
                <div><dt>Thời gian</dt><dd>{dmy(b.start)} → {b.end ? dmy(b.end) : 'không có ngày kết thúc'}</dd></div>
              </dl>
              <Meter budget={b} state={state} />
              <p className="hint">{b.name}{b.po ? ` · PO ${b.po}` : ''}</p>
            </>
          )}

          <h3><HistoryOutlined /> Lịch sử nạp tiền</h3>
          {row.topups.length ? (
            <ul className="ab-timeline">
              {row.topups.map((t, i) => (
                <li key={`${t.at}-${i}`} className={t.kind}>
                  <span><b>{KIND[t.kind]}</b><small>{dmyTime(t.at)}</small></span>
                  <span className="num"><b>{signed(t.amount, row.currency)}</b><small>hạn mức: {cash(t.total, row.currency)}</small></span>
                </li>
              ))}
            </ul>
          ) : <p className="hint">Chưa có lần nạp nào được ghi nhận.</p>}
          {row.topups.length > 0 && row.topupSource === 'observed' && (
            <p className="hint">Google không trả lịch sử cho tài khoản này, nên đây là các lần công cụ tự ghi lại. Giờ hiển thị là giờ công cụ phát hiện hạn mức thay đổi (lần đầu lấy ngày bắt đầu ngân sách).</p>
          )}

          {row.budgets.length > 1 && (
            <>
              <h3><WalletOutlined /> Tất cả ngân sách của tài khoản</h3>
              <ul className="ab-timeline">
                {row.budgets.map((x) => (
                  <li key={x.id}>
                    <span><b>{x.name || x.id}</b><small>{dmy(x.start)} → {x.end ? dmy(x.end) : '…'} · {BUDGET_STATUS[x.status] || x.status}</small></span>
                    <span className="num"><b>{x.limit === null ? 'Không giới hạn' : cash(x.limit, row.currency)}</b><small>đã chi {cash(x.spent, row.currency)}</small></span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      )}
    </Drawer>
  );
}

const BLANK = { q: '', owner: '', state: '', from: '', to: '' };

export default function AccountBudget() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [view, setView] = useState('accounts');
  const [filter, setFilter] = useState(BLANK);
  const [sort, setSort] = useState('pct');
  const [open, setOpen] = useState(null);
  const alive = useRef(true);

  const load = useCallback(async (force = false) => {
    if (force) setBusy(true);
    try {
      const res = await api(`/account-budgets${force ? '?force=1' : ''}`);
      if (alive.current) { setData(res); setError(''); }
    } catch (err) {
      if (alive.current) setError(err.message);
    } finally {
      if (alive.current && force) setBusy(false);
    }
  }, []);

  useEffect(() => {
    alive.current = true;
    load();
    return () => { alive.current = false; };
  }, [load]);

  // Đang đọc Google thì hỏi lại nhanh, bình thường mỗi phút một lần.
  const every = data?.refreshing ? 4000 : 60000;
  useEffect(() => {
    const timer = setInterval(() => load(), every);
    return () => clearInterval(timer);
  }, [every, load]);

  const all = data?.rows || [];
  const ownOnly = data?.ownOnly;
  const owners = useMemo(() => [...new Map((data?.rows || []).flatMap((r) => r.owners.map((o) => [o.id, o.name])))].sort((a, b) => a[1].localeCompare(b[1], 'vi')), [data]);

  const set = (key, value) => { setFilter((f) => ({ ...f, [key]: value })); paged.reset(); history.reset(); };
  const inRange = (t) => (!filter.from || t.at.slice(0, 10) >= filter.from) && (!filter.to || t.at.slice(0, 10) <= filter.to);
  const dated = filter.from || filter.to;

  const rows = all
    .filter((r) => !filter.q || searchBy.filterOption(filter.q, { label: `${r.name} ${r.actId} ${r.actId.replace(/-/g, '')} ${r.budget?.name || ''}` }))
    .filter((r) => !filter.owner || r.owners.some((o) => o.id === filter.owner))
    .filter((r) => !filter.state || stateOf(r) === filter.state)
    .filter((r) => !dated || r.topups.some(inRange));

  const order = {
    pct: (r) => r.budget?.pct ?? -1,
    remaining: (r) => (r.budget?.remaining === null || r.budget?.remaining === undefined ? -Infinity : -r.budget.remaining),
    spent: (r) => r.budget?.spent ?? -1,
    topup: (r) => r.topups[0]?.at || '',
    name: null,
  };
  const sorted = [...rows].sort((a, b) => {
    if (sort === 'name') return a.name.localeCompare(b.name, 'vi');
    const [x, y] = [order[sort](a), order[sort](b)];
    return y > x ? 1 : y < x ? -1 : a.name.localeCompare(b.name, 'vi');
  });

  const topups = rows
    .flatMap((r) => r.topups.filter(inRange).map((t, i) => ({ ...t, row: r, key: `${r.id}-${t.at}-${i}` })))
    .sort((a, b) => b.at.localeCompare(a.at));

  const paged = usePaged(sorted, 20);
  const history = usePaged(topups, 20);

  const active = rows.filter((r) => r.budget);
  const nearly = rows.filter((r) => ['low', 'out'].includes(stateOf(r))).length;
  const added = topups.filter((t) => t.amount > 0);
  const quick = [['Hôm nay', 0, 0], ['Hôm qua', -1, -1], ['7 ngày', -6, 0], ['30 ngày', -29, 0]];
  const latest = all.reduce((max, r) => (r.checkedAt > max ? r.checkedAt : max), '');
  const detail = open && all.find((r) => r.id === open);
  const changed = JSON.stringify(filter) !== JSON.stringify(BLANK);

  return (
    <ConfigProvider theme={THEME}>
      <div className="ab">
        <div className="ab-bar">
          <span className="ab-live"><i className={data?.refreshing ? 'busy' : ''} />
            {data?.refreshing ? `Đang đọc Google (${data.refreshing} tài khoản)…` : `Tự động cập nhật mỗi ${data?.minutes || 10} phút · lần gần nhất ${clock(latest)}`}
          </span>
          <button type="button" onClick={() => load(true)} disabled={busy || !!data?.refreshing}><ReloadOutlined spin={busy} /> Làm mới</button>
        </div>

        {error && <p className="notice error">{error}</p>}
        {ownOnly && <p className="notice">Bạn chỉ xem được tài khoản của chính mình.</p>}

        <div className="tiles">
          <Tile label="Tổng ngân sách" Icon={WalletOutlined} values={totals(active, (r) => r.budget.limit)} note={`${active.length} tài khoản có ngân sách`} />
          <Tile label="Đã chi tiêu" Icon={DollarOutlined} values={totals(active, (r) => r.budget.spent)} />
          <Tile label="Còn lại" Icon={CheckCircleOutlined} values={totals(active, (r) => r.budget.remaining)} />
          <Tile label="Sắp hết / đã hết" Icon={WarningOutlined} values={[String(nearly)]} note={`đã dùng từ ${WARN}% trở lên`} tone={nearly ? 'loss' : ''} />
        </div>

        <div className="card filters">
          <label className="wide">Tìm tài khoản
            <span className="ab-search"><SearchOutlined />
              <input type="search" value={filter.q} onChange={(e) => set('q', e.target.value)} placeholder="Tên hoặc ID…" />
            </span>
          </label>
          {!ownOnly && owners.length > 1 && (
            <label>Người phụ trách
              <Pick value={filter.owner} onChange={(e) => set('owner', e.target.value)}>
                <option value="">Tất cả</option>
                {owners.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
              </Pick>
            </label>
          )}
          <label>Tình trạng
            <Pick value={filter.state} onChange={(e) => set('state', e.target.value)}>
              <option value="">Tất cả</option>
              {Object.entries(STATUS).map(([key, s]) => <option key={key} value={key}>{s.label}</option>)}
            </Pick>
          </label>
          <label>Sắp xếp
            <Pick value={sort} onChange={(e) => { setSort(e.target.value); paged.reset(); }}>
              <option value="pct">% đã dùng cao nhất</option>
              <option value="remaining">Còn lại ít nhất</option>
              <option value="spent">Chi nhiều nhất</option>
              <option value="topup">Mới nạp gần đây</option>
              <option value="name">Tên A → Z</option>
            </Pick>
          </label>
          <label>Nạp từ ngày<input type="date" value={filter.from} max={filter.to || day(0)} onChange={(e) => set('from', e.target.value)} /></label>
          <label>Đến ngày<input type="date" value={filter.to} min={filter.from} max={day(0)} onChange={(e) => set('to', e.target.value)} /></label>
          <div className="actions">
            <div className="chips">
              {quick.map(([label, a, b]) => (
                <button type="button" key={label} className={filter.from === day(a) && filter.to === day(b) ? 'active' : ''}
                  onClick={() => { set('from', day(a)); set('to', day(b)); }}>{label}</button>
              ))}
            </div>
            {changed && <button type="button" onClick={() => { setFilter(BLANK); paged.reset(); history.reset(); }}>Xoá lọc</button>}
          </div>
        </div>

        <div className="ab-views">
          <div className="chips">
            <button type="button" className={view === 'accounts' ? 'active' : ''} onClick={() => setView('accounts')}><WalletOutlined /> Theo tài khoản ({rows.length})</button>
            <button type="button" className={view === 'history' ? 'active' : ''} onClick={() => setView('history')}><HistoryOutlined /> Lịch sử nạp ({topups.length})</button>
          </div>
          {view === 'history' && <span className="hint">Tổng nạp{dated ? ' trong khoảng đã chọn' : ''}: <b>{totals(added.map((t) => ({ currency: t.row.currency, amount: t.amount })), (t) => t.amount).join(' + ')}</b></span>}
        </div>

        {view === 'accounts' ? (
          <section className="card table stack ab-table">
            <table>
              <thead>
                <tr><th>Tài khoản</th><th>Tình trạng</th><th className="num">Ngân sách</th><th className="num">Đã chi</th><th className="num">Còn lại</th><th>Đã dùng</th><th>Nạp gần nhất</th><th /></tr>
              </thead>
              <tbody>
                {paged.shown.map((r) => {
                  const state = stateOf(r);
                  const b = r.budget;
                  const last = (dated ? r.topups.filter(inRange) : r.topups)[0];
                  return (
                    <tr key={r.id}>
                      <td className="name">
                        <b title={r.name}>{r.name}</b>
                        <small>{r.actId}{!ownOnly && ` · ${r.owners.map((o) => o.name).join(', ')}`}</small>
                        {r.error && <small className="ab-err" title={r.error}>{r.error}</small>}
                      </td>
                      <td data-label="Tình trạng"><Badge state={state} />{r.loading && state !== 'wait' && <ReloadOutlined spin className="ab-spin" />}</td>
                      <td className="num" data-label="Ngân sách">{b ? (b.limit === null ? 'Không giới hạn' : cash(b.limit, r.currency)) : '—'}</td>
                      <td className="num" data-label="Đã chi">{b ? cash(b.spent, r.currency) : '—'}</td>
                      <td className="num" data-label="Còn lại"><b>{b && b.remaining !== null ? cash(b.remaining, r.currency) : '—'}</b></td>
                      <td data-label="Đã dùng"><Meter budget={b} state={state} /></td>
                      <td data-label="Nạp gần nhất">
                        {last ? <span className="ab-last"><b className={last.kind === 'cut' ? 'cut' : ''}>{signed(last.amount, r.currency)}</b><small>{dmyTime(last.at)}</small></span> : '—'}
                      </td>
                      <td><button type="button" onClick={() => setOpen(r.id)}><HistoryOutlined /> Chi tiết</button></td>
                    </tr>
                  );
                })}
                {!paged.total && <tr><td colSpan={8} className="empty">{!data ? 'Đang tải…' : all.length ? 'Không có tài khoản nào khớp bộ lọc.' : 'Chưa có tài khoản Google Ads nào. Thêm ở trang "Tài khoản ads".'}</td></tr>}
              </tbody>
            </table>
            <Pager paged={paged} />
          </section>
        ) : (
          <section className="card table stack ab-table">
            <table>
              <thead>
                <tr><th>Thời gian</th><th>Tài khoản</th><th>Loại</th><th className="num">Số tiền</th><th className="num">Hạn mức sau đó</th><th>Nguồn</th></tr>
              </thead>
              <tbody>
                {history.shown.map((t) => (
                  <tr key={t.key} className="ab-click" onClick={() => setOpen(t.row.id)}>
                    <td data-label="Thời gian">{dmyTime(t.at)}</td>
                    <td className="name"><b title={t.row.name}>{t.row.name}</b><small>{t.row.actId}{!ownOnly && ` · ${t.row.owners.map((o) => o.name).join(', ')}`}</small></td>
                    <td data-label="Loại"><span className={`ab-kind ${t.kind}`}>{KIND[t.kind]}</span></td>
                    <td className="num" data-label="Số tiền"><b>{signed(t.amount, t.row.currency)}</b></td>
                    <td className="num" data-label="Hạn mức sau đó">{cash(t.total, t.row.currency)}</td>
                    <td data-label="Nguồn" className="hint">{t.row.topupSource === 'google' ? 'Google Ads' : 'Công cụ ghi nhận'}</td>
                  </tr>
                ))}
                {!history.total && <tr><td colSpan={6} className="empty">{data ? 'Không có lần nạp nào.' : 'Đang tải…'}</td></tr>}
              </tbody>
            </table>
            <Pager paged={history} />
          </section>
        )}

        <p className="hint">Số liệu lấy từ Google Ads, chi phí có thể trễ vài giờ so với thực tế. Tài khoản trả bằng thẻ (thanh toán tự động) không có mục ngân sách tài khoản.</p>
        <Detail row={detail || null} onClose={() => setOpen(null)} />
      </div>
    </ConfigProvider>
  );
}
