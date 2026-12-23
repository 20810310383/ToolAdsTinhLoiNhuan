import { useState } from 'react';

const show = (raw) => (raw === '' || raw == null ? '' : Number(raw).toLocaleString('vi-VN'));

// Ô nhập tiền hiển thị kiểu 1.000.000, giá trị gửi đi vẫn là số thuần.
// Dùng có kiểm soát (value + onChange) hoặc trong form (name + defaultValue).
export default function MoneyInput({ id, name, value, defaultValue, onChange, required, placeholder }) {
  const [inner, setInner] = useState(String(defaultValue ?? ''));
  const raw = value !== undefined ? String(value ?? '') : inner;
  function change(e) {
    const digits = e.target.value.replace(/\D/g, '');
    if (value === undefined) setInner(digits);
    onChange?.(digits);
  }
  return (
    <>
      <input id={id} type="text" inputMode="numeric" autoComplete="off" value={show(raw)} onChange={change} required={required} placeholder={placeholder} />
      {name && <input type="hidden" name={name} value={raw} />}
    </>
  );
}
