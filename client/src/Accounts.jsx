import { useState } from 'react';
import Pager, { usePaged } from './Pager.jsx';
import ViewOnly from './ViewOnly.jsx';
import { submitForm, useList } from './useList.js';
import Pick from './Pick.jsx';

const DEFAULT_ACTION = 'offsite_conversion.fb_pixel_complete_registration';
const COMMON = [DEFAULT_ACTION, 'offsite_conversion.fb_pixel_lead', 'offsite_conversion.fb_pixel_purchase', 'lead', 'onsite_conversion.messaging_conversation_started_7d'];

export default function Accounts({ can }) {
  const edit = can('accounts.edit', 'setup.edit');
  const { items, error, send } = useList('/accounts');
  const seen = useList('/action-types').items;
  const actions = [...new Set([...COMMON, ...seen])];
  const [q, setQ] = useState('');
  const text = q.trim().toLowerCase();
  const list = items.filter((a) => !text || `${a.name} ${a.actId}`.toLowerCase().includes(text));
  const paged = usePaged(list, 6);

  const fields = (a = {}) => (
    <fieldset className="plain-set" disabled={!edit}>
      <label>Tên hiển thị<input name="name" defaultValue={a.name} required /></label>
      <label>Tính là 1 lead
        <Pick name="leadAction" disabled={!edit} defaultValue={a.leadAction ?? (a.platform === 'google' ? 'conversions' : DEFAULT_ACTION)} key={actions.length}>
          {['conversions', ...actions].filter((x, i, arr) => arr.indexOf(x) === i).map((x) => <option key={x}>{x}</option>)}
        </Pick>
      </label>
      <label>Hệ số chi tiêu<input name="spendFactor" type="number" step="any" min="0" defaultValue={a.spendFactor ?? 1} /></label>
    </fieldset>
  );

  return (
    <>
      {!edit && <ViewOnly />}
      {edit && <form className="card filters" onSubmit={(e) => submitForm(e, (b) => send('/accounts', 'POST', b))}>
        <h3 className="card-title">Thêm tài khoản quảng cáo</h3>
        <label>Nền tảng
          <Pick name="platform"><option value="facebook">Meta (Facebook)</option><option value="google">Google Ads</option></Pick>
        </label>
        <label>ID tài khoản quảng cáo<input name="actId" inputMode="numeric" required placeholder="Meta: 1234567890 · Google: 123-456-7890" /></label>
        <label>Login customer ID (Google, nếu qua MCC)<input name="loginCustomerId" inputMode="numeric" placeholder="tùy chọn" /></label>
        {fields()}
        <button className="primary">Thêm</button>
      </form>}
      <p className="hint">Hệ số 1 = Báo cáo giữ đúng số kéo về; Chi tiêu hàng ngày và Tổng hợp mã tự cộng phụ phí (Facebook 11,1%, Google 12,5%). Khác 1 = mọi trang nhân đúng số đã nhập (1.111 = +11,1%). Tài khoản chạy bằng USD thì nhập tỷ giá đã gồm phí (ví dụ 26000).</p>
      {error && <p className="notice error">{error}</p>}
      <div className="list-head plain">
        <b>Tài khoản đã thêm <span className="count">{items.length}</span></b>
        <input className="search" type="search" placeholder="Tìm tên hoặc ID…" value={q} onChange={(e) => { setQ(e.target.value); paged.reset(); }} />
      </div>
      {paged.shown.map((a) => (
        <form className="card filters acct" key={a._id} onSubmit={(e) => { e.preventDefault(); send(`/accounts/${a._id}`, 'PUT', Object.fromEntries(new FormData(e.target))); }}>
          <div className="acct-head">
            <span className="mini-avatar big">{(a.name || '?').slice(0, 1)}</span>
            <span className="acct-title"><b>{a.name}</b><small>{a.platform === 'google' ? `Google · ${a.actId}` : `act_${a.actId}`}{a.currency ? ` · ${a.currency}` : ''}</small></span>
            <span className={`badge ${a.lastError ? 'bad' : a.lastSyncAt ? 'own' : 'shared'}`}>{a.lastError ? 'Lỗi' : a.lastSyncAt ? 'Đã đồng bộ' : 'Chưa đồng bộ'}</span>
          </div>
          <label>ID<input value={a.actId} readOnly /></label>
          {fields(a)}
          {edit && <div className="actions">
            <button className="primary">Lưu</button>
            <button type="button" className="danger" onClick={() => window.confirm(`Xóa ${a.name} và toàn bộ số đã lấy?`) && send(`/accounts/${a._id}`, 'DELETE')}>Xóa</button>
          </div>}
          <small className={a.lastError ? 'err-line' : ''}>{a.lastError || (a.lastSyncAt ? `Đồng bộ lúc ${new Date(a.lastSyncAt).toLocaleString('vi-VN')}` : 'Bấm "Lấy số mới" ở mục Báo cáo để đồng bộ.')}</small>
        </form>
      ))}
      {!list.length && <p className="notice">{items.length ? 'Không có tài khoản nào khớp.' : 'Chưa có tài khoản nào.'}</p>}
      {list.length > 0 && <section className="card"><Pager paged={paged} sizes={[6, 10, 20, 50]} /></section>}
    </>
  );
}
