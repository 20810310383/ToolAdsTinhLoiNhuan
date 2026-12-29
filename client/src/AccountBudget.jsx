import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ConfigProvider, Drawer, Tabs } from 'antd';
import {
  CheckCircleOutlined, CloseCircleOutlined, DollarOutlined, EyeInvisibleOutlined, EyeOutlined, HistoryOutlined, MinusCircleOutlined,
  ReloadOutlined, SearchOutlined, WalletOutlined, WarningOutlined,
} from '@ant-design/icons';
import { api, day, money, monthPresets } from './api.js';
import Pager, { usePaged } from './Pager.jsx';
import Pick, { plain } from './Pick.jsx';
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

// Số ngày tính từ ngày nạp đến hôm nay theo giờ Việt Nam.
const ago = (s) => {
  if (!s) return '';
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' });
  const n = Math.round((Date.parse(today) - Date.parse(s.slice(0, 10))) / 86400000);
  return n <= 0 ? 'Hôm nay' : n === 1 ? 'Hôm qua' : `${n} ngày trước`;
};

const spanOf = (hours) => (hours.length ? `${hours[0].hour}h – ${hours.at(-1).hour + 1}h` : 'chưa chi');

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

const sumOf = (list) => list.reduce((sum, t) => sum + t.amount, 0);
/** Các lần nạp (không tính giảm hạn mức) trong một ngày. */
const addedOn = (row, date) => row.topups.filter((t) => t.amount > 0 && t.at.slice(0, 10) === date);
const hourOf = (at) => at.slice(11, 16);
const dm = (date) => dmy(date).slice(0, 5);
/** Mọi từ gõ vào đều phải có (không kể thứ tự, dấu); ID gõ liền hay có gạch đều ra. */
const matches = (r, q) => {
  const text = plain(`${r.name} ${r.actId} ${r.budget?.name || ''} ${r.owners.map((o) => o.name).join(' ')}`);
  const packed = text.replace(/[\s\-_.]+/g, '');
  return plain(q).split(/\s+/).every((word) => text.includes(word) || packed.includes(word.replace(/[-_.]/g, '')));
};

function Stat({ label, value, note, tone }) {
  return (
    <div className={`ab-stat ${tone || ''}`}>
      <span>{label}</span>
      <b>{value}</b>
      {note && <small>{note}</small>}
    </div>
  );
}

/** Cột chi tiêu 24 giờ; danh sách ngay bên dưới là bản đọc số chính xác. */
function HourChart({ hours, currency }) {
  const byHour = new Map(hours.map((h) => [h.hour, h.spent]));
  const max = Math.max(...hours.map((h) => h.spent), 1);
  return (
    <div className="ab-hours" role="img" aria-label="Chi tiêu hôm nay theo giờ">
      <div className="ab-hours-bars">
        {Array.from({ length: 24 }, (_, h) => (
          <span key={h} title={`${h}:00 – ${h + 1}:00: ${cash(byHour.get(h) || 0, currency)}`}>
            {byHour.has(h) && <i style={{ height: `${Math.max(4, (byHour.get(h) / max) * 100)}%` }} />}
          </span>
        ))}
      </div>
      <div className="ab-hours-axis"><span>0h</span><span>6h</span><span>12h</span><span>18h</span><span>24h</span></div>
    </div>
  );
}

function Overview({ row }) {
  const b = row.budget;
  return (
    <>
      <dl className="ab-facts">
        <div><dt>ID tài khoản</dt><dd>{row.actId}</dd></div>
        <div><dt>Người phụ trách</dt><dd>{row.owners.map((o) => o.name).join(', ') || '—'}</dd></div>
        {b && <div><dt>Ngân sách</dt><dd>{b.name || '—'}{b.po ? ` · PO ${b.po}` : ''}</dd></div>}
        {b && <div><dt>Thời gian áp dụng</dt><dd>{dmy(b.start)} → {b.end ? dmy(b.end) : 'không có ngày kết thúc'}</dd></div>}
        <div><dt>Cập nhật lúc</dt><dd>{clock(row.checkedAt)}</dd></div>
      </dl>
      {!b && <p className="hint">Tài khoản này không có mục ngân sách tài khoản (thường là trả bằng thẻ, thanh toán tự động).</p>}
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
    </>
  );
}

function Spending({ row, range }) {
  const { today, days = [], ticks = [], currency } = row;
  const inDay = (date) => !!(range.from || range.to) && (!range.from || date >= range.from) && (!range.to || date <= range.to);
  const max = Math.max(...days.map((d) => d.total), 1);
  const total = days.reduce((sum, d) => sum + d.total, 0);
  return (
    <>
      <h3><DollarOutlined /> Hôm nay</h3>
      {today?.hours.length ? (
        <>
          <p className="ab-lead"><b>{cash(today.total, currency)}</b><span>chi trong khoảng {spanOf(today.hours)}</span></p>
          <HourChart hours={today.hours} currency={currency} />
          <ul className="ab-timeline ab-scroll">
            {[...today.hours].reverse().map(({ hour: h, spent }) => (
              <li key={h}>
                <span><b>{h}:00 – {h + 1}:00</b></span>
                <span className="num"><b>{cash(spent, currency)}</b></span>
              </li>
            ))}
          </ul>
        </>
      ) : <p className="ab-empty">{today ? 'Hôm nay chưa ghi nhận chi tiêu.' : 'Chưa đọc được chi tiêu hôm nay.'}</p>}

      {ticks.length > 0 && (
        <>
          <h3><ReloadOutlined /> Hôm nay theo từng lần cập nhật</h3>
          <ul className="ab-timeline ab-scroll">
            {[...ticks].reverse().map((t) => (
              <li key={t.at}>
                <span><b>{hourOf(t.at)}</b><small>{t.delta === null ? 'lần đọc đầu tiên trong ngày' : `cộng dồn ${cash(t.total, currency)}`}</small></span>
                <span className="num"><b>{t.delta === null ? cash(t.total, currency) : signed(t.delta, currency)}</b></span>
              </li>
            ))}
          </ul>
          <p className="hint">Giờ ghi nhận là lúc công cụ đọc thấy số mới từ Google, không phải đúng lúc tiền bị trừ (Google trễ vài giờ).</p>
        </>
      )}

      <h3><HistoryOutlined /> Theo ngày (tối đa 62 ngày)</h3>
      {days.length ? (
        <>
          <div className="ab-stats">
            <Stat label="Tổng chi" value={cash(total, currency)} />
            <Stat label="Trung bình / ngày có chi" value={cash(Math.round(total / days.length), currency)} note={`${days.length} ngày`} />
          </div>
          <ul className="ab-days">
            {days.map((d) => (
              <li key={d.date} className={inDay(d.date) ? 'on' : ''}>
                <details open={range.from === d.date && range.to === d.date}>
                  <summary>
                    <span><b>{dmy(d.date)}</b><small>{d.from}h – {d.to}h</small></span>
                    <span className="ab-day-bar"><i style={{ width: `${(d.total / max) * 100}%` }} /></span>
                    <b className="num">{cash(d.total, currency)}</b>
                  </summary>
                  {d.hours ? (
                    <ul className="ab-day-hours">
                      {d.hours.map(([h, spent]) => <li key={h}><span>{h}:00 – {h + 1}:00</span><b className="num">{cash(spent, currency)}</b></li>)}
                    </ul>
                  ) : <p className="hint">Chi tiết giờ sẽ có sau lần cập nhật kế tiếp.</p>}
                </details>
              </li>
            ))}
          </ul>
        </>
      ) : <p className="ab-empty">Chưa có dữ liệu chi tiêu.</p>}
    </>
  );
}

function Topups({ row }) {
  const { currency, topups } = row;
  const today = addedOn(row, day(0));
  const added = topups.filter((t) => t.amount > 0);
  const groups = Object.entries(topups.reduce((all, t) => {
    (all[t.at.slice(0, 10)] ||= []).push(t);
    return all;
  }, {}));
  return (
    <>
      <h3><DollarOutlined /> Nạp hôm nay</h3>
      {today.length ? (
        <>
          <p className="ab-lead gain"><b>+{cash(sumOf(today), currency)}</b><span>{today.length} lần nạp</span></p>
          <ul className="ab-timeline">
            {today.map((t, i) => (
              <li key={`${t.at}-${i}`} className={t.kind}>
                <span><b>Lúc {hourOf(t.at)}</b><small>{KIND[t.kind]}</small></span>
                <span className="num"><b>{signed(t.amount, currency)}</b><small>hạn mức: {cash(t.total, currency)}</small></span>
              </li>
            ))}
          </ul>
        </>
      ) : <p className="ab-empty">Hôm nay chưa nạp{added[0] ? `. Lần nạp gần nhất: ${signed(added[0].amount, currency)} lúc ${dmyTime(added[0].at)} (${ago(added[0].at).toLowerCase()}).` : '.'}</p>}

      <h3><HistoryOutlined /> Lịch sử nạp tiền</h3>
      {groups.length ? (
        <>
          <div className="ab-stats">
            <Stat label="Tổng đã nạp" value={cash(sumOf(added), currency)} />
            <Stat label="Số lần nạp" value={added.length} />
          </div>
          {groups.map(([date, list]) => (
            <section key={date} className="ab-group">
              <h4><span>{dmy(date)}</span><small>{ago(date)}</small></h4>
              <ul className="ab-timeline">
                {list.map((t, i) => (
                  <li key={`${t.at}-${i}`} className={t.kind}>
                    <span><b>{KIND[t.kind]}</b><small>lúc {hourOf(t.at)}</small></span>
                    <span className="num"><b>{signed(t.amount, currency)}</b><small>hạn mức: {cash(t.total, currency)}</small></span>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </>
      ) : <p className="ab-empty">Chưa có lần nạp nào được ghi nhận.</p>}
      {groups.length > 0 && row.topupSource === 'observed' && (
        <p className="hint">Google không trả lịch sử cho tài khoản này, nên đây là các lần công cụ tự ghi lại. Giờ hiển thị là giờ công cụ phát hiện hạn mức thay đổi (lần đầu lấy ngày bắt đầu ngân sách).</p>
      )}
    </>
  );
}

function Detail({ row, range, tab, onTab, onClose }) {
  const state = row && stateOf(row);
  const b = row?.budget;
  return (
    <Drawer
      open={!!row} onClose={onClose} width="min(640px, 100vw)"
      title={row && <span className="ab-title"><b>{row.name}</b><small>ID {row.actId} · cập nhật {clock(row.checkedAt)}</small></span>}
      extra={row && <Badge state={state} />}
    >
      {row && (
        <div className="ab-detail">
          {row.error && <p className="notice error">{row.error}</p>}
          <div className="ab-hero">
            <div className="ab-stats three">
              <Stat label="Còn lại" tone="main" value={b && b.remaining !== null ? cash(b.remaining, row.currency) : '—'} />
              <Stat label="Tổng chi tiêu" value={b ? cash(b.spent, row.currency) : '—'} />
              <Stat label="Tổng ngưỡng" value={b ? (b.limit === null ? 'Không giới hạn' : cash(b.limit, row.currency)) : '—'} />
            </div>
            {b && <Meter budget={b} state={state} />}
          </div>
          <Tabs
            activeKey={tab} onChange={onTab}
            items={[
              { key: 'spend', label: 'Chi tiêu', children: <Spending row={row} range={range} /> },
              { key: 'topup', label: `Nạp tiền (${row.topups.length})`, children: <Topups row={row} /> },
              { key: 'info', label: 'Thông tin', children: <Overview row={row} /> },
            ]}
          />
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
  const canExclude = !!data?.canExclude;
  const ownOnly = data?.ownOnly;
  const owners = useMemo(() => [...new Map((data?.rows || []).flatMap((r) => r.owners.map((o) => [o.id, o.name])))].sort((a, b) => a[1].localeCompare(b[1], 'vi')), [data]);

  const set = (key, value) => { setFilter((f) => ({ ...f, [key]: value })); paged.reset(); history.reset(); };
  const inRange = (t) => (!filter.from || t.at.slice(0, 10) >= filter.from) && (!filter.to || t.at.slice(0, 10) <= filter.to);
  const dated = filter.from || filter.to;

  const single = filter.from && filter.from === filter.to ? filter.from : '';
  const period = single ? `ngày ${dm(single)}` : 'trong khoảng';
  const periodText = single ? dmy(single) : `${filter.from ? dmy(filter.from) : '…'} – ${dmy(filter.to || day(0))}`;
  // Chi tiêu của một tài khoản: hôm nay, hoặc cộng các ngày nằm trong bộ lọc. null là chưa đọc được.
  const spendOf = (r) => {
    if (!dated) return r.today;
    if (!r.today && !r.days?.length) return null;
    const list = (r.days || []).filter((d) => inRange({ at: d.date }));
    return { total: list.reduce((sum, d) => sum + d.total, 0), list };
  };
  const spendNote = (s) => {
    if (!dated) return spanOf(s.hours);
    if (!s.list.length) return 'không chi';
    return single ? `${s.list[0].from}h – ${s.list[0].to}h` : `${s.list.length} ngày có chi`;
  };

  const rows = all
    .filter((r) => !filter.q.trim() || matches(r, filter.q))
    .filter((r) => !filter.owner || r.owners.some((o) => o.id === filter.owner))
    .filter((r) => !filter.state || stateOf(r) === filter.state);

  // Tài khoản bị bỏ tính vẫn hiện trong bảng và lịch sử, chỉ không cộng vào số nào.
  const counted = rows.filter((r) => !r.excluded);
  const skipped = rows.length - counted.length;
  const skippedNote = skipped ? ` · không tính ${skipped}` : '';
  const toggleExclude = async (row) => {
    const excluded = !row.excluded;
    const apply = (value) => setData((d) => d && { ...d, rows: d.rows.map((r) => (r.actId === row.actId ? { ...r, excluded: value } : r)) });
    apply(excluded);
    try {
      await api(`/account-budgets/${encodeURIComponent(row.actId)}/excluded`, { method: 'PUT', body: { excluded } });
      setError('');
    } catch (err) {
      apply(!excluded);
      setError(err.message);
    }
  };

  const order = {
    pct: (r) => r.budget?.pct ?? -1,
    remaining: (r) => (r.budget?.remaining === null || r.budget?.remaining === undefined ? -Infinity : -r.budget.remaining),
    spent: (r) => (dated ? spendOf(r)?.total : r.budget?.spent) ?? -1,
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

  const active = counted.filter((r) => r.budget);
  const nearly = counted.filter((r) => ['low', 'out'].includes(stateOf(r))).length;
  const added = topups.filter((t) => t.amount > 0 && !t.row.excluded);

  // Số tổng cộng mọi tài khoản đang lọc, không chỉ trang đang xem.
  const summed = sorted.filter((r) => !r.excluded);
  const budgets = summed.filter((r) => r.budget);
  const unlimited = budgets.filter((r) => r.budget.limit === null).length;
  const addedToday = summed.flatMap((r) => addedOn(r, day(0)).map((t) => ({ currency: r.currency, amount: t.amount })));
  const sumOfRows = (list, pick) => totals(list, pick).join(' · ') || '—';
  const sums = [
    [dated ? `Đã chi ${period}` : 'Đã chi trong ngày', sumOfRows(summed, (r) => spendOf(r)?.total)],
    ['Tổng chi tiêu', sumOfRows(budgets, (r) => r.budget.spent)],
    ['Còn lại', sumOfRows(budgets, (r) => r.budget.remaining)],
    ['Tổng ngưỡng', sumOfRows(budgets, (r) => r.budget.limit)],
  ];
  const shownAdds = dated ? added.map((t) => ({ currency: t.row.currency, amount: t.amount })) : addedToday;
  const todaySum = shownAdds.length ? `+${totals(shownAdds, (t) => t.amount).join(' · +')}` : '';
  const addLabel = dated ? `Nạp ${period}` : 'Hôm nay nạp';
  const noAddLabel = dated ? `Không nạp ${period}` : 'Hôm nay chưa nạp';
  const spenders = summed.filter((r) => spendOf(r)?.total > 0).length;
  const unlimitedNote = unlimited > 0 ? `Chưa gồm ${unlimited} tk không giới hạn` : '';

  // Điện thoại không có tiêu đề cột nên tổng hiện thành thanh phía trên; máy tính dùng hàng tổng trong bảng.
  const sumBar = () => (
    <div className="date-bar-in ab-sum">
      <span className="date-bar-day">TỔNG</span>
      <span className="date-bar-sub">{summed.length} tài khoản{skippedNote}</span>
      <span className="date-bar-stats">
        {sums.map(([label, value]) => <span key={label}>{label} <b>{value}</b></span>)}
        {todaySum ? <span>{addLabel} <b className="gain">{todaySum}</b></span> : <span>{noAddLabel}</span>}
        {unlimitedNote && <span>{unlimitedNote}</span>}
      </span>
    </div>
  );

  const quick = [...[['Hôm nay', 0, 0], ['Hôm qua', -1, -1], ['7 ngày', -6, 0], ['30 ngày', -29, 0]].map(([l, a, b]) => [l, day(a), day(b)]), ...monthPresets()];
  const latest = all.reduce((max, r) => (r.checkedAt > max ? r.checkedAt : max), '');
  const detail = open && all.find((r) => r.id === open.id);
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
          {dated ? (
            <>
              <Tile label={`Đã chi ${period}`} Icon={DollarOutlined} values={totals(counted, (r) => spendOf(r)?.total)} note={`${periodText} · ${spenders} tài khoản có chi`} />
              <Tile label={`Đã nạp ${period}`} Icon={WalletOutlined} values={added.length ? totals(shownAdds, (t) => t.amount) : [cash(0, 'VND')]} note={`${added.length} lần nạp`} />
            </>
          ) : (
            <>
              <Tile label="Tổng ngân sách" Icon={WalletOutlined} values={totals(active, (r) => r.budget.limit)} note={`${active.length} tài khoản có ngân sách`} />
              <Tile label="Đã chi tiêu" Icon={DollarOutlined} values={totals(active, (r) => r.budget.spent)} />
            </>
          )}
          <Tile label={dated ? 'Còn lại (hiện tại)' : 'Còn lại'} Icon={CheckCircleOutlined} values={totals(active, (r) => r.budget.remaining)} />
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
          <label>Từ ngày<input type="date" value={filter.from} max={filter.to || day(0)} onChange={(e) => set('from', e.target.value)} /></label>
          <label>Đến ngày<input type="date" value={filter.to} min={filter.from} max={day(0)} onChange={(e) => set('to', e.target.value)} /></label>
          <div className="actions">
            <div className="chips">
              {quick.map(([label, a, b]) => (
                <button type="button" key={label} className={filter.from === a && filter.to === b ? 'active' : ''}
                  onClick={() => { set('from', a); set('to', b); }}>{label}</button>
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
          <div>
            {sorted.length > 0 && sumBar()}
            <section className="card table stack ab-table">
              <table>
                <thead>
                  {sorted.length > 0 && (
                    <tr className="ab-total">
                      <th colSpan={3}>Tổng <span>{summed.length} tài khoản{skippedNote}</span></th>
                      {sums.map(([label, value], i) => (
                        <th key={label} className="num">{value}{i === 3 && unlimitedNote && <small>{unlimitedNote}</small>}</th>
                      ))}
                      <th>{todaySum ? <>{todaySum}<small>{addLabel}</small></> : <small>{noAddLabel}</small>}</th>
                      <th />
                    </tr>
                  )}
                  <tr><th className="ab-stt">STT</th><th>Tài khoản</th><th>Tình trạng</th><th className="num">{sums[0][0]}</th><th className="num">Tổng chi tiêu</th><th className="num">Còn lại</th><th className="num">Tổng ngưỡng</th><th>Nạp gần nhất</th><th /></tr>
                </thead>
                <tbody>
                  {paged.shown.map((r, index) => {
                    const state = stateOf(r);
                    const b = r.budget;
                    // Khoảng đang lọc không có lần nạp thì vẫn hiện lần nạp gần nhất.
                    const last = (dated && r.topups.find(inRange)) || r.topups[0];
                    const todayAdds = dated ? r.topups.filter((t) => t.amount > 0 && inRange(t)) : addedOn(r, day(0));
                    const spend = spendOf(r);
                    const tick = !dated && r.ticks?.findLast((t) => t.delta !== null);
                    const show = (tab) => setOpen({ id: r.id, tab });
                    return (
                      <tr key={r.id} className={r.excluded ? 'ab-off' : ''}>
                        <td className="ab-stt">{(paged.current - 1) * paged.size + index + 1}</td>
                        <td className="name">
                          <b title={r.name}>{r.name}</b>
                          <small>{r.actId}{!ownOnly && ` · ${r.owners.map((o) => o.name).join(', ')}`}</small>
                          {r.excluded && <span className="ab-off-tag"><EyeInvisibleOutlined /> Không tính vào tổng</span>}
                          {r.error && <small className="ab-err" title={r.error}>{r.error}</small>}
                        </td>
                        <td data-label="Tình trạng"><Badge state={state} />{r.loading && state !== 'wait' && <ReloadOutlined spin className="ab-spin" />}</td>
                        <td className="num" data-label={sums[0][0]}>
                          {spend ? (
                            <button type="button" className="ab-cell num" title="Xem chi tiêu theo ngày, giờ" onClick={() => show('spend')}>
                              <b>{cash(spend.total, r.currency)}</b><small>{spendNote(spend)}</small>
                              {tick && <em className="on">{hourOf(tick.at)} cập nhật {signed(tick.delta, r.currency)}</em>}
                            </button>
                          ) : '—'}
                        </td>
                        <td className="num" data-label="Tổng chi tiêu">
                          {b ? (
                            <button type="button" className="ab-cell num" title="Xem chi tiêu theo ngày, giờ" onClick={() => show('spend')}>
                              <b>{cash(b.spent, r.currency)}</b><small>{b.pct === null ? 'xem chi tiết' : `${Math.round(b.pct)}% ngưỡng`}</small>
                            </button>
                          ) : '—'}
                        </td>
                        <td className="num" data-label="Còn lại"><b>{b && b.remaining !== null ? cash(b.remaining, r.currency) : '—'}</b></td>
                        <td className="num" data-label="Tổng ngưỡng">{b ? (b.limit === null ? 'Không giới hạn' : cash(b.limit, r.currency)) : '—'}</td>
                        <td data-label="Nạp gần nhất">
                          {last ? (
                            <button type="button" className="ab-cell" title="Xem các lần nạp" onClick={() => show('topup')}>
                              <b className={last.kind === 'cut' ? 'cut' : 'add'}>{signed(last.amount, r.currency)}</b>
                              <small>{KIND[last.kind]} · {dmyTime(last.at)} · {ago(last.at)}</small>
                              <em className={todayAdds.length ? 'on' : ''}>{todayAdds.length ? `${dated ? (single ? `Ngày ${dm(single)}` : 'Trong khoảng') : 'Hôm nay'} +${cash(sumOf(todayAdds), r.currency)} · ${dated && !single ? `${todayAdds.length} lần` : todayAdds.map((t) => hourOf(t.at)).join(', ')}` : noAddLabel}</em>
                            </button>
                          ) : '—'}
                        </td>
                        <td className="ab-acts">
                          <button type="button" onClick={() => show('spend')}><HistoryOutlined /> Chi tiết</button>
                          {canExclude && (
                            <button type="button" className={r.excluded ? 'on' : ''} title={r.excluded ? 'Tính lại vào tổng' : 'Bỏ khỏi các số tổng (vẫn hiện trong bảng)'} onClick={() => toggleExclude(r)}>
                              {r.excluded ? <><EyeOutlined /> Tính lại</> : <><EyeInvisibleOutlined /> Bỏ tính</>}
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                  {!paged.total && <tr><td colSpan={9} className="empty">{!data ? 'Đang tải…' : all.length ? 'Không có tài khoản nào khớp bộ lọc.' : 'Chưa có tài khoản Google Ads nào. Thêm ở trang "Tài khoản ads".'}</td></tr>}
                </tbody>
              </table>
              <Pager paged={paged} />
            </section>
          </div>
        ) : (
          <section className="card table stack ab-table">
            <table>
              <thead>
                <tr><th className="ab-stt">STT</th><th>Thời gian</th><th>Tài khoản</th><th>Loại</th><th className="num">Số tiền</th><th className="num">Hạn mức sau đó</th><th>Nguồn</th></tr>
              </thead>
              <tbody>
                {history.shown.map((t, index) => (
                  <tr key={t.key} className={t.row.excluded ? 'ab-click ab-off' : 'ab-click'} onClick={() => setOpen({ id: t.row.id, tab: 'topup' })}>
                    <td className="ab-stt">{(history.current - 1) * history.size + index + 1}</td>
                    <td data-label="Thời gian">{dmyTime(t.at)}</td>
                    <td className="name"><b title={t.row.name}>{t.row.name}</b><small>{t.row.actId}{!ownOnly && ` · ${t.row.owners.map((o) => o.name).join(', ')}`}</small>{t.row.excluded && <span className="ab-off-tag"><EyeInvisibleOutlined /> Không tính vào tổng</span>}</td>
                    <td data-label="Loại"><span className={`ab-kind ${t.kind}`}>{KIND[t.kind]}</span></td>
                    <td className="num" data-label="Số tiền"><b>{signed(t.amount, t.row.currency)}</b></td>
                    <td className="num" data-label="Hạn mức sau đó">{cash(t.total, t.row.currency)}</td>
                    <td data-label="Nguồn" className="hint">{t.row.topupSource === 'google' ? 'Google Ads' : 'Công cụ ghi nhận'}</td>
                  </tr>
                ))}
                {!history.total && <tr><td colSpan={7} className="empty">{data ? 'Không có lần nạp nào.' : 'Đang tải…'}</td></tr>}
              </tbody>
            </table>
            <Pager paged={history} />
          </section>
        )}

        <p className="hint">Số liệu lấy từ Google Ads, chi phí có thể trễ vài giờ so với thực tế. Tài khoản trả bằng thẻ (thanh toán tự động) không có mục ngân sách tài khoản.</p>
        <Detail row={detail || null} range={filter} tab={open?.tab} onTab={(tab) => setOpen({ ...open, tab })} onClose={() => setOpen(null)} />
      </div>
    </ConfigProvider>
  );
}
