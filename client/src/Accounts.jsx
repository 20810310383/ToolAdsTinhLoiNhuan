import { submitForm, useList } from './useList.js';

const DEFAULT_ACTION = 'offsite_conversion.fb_pixel_complete_registration';
const COMMON = [DEFAULT_ACTION, 'offsite_conversion.fb_pixel_lead', 'offsite_conversion.fb_pixel_purchase', 'lead', 'onsite_conversion.messaging_conversation_started_7d'];

export default function Accounts() {
  const { items, error, send } = useList('/accounts');
  const seen = useList('/action-types').items;
  const actions = [...new Set([...COMMON, ...seen])];

  const fields = (a = {}) => (
    <>
      <label>Tên hiển thị<input name="name" defaultValue={a.name} required /></label>
      <label>Tính là 1 lead
        <select name="leadAction" defaultValue={a.leadAction ?? DEFAULT_ACTION} key={actions.length}>
          {actions.map((x) => <option key={x}>{x}</option>)}
        </select>
      </label>
      <label>Hệ số chi tiêu<input name="spendFactor" type="number" step="any" min="0" defaultValue={a.spendFactor ?? 1} /></label>
    </>
  );

  return (
    <>
      <form className="card filters" onSubmit={(e) => submitForm(e, (b) => send('/accounts', 'POST', b))}>
        <h3 className="card-title">Thêm tài khoản quảng cáo</h3>
        <label>ID tài khoản quảng cáo<input name="actId" inputMode="numeric" required placeholder="1234567890" /></label>
        {fields()}
        <button className="primary">Thêm</button>
      </form>
      <p className="hint">Hệ số chi tiêu: 1 = giữ nguyên, 1.1 = cộng 10% thuế/phí. Tài khoản chạy bằng USD thì nhập tỷ giá (ví dụ 26000).</p>
      {error && <p className="notice error">{error}</p>}
      {items.map((a) => (
        <form className="card filters" key={a._id} onSubmit={(e) => { e.preventDefault(); send(`/accounts/${a._id}`, 'PUT', Object.fromEntries(new FormData(e.target))); }}>
          <h3 className="card-title">{a.name}</h3>
          <label>ID<input value={a.actId} readOnly /></label>
          {fields(a)}
          <div className="actions">
            <button className="primary">Lưu</button>
            <button type="button" className="danger" onClick={() => window.confirm(`Xóa ${a.name} và toàn bộ số đã lấy?`) && send(`/accounts/${a._id}`, 'DELETE')}>Xóa</button>
          </div>
          <small>{a.lastError || (a.lastSyncAt ? `Đồng bộ ${new Date(a.lastSyncAt).toLocaleString('vi-VN')} ${a.currency}` : 'Chưa đồng bộ')}</small>
        </form>
      ))}
    </>
  );
}
