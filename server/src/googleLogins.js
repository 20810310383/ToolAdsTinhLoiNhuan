/**
 * Một người dùng có thể kết nối nhiều Gmail để đọc Google Ads.
 * `user.googleToken` là Gmail kết nối từ trước (chưa lưu địa chỉ), giữ nguyên để không phải kết nối lại;
 * các Gmail sau nằm trong `user.googleLogins`. Token ở đây vẫn ở dạng đã mã hóa.
 */
export const LEGACY_LOGIN = 'legacy';

export function loginsOf(user) {
  const legacy = user?.googleToken ? [{ id: LEGACY_LOGIN, email: '', token: user.googleToken }] : [];
  const added = (user?.googleLogins ?? []).map((l) => ({ id: String(l._id), email: l.email || '', token: l.token }));
  return [...legacy, ...added];
}

// Gmail dùng cho một tài khoản quảng cáo: đúng cái đã gán, không còn thì lấy cái đầu tiên.
export function loginFor(user, account) {
  const logins = loginsOf(user);
  return logins.find((l) => l.id === account?.googleLogin) ?? logins[0] ?? null;
}

// Kết nối lại cùng một Gmail thì thay token, Gmail mới thì thêm vào.
export function saveLogin(user, { email, sealed }) {
  const same = email && user.googleLogins.find((l) => l.email === email);
  if (same) same.token = sealed;
  else user.googleLogins.push({ email, token: sealed });
}

export function removeLogin(user, id) {
  if (id === LEGACY_LOGIN) user.googleToken = '';
  else user.googleLogins = user.googleLogins.filter((l) => String(l._id) !== id);
}

/**
 * Sau khi liệt kê tài khoản của mọi Gmail: tài khoản đã thêm mà đang trỏ vào Gmail không còn, hoặc Gmail
 * không thấy được nó, thì chuyển sang Gmail thấy được. Gmail đang lỗi thì chưa kết luận, để nguyên.
 * `seen`: Map actId -> [{ loginId, loginCustomerId }].
 */
export function reassignments(user, accounts, seen, failed) {
  return accounts.flatMap((account) => {
    const options = seen.get(account.actId);
    if (!options?.length) return [];
    const current = loginFor(user, account);
    const gone = Boolean(account.googleLogin) && current?.id !== account.googleLogin;
    if (!gone && (failed.has(current?.id) || options.some((o) => o.loginId === current?.id))) return [];
    return [{ id: account._id, googleLogin: options[0].loginId, loginCustomerId: options[0].loginCustomerId || '' }];
  });
}
