import { useEffect, useState } from 'react';
import { CheckCircleOutlined, ClockCircleOutlined, CloseOutlined, DollarOutlined, LineChartOutlined, RiseOutlined, SettingOutlined, StopOutlined, ToolOutlined } from '@ant-design/icons';
import { api, money } from './api.js';
import MoneyInput from './MoneyInput.jsx';

// [khóa, nhãn, đơn vị, giải thích]
const AUTO = [
  ['minSpendX', 'Bắt đầu đánh giá', '× H', 'Tiêu chưa tới mức này thì chưa kết luận.'],
  ['warnSpendX', 'Chưa có khách: cảnh báo', '× H', 'Tới mức này mà 0 lead thì báo "Cần xử lý".'],
  ['killSpendX', 'Chưa có khách: tắt', '× H', 'Tới mức này mà 0 lead thì báo "Nên tắt".'],
];
const fixed = (auto) => [
  ['minSpend', auto ? 'Bắt đầu đánh giá (mã chưa có H)' : 'Bắt đầu đánh giá', 'đ', 'Tiêu chưa tới mức này thì chưa kết luận.'],
  ['killSpend', auto ? 'Chưa có khách: tắt (mã chưa có H)' : 'Chưa có khách: tắt', 'đ', 'Đã tiêu từng này mà 0 lead thì nên tắt.'],
];
const GROUPS = [
  ['Lỗ và xu hướng', <LineChartOutlined key="i" />, 'var(--loss)', [
    ['killLossPct', 'Lỗ quá mức này thì tắt', '%', 'So với chi tiêu. Lỗ nhẹ hơn thì báo "Cần xử lý".'],
    ['recentDays', 'So với số ngày gần nhất', 'ngày', 'Đang lãi mà mấy ngày gần đây lỗ thì cảnh báo sớm. 0 là tắt.'],
    ['budgetKillPct', 'Tiêu tới % ngân sách ngày chưa lãi', '%', 'Chỉ với ngân sách theo ngày. 0 là không dùng.'],
    ['maxCostPerLead', 'Giá mỗi số tối đa', 'đ', 'Cảnh báo khi vượt. 0 là không dùng.'],
  ]],
  ['Khi nào nên nuôi', <RiseOutlined key="i" />, 'var(--gain)', [
    ['scaleRoiPct', 'Lãi tối thiểu', '%', 'So với chi tiêu.'],
    ['scaleMinLeads', 'Số lead tối thiểu', 'lead', 'Ít lead có thể chỉ là may mắn.'],
  ]],
  ['Chất lượng quảng cáo', <CheckCircleOutlined key="i" />, '#d99a00', [
    ['minCtr', 'CTR thấp nhất', '%', 'Chỉ xét khi đã có từ 1.000 lượt hiển thị.'],
    ['maxFrequency', 'Tần suất cao nhất', 'lần', '0 là không dùng.'],
    ['maxCpm', 'CPM cao nhất', 'đ', '0 là không dùng.'],
  ]],
];
const FLOW = [
  ['Chưa đủ dữ liệu', <ClockCircleOutlined key="i" />, '#8a93a6', 'Tiêu còn ít, chờ thêm.'],
  ['Cần xử lý', <ToolOutlined key="i" />, '#d9630a', 'Chưa có khách, đang lỗ nhẹ, hoặc mấy ngày gần đây xấu đi.'],
  ['Nên tắt', <StopOutlined key="i" />, 'var(--loss)', 'Tiêu quá mốc mà 0 khách, hoặc lỗ quá mức cho phép.'],
  ['Giữ / Nuôi', <RiseOutlined key="i" />, 'var(--gain)', 'Đang lãi; lãi tốt và đủ lead thì tăng ngân sách.'],
];

const num = (v) => Number(String(v ?? '').replace(',', '.')) || 0;

export default function Settings({ initial, onSaved, onClose }) {
  const [values, setValues] = useState(initial);
  const [example, setExample] = useState('200000');
  const [note, setNote] = useState('');
  // Trang tự tải lại số liệu mỗi 20 giây và trả về object mới: chỉ ghi đè ô nhập khi cài đặt đã lưu thực sự đổi.
  const stored = JSON.stringify(initial);
  useEffect(() => setValues(JSON.parse(stored)), [stored]);
  const auto = Boolean(Number(values.autoByProduct));
  const set = (key, v) => setValues((prev) => ({ ...prev, [key]: v }));

  async function save(next) {
    setNote('');
    try {
      const saved = await api('/advisor/settings', { method: 'PUT', body: next });
      setValues(saved);
      setNote('Đã lưu. Bảng bên trên đã được đánh giá lại theo ngưỡng mới.');
      onSaved();
    } catch (err) {
      setNote(err.message);
    }
  }

  const row = ([key, label, unit, help]) => (
    <label className="set-row" key={key}>
      <span>{label}</span>
      <span className="set-field">
        {unit === 'đ'
          ? <MoneyInput value={values[key] ?? ''} onChange={(v) => set(key, v)} />
          : <input type="text" inputMode="decimal" value={values[key] ?? ''} onChange={(e) => { if (/^\d*([.,]\d*)?$/.test(e.target.value)) set(key, e.target.value); }} />}
        <i>{unit}</i>
      </span>
      <small>{help}</small>
    </label>
  );
  const group = (title, icon, color, list) => (
    <section className="set-group" key={title} style={{ '--c': color }}>
      <h4>{icon}{title}</h4>
      {list.map(row)}
    </section>
  );
  const at = (key) => `${money(Math.round(num(values[key]) * num(example)))}đ`;

  return (
    <section className="card settings settings-panel">
      <div className="settings-head">
        <div>
          <h3><SettingOutlined /> Cài đặt cảnh báo</h3>
          <p>Nhập được số lẻ, ví dụ 1.0 hoặc 1,5.</p>
        </div>
        {onClose && <button onClick={onClose}>Đóng <CloseOutlined /></button>}
      </div>
      <ul className="flow">
        {FLOW.map(([title, icon, color, text]) => <li key={title} style={{ '--c': color }}><b>{icon}{title}</b>{text}</li>)}
      </ul>
      <label className="set-auto">
        <input type="checkbox" checked={auto} onChange={(e) => set('autoByProduct', e.target.checked ? 1 : 0)} />
        <span>
          <b>Tự tính mốc theo giá hòa vốn của từng sản phẩm (nên bật)</b>
          H = giá hòa vốn một lead, lấy ở trang Sản phẩm. Mã đắt được tiêu nhiều hơn trước khi bị báo tắt.
        </span>
      </label>
      {auto && (
        <div className="set-example">
          Ví dụ mã có H =
          <MoneyInput value={example} onChange={setExample} />đ thì:
          <em>đánh giá từ {at('minSpendX')}</em>
          <em className="w">cảnh báo {at('warnSpendX')}</em>
          <em className="k">tắt {at('killSpendX')}</em>
        </div>
      )}
      <div className="set-groups">
        {group('Mốc chi tiêu', <DollarOutlined key="i" />, 'var(--brand)', auto ? [...AUTO, ...fixed(true)] : fixed(false))}
        {GROUPS.map((g) => group(...g))}
      </div>
      <div className="actions-row">
        <button className="primary" onClick={() => save(values)}>Lưu cài đặt</button>
        <button onClick={() => save({})}>Về mặc định</button>
      </div>
      {note && <p className="notice">{note}</p>}
    </section>
  );
}
