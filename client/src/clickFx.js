// Gợn sóng nhẹ tại chỗ bấm chuột trái, và chặn chuột phải / F12 / phím mở công cụ trình duyệt.
// Chỉ cản người dùng thường: không thay được việc phân quyền ở máy chủ.
const calm = window.matchMedia('(prefers-reduced-motion: reduce)');

document.addEventListener('pointerdown', (e) => {
  if (e.button !== 0 || e.pointerType !== 'mouse' || calm.matches) return;
  const dot = document.createElement('span');
  dot.className = 'click-ripple';
  dot.style.left = `${e.clientX}px`;
  dot.style.top = `${e.clientY}px`;
  dot.addEventListener('animationend', () => dot.remove());
  document.body.appendChild(dot);
}, true);

// Lúc chạy local (npm run dev) vẫn mở được F12 để sửa lỗi.
if (import.meta.env.PROD) {
  document.addEventListener('contextmenu', (e) => e.preventDefault(), true);
  document.addEventListener('keydown', (e) => {
    const key = e.key.toLowerCase();
    const devtools = (e.ctrlKey && e.shiftKey && ['i', 'j', 'c'].includes(key)) // Windows
      || (e.metaKey && e.altKey && ['KeyI', 'KeyJ', 'KeyC', 'KeyU'].includes(e.code)); // Mac
    if (key === 'f12' || devtools || (e.ctrlKey && key === 'u')) {
      e.preventDefault();
      e.stopPropagation();
    }
  }, true);
}
