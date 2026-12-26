import { useState } from 'react';
import Pick from './Pick.jsx';

/** Chia trang phía trình duyệt: trả về các dòng của trang hiện tại và số liệu cho <Pager />. */
export function usePaged(items, initialSize = 20) {
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(initialSize);
  const pages = Math.max(1, Math.ceil(items.length / size));
  const current = Math.min(page, pages);
  const shown = items.slice((current - 1) * size, current * size);
  return {
    shown, total: items.length, pages, current, size,
    setPage, setSize: (n) => { setSize(n); setPage(1); }, reset: () => setPage(1),
  };
}

export default function Pager({ paged, sizes = [20, 30, 50, 100], note }) {
  const { total, pages, current, size, setPage, setSize } = paged;
  return (
    <div className="grid-foot">
      <span className="muted-line">{total ? `${(current - 1) * size + 1}–${Math.min(current * size, total)} / ${total}` : '0 mục'}{note ? ` · ${note}` : ''}</span>
      <span className="pager">
        <Pick value={size} onChange={(e) => setSize(Number(e.target.value))} aria-label="Số dòng mỗi trang">
          {sizes.map((n) => <option key={n} value={n}>{n} dòng/trang</option>)}
        </Pick>
      </span>
      {pages > 1 && (
        <span className="pager">
          <button type="button" disabled={current <= 1} onClick={() => setPage(current - 1)}>‹</button>
          <span>{current} / {pages}</span>
          <button type="button" disabled={current >= pages} onClick={() => setPage(current + 1)}>›</button>
        </span>
      )}
    </div>
  );
}
