import { useEffect, useState } from 'react';
import { CheckCircleOutlined, DeleteOutlined, GlobalOutlined, InfoCircleOutlined, PhoneOutlined, StopOutlined, WarningOutlined } from '@ant-design/icons';
import { Checkbox, Drawer, Empty, Modal, Popover, Tabs, Tag } from 'antd';
import { api } from './api.js';

// Con số trong phần giải thích phải khớp với server/src/spam.js
export function SpamRules() {
  const content = (
    <div className="spam-rules">
      <p className="spam-rules-head"><Tag color="warning">Nghi spam</Tag> Chỉ gắn nhãn, <b>vẫn tính lead</b></p>
      <ul>
        <li><b>Cụm số giống nhau:</b> từ 3 số khác nhau trùng 7 chữ số đầu, đặt trong 2 ngày liền.</li>
        <li><b>Đặt dồn:</b> một số đặt từ 4 đơn trở lên trong 1 ngày.</li>
      </ul>
      <p className="spam-rules-head"><Tag color="error">Đơn phá</Tag> <b>Không tính lead</b></p>
      <ul>
        <li>SĐT hoặc IP nằm trong danh sách đen, cả đơn cũ lẫn đơn mới. Chỉ bạn hoặc quản lý đưa vào, hệ thống không tự chặn.</li>
      </ul>
      <p className="spam-rules-head"><WarningOutlined className="spam-warn-icon" /> <b>Cảnh báo cùng IP</b></p>
      <ul>
        <li>Đơn dùng chung IP với số đã bị chặn. Vẫn tính lead, bạn tự quyết có chặn IP không.</li>
      </ul>
      <p className="hint">Người phá dùng các số khác hẳn nhau thì hệ thống không tự nhận ra, cần chặn tay. Đơn luôn được lưu, gỡ chặn là tính lại.</p>
    </div>
  );
  return (
    <Popover content={content} title="Luật phát hiện spam" trigger="click" placement="bottom" zIndex={1100}>
      <button type="button" className="spam-rules-btn"><InfoCircleOutlined /> Luật phát hiện</button>
    </Popover>
  );
}

export const SPAM_REASONS = {
  blacklist: { label: 'SĐT bị chặn', color: 'red', note: 'Số này nằm trong danh sách đen.' },
  ip: { label: 'IP bị chặn', color: 'volcano', note: 'Đơn gửi từ IP nằm trong danh sách đen.' },
  cluster: { label: 'Cụm số giống nhau', color: 'orange', note: 'Từ 3 số trở lên trùng 7 số đầu trong 2 ngày.' },
  burst: { label: 'Dồn đơn', color: 'purple', note: 'Cùng một số đặt từ 4 đơn trong một ngày.' },
};
/** Chỉ đơn trong danh sách đen bị loại khỏi lead; các nhãn khác chỉ để xem lại. */
export const isExcluded = (reason) => reason === 'blacklist' || reason === 'ip';
const looksLikeIp = (v) => /^(::ffff:)?\d{1,3}(\.\d{1,3}){3}$/i.test(v) || /^[0-9a-f]*:[0-9a-f:.]*:[0-9a-f.]*$/i.test(v);

const vnd = (n) => `${Number(n || 0).toLocaleString('vi-VN')} ₫`;
const pad = (n) => String(n).padStart(2, '0');
const when = (t) => {
  const d = new Date(t);
  return isNaN(d) ? '' : `${pad(d.getHours())}:${pad(d.getMinutes())} ${pad(d.getDate())}/${pad(d.getMonth() + 1)}`;
};
export const markSpam = (kind, value, action, teamWide = false) => api('/orders/spam/mark', { method: 'POST', body: { kind, value, action, teamWide } });

/** Hỏi lại trước khi đưa SĐT và/hoặc IP vào danh sách đen. target: { phone?, ip? } */
export function BlockModal({ target, canTeam, onClose, onDone }) {
  const [pick, setPick] = useState({});
  const [team, setTeam] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [seen, setSeen] = useState(null); // số đơn / số SĐT từng gửi từ IP này
  const { phone = '', ip = '' } = target || {};
  useEffect(() => {
    setPick({ phone: !!phone, ip: !phone && !!ip });
    setTeam(false); setErr(''); setBusy(false); setSeen(null);
    if (!ip) return undefined;
    let live = true;
    api('/orders/spam/ip?' + new URLSearchParams({ ip })).then((d) => live && setSeen(d)).catch(() => {});
    return () => { live = false; };
  }, [target]);
  async function ok() {
    setBusy(true);
    try {
      if (pick.phone) await markSpam('phone', phone, 'block', team);
      if (pick.ip) await markSpam('ip', ip, 'block', team);
      onDone(); onClose();
    } catch (e) { setErr(e.message); }
    setBusy(false);
  }
  const toggle = (k) => (e) => setPick((p) => ({ ...p, [k]: e.target.checked }));
  return (
    <Modal title="Đưa vào danh sách đen" open={!!target} onCancel={onClose} onOk={ok} okText="Chặn" cancelText="Hủy" confirmLoading={busy} okButtonProps={{ danger: true, disabled: !pick.phone && !pick.ip }} zIndex={1100}>
      <p>Đơn khớp danh sách đen (cả đơn cũ và đơn mới) sẽ <b>không được tính lead</b>. Đơn vẫn được lưu, bỏ chặn là tính lại.</p>
      <div className="spam-pick">
        {phone && <Checkbox checked={!!pick.phone} onChange={toggle('phone')}>SĐT <b>{phone}</b></Checkbox>}
        {ip && <Checkbox checked={!!pick.ip} onChange={toggle('ip')}>IP <b>{ip}</b>{seen ? <span className="hint"> – đã có {seen.orders} đơn từ {seen.phones} số</span> : null}</Checkbox>}
        {canTeam && <Checkbox checked={team} onChange={(e) => setTeam(e.target.checked)}>Áp dụng cho cả đội</Checkbox>}
      </div>
      {pick.ip && <p className="spam-ipnote"><WarningOutlined /> Chặn IP sẽ loại mọi đơn từ IP này, kể cả khách thật dùng chung wifi hoặc 4G.</p>}
      {err && <p className="error">{err}</p>}
    </Modal>
  );
}

function SpamOrder({ o }) {
  const product = [o.product || o.sku, o.color, o.size].filter(Boolean).join(' · ');
  return (
    <div className="spam-row">
      <div className="spam-line"><span className="dup-time">{when(o.time)}</span><b>{o.phone || 'Không có SĐT'}</b><span>{o.name || '—'}</span><span className="spam-money">{vnd(o.total)}</span></div>
      <div className="dup-sub">{product || '—'} · SL {o.qty || 1}{o.orderCode ? ` · #${o.orderCode}` : ''}</div>
      <div className="spam-meta">
        <span><GlobalOutlined /> IP {o.ip || 'không có'}</span>
        <span>Nguồn: {o.source || '—'}</span>
        <span>{o.campaignName || o.campaignId || 'Không rõ chiến dịch'}{o.adsetName ? ` › ${o.adsetName}` : ''}</span>
      </div>
    </div>
  );
}

export default function SpamDrawer({ open, from, to, readOnly, version, onClose, onChanged }) {
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  const [block, setBlock] = useState(null);
  const [input, setInput] = useState('');

  const load = () => api('/orders/spam?' + new URLSearchParams({ from, to })).then((d) => { setData(d); setErr(''); }).catch((e) => setErr(e.message));
  useEffect(() => { if (open) { setData(null); load(); } }, [open, from, to]);
  useEffect(() => { if (open && version) load(); }, [version]);

  async function mark(kind, value, action, teamWide) {
    try { await markSpam(kind, value, action, teamWide); await load(); onChanged(); } catch (e) { setErr(e.message); }
  }
  const blockBtn = (o) => !readOnly && (o.phone || o.ip) && <button type="button" className="spam-btn danger" onClick={() => setBlock({ phone: o.phone, ip: o.ip })}><StopOutlined /> Chặn</button>;
  const allowBtn = (phone, label = 'Không phải spam') => !readOnly && phone && <button type="button" className="spam-btn" onClick={() => mark('phone', phone, 'allow')}><CheckCircleOutlined /> {label}</button>;

  const count = (r) => (data?.groups || []).filter((g) => g.reason === r).reduce((s, g) => s + g.orders.length, 0);
  const phonesOf = (g) => [...new Set(g.orders.map((o) => o.phone || ''))];
  const excluded = (data?.groups || []).filter((g) => isExcluded(g.reason));
  const suspects = (data?.groups || []).filter((g) => !isExcluded(g.reason));
  const card = (g) => (
    <div className={'dup-card' + (isExcluded(g.reason) ? '' : ' sus')} key={g.reason + g.key}>
      <div className="dup-head">
        <Tag color={SPAM_REASONS[g.reason].color}>{SPAM_REASONS[g.reason].label}</Tag>
        <b>{g.reason === 'cluster' ? `${g.key}xxx` : g.key}</b>
        <span>{g.orders.length} đơn · {phonesOf(g).filter(Boolean).length} số</span>
      </div>
      <p className="spam-note">{SPAM_REASONS[g.reason].note}</p>
      {phonesOf(g).map((p) => {
        const list = g.orders.filter((o) => (o.phone || '') === p);
        return (
          <div className="spam-phone" key={p}>
            <div className="spam-actions">
              <span><PhoneOutlined /> <b>{p || 'Không có SĐT'}</b></span>
              {allowBtn(p, isExcluded(g.reason) ? 'Tính lead lại' : 'Không phải spam')}
              {!isExcluded(g.reason) && blockBtn(list[0])}
            </div>
            {list.map((o) => <SpamOrder key={o._id} o={o} />)}
          </div>
        );
      })}
    </div>
  );
  function add(e) {
    e.preventDefault();
    const v = input.trim();
    if (!v) return;
    setBlock(looksLikeIp(v) ? { ip: v.replace(/^::ffff:(?=\d)/i, '') } : { phone: v });
    setInput('');
  }

  return (
    <Drawer title="Đơn spam" extra={<SpamRules />} className="spam-drawer" open={open} onClose={onClose} width="min(660px, 100vw)">
      {err && <p className="error">{err}</p>}
      {!data ? !err && <p className="hint">Đang tải…</p> : (
        <div className="dup-wrap">
          <div className="dup-calc">
            <div><b>{data.total}</b><span>Tổng đơn</span></div>
            <i>−</i>
            <div className="minus"><b>{data.excludedCount}</b><span>Bị chặn</span></div>
            <i>=</i>
            <div className="plus"><b>{data.total - data.excludedCount}</b><span>Đơn tính lead</span></div>
          </div>
          <p className="hint">Khoảng {from} → {to}. Chỉ đơn có SĐT hoặc IP trong danh sách đen bị loại khỏi lead. <b>Nghi spam</b> chỉ là nhãn, vẫn tính lead.</p>
          <div className="dup-sum">
            {Object.entries(SPAM_REASONS).map(([k, r]) => <div key={k} title={r.note}><b>{count(k)}</b><span>{r.label}</span></div>)}
          </div>
          <Tabs
            defaultActiveKey={data.suspectCount || data.warns.length ? 'sus' : data.excludedCount ? 'out' : 'list'}
            items={[
              {
                key: 'sus',
                label: <>Nghi spam ({data.suspectCount}){data.warns.length > 0 && <> · <WarningOutlined className="spam-warn-icon" /> {data.warns.length}</>}</>,
                children: (
                  <div className="dup-wrap">
                    <p className="hint">Các đơn này <b>vẫn được tính lead</b>. Gọi xác nhận rồi bấm <b>Chặn</b> nếu là đơn phá.</p>
                    {!suspects.length && !data.warns.length && <Empty description="Không có đơn nghi spam" />}
                    {suspects.map(card)}
                    {data.warns.map((o) => (
                      <div className="dup-card sus" key={o._id}>
                        <div className="dup-head"><WarningOutlined className="spam-warn-icon" /><span>Cùng IP với số bị chặn <b>{o.ipOf}</b></span></div>
                        <div className="spam-actions">{blockBtn(o)}</div>
                        <SpamOrder o={o} />
                      </div>
                    ))}
                  </div>
                ),
              },
              {
                key: 'out',
                label: `Bị chặn (${data.excludedCount})`,
                children: (
                  <div className="dup-wrap">
                    {!excluded.length && <Empty description="Không có đơn bị chặn" />}
                    {excluded.map(card)}
                  </div>
                ),
              },
              {
                key: 'list',
                label: `Danh sách đen (${data.list.filter((l) => l.type === 'block').length})`,
                children: (
                  <div className="dup-wrap">
                    {!readOnly && (
                      <form className="spam-add" onSubmit={add}>
                        <input placeholder="Nhập SĐT hoặc IP cần chặn…" value={input} onChange={(e) => setInput(e.target.value)} />
                        <button type="submit" className="primary"><StopOutlined /> Chặn</button>
                      </form>
                    )}
                    {!data.list.length && <Empty description="Danh sách đang trống" />}
                    {data.list.map((l) => (
                      <div className="spam-item" key={`${l.team}-${l.kind}-${l.value}`}>
                        <Tag color={l.type === 'block' ? 'red' : 'green'}>{l.type === 'block' ? 'Đã chặn' : 'Không phải spam'}</Tag>
                        {l.kind === 'ip' ? <GlobalOutlined /> : <PhoneOutlined />}
                        <b>{l.value}</b>
                        {l.team && <Tag color="blue">Cả đội</Tag>}
                        <span className="hint">{l.by} · {when(l.at)}</span>
                        {!readOnly && (!l.team || data.canTeam) && <button type="button" className="spam-btn" onClick={() => mark(l.kind, l.value, 'remove', l.team)}><DeleteOutlined /> Bỏ</button>}
                      </div>
                    ))}
                  </div>
                ),
              },
            ]}
          />
        </div>
      )}
      <BlockModal target={block} canTeam={data?.canTeam} onClose={() => setBlock(null)} onDone={() => { load(); onChanged(); }} />
    </Drawer>
  );
}
