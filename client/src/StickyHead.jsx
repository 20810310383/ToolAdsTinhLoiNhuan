import { useEffect, useRef } from 'react';

// Trên điện thoại bảng chỉ cuộn ngang (cuộn dọc là cuộn cả trang), nên hàng tiêu đề không tự dính được.
// Đây là bản sao của tiêu đề bảng đứng ngay sau nó, hiện cố định dưới header khi tiêu đề thật đã trôi khỏi màn hình.
export default function StickyHead() {
  const wrap = useRef(null);
  useEffect(() => {
    const el = wrap.current;
    const box = el.nextElementSibling;
    const table = box.querySelector('table');
    const head = table?.tHead;
    if (!head) return undefined;
    const narrow = window.matchMedia('(max-width: 760px)');
    let copy;

    const place = () => {
      if (!narrow.matches) { el.style.display = 'none'; return; }
      const top = document.querySelector('header')?.getBoundingClientRect().bottom ?? 0;
      const r = box.getBoundingClientRect();
      const show = r.top < top && r.bottom > top + head.offsetHeight + 40;
      el.style.display = show ? 'block' : 'none';
      if (!show) return;
      el.style.top = `${top}px`;
      el.style.left = `${r.left}px`;
      el.style.width = `${r.width}px`;
      el.scrollLeft = box.scrollLeft;
    };
    const build = () => {
      copy = document.createElement('table');
      const cols = document.createElement('colgroup');
      for (const th of head.rows[0].cells) {
        cols.appendChild(document.createElement('col')).style.width = `${th.getBoundingClientRect().width}px`;
      }
      copy.style.width = `${table.getBoundingClientRect().width}px`;
      copy.append(cols, head.cloneNode(true));
      // cloneNode không chép trạng thái "chọn một phần" của ô tích
      const from = head.querySelectorAll('input');
      copy.querySelectorAll('input').forEach((box2, i) => { box2.indeterminate = from[i].indeterminate; });
      el.replaceChildren(copy);
      place();
    };

    // Bấm trên bản sao = bấm đúng nút/ô tích ở tiêu đề thật (sắp xếp, chọn tất cả).
    const onClick = (e) => {
      const hit = e.target.closest('button, input');
      if (!hit) return;
      e.preventDefault();
      const i = [...copy.querySelectorAll('button, input')].indexOf(hit);
      head.querySelectorAll('button, input')[i]?.click();
    };
    const fromHead = () => { if (el.style.display !== 'none') box.scrollLeft = el.scrollLeft; };
    const fromBox = () => { el.scrollLeft = box.scrollLeft; };

    el.addEventListener('click', onClick);
    el.addEventListener('scroll', fromHead, { passive: true });
    box.addEventListener('scroll', fromBox, { passive: true });
    window.addEventListener('scroll', place, { passive: true });
    window.addEventListener('resize', build);
    const ro = new ResizeObserver(build); // đổi độ rộng cột, ẩn/hiện cột
    ro.observe(table);
    build();
    return () => {
      el.removeEventListener('click', onClick);
      el.removeEventListener('scroll', fromHead);
      box.removeEventListener('scroll', fromBox);
      window.removeEventListener('scroll', place);
      window.removeEventListener('resize', build);
      ro.disconnect();
    };
  });
  return <div ref={wrap} className="rp-headfix card table rp-table" aria-hidden="true" />;
}
