import { useEffect, useState } from 'react';
import { Segmented, Tooltip } from 'antd';
import { ArrowDownOutlined, ArrowUpOutlined, QuestionCircleOutlined } from '@ant-design/icons';
import { api, money, readLocal, writeLocal } from './api.js';
import Pager, { usePaged } from './Pager.jsx';
import StickyScrollX from './StickyScrollX';

const stamp = (at) => new Date(at).toLocaleString('vi-VN', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
const viDay = (d) => d.split('-').reverse().slice(0, 2).join('/');
const percent = (v) => `${v > 0 ? '+' : ''}${Math.round(v * 100)}%`;

const VERDICT = {
  good: ['good', 'Tốt hơn'],
  same: ['same', 'Giữ được giá'],
  bad: ['bad', 'Xấu đi'],
  waiting: ['none', 'Chờ đủ ngày'],
  nodata: ['none', 'Thiếu dữ liệu'],
};

function Side({ label, side }) {
  return (
    <td data-label={label} className="num">
      <b>{side.cost === null ? '—' : money(side.cost)}</b>
      <small className="be-sub">{money(side.spend)} · {money(side.leads)} lead</small>
    </td>
  );
}

function Bucket({ b }) {
  const tone = b.change === null ? '' : b.change > 0.1 ? 'loss' : 'gain';
  return (
    <div className={`kpi ${tone}`}>
      <span>{b.label}</span>
      <b>{b.change === null ? '—' : percent(b.change)}</b>
      <small>{b.total ? `giá số ${money(b.before)} → ${money(b.after)}` : 'chưa có lần nào đủ dữ liệu'}</small>
      {b.total > 0 && (
        <>
          <span className="be-bar">
            {['good', 'same', 'bad'].map((k) => b[k] > 0 && <i key={k} className={k} style={{ flex: b[k] }} />)}
          </span>
          <small>{b.total} lần: {b.good} tốt hơn · {b.same} giữ giá · {b.bad} xấu đi</small>
        </>
      )}
    </div>
  );
}

export default function BudgetEffect() {
  const [filter, setFilter] = useState(() => ({ days: 1, lookback: 14, ...readLocal('budgetEffect') }));
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const rows = data?.rows || [];
  const paged = usePaged(rows, 20);

  useEffect(() => {
    let alive = true;
    setData(null);
    setError('');
    writeLocal('budgetEffect', filter);
    api(`/budget-effect?days=${filter.days}&lookback=${filter.lookback}`)
      .then((d) => alive && setData(d))
      .catch((e) => alive && setError(e.message));
    return () => { alive = false; };
  }, [filter]);

  const set = (patch) => { setFilter((f) => ({ ...f, ...patch })); paged.reset(); };

  return (
    <>
      <section className="card filters be-filters">
        <label>So sánh mỗi bên
          <Segmented value={filter.days} onChange={(days) => set({ days })} options={[{ value: 1, label: '1 ngày' }, { value: 2, label: '2 ngày' }]} />
        </label>
        <label>Lần đổi trong
          <Segmented value={filter.lookback} onChange={(lookback) => set({ lookback })} options={[{ value: 14, label: '14 ngày' }, { value: 30, label: '30 ngày' }]} />
        </label>
        <p className="be-note">
          Không tính ngày đổi. Giá số = chi tiêu ÷ lead × 1,111.
          <Tooltip title="Lệch trong ±10% coi là giữ được giá. Lần nào có đổi ngân sách chen vào khoảng so sánh thì vẫn hiện trong bảng nhưng không đưa vào 4 ô tổng hợp.">
            <QuestionCircleOutlined />
          </Tooltip>
        </p>
      </section>
      {error && <p className="notice error">{error}</p>}
      {data && <section className="care-kpis">{data.summary.map((b) => <Bucket key={b.key} b={b} />)}</section>}

      <section className="card table stack be-table">
        <table>
          <thead>
            <tr><th>Lúc đổi</th><th>Nhóm / chiến dịch</th><th>Mã SP</th><th className="num">Ngân sách/ngày</th><th className="num">Giá số trước</th><th className="num">Giá số sau</th><th className="num">Hòa vốn</th><th>Kết quả</th></tr>
          </thead>
          <tbody>
            {paged.shown.map((r) => {
              const [tone, text] = VERDICT[r.status];
              const loss = r.breakeven !== null && r.status !== 'waiting' && r.after.spend > 0 && (r.after.cost === null || r.after.cost > r.breakeven);
              return (
                <tr key={r.id}>
                  <td data-label="Lúc đổi">{stamp(r.at)}<small className="be-sub">{[r.by, r.times > 1 && `${r.times} lần trong ngày`].filter(Boolean).join(' · ')}</small></td>
                  <td data-label="Nhóm / chiến dịch" className="be-name">
                    <span className={`chip ${r.platform === 'google' ? 'gg' : 'fb'}`}>{r.platform === 'google' ? 'Google' : 'Meta'}</span> {r.name}
                    <small className="be-sub">{[r.level === 'campaign' ? 'Chiến dịch' : r.campaignName, r.accountName].filter(Boolean).join(' · ')}</small>
                  </td>
                  <td data-label="Mã SP">{r.code ? <span className="chip">{r.code}</span> : <em>chưa rõ</em>}</td>
                  <td data-label="Ngân sách/ngày" className="num">
                    {money(r.from)} → <b>{money(r.to)}</b>
                    <small className={`be-sub ${r.pct > 0 ? 'up' : 'down'}`}>{r.pct > 0 ? <ArrowUpOutlined /> : <ArrowDownOutlined />} {percent(r.pct)}</small>
                  </td>
                  <Side label="Giá số trước" side={r.before} />
                  {r.status === 'waiting'
                    ? <td data-label="Giá số sau" className="num muted">có số ngày {viDay(r.readyOn)}</td>
                    : <Side label="Giá số sau" side={r.after} />}
                  <td data-label="Hòa vốn" className="num">{r.breakeven === null ? '—' : money(r.breakeven)}{loss && <small className="be-sub down">đang vượt</small>}</td>
                  <td data-label="Kết quả">
                    <span className={`pill ${tone}`}>{text}{r.change !== null && ` ${percent(r.change)}`}</span>
                    {r.mixed && <small className="be-sub">có đổi chen giữa</small>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {!rows.length && !error && <p className="muted be-empty">{data ? 'Chưa ghi nhận lần đổi ngân sách nào trong khoảng này.' : 'Đang tải…'}</p>}
      </section>
      <StickyScrollX />
      {rows.length > 0 && <Pager paged={paged} />}
    </>
  );
}
