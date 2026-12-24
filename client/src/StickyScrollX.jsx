import { useEffect, useRef } from 'react';

// Thanh kéo ngang dính ở mép dưới màn hình cho khối đứng ngay trước nó (bảng),
// chỉ hiện khi thanh kéo thật của bảng còn khuất bên dưới.
export default function StickyScrollX() {
  const wrap = useRef(null);
  useEffect(() => {
    const el = wrap.current;
    const box = el.previousElementSibling;
    const bar = el.firstChild;
    const update = () => {
      const r = box.getBoundingClientRect();
      // Đang tích dòng thì thanh tổng nằm ở đáy màn hình: đẩy thanh kéo lên trên nó.
      const pick = document.querySelector('.pick-bar')?.getBoundingClientRect();
      const floor = pick && pick.top < window.innerHeight ? pick.top - 4 : window.innerHeight;
      el.style.bottom = `${window.innerHeight - floor}px`;
      // Bù bề rộng thanh cuộn dọc của bảng để hai bên kéo hết cỡ cùng lúc.
      bar.firstChild.style.width = `${box.scrollWidth + bar.clientWidth - box.clientWidth}px`;
      bar.style.visibility = box.scrollWidth > box.clientWidth + 1 && r.bottom > floor && r.top < floor - 80 ? 'visible' : 'hidden';
      bar.scrollLeft = box.scrollLeft;
    };
    const fromBar = () => { box.scrollLeft = bar.scrollLeft; };
    const fromBox = () => { bar.scrollLeft = box.scrollLeft; };
    bar.addEventListener('scroll', fromBar, { passive: true });
    box.addEventListener('scroll', fromBox, { passive: true });
    window.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update);
    const ro = new ResizeObserver(update); // đổi độ rộng cột, ẩn/hiện cột
    ro.observe(box);
    const table = box.querySelector('table');
    if (table) ro.observe(table);
    update();
    return () => {
      bar.removeEventListener('scroll', fromBar);
      box.removeEventListener('scroll', fromBox);
      window.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
      ro.disconnect();
    };
  });
  return <div ref={wrap} className="hbar" aria-hidden="true"><div tabIndex={-1}><div /></div></div>;
}
