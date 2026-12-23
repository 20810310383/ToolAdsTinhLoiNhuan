import { ApiOutlined, DeleteOutlined, GoogleOutlined, PlusOutlined, ReloadOutlined } from '@ant-design/icons';
import { useCallback, useEffect, useState } from 'react';
import { api } from './api.js';

const MINUTES = [10, 15, 20, 30, 60];
const OPS_PER_PULL = 6; // số lượt gọi cho một tài khoản mỗi lần kéo
const num = (n) => Number(n || 0).toLocaleString('vi-VN');
const dashed = (id) => String(id).replace(/^(\d{3})(\d{3})(\d{4})$/, '$1-$2-$3');

// Hệ số chi tiêu: tài khoản ngoại tệ thì đây là tỷ giá, nên bắt nhập.
const factorLabel = (currency) => (currency && currency !== 'VND' ? `Tỷ giá 1 ${currency} = ? đ` : 'Hệ số chi tiêu');

export default function GoogleAds({ me, accounts, reload, edit }) {
  const [usage, setUsage] = useState(null);
  const [found, setFound] = useState(null);
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState(null);

  const mine = accounts.items.filter((a) => a.platform === 'google');
  const added = new Set(accounts.items.map((a) => String(a.actId)));
  const fresh = found?.filter((a) => !added.has(String(a.actId)));

  const loadUsage = useCallback(() => api('/google/usage').then(setUsage, () => {}), []);
  useEffect(() => {
    loadUsage();
    const timer = setInterval(() => { if (!document.hidden) loadUsage(); }, 60000);
    return () => clearInterval(timer);
  }, [loadUsage]);

  // Trang Google trả về web với ?google=ok|error.
  useEffect(() => {
    const flag = new URLSearchParams(window.location.search);
    const result = flag.get('google');
    if (!result) return;
    setMsg(result === 'ok'
      ? { text: 'Đã kết nối Google Ads. Bấm "Hiện tài khoản của tôi" để chọn tài khoản.' }
      : { error: true, text: `Kết nối Google Ads thất bại${flag.get('message') ? `: ${flag.get('message')}` : ''}` });
    window.history.replaceState({}, '', window.location.pathname);
    reload();
    document.getElementById('google-ads')?.scrollIntoView({ behavior: 'smooth' });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function run(name, job) {
    setBusy(name);
    setMsg(null);
    try {
      await job();
    } catch (err) {
      setMsg({ error: true, text: err.message });
    } finally {
      setBusy('');
      loadUsage();
    }
  }

  const add = async (body) => {
    await api('/accounts', { method: 'POST', body: { platform: 'google', ...body } });
    await accounts.reload();
  };

  const connect = () => run('connect', async () => {
    window.location.href = (await api('/google/auth-url')).url;
  });
  const list = () => run('list', async () => setFound(await api('/google/adaccounts')));
  const disconnect = () => {
    if (!window.confirm('Ngắt kết nối Google Ads? Số đã lấy vẫn còn, nhưng web sẽ không đọc thêm được.')) return;
    run('disconnect', async () => {
      await api('/me/google-token', { method: 'DELETE' });
      setFound(null);
      await reload();
    });
  };
  const addChosen = (e) => {
    e.preventDefault();
    const form = e.target;
    const chosen = [...form.querySelectorAll('input[type=checkbox]:checked')].map((box) => box.value);
    if (!chosen.length) return setMsg({ error: true, text: 'Hãy tích ít nhất một tài khoản.' });
    run('add', async () => {
      for (const id of chosen) {
        const a = fresh.find((x) => x.actId === id);
        await add({ actId: a.actId, name: a.name, loginCustomerId: a.loginCustomerId, spendFactor: Number(form.elements[`gfactor-${id}`].value) || 1 });
      }
    });
  };
  const addManual = (e) => {
    e.preventDefault();
    const form = e.target;
    run('manual', async () => {
      await add(Object.fromEntries(new FormData(form)));
      form.reset();
    });
  };
  const remove = (a) => {
    if (!window.confirm(`Xóa tài khoản "${a.name}" và số đã lấy của tài khoản này?`)) return;
    run('remove', async () => {
      await api(`/accounts/${a._id}`, { method: 'DELETE' });
      await accounts.reload();
    });
  };
  const changeMinutes = (e) => {
    const minutes = Number(e.target.value);
    run('minutes', async () => setUsage(await api('/google/settings', { method: 'PUT', body: { minutes } })));
  };

  const allAccounts = usage?.users.reduce((sum, u) => sum + u.accounts, 0) || 0;
  const perDay = (minutes) => allAccounts * OPS_PER_PULL * Math.ceil(1440 / minutes);
  const percent = usage ? Math.min(100, (usage.used / usage.limit) * 100) : 0;
  const level = percent >= 90 ? 'bad' : percent >= 70 ? 'warn' : '';

  return (
    <section className="card gads" id="google-ads">
      <header className="gads-head">
        <span className="gads-logo"><GoogleOutlined /></span>
        <div>
          <h3>Google Ads</h3>
          <p className="hint">Tài khoản ai thêm thì chỉ người đó thấy. Hạn mức đọc là dùng chung cả web.</p>
        </div>
        <span className={`gads-badge ${me.hasGoogle ? 'on' : ''}`}>{me.hasGoogle ? 'Đã kết nối' : 'Chưa kết nối'}</span>
      </header>

      {usage && (
        <div className="gads-quota">
          <div className="gads-numbers">
            <div><strong className={level}>{num(usage.remaining)}</strong><span>lượt còn lại hôm nay</span></div>
            <div><strong>{num(usage.used)}</strong><span>đã dùng / {num(usage.limit)}</span></div>
            <button type="button" className="gads-icon" title="Làm mới" aria-label="Làm mới" onClick={loadUsage}><ReloadOutlined /></button>
          </div>
          <div className="gads-meter" role="meter" aria-valuenow={usage.used} aria-valuemin={0} aria-valuemax={usage.limit} aria-label="Lượt đã dùng">
            <i className={level} style={{ width: `${percent}%` }} />
          </div>
          {usage.users.length > 0 && (
            <table className="gads-users">
              <thead><tr><th>Người dùng</th><th>Tài khoản</th><th>Lượt đọc hôm nay</th></tr></thead>
              <tbody>
                {usage.users.map((u) => (
                  <tr key={u.id} className={u.id === me.id ? 'gads-me' : ''}>
                    <td>{u.name}{u.id === me.id && <em>bạn</em>}</td>
                    <td>{u.accounts}</td>
                    <td>{num(u.ops)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <div className="gads-interval">
            <label htmlFor="gads-minutes">Tự đọc số mỗi</label>
            <select id="gads-minutes" value={usage.minutes} disabled={!usage.canEdit || !!busy} onChange={changeMinutes}>
              {MINUTES.map((m) => <option key={m} value={m}>{m} phút{m === 15 ? ' (khuyên dùng)' : ''}</option>)}
            </select>
            <span className="hint">
              {allAccounts ? `Tối đa khoảng ${num(perDay(usage.minutes))} lượt/ngày với ${allAccounts} tài khoản.` : 'Chưa có tài khoản Google Ads nào.'}
              {!usage.canEdit && ' Chỉ admin đổi được.'}
            </span>
          </div>
          {perDay(usage.minutes) > usage.limit && <p className="notice error">Nhịp này có thể dùng hết hạn mức trước khi hết ngày. Hãy chọn nhịp thưa hơn.</p>}
        </div>
      )}

      <h4>Tài khoản Google Ads của bạn</h4>
      {!mine.length && <p className="hint">Chưa có tài khoản nào.</p>}
      {mine.length > 0 && (
        <ul className="gads-list">
          {mine.map((a) => (
            <li key={a._id}>
              <div>
                <b>{a.name}</b>
                <span className="hint">{dashed(a.actId)} · hệ số {num(a.spendFactor)}</span>
                {a.lastError && <span className="gads-error">{a.lastError}</span>}
              </div>
              {edit && <button type="button" className="gads-icon danger" title="Xóa" aria-label={`Xóa ${a.name}`} disabled={!!busy} onClick={() => remove(a)}><DeleteOutlined /></button>}
            </li>
          ))}
        </ul>
      )}

      {edit && !me.hasGoogle && (
        <button type="button" className="primary" disabled={!!busy} onClick={connect}><ApiOutlined /> {busy === 'connect' ? 'Đang mở…' : 'Kết nối Google Ads'}</button>
      )}
      {edit && me.hasGoogle && (
        <div className="gads-actions">
          <button type="button" className="primary" disabled={!!busy} onClick={list}>{busy === 'list' ? 'Đang đọc…' : 'Hiện tài khoản của tôi'}</button>
          <button type="button" className="link" disabled={!!busy} onClick={disconnect}>Ngắt kết nối</button>
        </div>
      )}
      {fresh && !fresh.length && <p className="hint">{found.length ? 'Đã thêm hết các tài khoản tìm thấy.' : 'Không tìm thấy tài khoản Google Ads nào.'}</p>}
      {edit && !!fresh?.length && (
        <form onSubmit={addChosen}>
          {fresh.map((a) => (
            <div className="setup-row pick" key={a.actId}>
              <label><input type="checkbox" value={a.actId} defaultChecked={fresh.length === 1} />{a.name} <span className="hint">({dashed(a.actId)}{a.currency && `, ${a.currency}`})</span></label>
              <label>{factorLabel(a.currency)}
                <input name={`gfactor-${a.actId}`} type="number" step="any" min="0" defaultValue={a.currency && a.currency !== 'VND' ? '' : 1} required={Boolean(a.currency && a.currency !== 'VND')} />
              </label>
            </div>
          ))}
          <button className="primary" disabled={!!busy}>Thêm tài khoản đã chọn</button>
        </form>
      )}
      {edit && me.hasGoogle && (
        <details className="gads-manual">
          <summary>Thêm bằng ID khách hàng</summary>
          <form className="setup-row" onSubmit={addManual}>
            <label>ID tài khoản<input name="actId" placeholder="123-456-7890" required /></label>
            <label>Tên dễ nhớ<input name="name" required /></label>
            <label>ID tài khoản quản lý (nếu có)<input name="loginCustomerId" placeholder="Để trống nếu không có" /></label>
            <label>Hệ số / tỷ giá<input name="spendFactor" type="number" step="any" min="0" defaultValue={1} required /></label>
            <button disabled={!!busy}><PlusOutlined /> Thêm</button>
          </form>
        </details>
      )}
      {msg && <p className={`notice ${msg.error ? 'error' : 'soft'}`}>{msg.text}</p>}
    </section>
  );
}
