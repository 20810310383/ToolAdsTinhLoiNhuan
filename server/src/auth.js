import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { config } from './config.js';
import { User } from './models.js';

const COOKIE = 'ads_session';
const WEEK = 7 * 24 * 3600 * 1000;
const attempts = new Map();

export const hashPassword = (password) => bcrypt.hash(password, 11);
export const publicUser = (u) => ({ id: String(u._id), username: u.username, name: u.name, role: u.role, hasToken: Boolean(u.metaToken), hasGoogle: Boolean(u.googleToken), hasSheet: Boolean(u.sheetUrl && u.sheetSecret), sheetMode: u.sheetMode || 'server', leadSource: u.leadSource || 'meta', dedupeOrders: Boolean(u.dedupeOrders) });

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
  // Admin chọn xem dữ liệu của người khác (header X-View-As): mọi API đọc chạy như thể là người đó, nhưng chỉ được xem.
  const as = String(req.headers['x-view-as'] ?? '');
  if (user.role === 'admin' && /^[a-f\d]{24}$/i.test(as) && as !== String(user._id)) {
    const target = await User.findById(as);
    if (target) {
      if (!['GET', 'HEAD'].includes(req.method)) return res.status(403).json({ error: 'Đang xem dữ liệu của người khác nên chỉ được xem, không sửa. Chọn lại "Dữ liệu của tôi" để thao tác.' });
      req.actor = user;
      req.user = target;
    }
  }
  next();
}

export function requireAdmin(req, res, next) {
  if ((req.actor ?? req.user).role !== 'admin') return res.status(403).json({ error: 'Chỉ admin được làm việc này' });
  next();
}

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
