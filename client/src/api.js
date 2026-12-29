/** Admin đang xem dữ liệu của ai (id người dùng); rỗng = của chính mình. */
export const getViewAs = () => { try { return localStorage.getItem('adsViewAs') || ''; } catch { return ''; } };
export const setViewAs = (id) => { try { id ? localStorage.setItem('adsViewAs', id) : localStorage.removeItem('adsViewAs'); } catch {} };
/** Các mục đang chọn ở ô "Dữ liệu của": 'me', id người dùng, 'team:<id>'. null = chưa chọn lần nào; [] = tất cả. */
export const getViewSel = () => { try { const v = JSON.parse(localStorage.getItem('adsViewSel')); return Array.isArray(v) ? v : null; } catch { return null; } };
export const setViewSel = (v) => { try { v ? localStorage.setItem('adsViewSel', JSON.stringify(v)) : localStorage.removeItem('adsViewSel'); } catch {} };

export async function api(path, { method = 'GET', body } = {}) {
  const headers = { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(getViewAs() ? { 'X-View-As': getViewAs() } : {}) };
  const res = await fetch(`/api${path}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || `Lỗi ${res.status}`), { status: res.status });
  return data;
}

/** Các mục sửa %/giá trị theo ý người dùng (báo cáo, đề xuất, theo ngày): vẫn cache localStorage, thêm lưu DB. */
// Bộ nhớ trình duyệt chỉ giữ số sửa của chính người đăng nhập: đang xem người khác thì chỉ dùng bản trên máy chủ.
export const readLocal = (kind) => { if (getViewAs()) return {}; try { return JSON.parse(localStorage.getItem(kind)) || {}; } catch { return {}; } };
export const writeLocal = (kind, values) => { if (getViewAs()) return; try { localStorage.setItem(kind, JSON.stringify(values)); } catch {} };
export const loadOverride = (kind) => api(`/overrides/${kind}`).catch(() => ({}));
export const saveOverride = (kind, values) => api(`/overrides/${kind}`, { method: 'PUT', body: values }).catch((e) => {
  console.error('Không lưu được vào DB', kind, e);
  let el = document.getElementById('copy-toast');
  if (!el) { el = document.createElement('div'); el.id = 'copy-toast'; document.body.appendChild(el); }
  el.textContent = `Chưa lưu được lên máy chủ (chỉ lưu trên trình duyệt này): ${e.message}`;
  el.className = 'show fail';
  clearTimeout(el._t); el._t = setTimeout(() => { el.className = ''; }, 5000);
});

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

// Khoảng "Tháng này" (tới hôm nay) và "Tháng trước" (trọn tháng) theo giờ Việt Nam, gọi lúc hiển thị để qua ngày không bị cũ.
export function monthPresets() {
  const [y, m] = day().split('-').map(Number);
  const iso = (month, date) => new Date(Date.UTC(y, month, date)).toISOString().slice(0, 10);
  return [['Tháng này', iso(m - 1, 1), day()], ['Tháng trước', iso(m - 2, 1), iso(m - 1, 0)]];
}
