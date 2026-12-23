// Danh mục trang + chức năng của từng trang. Quyền lưu dạng "trang.chucnang", ví dụ "orders.delete".
// "view" = được vào trang. Admin luôn có toàn quyền; trang "users" chỉ admin.
export const PAGES = [
  { key: 'setup', label: 'Cài đặt', actions: { view: 'Xem trang', edit: 'Sửa kết nối, token, tài khoản & mã sản phẩm' } },
  { key: 'report', label: 'Báo cáo', actions: { view: 'Xem trang', sync: 'Lấy số / đẩy Google Sheet', edit: 'Sửa % & ngưỡng đề xuất' } },
  { key: 'daily', label: 'Chi tiêu hàng ngày', actions: { view: 'Xem trang', sync: 'Lấy số / đẩy Google Sheet' } },
  { key: 'orders', label: 'Đơn hàng', actions: { view: 'Xem trang', delete: 'Xóa đơn', settings: 'Đổi nguồn lead, URL nhận đơn, lọc trùng' } },
  { key: 'trend', label: 'Giá số', actions: { view: 'Xem trang' } },
  { key: 'grid', label: 'Giá số theo giờ', actions: { view: 'Xem trang' } },
  { key: 'care', label: 'Care ads', actions: { view: 'Xem trang' } },
  { key: 'pricesheet', label: 'Giá số (thử nghiệm)', actions: { view: 'Xem trang' } },
  { key: 'accounts', label: 'Tài khoản ads', actions: { view: 'Xem trang', edit: 'Thêm / sửa / xóa tài khoản' } },
  { key: 'products', label: 'Hòa vốn', actions: { view: 'Xem trang', edit: 'Thêm / sửa / xóa mã sản phẩm' } },
  { key: 'campaigns', label: 'Chiến dịch', actions: { view: 'Xem trang', edit: 'Gán chiến dịch cho sản phẩm' } },
  { key: 'telegram', label: 'Telegram', actions: { view: 'Xem trang', edit: 'Sửa cấu hình & gửi thử' } },
  { key: 'guide', label: 'Hướng dẫn', actions: { view: 'Xem trang' } },
];

export const ROLES = ['admin', 'leader', 'nhanvienmkt', 'sale'];
export const ALL_KEYS = PAGES.flatMap((p) => Object.keys(p.actions).map((a) => `${p.key}.${a}`));

const pick = (pages, extra = {}) => PAGES.filter((p) => pages.includes(p.key)).flatMap((p) => Object.keys(p.actions).filter((a) => extra[p.key] ? extra[p.key].includes(a) : true).map((a) => `${p.key}.${a}`));

// Quyền mặc định theo vai trò (admin có thể chỉnh riêng từng người).
export const PRESETS = {
  admin: ALL_KEYS,
  leader: ALL_KEYS,
  nhanvienmkt: pick(['setup', 'report', 'daily', 'orders', 'trend', 'grid', 'care', 'pricesheet', 'accounts', 'products', 'campaigns', 'telegram', 'guide'], { orders: ['view'] }),
  sale: pick(['orders', 'guide'], { orders: ['view'] }),
};

// Vai trò cũ "staff" giữ nguyên quyền như trước (tương đương leader).
export const roleOf = (u) => (u.role === 'admin' ? 'admin' : u.role === 'staff' ? 'leader' : ROLES.includes(u.role) ? u.role : 'nhanvienmkt');

export function effectivePermissions(u) {
  const role = roleOf(u);
  if (role === 'admin') return [...ALL_KEYS, 'users.view'];
  const own = Array.isArray(u.permissions) && u.permissions.length ? u.permissions : null;
  const list = (own ?? PRESETS[role]).filter((k) => ALL_KEYS.includes(k));
  // Có quyền chức năng thì tự có quyền vào trang.
  const pages = new Set(list.map((k) => k.split('.')[0]));
  return [...new Set([...list, ...[...pages].map((p) => `${p}.view`)])];
}

export const sanitize = (list) => [...new Set((Array.isArray(list) ? list : []).filter((k) => ALL_KEYS.includes(k)))];

// Admin xem được mọi người; leader chỉ xem được nhân viên MKT thuộc team do mình phụ trách; còn lại chỉ xem chính mình.
export function canViewUser(actor, target, team) {
  if (String(actor._id) === String(target._id)) return true;
  const role = roleOf(actor);
  if (role === 'admin') return true;
  return role === 'leader' && roleOf(target) === 'nhanvienmkt' && Boolean(target.team) && Boolean(team)
    && String(target.team) === String(team._id) && String(team.leader) === String(actor._id);
}

// Leader đang xem nhân viên thì chỉ xem: bỏ mọi quyền sửa và các trang chứa token, khóa kết nối của nhân viên.
const PRIVATE_PAGES = ['setup', 'telegram'];
export function viewingPermissions(actor) {
  const have = effectivePermissions(actor);
  if (roleOf(actor) === 'admin') return have;
  return have.filter((k) => k.endsWith('.view') && !PRIVATE_PAGES.includes(k.split('.')[0]));
}
