import React, { useEffect, useRef, useState } from 'react';
import { ConfigProvider, Select } from 'antd';
import { THEME } from './theme.js';

// Gõ không dấu vẫn tìm ra: "tat ca" khớp "Tất cả".
export const plain = (s) => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase().trim();
export const searchBy = { filterOption: (input, option) => plain(option?.label ?? '').includes(plain(input)) };

const textOf = (node) => React.Children.toArray(node).map((c) => (React.isValidElement(c) ? textOf(c.props.children) : String(c))).join('');
const optionsOf = (children) => React.Children.toArray(children).flatMap((c) => {
  if (!React.isValidElement(c)) return [];
  if (c.type !== 'option') return optionsOf(c.props.children);
  const label = textOf(c.props.children);
  return [{ value: String(c.props.value ?? label), label, disabled: c.props.disabled }];
});

/**
 * Thay cho <select>: viết <option> như cũ, thêm gõ để tìm.
 * onChange nhận { target: { name, value } } và `name` vẫn đi theo FormData của form.
 */
export default function Pick({ children, value, defaultValue, onChange, name, className = '', ...rest }) {
  const options = optionsOf(children);
  const [own, setOwn] = useState(defaultValue);
  const current = String((value !== undefined ? value : own) ?? options[0]?.value ?? '');
  const field = useRef(null);

  useEffect(() => { // form.reset() thì về lại giá trị ban đầu
    const form = field.current?.form;
    const reset = () => setOwn(defaultValue);
    form?.addEventListener('reset', reset);
    return () => form?.removeEventListener('reset', reset);
  }, [defaultValue]);

  return (
    <ConfigProvider theme={THEME}>
      <Select {...rest} className={`pk ${className}`} value={current} options={options}
        onChange={(v) => { setOwn(v); onChange?.({ target: { name, value: v } }); }}
        showSearch={searchBy} popupMatchSelectWidth={false} notFoundContent="Không tìm thấy" />
      {name && <input ref={field} type="hidden" name={name} value={current} />}
    </ConfigProvider>
  );
}

/** Ô tìm ở đầu danh sách tích chọn (.multi-list). Dòng đầu "Tất cả" luôn hiện. */
export function FindInList() {
  const find = (e) => {
    const [, ...items] = e.target.parentElement.querySelectorAll(':scope > label');
    for (const item of items) item.hidden = !searchBy.filterOption(e.target.value, { label: item.textContent });
  };
  return <input type="search" className="multi-find" placeholder="Gõ để tìm…" aria-label="Tìm trong danh sách" onInput={find} />;
}
