export async function api(path, { method = 'GET', body } = {}) {
  const res = await fetch(`/api${path}`, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Lỗi ${res.status}`);
  return data;
}

export const money = (n) => (n === null || n === undefined ? '—' : Math.round(n).toLocaleString('vi-VN'));

const vn = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' });
export const day = (offset = 0) => vn.format(new Date(Date.now() + offset * 86400000));

/** Sao chép văn bản vào clipboard và hiện thông báo nhỏ ở cuối màn hình. */
export async function copyText(text, label = 'ID') {
  let ok = true;
  try { await navigator.clipboard.writeText(text); } catch {
    const ta = document.createElement('textarea');
    ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    try { ok = document.execCommand('copy'); } catch { ok = false; }
    ta.remove();
  }
  let el = document.getElementById('copy-toast');
  if (!el) { el = document.createElement('div'); el.id = 'copy-toast'; document.body.appendChild(el); }
  el.textContent = ok ? `Đã sao chép ${label}: ${text}` : 'Không sao chép được, hãy chọn và nhấn Ctrl+C';
  el.className = `show${ok ? '' : ' fail'}`;
  clearTimeout(el._t);
  el._t = setTimeout(() => { el.className = ''; }, 2000);
}
