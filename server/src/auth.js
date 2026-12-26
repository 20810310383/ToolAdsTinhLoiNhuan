import { loginsOf } from './googleLogins.js';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { config } from './config.js';
import { Team, User } from './models.js';
import { canViewUser, effectivePermissions, roleOf, viewingPermissions } from './permissions.js';

const COOKIE = 'ads_session';
const WEEK = 7 * 24 * 3600 * 1000;
const attempts = new Map();

export const hashPassword = (password) => bcrypt.hash(password, 11);
export const publicUser = (u) => ({ id: String(u._id), username: u.username, name: u.name, role: roleOf(u), permissions: effectivePermissions(u), customPerms: Array.isArray(u.permissions) && u.permissions.length > 0, hasToken: Boolean(u.metaToken), hasGoogle: loginsOf(u).length > 0, hasSheet: Boolean(u.sheetUrl && u.sheetSecret), sheetMode: u.sheetMode || 'server', dedupeOrders: Boolean(u.dedupeOrders) });

const cookieOptions = (req) => ({ httpOnly: true, sameSite: 'strict', secure: req.secure, path: '/' });

export async function login(req, res) {
  const now = Date.now();
  let a = attempts.get(req.ip);
  if (!a || a.until < now) attempts.set(req.ip, (a = { count: 0, until: now + 15 * 60000 }));
  if (a.count >= 10) return res.status(429).json({ error: 'Sai quá nhiều lần, thử lại sau 15 phút' });

  const username = String(req.body?.username ?? '').trim().toLowerCase();
  const user = await User.findOne({ username });
  const ok = user && (await bcrypt.compare(String(req.body?.password ?? ''), user.passwordHash));
  if (!ok) {
    a.count += 1;
    return res.status(401).json({ error: 'Sai tên đăng nhập hoặc mật khẩu' });
  }
  attempts.delete(req.ip);
  // `pw` làm phiên cũ hết hiệu lực khi đổi mật khẩu.
  const token = jwt.sign({ sub: String(user._id), pw: user.passwordHash.slice(-10) }, config.jwtSecret, { expiresIn: '7d' });
  res.cookie(COOKIE, token, { ...cookieOptions(req), maxAge: WEEK });
  res.json(publicUser(user));
}

export function logout(req, res) {
  res.clearCookie(COOKIE, cookieOptions(req));
  res.json({ ok: true });
}

export async function requireUser(req, res, next) {
  const token = req.headers.cookie?.split('; ').find((c) => c.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1);
  let payload;
  try {
    payload = jwt.verify(token ?? '', config.jwtSecret);
  } catch {
    return res.status(401).json({ error: 'Cần đăng nhập' });
  }
  const user = await User.findById(payload.sub);
  if (!user || user.passwordHash.slice(-10) !== payload.pw) return res.status(401).json({ error: 'Cần đăng nhập' });
  req.user = user;
  req.perms = effectivePermissions(user);
  // Xem dữ liệu của người khác (header X-View-As): admin xem và sửa được mọi người, leader chỉ xem nhân viên trong team của mình.
  const as = String(req.headers['x-view-as'] ?? '');
  // Các việc của chính người đăng nhập, không phụ thuộc đang xem ai.
  const own = req.path === '/me/password' || /^\/teams(\/|$)/.test(req.path);
  if (as && as !== String(user._id) && !own) {
    const target = /^[a-f\d]{24}$/i.test(as) ? await User.findById(as) : null;
    const team = target?.team && user.role !== 'admin' ? await Team.findById(target.team) : null;
    if (target && canViewUser(user, target, team)) {
      req.actor = user;
      req.user = target;
      req.perms = viewingPermissions(user);
      if (user.role !== 'admin' && !['GET', 'HEAD'].includes(req.method)) {
        return res.status(403).json({ error: 'Bạn đang xem dữ liệu của nhân viên nên không sửa được. Hãy chuyển về "Dữ liệu của tôi".' });
      }
    } else if (req.path !== '/me') {
      // /me vẫn trả về chính mình để giao diện tự thoát chế độ xem.
      return res.status(403).json({ error: 'Bạn không còn quyền xem dữ liệu của người này' });
    }
  }
  next();
}

export function requireAdmin(req, res, next) {
  if ((req.actor ?? req.user).role !== 'admin') return res.status(403).json({ error: 'Chỉ admin được làm việc này' });
  next();
}

// Chặn theo quyền của người đang đăng nhập, không phải của người đang được xem.
export const can = (...keys) => (req, res, next) => {
  if (!keys.some((k) => req.perms.includes(k))) return res.status(403).json({ error: 'Bạn không có quyền làm việc này' });
  next();
};

export async function ensureAdmin() {
  if (await User.exists({ role: 'admin' })) return;
  if (config.adminPassword.length < 8) throw new Error('Đặt ADMIN_PASSWORD (ít nhất 8 ký tự) trong .env để tạo admin');
  await User.create({
    username: config.adminUsername,
    name: 'Quản trị',
    role: 'admin',
    passwordHash: await hashPassword(config.adminPassword),
  });
  console.log(`Đã tạo tài khoản admin "${config.adminUsername}"`);
}
