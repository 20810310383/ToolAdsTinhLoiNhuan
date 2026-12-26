import { ApiOutlined, CopyOutlined, DeleteOutlined, GoogleOutlined, KeyOutlined, PlusOutlined, ReloadOutlined, SaveOutlined } from '@ant-design/icons';
import { message, Segmented } from 'antd';
import { useCallback, useEffect, useState } from 'react';
import { api } from './api.js';

const MINUTES = [5, 10, 15, 20, 30, 60];
const OPS_PER_PULL = 6; // số lượt gọi cho một tài khoản mỗi lần kéo
const num = (n) => Number(n || 0).toLocaleString('vi-VN');
const dashed = (id) => String(id).replace(/^(\d{3})(\d{3})(\d{4})$/, '$1-$2-$3');

// Hệ số chi tiêu: tài khoản ngoại tệ thì đây là tỷ giá, nên bắt nhập.
const factorLabel = (currency) => (currency && currency !== 'VND' ? `Tỷ giá 1 ${currency} = ? đ` : 'Hệ số chi tiêu');

const METHODS = [
  { value: 'script', label: 'Script (không cần đăng nhập)' },
  { value: 'connect', label: 'Kết nối Google' },
];
const foreign = (a) => Boolean(a.currency && a.currency !== 'VND');
const when = (date) => new Date(date).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' });

export default function GoogleAds({ me, accounts, reload, edit }) {
  const [usage, setUsage] = useState(null);
  const [found, setFound] = useState(null);
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState(null);
  const [method, setMethod] = useState(me.hasGoogle ? 'connect' : 'script');
  const [script, setScript] = useState(null); // null: đang tải, '': không được lấy
  const [showCode, setShowCode] = useState(false);
  const [draft, setDraft] = useState(null); // nhịp đang chọn mà chưa lưu
  const [toast, holder] = message.useMessage();
  const [logins, setLogins] = useState([]); // các Gmail đã kết nối
  const several = logins.length > 1;
  const gmailOf = (id) => (logins.find((l) => l.id === id) || logins[0])?.email || 'Gmail kết nối trước đây';

  const mine = accounts.items.filter((a) => a.platform === 'google');
  const added = new Set(accounts.items.map((a) => String(a.actId)));
  const fresh = found?.filter((a) => !added.has(String(a.actId)));
  const scripted = mine.some((a) => a.feed === 'script');
  const connecting = method === 'connect';

  const loadUsage = useCallback(() => api('/google/usage').then(setUsage, () => {}), []);
  useEffect(() => {
    loadUsage();
    const timer = setInterval(() => { if (!document.hidden) loadUsage(); }, 60000);
    return () => clearInterval(timer);
  }, [loadUsage]);

  const loadLogins = useCallback(() => api('/google/logins').then(setLogins, () => {}), []);
  useEffect(() => { loadLogins(); }, [loadLogins, me.hasGoogle]);

  // Lấy sẵn script để lúc bấm sao chép là chép được ngay (trình duyệt chặn chép sau khi chờ mạng).
  useEffect(() => {
    if (method !== 'script' || !edit) return;
    api('/google/script').then((r) => setScript(r.script), (err) => {
      setScript('');
      setMsg({ error: true, text: err.message });
    });
  }, [method, edit]);

  // Trang Google trả về web với ?google=ok|error.
  useEffect(() => {
    const flag = new URLSearchParams(window.location.search);
    const result = flag.get('google');
    if (!result) return;
    setMethod('connect');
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
  const list = () => run('list', async () => {
    const { accounts: rows, errors } = await api('/google/adaccounts');
    setFound(rows);
    await accounts.reload(); // tài khoản đã thêm có thể được chuyển sang Gmail đọc được nó
    if (errors.length) setMsg({ error: true, text: errors.map((x) => `${x.email || 'Gmail kết nối trước đây'}: ${x.message}`).join(' · ') });
  });
  const disconnect = (login) => {
    if (!window.confirm(`Ngắt kết nối ${login.email || 'Gmail này'}? Số đã lấy vẫn còn, nhưng web sẽ không đọc thêm được bằng Gmail này.`)) return;
    run('disconnect', async () => {
      await api(`/me/google-logins/${login.id}`, { method: 'DELETE' });
      setFound(null);
      await loadLogins();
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
        await add({ actId: a.actId, name: a.name, loginCustomerId: a.loginCustomerId, googleLogin: a.googleLogin, spendFactor: Number(form.elements[`gfactor-${id}`].value) || 1 });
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
  const copyScript = async () => {
    try {
      await navigator.clipboard.writeText(script);
      setMsg({ text: 'Đã sao chép script. Dán vào Google Ads theo các bước bên dưới.' });
    } catch {
      setShowCode(true);
      setMsg({ error: true, text: 'Trình duyệt không cho chép tự động. Hãy chọn hết đoạn mã bên trên rồi sao chép.' });
    }
  };
  const newKey = () => {
    if (!window.confirm('Đổi khóa? Script đã dán trong Google Ads sẽ ngừng gửi số, bạn phải dán lại bản mới.')) return;
    run('key', async () => {
      setScript((await api('/google/script-key', { method: 'POST' })).script);
      setMsg({ text: 'Đã đổi khóa. Hãy sao chép script mới và dán đè vào Google Ads.' });
    });
  };
  const saveFactor = (a, input) => {
    const spendFactor = Number(input.value);
    if (!(spendFactor > 0)) { input.value = a.spendFactor; return; }
    if (spendFactor === a.spendFactor) return;
    run('factor', async () => {
      await api(`/accounts/${a._id}`, { method: 'PUT', body: { name: a.name, spendFactor } });
      await accounts.reload();
    });
  };
  const remove = (a) => {
    const again = a.feed === 'script' ? ' Nếu script trong Google Ads vẫn chạy, tài khoản sẽ được thêm lại: hãy tắt lịch chạy trước.' : '';
    if (!window.confirm(`Xóa tài khoản "${a.name}" và số đã lấy của tài khoản này?${again}`)) return;
    run('remove', async () => {
      await api(`/accounts/${a._id}`, { method: 'DELETE' });
      await accounts.reload();
    });
  };
  const chosenMinutes = draft ?? usage?.minutes;
  const unsaved = draft !== null && draft !== usage?.minutes;
  const saveMinutes = () => run('minutes', async () => {
    try {
      setUsage(await api('/google/settings', { method: 'PUT', body: { minutes: draft } }));
      setDraft(null);
      toast.success(`Đã lưu: web tự đọc số Google Ads mỗi ${draft} phút`);
    } catch (err) {
      toast.error(`Chưa lưu được: ${err.message}`);
    }
  });

  const allAccounts = usage?.users.reduce((sum, u) => sum + u.accounts, 0) || 0;
  const perDay = (minutes) => allAccounts * OPS_PER_PULL * Math.ceil(1440 / minutes);
  const percent = usage ? Math.min(100, (usage.used / usage.limit) * 100) : 0;
  const level = percent >= 90 ? 'bad' : percent >= 70 ? 'warn' : '';

  return (
    <section className="card gads" id="google-ads">
      {holder}
      <header className="gads-head">
        <span className="gads-logo"><GoogleOutlined /></span>
        <div>
          <h3>Google Ads</h3>
          <p className="hint">Tài khoản ai thêm thì chỉ người đó thấy. Hạn mức đọc là dùng chung cả web.</p>
        </div>
        <span className={`gads-badge ${me.hasGoogle || scripted ? 'on' : ''}`}>{me.hasGoogle ? 'Đã kết nối' : scripted ? 'Nhận từ script' : 'Chưa kết nối'}</span>
      </header>

      <h4 className="gads-first">Tài khoản Google Ads của bạn</h4>
      {!mine.length && <p className="hint">Chưa có tài khoản nào.</p>}
      {mine.length > 0 && (
        <ul className="gads-list">
          {mine.map((a) => (
            <li key={a._id}>
              <div>
                <b>{a.name}</b>
                <span className="hint">{dashed(a.actId)}{a.currency && ` · ${a.currency}`}{!edit && ` · hệ số ${num(a.spendFactor)}`}</span>
                {several && a.feed !== 'script' && <span className="gads-via">{gmailOf(a.googleLogin)}</span>}
                {a.feed === 'script' && a.lastScriptAt && <span className="gads-received">Script gửi lúc {when(a.lastScriptAt)}</span>}
                {a.lastError && <span className="gads-error">{a.lastError}</span>}
                {foreign(a) && a.spendFactor === 1 && <span className="gads-error">Tài khoản tính bằng {a.currency}: hãy nhập tỷ giá, nếu không chi tiêu sẽ sai.</span>}
              </div>
              {edit && (
                <label className="gads-factor">{factorLabel(a.currency)}
                  <input key={a.spendFactor} type="number" step="any" min="0" defaultValue={a.spendFactor} disabled={!!busy}
                    onBlur={(e) => saveFactor(a, e.target)} onKeyDown={(e) => { if (e.key === 'Enter') e.target.blur(); }} />
                </label>
              )}
              {edit && <button type="button" className="gads-icon danger" title="Xóa" aria-label={`Xóa ${a.name}`} disabled={!!busy} onClick={() => remove(a)}><DeleteOutlined /></button>}
            </li>
          ))}
        </ul>
      )}

      <h4>Cách lấy số</h4>
      <Segmented className="gads-methods" block options={METHODS} value={method} onChange={(value) => { setMethod(value); setMsg(null); }} />

      {!connecting && (
        <div className="gads-script">
          <p className="hint">Dán một đoạn mã vào tài khoản Google Ads, mã tự gửi số về web. Không cần đăng nhập Google ở đây, không tốn lượt đọc.</p>
          {!edit && <p className="hint">Bạn chưa có quyền chỉnh mục Cài đặt nên không lấy được script.</p>}
          {edit && script === '' && <p className="hint">Không lấy được script khi đang xem hộ người khác.</p>}
          {edit && script !== '' && (
            <>
              <div className="gads-actions">
                <button type="button" className="primary" disabled={!script || !!busy} onClick={copyScript}><CopyOutlined /> Sao chép script</button>
                <button type="button" className="link" disabled={!script} onClick={() => setShowCode(!showCode)}>{showCode ? 'Ẩn mã' : 'Xem mã'}</button>
                <button type="button" className="link" disabled={!script || !!busy} onClick={newKey}><KeyOutlined /> Đổi khóa</button>
              </div>
              {showCode && <textarea className="gads-code" readOnly rows={10} value={script || ''} aria-label="Mã script" onFocus={(e) => e.target.select()} />}
              <ol className="gads-steps">
                <li>Mở Google Ads → <b>Công cụ</b> → <b>Thao tác hàng loạt</b> → <b>Tập lệnh</b>.</li>
                <li>Bấm dấu <b>+</b> để tạo tập lệnh mới, xóa mã mẫu rồi dán script vào.</li>
                <li>Bấm <b>Ủy quyền</b>, sau đó bấm <b>Chạy</b> (đừng chỉ bấm Xem trước).</li>
                <li>Ở danh sách tập lệnh, đặt tần suất <b>Hàng giờ</b>.</li>
              </ol>
              <p className="hint">Nếu có tài khoản quản lý (MCC), chỉ cần dán một lần ở đó cho mọi tài khoản con. Mã chứa khóa riêng của bạn, đừng gửi cho người khác. Số cập nhật mỗi giờ nên cảnh báo vượt ngân sách có thể trễ đến 1 giờ.</p>
              <button type="button" disabled={!!busy} onClick={() => run('check', () => accounts.reload())}><ReloadOutlined /> Kiểm tra đã nhận số</button>
            </>
          )}
        </div>
      )}

      {connecting && usage && (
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
            <select id="gads-minutes" value={chosenMinutes} disabled={!usage.canEdit || !!busy} onChange={(e) => setDraft(Number(e.target.value))}>
              {MINUTES.map((m) => <option key={m} value={m}>{m} phút{m === 15 ? ' (khuyên dùng)' : ''}</option>)}
            </select>
            {usage.canEdit && (
              <button type="button" className="primary" disabled={!unsaved || !!busy} onClick={saveMinutes}><SaveOutlined /> {busy === 'minutes' ? 'Đang lưu…' : 'Lưu'}</button>
            )}
            <span className="hint">
              {allAccounts ? `Tối đa khoảng ${num(perDay(chosenMinutes))} lượt/ngày với ${allAccounts} tài khoản.` : 'Chưa có tài khoản Google Ads nào.'}
              {!usage.canEdit && ' Chỉ admin đổi được.'}
            </span>
          </div>
          {perDay(chosenMinutes) > usage.limit && <p className="notice error">Nhịp này có thể dùng hết hạn mức trước khi hết ngày. Hãy chọn nhịp thưa hơn.</p>}
        </div>
      )}

      {connecting && edit && !me.hasGoogle && (
        <button type="button" className="primary" disabled={!!busy} onClick={connect}><ApiOutlined /> {busy === 'connect' ? 'Đang mở…' : 'Kết nối Google Ads'}</button>
      )}
      {connecting && me.hasGoogle && (
        <>
          <h4>Gmail đã kết nối</h4>
          <ul className="gads-list">
            {logins.map((l) => (
              <li key={l.id}>
                <GoogleOutlined />
                <div>
                  <b>{l.email || 'Gmail kết nối trước đây'}</b>
                  {!l.email && <span className="hint">Kết nối từ bản cũ nên chưa lưu địa chỉ.</span>}
                </div>
                {edit && <button type="button" className="gads-icon danger" title="Ngắt kết nối" aria-label={`Ngắt kết nối ${l.email || 'Gmail này'}`} disabled={!!busy} onClick={() => disconnect(l)}><DeleteOutlined /></button>}
              </li>
            ))}
          </ul>
          {edit && (
            <div className="gads-actions">
              <button type="button" className="primary" disabled={!!busy} onClick={list}>{busy === 'list' ? 'Đang đọc…' : 'Hiện tài khoản của tôi'}</button>
              <button type="button" disabled={!!busy} onClick={connect}><PlusOutlined /> {busy === 'connect' ? 'Đang mở…' : 'Thêm Gmail khác'}</button>
            </div>
          )}
        </>
      )}
      {connecting && fresh && !fresh.length && <p className="hint">{found.length ? 'Đã thêm hết các tài khoản tìm thấy.' : 'Không tìm thấy tài khoản Google Ads nào.'}</p>}
      {connecting && edit && !!fresh?.length && (
        <form onSubmit={addChosen}>
          {fresh.map((a) => (
            <div className="setup-row pick" key={a.actId}>
              <label><input type="checkbox" value={a.actId} defaultChecked={fresh.length === 1} />{a.name} <span className="hint">({dashed(a.actId)}{a.currency && `, ${a.currency}`})</span>{several && <span className="gads-via">{gmailOf(a.googleLogin)}</span>}</label>
              <label>{factorLabel(a.currency)}
                <input name={`gfactor-${a.actId}`} type="number" step="any" min="0" defaultValue={a.currency && a.currency !== 'VND' ? '' : 1} required={Boolean(a.currency && a.currency !== 'VND')} />
              </label>
            </div>
          ))}
          <button className="primary" disabled={!!busy}>Thêm tài khoản đã chọn</button>
        </form>
      )}
      {connecting && edit && me.hasGoogle && (
        <details className="gads-manual">
          <summary>Thêm bằng ID khách hàng</summary>
          <form className="setup-row" onSubmit={addManual}>
            {several && (
              <label>Đọc bằng Gmail
                <select name="googleLogin">{logins.map((l) => <option key={l.id} value={l.id}>{l.email || 'Gmail kết nối trước đây'}</option>)}</select>
              </label>
            )}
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
