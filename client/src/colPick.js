// Bảng chọn cột mở lên hoặc xuống tuỳ chỗ trống: giới hạn chiều cao theo phía rộng hơn để không bị khuất.
export function fitColPick(event) {
  const box = event.currentTarget.getBoundingClientRect();
  const space = Math.max(box.top, window.innerHeight - box.bottom) - 90; // chừa tiêu đề và viền popover
  document.documentElement.style.setProperty('--col-pick-max', `${Math.max(160, space)}px`);
}
