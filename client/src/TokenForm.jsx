/** Ô nhập token Meta. Máy chủ không trả token ra nên chỉ hiện đã có hay chưa. */
export default function TokenForm({ title, hasToken, onSave, onClose }) {
  async function submit(e) {
    e.preventDefault();
    const token = new FormData(e.target).get('token').trim();
    if (token) await onSave(token);
  }

  return (
    <form className="card filters" onSubmit={submit}>
      <label>{title}
        <input name="token" type="password" autoComplete="off" required placeholder="Dán token quyền ads_read" />
      </label>
      <button className="primary">Lưu token</button>
      {hasToken && <button type="button" className="danger" onClick={() => window.confirm('Xóa token riêng này?') && onSave('')}>Xóa token</button>}
      <button type="button" onClick={onClose}>Đóng</button>
      <small>
        {hasToken ? 'Đã có token riêng; dán token mới để thay.' : 'Chưa có token riêng.'}
        {' '}Token được mã hóa khi lưu. Không gửi token qua chat hay email.
      </small>
    </form>
  );
}
