import { useState } from 'react';
import SheetForm from './SheetForm.jsx';
import TokenForm from './TokenForm.jsx';
import { submitForm, useList } from './useList.js';

export default function Users({ me, reload }) {
  const { items, error, send } = useList('/users');
  const [open, setOpen] = useState(null); // { id, kind: 'token' | 'sheet' }
  const editing = items.find((u) => u.id === open?.id);
  const close = () => setOpen(null);

  async function saveToken(token) {
    if (await send(`/users/${editing.id}/meta-token`, 'PUT', { token })) { close(); reload(); }
  }

  async function saveSheet(body) {
    if (await send(`/users/${editing.id}/sheet-config`, 'PUT', body)) { close(); reload(); }
  }

  function resetPassword(u) {
    const password = window.prompt(`Mật khẩu mới cho ${u.username} (ít nhất 8 ký tự):`);
    if (password) send(`/users/${u.id}/password`, 'PUT', { password });
  }

  return (
    <>
      <form className="card filters" onSubmit={(e) => submitForm(e, (b) => send('/users', 'POST', b))}>
        <label>Tên đăng nhập<input name="username" required autoComplete="off" /></label>
        <label>Họ tên<input name="name" /></label>
        <label>Mật khẩu<input name="password" type="password" minLength="8" required autoComplete="new-password" /></label>
        <label>Quyền
          <select name="role">
            <option value="staff">Người dùng (tự cài đặt, chỉ thấy số của mình)</option>
            <option value="admin">Chủ web (thêm được người dùng)</option>
          </select>
        </label>
        <button className="primary">Thêm người</button>
      </form>
      {error && <p className="notice error">{error}</p>}
      {editing && open.kind === 'token' && <TokenForm key={editing.id} title={`Token Meta của ${editing.username}`} hasToken={editing.hasToken} onSave={saveToken} onClose={close} />}
      {editing && open.kind === 'sheet' && <SheetForm key={editing.id} title={`Google Sheet của ${editing.username}`} hasSheet={editing.hasSheet} onSave={saveSheet} onClose={close} />}
      <section className="card table stack">
        <table>
          <thead><tr><th>Đăng nhập</th><th>Họ tên</th><th>Quyền</th><th>Token Meta</th><th>Google Sheet</th><th /></tr></thead>
          <tbody>
            {items.map((u) => (
              <tr key={u.id}>
                <td className="name">{u.username}</td><td data-label="Họ tên">{u.name}</td><td data-label="Quyền">{u.role === 'admin' ? 'Chủ web' : 'Người dùng'}</td>
                <td data-label="Token Meta">{u.hasToken ? 'Riêng' : 'Dùng chung'}</td>
                <td data-label="Google Sheet">{u.hasSheet ? 'Đã cài' : u.role === 'admin' ? 'Dùng chung' : 'Chưa có'}</td>
                <td>
                  <div className="row-actions">
                  {u.id !== me.id && (
                    <button onClick={() => window.confirm(u.role === 'admin' ? `Hạ ${u.username} xuống Người dùng?` : `Cấp quyền Admin cho ${u.username}?`) && send(`/users/${u.id}/role`, 'PUT', { role: u.role === 'admin' ? 'staff' : 'admin' })}>
                      {u.role === 'admin' ? 'Hạ xuống người dùng' : 'Cấp quyền admin'}
                    </button>
                  )}
                  <button onClick={() => setOpen({ id: u.id, kind: 'token' })}>Token Meta</button>
                  <button onClick={() => setOpen({ id: u.id, kind: 'sheet' })}>Google Sheet</button>
                  <button onClick={() => resetPassword(u)}>Đặt lại mật khẩu</button>
                  {u.id !== me.id && <button className="danger" onClick={() => window.confirm(`Xóa ${u.username}?`) && send(`/users/${u.id}`, 'DELETE')}>Xóa</button>}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </>
  );
}
