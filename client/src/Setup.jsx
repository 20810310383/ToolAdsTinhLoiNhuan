import MoneyInput from './MoneyInput.jsx';
import { CheckOutlined } from '@ant-design/icons';
import { useEffect, useState } from 'react';
import { api, day, money } from './api.js';
import BudgetAlert from './BudgetAlert.jsx';
import ViewOnly from './ViewOnly.jsx';
import { submitForm, useList } from './useList.js';

const SECRET_LINE = "PropertiesService.getScriptProperties().getProperty('SHEET_SECRET')";
const SECRET_KEY = 'sheetSecret';

// Giữ mã qua lần tải lại trang, để mã trong đoạn script đã dán vẫn khớp.
function draftSecret() {
  let secret = sessionStorage.getItem(SECRET_KEY);
  if (!secret) {
    secret = Array.from(crypto.getRandomValues(new Uint8Array(24)), (b) => b.toString(16).padStart(2, '0')).join('');
    sessionStorage.setItem(SECRET_KEY, secret);
  }
  return secret;
}

async function copy(value) {
  try {
    await navigator.clipboard.writeText(value);
  } catch {
    // Trang chạy bằng http thì trình duyệt không cho dùng clipboard.
    const area = document.createElement('textarea');
    area.value = value;
    document.body.append(area);
    area.select();
    const ok = document.execCommand('copy');
    area.remove();
    if (!ok) throw new Error('Trình duyệt không cho chép tự động');
  }
}

function Block({ n, title, done, bad, summary, open, onToggle, hidden, locked, children }) {
  if (hidden) return null; // tạm ẩn
  return (
    <section className={`card setup-step${done ? ' done' : ''}${bad ? ' bad' : ''}`}>
      <button type="button" className="setup-head" aria-expanded={open} onClick={onToggle}>
        <span className="setup-num">{bad ? '!' : done ? <CheckOutlined /> : n}</span>
        <b>{title}</b>
        <span className="hint">{summary}</span>
      </button>
      {open && <fieldset className="plain-set" disabled={locked}><div className="setup-body">{children}</div></fieldset>}
    </section>
  );
}

export default function Setup({ me, reload, goTo, can }) {
  const edit = can('setup.edit');
  const accounts = useList('/accounts');
  const products = useList('/products');
  const [picked, setPicked] = useState(null); // bước người dùng tự bấm mở
  const [available, setAvailable] = useState(null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState('');

  const hasToken = !!(me.hasToken || me.token);
  const done = [
    hasToken,
    accounts.items.length > 0,
    products.items.length > 0,
    !!me.sheet,
    accounts.items.some((a) => a.lastSyncAt),
  ];
  const HIDE_SHEET = true; // tạm ẩn bước Kết nối Google Sheet
  const next = done.findIndex((d, i) => !d && !(HIDE_SHEET && i === 3));
  const current = picked ?? (next < 0 ? 4 : next);
  const step = (i) => ({
    n: HIDE_SHEET && i > 3 ? i : i + 1,
    done: done[i],
    open: current === i || (i === 0 && !!me.tokenError),
    bad: i === 0 && !!me.tokenError,
    locked: !edit && i !== 4,
    onToggle: () => { setPicked(current === i ? -1 : i); setMessage(''); },
  });
  const goStep = (i) => { setPicked(i); setMessage(''); };

  async function run(name, job) {
    setBusy(name);
    setMessage('');
    try {
      await job();
    } catch (err) {
      setMessage(err.message);
    } finally {
      setBusy('');
    }
  }

  const loadAvailable = () => run('list', async () => setAvailable(await api('/meta/adaccounts')));

  const saveToken = (e) => {
    e.preventDefault();
    const token = e.target.elements.token.value.trim();
    run('token', async () => {
      await api('/me/meta-token', { method: 'PUT', body: { token } });
      await reload();
      // Đọc thử danh sách tài khoản: đây cũng là cách kiểm tra token đúng hay sai.
      const list = await api('/meta/adaccounts');
      setAvailable(list);
      goStep(1);
    });
  };

  const addAccounts = (e) => {
    e.preventDefault();
    const form = e.target;
    const chosen = [...form.querySelectorAll('input[type=checkbox]:checked')];
    if (!chosen.length) return setMessage('Hãy tích ít nhất một tài khoản.');
    run('accounts', async () => {
      for (const box of chosen) {
        const a = available.find((x) => x.actId === box.value);
        const spendFactor = Number(form.elements[`factor-${a.actId}`].value) || 1;
        if (!(await accounts.send('/accounts', 'POST', { actId: a.actId, name: a.name, spendFactor }))) return;
      }
      goStep(2);
    });
  };

  const addById = (e) => submitForm(e, (data) => accounts.send('/accounts', 'POST', { ...data, spendFactor: 1 }));

  // Google Ads: kết nối bằng OAuth (chuyển sang trang Google rồi quay lại với ?google=ok|error).
  const [googleList, setGoogleList] = useState(null);
  const connectGoogle = () => run('google', async () => {
    const { url } = await api('/google/auth-url');
    window.location.href = url;
  });
  const loadGoogle = () => run('glist', async () => setGoogleList(await api('/google/adaccounts')));
  const disconnectGoogle = () => run('gdel', async () => {
    await api('/me/google-token', { method: 'DELETE' });
    setGoogleList(null);
    await reload();
  });
  const addGoogle = (e) => {
    e.preventDefault();
    const form = e.target;
    const chosen = [...form.querySelectorAll('input[type=checkbox]:checked')];
    if (!chosen.length) return setMessage('Hãy tích ít nhất một tài khoản Google Ads.');
    run('gaccounts', async () => {
      for (const box of chosen) {
        const a = googleList.find((x) => x.actId === box.value);
        const spendFactor = Number(form.elements[`gfactor-${a.actId}`].value) || 1;
        if (!(await accounts.send('/accounts', 'POST', { platform: 'google', actId: a.actId, name: a.name, loginCustomerId: a.loginCustomerId, spendFactor }))) return;
      }
      goStep(2);
    });
  };
  useEffect(() => {
    const flag = new URLSearchParams(window.location.search);
    if (!flag.get('google')) return;
    setPicked(1);
    setMessage(flag.get('google') === 'ok' ? 'Đã kết nối Google Ads. Bấm "Hiện tài khoản Google Ads" để chọn.' : `Kết nối Google Ads thất bại${flag.get('message') ? `: ${flag.get('message')}` : ''}`);
    window.history.replaceState({}, '', window.location.pathname);
    reload();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const [editing, setEditing] = useState(null);
  const saveProduct = (e) => submitForm(e, (data) => products.send('/products', 'PUT', data).then((r) => { setEditing(null); return r; }));

  const [bulk, setBulk] = useState('');
  const importBulk = (e) => {
    e.preventDefault();
    run('bulk', async () => {
      const lines = bulk.split(/\r?\n/).map((l) => l.trim().split(/[\s,;\t]+/)).filter((p) => p.length >= 2);
      let n = 0;
      for (const [code, price] of lines) {
        const breakeven = Number(String(price).replace(/[.,]/g, ''));
        if (code && breakeven > 0 && await products.send('/products', 'PUT', { code, breakeven })) n += 1;
      }
      setBulk('');
      setMessage(`Đã lưu ${n} mã. Bấm “Cập nhật bảng” để đẩy sang Sheet.`);
    });
  };

  const copyScript = () => run('script', async () => {
    const code = await fetch('/api/report.gs').then((r) => (r.ok ? r.text() : Promise.reject(new Error('Không tải được đoạn mã'))));
    if (!code.includes(SECRET_LINE)) throw new Error('Đoạn mã không đúng định dạng');
    await copy(code.replace(SECRET_LINE, `'${draftSecret()}'`));
    setMessage('Đã chép đoạn mã. Sang Apps Script, xóa chữ cũ rồi bấm Ctrl + V.');
  });

  const saveSheet = (e) => {
    e.preventDefault();
    const url = e.target.elements.url.value.trim();
    run('sheet', async () => {
      await api('/me/sheet-config', { method: 'PUT', body: { url, secret: draftSecret() } });
      await reload();
      goStep(4);
    });
  };

  const sendNow = () => run('send', async () => {
    const filter = { from: day(-6), to: day(), group: 'daily', accountId: '' };
    const results = await api('/sync', { method: 'POST', body: filter });
    await accounts.send('/accounts', 'GET');
    const failed = results.filter((r) => r.error);
    if (failed.length) throw new Error(failed.map((r) => `${r.account}: ${r.error}`).join(' · '));
    await api('/sheet', { method: 'POST', body: filter });
    sessionStorage.removeItem(SECRET_KEY);
    setMessage('Xong. Mở Google Sheet của bạn, xem tab "Báo cáo".');
  });

  const added = new Set(accounts.items.map((a) => String(a.actId)));
  const fresh = available?.filter((a) => !added.has(String(a.actId)));
  const note = message && <p className="notice">{message}</p>;

  return (
    <div className="setup">
      {!edit && <ViewOnly />}
      <p className="hint">Làm 5 bước, chỉ cần một lần. Sau đó số tự cập nhật vào Google Sheet của bạn. Bấm vào tên bước để mở lại khi cần sửa.</p>

      <Block {...step(0)} title="Dán token Meta" summary={me.tokenError ? (me.tokenError === 'key' ? 'Không giải mã được token đã lưu' : 'Token hết hạn hoặc sai') : hasToken ? 'Đã có token' : 'Chìa khóa để đọc số quảng cáo'}>
        {me.tokenError && <p className="notice error">{me.tokenError === 'key' ? 'Token vẫn còn trong database nhưng máy chủ này không giải mã được, vì JWT_SECRET trong file .env khác với lúc lưu token. Đặt lại JWT_SECRET giống máy đã lưu token rồi khởi động lại server là dùng tiếp được. Nếu dán token mới ở đây, máy kia dùng chung database sẽ không đọc được.' : 'Meta báo token đã hết hạn hoặc bị thu hồi (mã lỗi 190). Dán token mới vào ô bên dưới, web sẽ tự lấy số lại.'}</p>}
        <p>Cần token có quyền <code>ads_read</code> (chỉ đọc). <button type="button" className="link" onClick={() => goTo('guide')}>Chưa biết lấy token ở đâu?</button></p>
        <form className="setup-row" onSubmit={saveToken}>
          <input name="token" type="password" placeholder={me.hasToken ? 'Dán token mới để thay' : 'Dán token vào đây'} autoComplete="off" required />
          <button className="primary" disabled={!!busy}>{busy === 'token' ? 'Đang kiểm tra…' : 'Lưu và kiểm tra'}</button>
        </form>
        {note}
      </Block>

      <Block {...step(1)} title="Chọn tài khoản quảng cáo" summary={done[1] ? accounts.items.map((a) => a.name).join(', ') : 'Tài khoản nào cần thống kê'}>
        {!hasToken && <p className="notice">Làm bước 1 trước để web tự liệt kê tài khoản.</p>}
        {hasToken && !available && <button type="button" className="primary" disabled={!!busy} onClick={loadAvailable}>{busy === 'list' ? 'Đang đọc…' : 'Hiện danh sách tài khoản'}</button>}
        {fresh && !fresh.length && <p>{available.length ? 'Đã thêm hết các tài khoản mà token đọc được.' : 'Token chưa được giao tài khoản quảng cáo nào.'}</p>}
        {!!fresh?.length && (
          <form onSubmit={addAccounts}>
            {fresh.map((a) => (
              <div className="setup-row pick" key={a.actId}>
                <label><input type="checkbox" value={a.actId} defaultChecked={fresh.length === 1} />{a.name} <span className="hint">({a.actId}{a.currency && `, ${a.currency}`})</span></label>
                <label>{a.currency && a.currency !== 'VND' ? `Tỷ giá 1 ${a.currency} = ? đ` : 'Hệ số chi tiêu'}
                  <input name={`factor-${a.actId}`} type="number" step="any" min="0" defaultValue={a.currency && a.currency !== 'VND' ? '' : 1} />
                </label>
              </div>
            ))}
            <p className="hint">Hệ số 1 = giữ nguyên; 1.1 = cộng thêm 10% thuế, phí.</p>
            <button className="primary" disabled={!!busy}>Thêm tài khoản đã chọn</button>
          </form>
        )}
        <details open={!!me.hasGoogle || undefined}>
          <summary>Google Ads {me.hasGoogle ? '(đã kết nối)' : '(tùy chọn)'}</summary>
          {!me.hasGoogle && <button type="button" className="primary" disabled={!!busy} onClick={connectGoogle}>{busy === 'google' ? 'Đang mở…' : 'Kết nối Google Ads'}</button>}
          {me.hasGoogle && (
            <>
              <button type="button" disabled={!!busy} onClick={loadGoogle}>{busy === 'glist' ? 'Đang đọc…' : 'Hiện tài khoản Google Ads'}</button>{' '}
              <button type="button" className="link" disabled={!!busy} onClick={disconnectGoogle}>Ngắt kết nối</button>
            </>
          )}
          {googleList && !googleList.length && <p>Không tìm thấy tài khoản Google Ads nào.</p>}
          {!!googleList?.filter((a) => !added.has(String(a.actId))).length && (
            <form onSubmit={addGoogle}>
              {googleList.filter((a) => !added.has(String(a.actId))).map((a) => (
                <div className="setup-row pick" key={a.actId}>
                  <label><input type="checkbox" value={a.actId} />{a.name} <span className="hint">({a.actId}{a.currency && `, ${a.currency}`})</span></label>
                  <label>{a.currency && a.currency !== 'VND' ? `Tỷ giá 1 ${a.currency} = ? đ` : 'Hệ số chi tiêu'}
                    <input name={`gfactor-${a.actId}`} type="number" step="any" min="0" defaultValue={a.currency && a.currency !== 'VND' ? '' : 1} />
                  </label>
                </div>
              ))}
              <button className="primary" disabled={!!busy}>Thêm tài khoản Google đã chọn</button>
            </form>
          )}
        </details>
        <details>
          <summary>Nhập ID bằng tay</summary>
          <form className="setup-row" onSubmit={addById}>
            <input name="actId" placeholder="ID tài khoản (dãy số sau act=)" required />
            <input name="name" placeholder="Tên dễ nhớ" required />
            <button>Thêm</button>
          </form>
        </details>
        {accounts.error && <p className="notice error">{accounts.error}</p>}
        {note}
        {done[1] && <p className="hint">Sửa hoặc xóa tài khoản ở mục <button type="button" className="link" onClick={() => goTo('accounts')}>Tài khoản ads</button>.</p>}
      </Block>

      <Block {...step(2)} title="Nhập giá hòa vốn" summary={done[2] ? `${products.items.length} mã sản phẩm` : 'Để tính lãi lỗ'}>
        <p>Mã sản phẩm phải có trong tên chiến dịch (ví dụ chiến dịch “K226 - giày nữ” thì mã là <code>K226</code>). Giá hòa vốn tính cho <b>mỗi lead</b>.</p>
        <form className="setup-row" key={editing?._id || 'new'} onSubmit={saveProduct}>
          <input name="code" placeholder="Mã, ví dụ K226" defaultValue={editing?.code} required />
          <MoneyInput key={editing?._id ?? 'new'} name="breakeven" placeholder="Hòa vốn (đồng)" defaultValue={editing?.breakeven} required />
          <button className="primary">Lưu mã</button>
        </form>
        <form onSubmit={importBulk}>
          <textarea rows={4} value={bulk} onChange={(e) => setBulk(e.target.value)} placeholder={'Nhập nhanh nhiều mã, mỗi dòng một mã:\nK226 80000\nK236 72000'} />
          <button type="submit" disabled={!bulk.trim()}>Lưu nhiều mã</button>
        </form>
        {products.error && <p className="notice error">{products.error}</p>}
        {done[2] && (
          <>
            <ul className="plain">{products.items.map((p) => (<li key={p._id}><b>{p.code}</b>: {money(p.breakeven)} đ <button type="button" className="link" onClick={() => setEditing(p)}>Sửa</button> <button type="button" className="link" onClick={() => window.confirm(`Xóa mã ${p.code}?`) && products.send(`/products/${p._id}`, 'DELETE')}>Xóa</button></li>))}</ul>
            <button type="button" onClick={() => goStep(HIDE_SHEET ? 4 : 3)}>Xong, sang bước {HIDE_SHEET ? 4 : 4}</button>
          </>
        )}
      </Block>

      <Block {...step(3)} hidden={HIDE_SHEET} title="Kết nối Google Sheet (tùy chọn)" summary={done[3] ? 'Đã kết nối' : 'Có thể dùng hoặc không'}>
        <p className="notice soft">Không bắt buộc: bạn có thể bỏ qua bước này và xem báo cáo trực tiếp trên web. Kết nối Sheet nếu muốn số tự chảy sang Google Sheet để xem trên điện thoại hoặc chia sẻ.</p>
        <ol>
          <li>Tạo Sheet tại <a href="https://sheets.new" target="_blank" rel="noreferrer">sheets.new</a> → menu <b>Tiện ích mở rộng</b> → <b>Apps Script</b>.</li>
          <li>
            <button type="button" className="primary" disabled={!!busy} onClick={copyScript}>Chép đoạn mã</button>
            {' '}rồi xóa hết chữ trong Apps Script, dán vào, bấm <b>Lưu</b>. Đoạn mã đã kèm sẵn mã bí mật, không phải cài gì thêm.
          </li>
          <li><b>Triển khai</b> → <b>Tùy chọn triển khai mới</b> → <b>Ứng dụng web</b>. Thực thi: <b>Tôi</b>. Người có quyền truy cập: <b>Bất kỳ ai</b>. Bấm <b>Triển khai</b> và cho phép quyền.</li>
          <li>Chép <b>URL ứng dụng web</b> và dán vào ô dưới.</li>
        </ol>
        <form className="setup-row" onSubmit={saveSheet}>
          <input name="url" type="url" placeholder="https://script.google.com/macros/s/…/exec" required />
          <button className="primary" disabled={!!busy}>Lưu Sheet</button>
        </form>
        {note}
      </Block>

      <Block {...step(4)} title="Lấy số và đẩy sang Sheet" summary={done[4] ? 'Đang tự cập nhật' : 'Kiểm tra lần đầu'}>
        {!(done[0] && done[1] && done[3]) && <p className="notice">Cần làm xong bước 1, 2 và 4 trước.</p>}
        <p>Lấy số 7 ngày gần nhất từ Meta, tính lãi lỗ và ghi vào tab <b>Báo cáo</b>.{!done[2] && ' Chưa nhập giá hòa vốn thì cột lợi nhuận sẽ trống.'}</p>
        <button type="button" className="primary" onClick={() => goTo('report')}>Xem báo cáo trên web</button>
        {note}
      </Block>
      {me.role === 'admin' && <BudgetAlert goTo={goTo} />}
    </div>
  );
}
