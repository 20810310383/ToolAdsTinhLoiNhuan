import MoneyInput from './MoneyInput.jsx';
import { money } from './api.js';
import { submitForm, useList } from './useList.js';

export default function Products() {
  const { items, error, send } = useList('/products');
  return (
    <>
      <form className="card filters" onSubmit={(e) => submitForm(e, (b) => send('/products', 'PUT', b))}>
        <h3 className="card-title">Thêm hoặc sửa mã</h3>
        <label>Mã sản phẩm<input name="code" required placeholder="K226" /></label>
        <label>Giá hòa vốn / lead (đ)<MoneyInput name="breakeven" required placeholder="80.000" /></label>
        <label>Ghi chú<input name="name" /></label>
        <button className="primary">Lưu</button>
      </form>
      <p className="hint">Đặt tên chiến dịch có chứa mã (ví dụ "K226 - video 2") để hệ thống tự nhận. Nhập lại mã cũ để sửa giá; giá mới áp dụng cho cả số ngày trước.</p>
      {error && <p className="notice error">{error}</p>}
      <section className="card table stack">
        <table>
          <thead><tr><th>Mã</th><th className="num">Hòa vốn</th><th>Ghi chú</th><th /></tr></thead>
          <tbody>
            {items.map((p) => (
              <tr key={p._id}>
                <td className="name">{p.code}</td><td data-label="Hòa vốn" className="num">{money(p.breakeven)}</td><td data-label="Ghi chú">{p.name}</td>
                <td className="num"><button className="danger" onClick={() => window.confirm(`Xóa mã ${p.code}?`) && send(`/products/${p._id}`, 'DELETE')}>Xóa</button></td>
              </tr>
            ))}
            {!items.length && <tr><td colSpan="4" className="empty">Chưa có mã nào. Thêm mã đầu tiên ở ô phía trên.</td></tr>}
          </tbody>
        </table>
      </section>
    </>
  );
}
