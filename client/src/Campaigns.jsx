import { useList } from './useList.js';

export default function Campaigns() {
  const { items, error, send } = useList('/campaigns');
  const products = useList('/products').items;
  return (
    <>
      <p className="hint">Chiến dịch tự xuất hiện sau khi lấy số. Chỉ cần gán tay khi tên không chứa mã sản phẩm.</p>
      {error && <p className="notice error">{error}</p>}
      <section className="card table stack">
        <table>
          <thead><tr><th>Chiến dịch</th><th>Tk fb ads</th><th>Mã sản phẩm</th></tr></thead>
          <tbody>
            {items.map((c) => (
              <tr key={c._id}>
                <td className="name">{c.name}</td>
                <td data-label="Tk fb ads">{c.account}</td>
                <td data-label="Mã sản phẩm">
                  <select value={c.productCode} onChange={(e) => send(`/campaigns/${c._id}`, 'PUT', { productCode: e.target.value })}>
                    <option value="">Tự nhận: {c.detected || 'chưa rõ'}</option>
                    {products.map((p) => <option key={p._id}>{p.code}</option>)}
                  </select>
                </td>
              </tr>
            ))}
            {!items.length && <tr><td colSpan="3" className="empty">Chưa có chiến dịch nào. Vào mục Báo cáo, bấm "Lấy số mới".</td></tr>}
          </tbody>
        </table>
      </section>
    </>
  );
}
