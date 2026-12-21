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

  function rename(u) {
    const name = window.prompt(`Họ tên mới cho ${u.username}:`, u.name || '');
    if (name && name.trim()) send(`/users/${u.id}/name`, 'PUT', { name: name.trim() });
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
      <section className="card table stack users-table">
        <table>
          <thead><tr><th>Đăng nhập</th><th>Họ tên</th><th>Quyền</th><th>Token Meta</th><th>Google Sheet</th><th /></tr></thead>
          <tbody>
            {items.map((u) => (
              <tr key={u.id}>
                <td className="name"><span className="who-cell"><span className="mini-avatar big">{(u.name || u.username).slice(0, 1)}</span><span className="user-id"><b>{u.username}</b>{u.id === me.id && <small>Bạn</small>}</span></span></td>
                <td data-label="Họ tên">{u.name || <span className="muted">—</span>}</td>
                <td data-label="Quyền"><span className={`badge ${u.role === 'admin' ? 'admin' : 'staff'}`}>{u.role === 'admin' ? 'Chủ web' : 'Người dùng'}</span></td>
                <td data-label="Token Meta"><span className={`badge ${u.hasToken ? 'own' : 'shared'}`}>{u.hasToken ? 'Riêng' : 'Dùng chung'}</span></td>
                <td data-label="Google Sheet"><span className={`badge ${u.hasSheet ? 'own' : u.role === 'admin' ? 'shared' : 'none'}`}>{u.hasSheet ? 'Đã cài' : u.role === 'admin' ? 'Dùng chung' : 'Chưa có'}</span></td>
                <td>
                  <div className="row-actions">
                    <button onClick={() => setOpen({ id: u.id, kind: 'token' })}>Token Meta</button>
                    <button onClick={() => setOpen({ id: u.id, kind: 'sheet' })}>Google Sheet</button>
                    <button onClick={() => rename(u)}>Sửa tên</button>
                    <button onClick={() => resetPassword(u)}>Đặt mật khẩu</button>
                    {u.id !== me.id && (
                      <button className="soft" onClick={() => window.confirm(u.role === 'admin' ? `Hạ ${u.username} xuống Người dùng?` : `Cấp quyền Admin cho ${u.username}?`) && send(`/users/${u.id}/role`, 'PUT', { role: u.role === 'admin' ? 'staff' : 'admin' })}>
                        {u.role === 'admin' ? 'Hạ quyền' : 'Cấp admin'}
                      </button>
                    )}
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
