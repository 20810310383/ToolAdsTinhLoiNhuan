import { useEffect, useState } from 'react';
import { Segmented } from 'antd';
import { ArrowDownOutlined, ArrowRightOutlined, ArrowUpOutlined, ClockCircleOutlined, InfoCircleOutlined } from '@ant-design/icons';
import { api, money, readLocal, writeLocal } from './api.js';
import Pager, { usePaged } from './Pager.jsx';

const PEEK = 2; // số lần đổi hiện sẵn của mỗi nhóm

const vnDate = (ms) => new Date(ms + 7 * 3600000).toISOString().slice(0, 10);
const stamp = (at) => new Date(at).toLocaleString('vi-VN', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Ho_Chi_Minh' });
const percent = (v) => `${Math.round(Math.abs(v) * 100)}%`;
const lasted = (hours) => {
  if (hours < 1) return 'chưa đến 1 giờ';
  const d = Math.floor(hours / 24);
  return [d && `${d} ngày`, hours % 24 && `${hours % 24} giờ`].filter(Boolean).join(' ');
};
const done = (r) => ['good', 'same', 'bad'].includes(r.status);

function verdict(r) {
  if (r.status === 'good') return ['good', `Rẻ hơn ${percent(r.change)}`];
  if (r.status === 'same') return ['same', 'Gần như cũ'];
  if (r.status === 'bad') return ['bad', r.change === null ? 'Tệ hơn: không ra lead nào' : `Đắt hơn ${percent(r.change)}`];
  if (r.status === 'waiting') return ['none', 'Đang theo dõi'];
  return ['none', 'Không so được'];
}

const REASONS = {
  samehour: 'Đổi ngân sách nhiều lần trong cùng một giờ nên không tách số được.',
  nohour: 'Chưa có số theo giờ cho khoảng này.',
  nobefore: 'Trước khi đổi không tiêu tiền.',
  nolead: 'Trước khi đổi không có lead nào để so.',
  noafter: 'Sau khi đổi không tiêu tiền.',
  nospend: 'Từ lúc đổi đến giờ chưa tiêu tiền.',
  few: 'Chưa có lead, nhưng tiêu còn ít nên chưa kết luận được.',
};

/** Câu giải thích dưới mỗi lần đổi: vì sao chưa/không có kết quả, có đáng tin không, lỗ hay lãi. */
function notes(r) {
  const out = [];
  if (REASONS[r.reason]) out.push(REASONS[r.reason]);
  if (done(r) && r.change !== null && (r.after.hours < 12 || r.after.leads < 3 || r.before.leads < 3)) out.push('Còn ít số liệu, chưa chắc chắn.');
  if (done(r) && r.breakeven !== null && r.after.spend > 0) {
    const loss = r.after.cost === null || r.after.cost > r.breakeven;
    out.push(<b key="be" className={loss ? 'down' : 'up'}>{loss ? 'Giá số sau đổi cao hơn hòa vốn: đang lỗ.' : 'Giá số sau đổi vẫn dưới hòa vốn: còn lãi.'}</b>);
  }
  return out;
}

function Side({ title, range, side, pending }) {
  let value = 'Không chạy';
  if (side.missing) value = 'Thiếu số';
  else if (!side.hours && !pending) value = '—';
  else if (side.cost !== null) value = `${money(side.cost)}đ`;
  else if (side.spend) value = 'Chưa có lead';
  else if (pending) value = 'Chưa tiêu';
  const priced = !side.missing && side.cost !== null;
  return (
    <div className={`be-side ${pending ? 'pending' : ''}`}>
      <span><strong>{title}</strong> · {lasted(side.hours)}</span>
      <b>{value}{priced && <em> / lead</em>}</b>
      {!side.missing && side.spend > 0 && <small>tiêu {money(side.spend)}đ, được {money(side.leads)} lead</small>}
      <small>{range}</small>
    </div>
  );
}

function Change({ r }) {
  const [tone, text] = verdict(r);
  const up = r.pct > 0;
  const waiting = r.status === 'waiting';
  const lines = notes(r);
  return (
    <li className={`be-change ${tone}`}>
      <div className="be-what">
        <b className={up ? 'up' : 'down'}>{up ? <ArrowUpOutlined /> : <ArrowDownOutlined />} {up ? 'Tăng' : 'Giảm'} ngân sách {percent(r.pct)}</b>
        <span>{money(r.from)}đ → <strong>{money(r.to)}đ</strong> mỗi ngày</span>
        <small>{[`lúc ${stamp(r.at)}`, r.by].filter(Boolean).join(' · ')}</small>
      </div>
      <div className="be-compare">
        <Side title="Trước" side={r.before} range={`${stamp(r.before.from)} → ${stamp(r.before.to)}`} />
        <ArrowRightOutlined className="be-arrow" />
        <Side title="Sau" side={r.after} pending={waiting} range={`${stamp(r.after.from)} → ${r.running ? 'hiện tại' : `${stamp(r.after.to)} (đổi tiếp)`}`} />
      </div>
      <span className={`pill ${tone}`}>{waiting && <ClockCircleOutlined />} {text}{r.running && done(r) && <small> · tạm tính</small>}</span>
      {lines.length > 0 && <p className="be-why">{lines.map((line, i) => <span key={i}>{line} </span>)}</p>}
    </li>
  );
}

function Group({ group }) {
  const [open, setOpen] = useState(false);
  const head = group.list[0];
  const shown = open ? group.list : group.list.slice(0, PEEK);
  const hidden = group.list.length - PEEK;
  const kind = head.level === 'campaign' ? 'chiến dịch' : 'nhóm';
  return (
    <section className="card be-group">
      <header>
        <div>
          <h3><span className={`chip ${head.platform === 'google' ? 'gg' : 'fb'}`}>{head.platform === 'google' ? 'Google' : 'Meta'}</span> {head.level === 'campaign' ? 'Chiến dịch' : 'Nhóm'} {head.name}</h3>
          <p>{[head.level !== 'campaign' && head.campaignName, head.accountName].filter(Boolean).join(' · ')}</p>
        </div>
        <ul>
          <li>ID {kind} <b className="be-id">{head.objectId}</b></li>
          <li>Mã SP <b>{head.code || 'chưa rõ'}</b></li>
          {head.breakeven !== null && <li>Giá số hòa vốn <b>{money(head.breakeven)}đ</b></li>}
        </ul>
      </header>
      <ol>{shown.map((r) => <Change key={r.id} r={r} />)}</ol>
      {hidden > 0 && (
        <button type="button" className="be-more" onClick={() => setOpen(!open)}>
          {open ? 'Thu gọn' : `Xem thêm ${hidden} lần đổi cũ hơn`}
        </button>
      )}
    </section>
  );
}

function Bucket({ b }) {
  const tone = b.change === null ? '' : b.change > 0.1 ? 'loss' : 'gain';
  const word = b.change === null ? '—' : Math.abs(b.change) <= 0.1 ? 'Gần như cũ' : `${b.change > 0 ? 'Đắt' : 'Rẻ'} hơn ${percent(b.change)}`;
  return (
    <div className={`kpi ${tone}`}>
      <span>{b.label}</span>
      <b>{word}</b>
      <small>{b.total ? `giá số ${money(b.before)}đ → ${money(b.after)}đ` : 'chưa có lần nào'}</small>
      {b.total > 0 && (
        <>
          <span className="be-bar">
            {['good', 'same', 'bad'].map((k) => b[k] > 0 && <i key={k} className={k} style={{ flex: b[k] }} />)}
          </span>
          <small>{b.total} lần: {b.good} rẻ hơn · {b.same} như cũ · {b.bad} đắt hơn</small>
        </>
      )}
    </div>
  );
}

/** Một câu tóm tắt đầu trang: có bao nhiêu lần đổi, kết quả ra sao. */
function Overview({ rows }) {
  const finished = rows.filter(done);
  const waiting = rows.filter((r) => r.status === 'waiting').length;
  const count = (status) => finished.filter((r) => r.status === status).length;
  return (
    <p className="be-overview">
      <b>{rows.length} lần đổi ngân sách.</b>{' '}
      {finished.length
        ? <>So được {finished.length} lần: <b className="up">{count('good')} rẻ hơn</b>, {count('same')} như cũ, <b className="down">{count('bad')} đắt hơn</b>.</>
        : 'Chưa lần nào so được.'}
      {waiting > 0 && <> {waiting} lần đang theo dõi.</>}
    </p>
  );
}

export default function BudgetEffect() {
  const [filter, setFilter] = useState(() => ({
    days: readLocal('budgetEffect')?.days === 2 ? 2 : 1,
    from: vnDate(Date.now() - 13 * 86400000),
    to: vnDate(Date.now()),
  }));
  const [view, setView] = useState('all');
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const rows = data?.rows || [];
  const groups = [];
  const byKey = new Map();
  for (const r of rows) {
    if ((view === 'done' && !done(r)) || (view === 'waiting' && r.status !== 'waiting')) continue;
    if (!byKey.has(r.key)) {
      byKey.set(r.key, { key: r.key, list: [] });
      groups.push(byKey.get(r.key));
    }
    byKey.get(r.key).list.push(r);
  }
  const paged = usePaged(groups, 10);

  useEffect(() => {
    let alive = true;
    setData(null);
    setError('');
    writeLocal('budgetEffect', { days: filter.days });
    if (!filter.from || !filter.to) return undefined; // đang gõ dở ngày
    api(`/budget-effect?days=${filter.days}&from=${filter.from}&to=${filter.to}`)
      .then((d) => alive && setData(d))
      .catch((e) => alive && setError(e.message));
    return () => { alive = false; };
  }, [filter]);

  const set = (patch) => { setFilter((f) => ({ ...f, ...patch })); paged.reset(); };

  return (
    <>
      <section className="card filters be-filters">
        <label>Đổi từ ngày
          <input type="date" value={filter.from} max={filter.to} onChange={(e) => set({ from: e.target.value })} />
        </label>
        <label>Đến ngày
          <input type="date" value={filter.to} min={filter.from} onChange={(e) => set({ to: e.target.value })} />
        </label>
        <label>So với trước khi đổi
          <Segmented value={filter.days} onChange={(v) => set({ days: v })} options={[{ value: 1, label: 'Tối đa 1 ngày' }, { value: 2, label: '2 ngày' }]} />
        </label>
        <label>Hiển thị
          <Segmented value={view} onChange={(v) => { setView(v); paged.reset(); }} options={[{ value: 'all', label: 'Tất cả' }, { value: 'done', label: 'Có kết quả' }, { value: 'waiting', label: 'Đang theo dõi' }]} />
        </label>
      </section>

      <p className="be-guide">
        <InfoCircleOutlined />
        <span>Mỗi lần đổi ngân sách được tính riêng, đến từng giờ. <b>Sau</b>: từ lúc đổi đến lần đổi kế tiếp (chưa đổi nữa thì đến hiện tại). <b>Trước</b>: tối đa {filter.days} ngày ngay trước lúc đổi. <b>Giá số</b> = chi tiêu ÷ lead × 1,111 (Facebook) hoặc × 1,125 (Google), càng thấp càng tốt.</span>
      </p>

      {error && <p className="notice error">{error}</p>}
      {rows.length > 0 && <Overview rows={rows} />}
      {data?.summary.some((b) => b.total > 0) && <section className="care-kpis">{data.summary.map((b) => <Bucket key={b.key} b={b} />)}</section>}

      {paged.shown.map((g) => <Group key={g.key} group={g} />)}
      {!groups.length && !error && (
        <p className="card muted be-empty">
          {!data ? (filter.from && filter.to ? 'Đang tải…' : 'Chọn đủ hai ngày để xem.') : rows.length ? 'Không có lần đổi nào thuộc mục này.' : 'Không có lần đổi ngân sách nào trong khoảng ngày này.'}
        </p>
      )}
      {groups.length > 0 && <Pager paged={paged} sizes={[10, 20, 30, 50]} />}
    </>
  );
}
