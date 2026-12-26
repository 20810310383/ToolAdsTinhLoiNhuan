import React from 'react';
import { Select } from 'antd';
import { searchBy } from './Pick.jsx';
import { CloseOutlined, TeamOutlined, UserOutlined } from '@ant-design/icons';

// Màu avatar: cùng một người luôn ra cùng một màu.
const TONES = 6;
const toneOf = (key) => [...key].reduce((s, c) => (s * 31 + c.charCodeAt(0)) >>> 0, 0) % TONES;
const initials = (name) => name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || '?';

function Avatar({ o }) {
  if (o.kind === 'me') return <span className="pa pa-me"><UserOutlined /></span>;
  if (o.kind === 'team') return <span className="pa pa-team"><TeamOutlined /></span>;
  return <span className={`pa pa-${toneOf(String(o.value))}`}>{initials(o.label)}</span>;
}

/** Ô chọn "Dữ liệu của": mỗi mục có avatar, mục cả team có thêm số người. */
export default function ViewPicker({ options, ...rest }) {
  const byValue = new Map(options.flatMap((o) => o.options ?? [o]).map((o) => [o.value, o]));

  function tag({ value, label, closable, onClose }) {
    const o = byValue.get(value);
    // Không có mục tương ứng = ô "+ N" khi không đủ chỗ.
    if (!o) return <span className="pick-chip more">{label}</span>;
    return (
      <span className="pick-chip" onMouseDown={(e) => { e.preventDefault(); e.stopPropagation(); }}>
        <Avatar o={o} />
        <span className="pick-chip-name">{o.label}</span>
        {closable && <CloseOutlined className="pick-chip-x" aria-label={`Bỏ ${o.label}`} onClick={onClose} />}
      </span>
    );
  }

  return (
    <Select {...rest} className="page-pick" aria-label="Xem dữ liệu của" mode="multiple" maxTagCount="responsive" allowClear
      prefix={<span className="pick-label"><UserOutlined /> Dữ liệu của</span>}
      options={options} tagRender={tag} listHeight={360} popupMatchSelectWidth={300} placement="bottomRight"
      classNames={{ popup: { root: 'pick-popup' } }} showSearch={searchBy} notFoundContent="Không tìm thấy ai"
      optionRender={({ data }) => (
        <span className="pick-opt">
          <Avatar o={data} />
          <span className="pick-opt-text">
            <b>{data.label}</b>
            {data.sub && <small>{data.sub}</small>}
          </span>
        </span>
      )} />
  );
}
