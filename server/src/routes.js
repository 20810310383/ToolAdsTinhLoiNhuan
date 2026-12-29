import { createHmac, timingSafeEqual } from 'node:crypto';
import { isIP } from 'node:net';
import express from 'express';
import { fileURLToPath } from 'node:url';
import { can, hashPassword, login, logout, publicUser, requireAdmin, requireUser } from './auth.js';
import { canViewUser, PAGES, PRESETS, ROLES, roleOf, sanitize } from './permissions.js';
import { combineReports, sharedAccounts } from './combine.js';
import { config } from './config.js';
import { normalizeSettings } from './advisor.js';
import { loadAdvisor, loadAdvisorSettings, loadBudgetEffect, loadReport, loadTrend, loadTrendGrid, loadCare, loadPriceSheet } from './data.js';
import { addDays, isDate, today } from './dates.js';
import { AdAccount, Adset, AdsetStat, AdvisorSetting, AppSetting, BudgetLog, Campaign, DailyStat, Order, Product, ReportOverride, SpamRule, Team, User } from './models.js';
import { countSkus, DEDUPE_DAYS, DEDUPE_LOOKBACK, filterSku, fillAdNames, findDuplicates, NO_SKU, newOrderKey, normalizeOrder, orderChannel, withCode, spamFor } from './orders.js';
import { isExcluded, spamIp, spamPhone } from './spam.js';
import { detectProduct, isGroup } from './report.js';
import { decrypt, encrypt } from './secret.js';
import { accessToken, authUrl, cleanCustomerId, exchangeCode, fetchGoogleAccounts, isCustomerId } from './google.js';
import { fetchAdAccounts } from './meta.js';
import { activeLimit, alertAdmins, budgetMailHtml, budgetMessages, budgetSetting, canReceive, hasMail, hasTelegram, mailSubject, REPEATS, runBudgetAlerts } from './budgetAlert.js';
import { googleMailHtml, googleMessages, googleSubject } from './budgetGoogle.js';
import { sendTelegram, tokenOf } from './notify.js';
import { isEmail, mailReady, sendMail } from './mail.js';
import { addOrphanLeads, buildMatrix } from './matrix.js';
import { isScriptUrl, pushMatrix, pushSheet, sheetEnabled, targetFor } from './sheet.js';
import { ingestGoogle, resyncOwner, syncAll } from './sync.js';
import { accountBudgetReport, setBudgetExcluded } from './accountBudget.js';
import { buildScript, hasActivity, parsePayload, scriptDays } from './googleScript.js';
import { countOp, googleMinutes, MINUTE_CHOICES, usageToday } from './googleQuota.js';
import { loginsOf, reassignments, removeLogin, saveLogin } from './googleLogins.js';

const fail = (status, message) => Object.assign(new Error(message), { status });
const text = (v) => String(v ?? '').trim();
const isId = (v) => /^[a-f\d]{24}$/i.test(text(v));

function reportParams(source) {
  const from = text(source.from) || today();
  const to = text(source.to) || from;
  const group = text(source.group) || 'daily';
  if (!isDate(from) || !isDate(to) || from > to) throw fail(400, 'Khoảng ngày không hợp lệ');
  if (to > addDays(from, 366)) throw fail(400, 'Chọn tối đa 1 năm');
  if (!isGroup(group)) throw fail(400, 'Kiểu gộp không hợp lệ');
  // Một hoặc nhiều tài khoản, cách nhau bằng dấu phẩy.
  const accountId = text(source.accountId).split(',').map((x) => x.trim()).filter(isId).join(',');
  const list = (v) => text(v).split(',').map((x) => x.trim()).filter(Boolean).slice(0, 200).join(',');
  // Tab Facebook / Google trên báo cáo; bỏ trống là tất cả.
  const platform = ['facebook', 'google'].includes(text(source.platform)) ? text(source.platform) : '';
  return { from, to, group, accountId, platform, product: list(source.product), adset: list(source.adset), campaign: list(source.campaign) };
}

export const router = express.Router();

router.post('/login', login);
router.post('/logout', logout);

// Web khách đẩy đơn về bằng khóa riêng của từng người, không cần đăng nhập. Cho phép gọi từ trình duyệt (CORS).
router.options('/orders/ingest/:key', (req, res) => {
  res.set({ 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type' });
  res.sendStatus(204);
});
router.post('/orders/ingest/:key', async (req, res) => {
  res.set('Access-Control-Allow-Origin', '*');
  const key = text(req.params.key);
  const user = key.length >= 16 ? await User.findOne({ orderKey: key }) : null;
  if (!user) throw fail(401, 'Khóa không đúng');
  const data = normalizeOrder(req.body, { ip: req.ip });
  if (!data) throw fail(400, 'Thiếu tên hoặc số điện thoại');
  const fields = withCode(data);
  // Lưu luôn tên chiến dịch/nhóm; lỗi tra cứu thì vẫn nhận đơn. Không trả tên về vì khóa nằm công khai trên trang bán hàng.
  await fillAdNames(user._id, [fields]).catch((err) => console.warn('Không điền được tên quảng cáo:', err.message));
  try {
    const order = await Order.create({ ...fields, owner: user._id });
    res.json({ ok: true, id: String(order._id), code: order.orderCode });
  } catch (err) {
    if (err.code !== 11000) throw err;
    res.json({ ok: true, duplicate: true });
  }
});

// Google Ads: người dùng bấm "Kết nối" rồi Google chuyển hướng về đây (khác trang web nên không có cookie),
// vì vậy danh tính nằm trong state có ký bằng bí mật của máy chủ.
const signState = (userId) => {
  const body = `${userId}.${Date.now()}`;
  return `${body}.${createHmac('sha256', config.jwtSecret).update(body).digest('hex')}`;
};
function readState(state) {
  const [userId, at, sig] = String(state || '').split('.');
  if (!userId || !at || !sig) return null;
  const good = createHmac('sha256', config.jwtSecret).update(`${userId}.${at}`).digest('hex');
  const a = Buffer.from(sig);
  const b = Buffer.from(good);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  return Date.now() - Number(at) < 15 * 60 * 1000 ? userId : null;
}
const googleRedirect = (req) => config.googleRedirect || `${req.protocol}://${req.get('host')}/api/google/callback`;

router.get('/google/callback', async (req, res) => {
  const userId = readState(req.query.state);
  const user = userId && isId(userId) ? await User.findById(userId) : null;
  if (!user || !req.query.code) return res.redirect('/?google=error');
  try {
    const { refreshToken, email } = await exchangeCode({ code: String(req.query.code), clientId: config.googleClientId, clientSecret: config.googleClientSecret, redirectUri: googleRedirect(req) });
    saveLogin(user, { email, sealed: encrypt(refreshToken, config.jwtSecret) });
    await user.save();
    resyncOwner(user._id).catch(() => {});
    res.redirect('/?google=ok');
  } catch (err) {
    res.redirect(`/?google=error&message=${encodeURIComponent(err.message.slice(0, 200))}`);
  }
});

// Google Ads Script đặt trong tài khoản quảng cáo tự gửi số về bằng khóa riêng của từng người, không cần đăng nhập.
async function scriptOwner(req) {
  const key = text(req.params.key);
  const user = key.length >= 16 ? await User.findOne({ adsScriptKey: key }) : null;
  if (!user) throw fail(401, 'Khóa script không đúng hoặc đã đổi: vào web, mục Cài đặt, sao chép lại script');
  return user;
}

// Script hỏi trước: tài khoản này cần gửi số của mấy ngày.
router.get('/google/script/:key', async (req, res) => {
  const user = await scriptOwner(req);
  const actId = cleanCustomerId(req.query.customerId);
  if (!isCustomerId(actId)) throw fail(400, 'ID khách hàng Google Ads không hợp lệ');
  const account = await AdAccount.findOne({ owner: user._id, actId, platform: 'google' }, 'lastScriptAt');
  res.json({ days: scriptDays(account?.lastScriptAt) });
});

router.post('/google/script/:key', async (req, res) => {
  const user = await scriptOwner(req);
  const data = parsePayload(req.body);
  let account = await AdAccount.findOne({ owner: user._id, actId: data.actId, platform: 'google' });
  if (!account) {
    // Script đặt ở tài khoản quản lý gửi cả tài khoản bỏ không: chỉ tự thêm tài khoản đang chạy hoặc có số.
    if (!hasActivity(data)) return res.json({ ok: true, message: 'Chưa có quảng cáo chạy, web chưa thêm tài khoản này' });
    account = await AdAccount.create({ owner: user._id, actId: data.actId, name: data.name, platform: 'google', leadAction: 'conversions', feed: 'script' });
  }
  await ingestGoogle(account, data);
  res.json({ ok: true, message: `Đã gửi số từ ${data.since} đến ${data.until} về web` });
});

router.use(requireUser);

const googleReady = () => Boolean(config.googleClientId && config.googleClientSecret);

router.get('/google/auth-url', can('setup.edit'), (req, res) => {
  if (!googleReady()) throw fail(400, 'Máy chủ chưa cấu hình Google Ads (xem mục Hướng dẫn)');
  res.json({ url: authUrl({ clientId: config.googleClientId, redirectUri: googleRedirect(req), state: signState(String(req.user._id)) }) });
});

// Gộp tài khoản của mọi Gmail đã kết nối: một Gmail lỗi thì các Gmail còn lại vẫn hiện.
router.get('/google/adaccounts', can('setup.edit'), async (req, res) => {
  const logins = loginsOf(req.user);
  if (!logins.length) throw fail(400, 'Hãy kết nối Google Ads trước');
  const onCall = () => countOp(req.user._id);
  const found = new Map();
  const seen = new Map();
  const failed = new Map();
  for (const login of logins) {
    try {
      const token = await accessToken({ refreshToken: decrypt(login.token, config.jwtSecret), clientId: config.googleClientId, clientSecret: config.googleClientSecret });
      for (const item of await fetchGoogleAccounts({ token, devToken: config.googleDevToken, version: config.googleVersion, onCall })) {
        if (!found.has(item.actId)) found.set(item.actId, { ...item, googleLogin: login.id });
        seen.set(item.actId, [...(seen.get(item.actId) ?? []), { loginId: login.id, loginCustomerId: item.loginCustomerId }]);
      }
    } catch (err) {
      failed.set(login.id, { id: login.id, email: login.email, message: err.message });
    }
  }
  if (failed.size === logins.length) throw fail(400, [...failed.values()][0].message);
  const added = await AdAccount.find({ owner: req.user._id, platform: 'google' }, 'actId googleLogin').lean();
  const moves = reassignments(req.user, added, seen, new Set(failed.keys()));
  await Promise.all(moves.map(({ id, ...fields }) => AdAccount.updateOne({ _id: id }, fields)));
  if (moves.length) resyncOwner(req.user._id).catch(() => {});
  res.json({ accounts: [...found.values()], errors: [...failed.values()] });
});

router.get('/google/logins', can('setup.view'), (req, res) => {
  res.json(loginsOf(req.user).map(({ id, email }) => ({ id, email })));
});

// Hạn mức Google Ads dùng chung cả web: ai xem được mục Cài đặt đều thấy còn bao nhiêu và ai đã dùng bao nhiêu.
// Đoạn script chứa khóa bí mật: chỉ đưa cho người được cài đặt, và chỉ admin được lấy hộ người khác.
function scriptReply(req, res) {
  const secret = req.perms.includes('setup.edit') && (!req.actor || req.actor.role === 'admin');
  res.json({ script: secret && req.user.adsScriptKey ? buildScript(`${publicBase(req)}/api/google/script/${req.user.adsScriptKey}`) : '' });
}

router.get('/google/script', can('setup.view'), async (req, res) => {
  if (!req.user.adsScriptKey && !req.actor) {
    req.user.adsScriptKey = newOrderKey();
    await req.user.save();
  }
  scriptReply(req, res);
});

// Đổi khóa: script cũ ngừng gửi được, phải dán lại bản mới.
router.post('/google/script-key', can('setup.edit'), async (req, res) => {
  req.user.adsScriptKey = newOrderKey();
  await req.user.save();
  scriptReply(req, res);
});

router.get('/google/usage', can('setup.view'), async (req, res) => {
  res.json({ ...(await usageToday()), canEdit: (req.actor ?? req.user).role === 'admin' });
});

router.delete('/me/google-logins/:id', can('setup.edit'), async (req, res) => {
  removeLogin(req.user, req.params.id);
  await req.user.save();
  res.json({ ok: true });
});

// Chỉ báo nhập lại khi token Meta hỏng thật: 'key' = máy chủ này không giải mã được (JWT_SECRET khác lúc lưu), 'expired' = Meta báo mã 190.
async function metaTokenError(user) {
  if (user.metaToken) {
    try { decrypt(user.metaToken, config.jwtSecret); } catch { return 'key'; }
  }
  const expired = await AdAccount.exists({ owner: user._id, platform: { $ne: 'google' }, lastError: /^Meta lỗi 190\b/ });
  return expired ? 'expired' : '';
}

router.get('/me', async (req, res) => {
  const tokenError = await metaTokenError(req.user);
  const actor = req.actor ?? req.user;
  const viewing = req.actor ? { id: String(req.user._id), name: req.user.name || req.user.username } : null;
  // role, permissions, self là của người đang đăng nhập; readOnly khi leader xem nhân viên trong team.
  const self = { id: String(actor._id), name: actor.name, username: actor.username };
  res.json({ ...publicUser(req.user), role: roleOf(actor), permissions: req.perms, self, viewing, readOnly: Boolean(viewing) && roleOf(actor) !== 'admin', sheet: sheetEnabled(req.user), token: req.user.role === 'admin' && Boolean(config.metaToken), tokenError });
});

// Token chỉ ghi vào, không bao giờ trả ra ngoài. Gửi chuỗi rỗng để xóa.
async function saveToken(user, value) {
  const token = text(value);
  if (token && !/^[\x21-\x7e]{20,2000}$/.test(token)) throw fail(400, 'Token không hợp lệ, hãy dán nguyên chuỗi Meta cấp');
  user.metaToken = token ? encrypt(token, config.jwtSecret) : '';
  await user.save();
  if (token) await resyncOwner(user._id);
}

router.put('/me/meta-token', can('setup.edit'), async (req, res) => {
  await saveToken(req.user, req.body?.token);
  res.json({ ok: true });
});

// Cả URL và mã bí mật đều trống thì xóa Sheet riêng.
async function saveSheet(user, body = {}) {
  const url = text(body.url);
  const secret = text(body.secret);
  if (url || secret) {
    if (!isScriptUrl(url)) throw fail(400, 'URL phải có dạng https://script.google.com/macros/s/…/exec');
    if (!/^[\x21-\x7e]{8,200}$/.test(secret)) throw fail(400, 'Mã bí mật 8–200 ký tự, không dấu, không cách');
  }
  user.sheetUrl = url;
  user.sheetSecret = secret ? encrypt(secret, config.jwtSecret) : '';
  await user.save();
}

router.put('/me/sheet-config', can('setup.edit'), async (req, res) => {
  await saveSheet(req.user, req.body);
  res.json({ ok: true });
});

router.put('/me/sheet-mode', can('setup.edit'), async (req, res) => {
  if (!['server', 'formula'].includes(req.body?.mode)) throw fail(400, 'Cách tính không hợp lệ');
  req.user.sheetMode = req.body.mode;
  await req.user.save();
  res.json({ ok: true });
});

const hourOrNull = (v) => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  if (!Number.isInteger(n) || n < 0 || n > 23) throw fail(400, 'Giờ phải từ 0 đến 23');
  return n;
};

router.get('/me/telegram', can('telegram.view'), (req, res) => {
  const u = req.user;
  res.json({
    hasToken: Boolean(u.tgToken), chatId: u.tgChatId || '', enabled: Boolean(u.tgEnabled), codes: u.tgCodes || [],
    quietFrom: u.tgQuietFrom ?? null, quietTo: u.tgQuietTo ?? null, summaryHour: u.tgSummaryHour ?? 22, alertOver: u.tgAlertOver !== false, alertNoLead: u.tgAlertNoLead !== false,
  });
});

function readTgToken(value) {
  const token = text(value);
  if (token && !/^\d{5,}:[\w-]{20,}$/.test(token)) throw fail(400, 'Token bot không đúng dạng 123456:ABC… (lấy từ @BotFather)');
  return token;
}
function readChatId(value) {
  const chatId = text(value);
  if (chatId && !/^-?\d{5,20}$/.test(chatId)) throw fail(400, 'Chat ID là một dãy số (nhóm thì bắt đầu bằng dấu −)');
  return chatId;
}

// Token chỉ ghi vào, không trả ra. Không gửi token (hoặc để trống) thì giữ token cũ.
router.put('/me/telegram', can('telegram.edit'), async (req, res) => {
  const b = req.body ?? {};
  const u = req.user;
  const token = readTgToken(b.token);
  if (token) u.tgToken = encrypt(token, config.jwtSecret);
  if (b.clearToken) { u.tgToken = ''; u.tgEnabled = false; }
  u.tgChatId = readChatId(b.chatId);
  u.tgCodes = [...new Set((Array.isArray(b.codes) ? b.codes : []).map(text).filter(Boolean))].slice(0, 200);
  u.tgQuietFrom = hourOrNull(b.quietFrom);
  u.tgQuietTo = hourOrNull(b.quietTo);
  const sh = b.summaryHour === -1 || b.summaryHour === '-1' ? -1 : hourOrNull(b.summaryHour);
  u.tgSummaryHour = sh ?? -1;
  u.tgAlertOver = b.alertOver !== false;
  u.tgAlertNoLead = b.alertNoLead !== false;
  u.tgEnabled = Boolean(b.enabled) && Boolean(u.tgToken) && Boolean(u.tgChatId);
  // Bật lại thì ghi mốc mới, không báo dồn lead cũ.
  u.tgState = {};
  await u.save();
  res.json({ ok: true, enabled: u.tgEnabled });
});

router.post('/me/telegram/test', can('telegram.edit'), async (req, res) => {
  const u = req.user;
  if (!u.tgToken || !u.tgChatId) throw fail(400, 'Hãy lưu token bot và Chat ID trước');
  try {
    await sendTelegram(decrypt(u.tgToken, config.jwtSecret), u.tgChatId, `✅ <b>Đã kết nối thành công</b>\n━━━━━━━━━━━━━━\nBạn sẽ nhận thông báo lead mới của <b>${String(u.name || u.username).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}</b> tại đây.`);
  } catch (err) {
    throw fail(400, `Telegram báo lỗi: ${String(err.message).replace(/bot\d+:[\w-]+/g, 'bot***')}`);
  }
  res.json({ ok: true });
});

// Mã Apps Script để mỗi người dán vào Sheet của mình.
const SCRIPT_FILE = fileURLToPath(new URL('../../apps-script/report.gs', import.meta.url));
router.get('/report.gs', (req, res) => res.type('text/plain; charset=utf-8').sendFile(SCRIPT_FILE));

router.put('/me/password', async (req, res) => {
  const password = String(req.body?.password ?? '');
  if (password.length < 8) throw fail(400, 'Mật khẩu ít nhất 8 ký tự');
  const me = req.actor ?? req.user;
  me.passwordHash = await hashPassword(password);
  await me.save();
  res.json({ ok: true });
});

// ---- Mỗi người (kể cả chủ web) tự cài và chỉ thấy dữ liệu của mình ----
// Xem gộp nhiều người: owners = "all" (chỉ admin) hoặc "id,id". Người nào không được xem thì từ chối cả yêu cầu.
async function reportOwners(req) {
  const wanted = text(req.query.owners);
  if (!wanted) return null;
  const actor = req.actor ?? req.user;
  const find = (q) => User.find(q).select('username name role team').sort('name').lean();
  let users;
  if (wanted === 'all') {
    if (roleOf(actor) !== 'admin') throw fail(403, 'Chỉ admin xem được tổng của tất cả mọi người');
    users = await find({});
  } else {
    const ids = [...new Set(wanted.split(',').filter(Boolean))];
    if (!ids.length || !ids.every(isId)) throw fail(400, 'Người dùng không hợp lệ');
    users = await find({ _id: { $in: ids } });
    const teams = await Team.find({ _id: { $in: users.map((u) => u.team).filter(Boolean) } }).lean();
    const teamOf = (u) => teams.find((t) => String(t._id) === String(u.team));
    if (users.length !== ids.length || !users.every((u) => canViewUser(actor, u, teamOf(u)))) throw fail(403, 'Bạn không có quyền xem dữ liệu của một trong những người đã chọn');
  }
  return users.map((u) => ({ id: String(u._id), name: u.name || u.username }));
}

async function combinedReport(params, owners) {
  const ids = owners.map((o) => o.id);
  const [accounts, saved] = await Promise.all([
    AdAccount.find({ owner: { $in: ids } }).select('actId name owner').lean(),
    ReportOverride.find({ owner: { $in: ids }, kind: { $in: ['profitPcts3', 'spendAdj3'] } }).lean(),
  ]);
  // Đang lọc theo tài khoản: bỏ qua người không sở hữu tài khoản nào trong số đó.
  const picked = params.accountId ? String(params.accountId).split(',') : [];
  const scope = picked.length ? owners.filter((o) => accounts.some((a) => String(a.owner) === o.id && picked.includes(String(a._id)))) : owners;
  const parts = await Promise.all((scope.length ? scope : owners.slice(0, 1)).map(async (owner) => ({
    owner, report: await loadReport({ ...params, ownerId: owner.id }),
  })));
  // % lợi nhuận / % chi tiêu mỗi người tự đặt, để trình duyệt áp đúng vào dòng của người đó.
  const overrides = {};
  for (const o of saved) (overrides[String(o.owner)] ||= {})[o.kind] = o.values;
  return { ...combineReports(parts), overrides, people: owners.length, shared: sharedAccounts(accounts) };
}

router.get('/report', can('report.view'), async (req, res) => {
  const live = config.liveMinutes || config.syncMinutes;
  const owners = await reportOwners(req);
  const params = { ...reportParams(req.query), surcharge: req.query.surcharge === '1' };
  const [report, budgetLimit, googleBudgetLimit] = await Promise.all([
    owners ? combinedReport(params, owners) : loadReport({ ...params, ownerId: req.user._id }),
    activeLimit(),
    activeLimit('google'),
  ]);
  res.json({ ...report, budgetLimit, googleBudgetLimit, refreshMinutes: live });
});

router.get('/advisor', can('report.view'), async (req, res) => {
  const { from, to, accountId } = reportParams(req.query);
  const level = text(req.query.level) === 'adset' ? 'adset' : 'campaign';
  const onlyActive = text(req.query.onlyActive) !== '0';
  const live = config.liveMinutes || config.syncMinutes;
  res.json({ ...(await loadAdvisor({ from, to, level, accountId, onlyActive, ownerId: req.user._id })), refreshMinutes: live });
});

router.get('/budget-effect', can('report.view'), async (req, res) => {
  const days = Number(req.query.days) === 2 ? 2 : 1;
  const until = isDate(req.query.to) ? text(req.query.to) : today();
  const since = isDate(req.query.from) ? text(req.query.from) : addDays(until, -13);
  if (since > until || since < addDays(until, -92)) throw fail(400, 'Chọn khoảng ngày tối đa 3 tháng, từ ngày không sau đến ngày');
  res.json(await loadBudgetEffect({ days, since, until, ownerId: req.user._id }));
});

// Chỉ chủ web được xem người khác: userId = id một người, hoặc "all". Nhân viên luôn chỉ thấy của mình.
const trendOwner = (req) => {
  const u = text(req.query.userId);
  if ((req.actor ?? req.user).role !== 'admin' || !u) return req.user._id;
  if (u === 'all') return 'all';
  if (!isId(u)) throw fail(400, 'Người dùng không hợp lệ');
  return u;
};

router.get('/trend', can('trend.view'), async (req, res) => {
  const date = isDate(req.query.date) ? req.query.date : today();
  const live = config.liveMinutes || config.syncMinutes;
  const accountId = isId(req.query.accountId) ? text(req.query.accountId) : '';
  res.json({ ...(await loadTrend({ date, productCode: text(req.query.productCode), accountId, campaignId: /^\d+$/.test(text(req.query.campaignId)) ? text(req.query.campaignId) : '', ownerId: trendOwner(req) })), refreshMinutes: live });
});

router.get('/care', can('care.view'), async (req, res) => {
  const date = isDate(req.query.date) ? req.query.date : today();
  const accountId = isId(req.query.accountId) ? text(req.query.accountId) : '';
  res.json({ ...(await loadCare({ date, accountId, ownerId: trendOwner(req) })), refreshMinutes: 2 });
});

router.get('/price-sheet', can('pricesheet.view'), async (req, res) => {
  const date = isDate(req.query.date) ? req.query.date : today();
  const accountId = isId(req.query.accountId) ? text(req.query.accountId) : '';
  const live = config.liveMinutes || config.syncMinutes;
  res.json({ ...(await loadPriceSheet({ date, accountId, ownerId: trendOwner(req) })), refreshMinutes: live });
});

const gridPct = (v) => ({ on: v?.on === true, pct: Math.min(1000, Math.max(0, Number(v?.pct) || 0)) });

router.get('/trend-grid', can('grid.view'), async (req, res) => {
  const to = isDate(req.query.to) ? text(req.query.to) : today();
  const from = isDate(req.query.from) ? text(req.query.from) : addDays(to, -6);
  if (from > to) throw fail(400, 'Khoảng ngày không hợp lệ');
  if (to > addDays(from, 92)) throw fail(400, 'Chọn tối đa 3 tháng');
  const live = config.liveMinutes || config.syncMinutes;
  const accountId = isId(req.query.accountId) ? text(req.query.accountId) : '';
  const platform = ['facebook', 'google'].includes(req.query.platform) ? req.query.platform : '';
  // Google có nhịp riêng (mục Cài đặt), Script thì mỗi giờ một lần: quá mốc này mới coi là trễ số.
  const staleMinutes = platform === 'google' ? Math.max(await googleMinutes(), 60) + 15 : 5;
  res.json({ ...(await loadTrendGrid({ from, to, productCode: text(req.query.productCode), accountId, ownerId: trendOwner(req), platform })), refreshMinutes: live, staleMinutes });
});

router.get('/advisor/settings', async (req, res) => {
  res.json(await loadAdvisorSettings(req.user._id));
});

router.put('/advisor/settings', can('report.edit'), async (req, res) => {
  const values = normalizeSettings(req.body);
  await AdvisorSetting.findOneAndUpdate({ owner: req.user._id }, { values }, { upsert: true });
  res.json(values);
});

// % cộng thêm vào giá số ở trang "Giá số theo giờ": mỗi người tự đặt, chỉ cần quyền xem trang.
router.get('/grid-pct', can('grid.view'), async (req, res) => {
  const saved = await ReportOverride.findOne({ owner: req.user._id, kind: 'gridPct' }).lean();
  res.json(gridPct(saved?.values));
});

router.put('/grid-pct', can('grid.view'), async (req, res) => {
  const values = gridPct(req.body);
  await ReportOverride.findOneAndUpdate({ owner: req.user._id, kind: 'gridPct' }, { values }, { upsert: true });
  res.json(values);
});

// Trang chi tiêu hàng ngày: có tính cả lead không thuộc nhóm nào không (nhớ theo từng người).
const orphanOn = async (ownerId) => (await ReportOverride.findOne({ owner: ownerId, kind: 'dailyOrphan' }).lean())?.values?.on === true;

router.put('/daily-orphan', can('daily.view'), async (req, res) => {
  const values = { on: req.body?.on === true };
  await ReportOverride.findOneAndUpdate({ owner: req.user._id, kind: 'dailyOrphan' }, { values }, { upsert: true });
  res.json(values);
});

const OVERRIDE_KINDS = new Set(['dailyEdits1', 'advSpendAdj1', 'profitPcts3', 'spendAdj3']);

router.get('/overrides/:kind', async (req, res) => {
  const kind = text(req.params.kind);
  if (!OVERRIDE_KINDS.has(kind)) throw fail(400, 'Loại không hợp lệ');
  const saved = await ReportOverride.findOne({ owner: req.user._id, kind }).lean();
  let values = {};
  try { values = saved?.json ? JSON.parse(saved.json) : (saved?.values || {}); } catch { values = {}; }
  res.json(values);
});

// Lưu dạng chuỗi JSON: khoá có dấu chấm/$ (tên chiến dịch, sản phẩm…) không làm MongoDB từ chối.
router.put('/overrides/:kind', can('report.edit'), async (req, res) => {
  const kind = text(req.params.kind);
  if (!OVERRIDE_KINDS.has(kind)) throw fail(400, 'Loại không hợp lệ');
  const values = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
  await ReportOverride.findOneAndUpdate({ owner: req.user._id, kind }, { json: JSON.stringify(values), values: {} }, { upsert: true });
  res.json(values);
});

router.post('/sync', can('report.sync', 'daily.sync', 'setup.edit'), async (req, res) => {
  const until = text(req.body?.to) || today();
  const since = text(req.body?.from) || until;
  if (!isDate(since) || !isDate(until) || since > until) throw fail(400, 'Khoảng ngày không hợp lệ');
  if (until > addDays(since, 92)) throw fail(400, 'Mỗi lần kéo tối đa 3 tháng');
  res.json(await syncAll({ since, until, ownerId: req.user._id }));
});

router.post('/sheet', can('report.sync', 'setup.edit'), async (req, res) => {
  await pushSheet(targetFor(req.user), { tab: 'Báo cáo', ...reportParams(req.body ?? {}) });
  res.json({ ok: true });
});

router.get('/report/matrix', can('daily.view'), async (req, res) => {
  const end = isDate(req.query.to) ? req.query.to : today();
  const start = isDate(req.query.from) ? req.query.from : `${end.slice(0, 8)}01`;
  if (start > end) throw fail(400, 'Khoảng ngày không hợp lệ');
  const report = await loadReport({ from: start, to: end, group: 'daily', ownerId: req.user._id, surcharge: true });
  const on = await orphanOn(req.user._id);
  const products = on ? await Product.find({ owner: req.user._id }).lean() : [];
  const extra = on ? addOrphanLeads(report, products) : null;
  res.json({
    from: start, to: end, ...buildMatrix(extra ? extra.rows : report.rows),
    orphan: { on, added: extra?.added ?? 0, skipped: extra?.skipped ?? 0, total: report.unattributed ?? 0 },
  });
});

router.post('/sheet/matrix', can('daily.sync'), async (req, res) => {
  const { from, to } = req.body ?? {};
  if ((from && !isDate(from)) || (to && !isDate(to)) || (from && to && from > to)) throw fail(400, 'Khoảng ngày không hợp lệ');
  const url = await pushMatrix(targetFor(req.user), { from, to });
  res.json({ ok: true, url });
});

router.get('/meta/adaccounts', can('setup.edit', 'accounts.edit'), async (req, res) => {
  const { metaToken, role } = req.user;
  const token = metaToken ? decrypt(metaToken, config.jwtSecret) : role === 'admin' ? config.metaToken : '';
  if (!token) throw fail(400, 'Hãy lưu token Meta trước');
  try {
    res.json(await fetchAdAccounts({ token, version: config.metaVersion, base: config.metaBase }));
  } catch (err) {
    throw fail(400, err.message);
  }
});

function accountFields(body = {}) {
  const spendFactor = Number(body.spendFactor || 1);
  if (!(spendFactor > 0)) throw fail(400, 'Hệ số chi tiêu phải lớn hơn 0');
  if (!text(body.name)) throw fail(400, 'Nhập tên tài khoản');
  return {
    name: text(body.name),
    spendFactor,
    ...(text(body.platform) && { platform: text(body.platform).toLowerCase() }),
    ...(text(body.leadAction) && { leadAction: text(body.leadAction) }),
    ...(String(body.loginCustomerId ?? '') !== '' && { loginCustomerId: cleanCustomerId(body.loginCustomerId) }),
  };
}

const myAccountIds = async (user) => (await AdAccount.find({ owner: user._id }, '_id').lean()).map((a) => a._id);
const forgetStats = (account) => Promise.all([
  Campaign.deleteMany({ account }),
  BudgetLog.deleteMany({ account }),
  DailyStat.deleteMany({ account }),
  Adset.deleteMany({ account }),
  AdsetStat.deleteMany({ account }),
]);

router.get('/accounts', async (req, res) => {
  const owners = await reportOwners(req);
  if (!owners) return res.json(await AdAccount.find({ owner: req.user._id }).sort('name').lean());
  // Xem gộp: chỉ trả các trường cần để lọc và báo lỗi.
  const names = new Map(owners.map((o) => [o.id, o.name]));
  const list = await AdAccount.find({ owner: { $in: [...names.keys()] } }).select('name platform currency spendFactor lastSyncAt lastError owner').sort('name').lean();
  res.json(list.map((a) => ({ ...a, ownerName: names.get(String(a.owner)) })));
});

router.post('/accounts', can('accounts.edit', 'setup.edit'), async (req, res) => {
  const google = text(req.body?.platform).toLowerCase() === 'google';
  const actId = google ? cleanCustomerId(req.body?.actId) : text(req.body?.actId).replace(/^act_/, '');
  if (google ? !isCustomerId(actId) : !/^\d{5,25}$/.test(actId)) throw fail(400, google ? 'ID khách hàng Google Ads gồm 10 chữ số (xxx-xxx-xxxx)' : 'ID tài khoản quảng cáo là dãy số');
  const fields = { ...accountFields(req.body), owner: req.user._id };
  if (google && !text(req.body?.leadAction)) fields.leadAction = 'conversions';
  const googleLogin = google ? text(req.body?.googleLogin) : '';
  if (googleLogin) {
    if (!loginsOf(req.user).some((l) => l.id === googleLogin)) throw fail(400, 'Gmail này không còn kết nối');
    fields.googleLogin = googleLogin;
  }
  // Chỉ báo trùng khi chính người này đã thêm; tài khoản của người khác không liên quan.
  if (await AdAccount.exists({ actId, owner: req.user._id })) throw fail(409, 'Tài khoản quảng cáo này đã được thêm rồi');
  res.status(201).json(await AdAccount.create({ actId, ...fields }));
});

// Đổi hệ số chi tiêu (x%) cho nhiều tài khoản một lúc, bất kể nền tảng nào.
router.patch('/accounts', can('accounts.edit', 'setup.edit'), async (req, res) => {
  const spendFactor = Number(req.body?.spendFactor);
  if (!(spendFactor > 0)) throw fail(400, 'Hệ số chi tiêu phải lớn hơn 0');
  const ids = (Array.isArray(req.body?.ids) ? req.body.ids : []).filter(isId);
  if (!ids.length) throw fail(400, 'Chưa chọn tài khoản');
  const done = await AdAccount.updateMany({ _id: { $in: ids }, owner: req.user._id }, { spendFactor });
  res.json({ ok: true, updated: done.modifiedCount });
});

router.put('/accounts/:id', can('accounts.edit', 'setup.edit'), async (req, res) => {
  const account = isId(req.params.id) && (await AdAccount.findOneAndUpdate(
    { _id: req.params.id, owner: req.user._id }, accountFields(req.body), { returnDocument: 'after' }));
  if (!account) throw fail(404, 'Không tìm thấy tài khoản');
  res.json(account);
});

router.delete('/accounts/:id', can('accounts.edit', 'setup.edit'), async (req, res) => {
  const account = isId(req.params.id) && (await AdAccount.findOneAndDelete({ _id: req.params.id, owner: req.user._id }));
  if (!account) throw fail(404, 'Không tìm thấy tài khoản');
  await forgetStats(account._id);
  res.json({ ok: true });
});

// Các loại hành động Meta đã trả về, để chọn đúng cái được tính là lead.
router.get('/action-types', async (req, res) => {
  res.json((await DailyStat.distinct('actions.type', { account: { $in: await myAccountIds(req.user) } })).sort());
});

router.get('/products', async (req, res) => res.json(await Product.find({ owner: req.user._id }).sort('code')));

router.put('/products', can('products.edit', 'setup.edit', 'report.edit'), async (req, res) => {
  const code = text(req.body?.code).toUpperCase();
  const breakeven = Number(req.body?.breakeven);
  if (!code || !(breakeven > 0)) throw fail(400, 'Nhập mã sản phẩm và giá hòa vốn');
  res.json(await Product.findOneAndUpdate(
    { owner: req.user._id, code }, { breakeven, ...(req.body?.name === undefined ? {} : { name: text(req.body.name) }) }, { upsert: true, returnDocument: 'after' }));
});

router.delete('/products/:id', can('products.edit', 'setup.edit', 'report.edit'), async (req, res) => {
  if (isId(req.params.id)) await Product.deleteOne({ _id: req.params.id, owner: req.user._id });
  res.json({ ok: true });
});

router.get('/campaigns', can('campaigns.view'), async (req, res) => {
  const [campaigns, products] = await Promise.all([
    Campaign.find({ account: { $in: await myAccountIds(req.user) } }).populate('account', 'name').sort({ _id: -1 }).lean(),
    Product.find({ owner: req.user._id }).lean(),
  ]);
  const codes = products.map((p) => p.code);
  res.json(campaigns.map((c) => ({ ...c, account: c.account?.name ?? '', detected: detectProduct(c.name, codes) })));
});

router.put('/campaigns/:id', can('campaigns.edit'), async (req, res) => {
  if (isId(req.params.id)) {
    await Campaign.updateOne(
      { _id: req.params.id, account: { $in: await myAccountIds(req.user) } },
      { productCode: text(req.body?.productCode).toUpperCase() });
  }
  res.json({ ok: true });
});

// ---- Đơn hàng từ web khách ----
function publicBase(req) {
  return (config.publicUrl || `${req.protocol}://${req.get('host')}`).replace(/\/$/, '');
}
async function ensureKey(user) {
  if (!user.orderKey) { user.orderKey = newOrderKey(); await user.save(); }
}

router.get('/me/orders-api', can('orders.view'), async (req, res) => {
  // Địa chỉ nhận đơn chứa khóa bí mật: mỗi người chỉ thấy của mình (admin xem hộ được, leader thì không).
  const secret = !req.actor || req.actor.role === 'admin';
  if (secret) await ensureKey(req.user);
  res.json({ url: !secret ? '' : `${publicBase(req)}/api/orders/ingest/${req.user.orderKey}`, dedupeOrders: Boolean(req.user.dedupeOrders), dedupeDays: DEDUPE_DAYS });
});

router.post('/me/orders-api/regenerate', can('orders.view'), async (req, res) => {
  req.user.orderKey = newOrderKey();
  await req.user.save();
  res.json({ url: `${publicBase(req)}/api/orders/ingest/${req.user.orderKey}` });
});

router.put('/me/order-dedupe', can('orders.view'), async (req, res) => {
  req.user.dedupeOrders = req.body?.on === true;
  await req.user.save();
  res.json({ ok: true, dedupeOrders: req.user.dedupeOrders });
});

/** Các nhóm đơn trùng (cùng SĐT + cùng SKU trong 2 ngày) có đơn trùng nằm trong khoảng ngày đang xem. */
router.get('/orders/duplicates', can('orders.view'), async (req, res) => {
  const from = text(req.query.from);
  const to = text(req.query.to) || from;
  if (!isDate(from) || !isDate(to)) throw fail(400, 'Ngày không hợp lệ');
  const orders = await Order.find(
    { owner: req.user._id, date: { $gte: addDays(from, -DEDUPE_LOOKBACK), $lte: to }, phone: { $gt: '' } },
    'owner time date phone name sku product landingUrl color size qty total orderCode adsetId campaignName',
  ).lean();
  const groups = findDuplicates(orders)
    .map((g) => ({ ...g, dups: g.dups.filter((o) => o.date >= from) }))
    .filter((g) => g.dups.length)
    .sort((a, b) => new Date(b.dups.at(-1).time) - new Date(a.dups.at(-1).time));
  const dupCount = groups.reduce((s, g) => s + g.dups.length, 0);
  const total = await Order.countDocuments({ owner: req.user._id, date: { $gte: from, $lte: to } });
  res.json({ days: DEDUPE_DAYS, enabled: Boolean(req.user.dedupeOrders), groups, dupCount, total, unique: total - dupCount });
});

/** Đơn spam trong khoảng ngày (kèm lý do), đơn cần xem lại vì trùng IP, và danh sách đen / đã khôi phục. */
router.get('/orders/spam', can('orders.view'), async (req, res) => {
  const from = text(req.query.from);
  const to = text(req.query.to) || from;
  if (!isDate(from) || !isDate(to)) throw fail(400, 'Ngày không hợp lệ');
  const { flags, ipWarn, orders, lists } = await spamFor([req.user._id], from, to);
  await fillAdNames(req.user._id, orders);
  const inRange = orders.filter((o) => o.date >= from && o.date <= to).reverse();
  const groups = new Map();
  const warns = [];
  for (const o of inRange) {
    const f = flags.get(String(o._id));
    if (f) {
      const k = `${f.reason}|${f.key}`;
      if (!groups.has(k)) groups.set(k, { reason: f.reason, key: f.key, orders: [] });
      groups.get(k).orders.push(o);
    } else if (ipWarn.has(String(o._id))) warns.push({ ...o, ipOf: ipWarn.get(String(o._id)) });
  }
  const total = await Order.countDocuments({ owner: req.user._id, date: { $gte: from, $lte: to } });
  let excludedCount = 0;
  let suspectCount = 0;
  for (const g of groups.values()) {
    if (isExcluded(g.reason)) excludedCount += g.orders.length;
    else suspectCount += g.orders.length;
  }
  const list = lists.map((l) => ({ kind: l.kind, value: l.value, type: l.type, team: !l.owner, by: l.by || '', at: l.updatedAt }));
  res.json({ total, excludedCount, suspectCount, groups: [...groups.values()], warns, list, canTeam: (req.actor ?? req.user).role === 'admin' });
});

/** Số đơn và số SĐT khác nhau từng gửi từ một IP: để cân nhắc trước khi chặn. */
router.get('/orders/spam/ip', can('orders.view'), async (req, res) => {
  const ip = spamIp(req.query.ip);
  if (!isIP(ip)) throw fail(400, 'IP không hợp lệ');
  const match = { owner: req.user._id, ip: { $in: [ip, `::ffff:${ip}`] } };
  const [orders, phones] = await Promise.all([Order.countDocuments(match), Order.distinct('phone', match)]);
  res.json({ orders, phones: new Set(phones.map(spamPhone).filter(Boolean)).size });
});

/** Đưa SĐT/IP vào danh sách đen ('block'), xác nhận số không phải spam ('allow') hoặc bỏ khỏi danh sách ('remove'). */
router.post('/orders/spam/mark', can('orders.view'), async (req, res) => {
  const kind = text(req.body?.kind) || 'phone';
  const action = text(req.body?.action);
  if (!['phone', 'ip'].includes(kind)) throw fail(400, 'Loại không hợp lệ');
  if (!['block', 'allow', 'remove'].includes(action) || (kind === 'ip' && action === 'allow')) throw fail(400, 'Thao tác không hợp lệ');
  const value = kind === 'ip' ? spamIp(req.body?.value) : spamPhone(req.body?.value);
  if (kind === 'ip' && !isIP(value)) throw fail(400, 'IP không hợp lệ');
  if (kind === 'phone' && (value.length < 8 || value.length > 15)) throw fail(400, 'Số điện thoại không hợp lệ');
  const team = req.body?.teamWide === true;
  if (team && (req.actor ?? req.user).role !== 'admin') throw fail(403, 'Chỉ admin được áp dụng cho cả đội');
  const who = { owner: team ? null : req.user._id, kind, value };
  if (action === 'remove') await SpamRule.deleteOne(who);
  else await SpamRule.updateOne(who, { $set: { type: action, by: (req.actor ?? req.user).username } }, { upsert: true });
  res.json({ ok: true });
});

router.get('/orders', can('orders.view'), async (req, res) => {
  const from = text(req.query.from);
  const to = text(req.query.to) || from;
  const q = { owner: req.user._id };
  if (isDate(from) && isDate(to)) q.date = { $gte: from, $lte: to };
  const adsetId = text(req.query.adsetId);
  if (adsetId) q.adsetId = adsetId;
  const search = text(req.query.search).slice(0, 100);
  if (search) {
    const re = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    q.$or = ['name', 'phone', 'address', 'product', 'sku', 'orderCode', 'campaignName', 'adsetName', 'adsetId', 'campaignId'].map((f) => ({ [f]: re }));
  }
  // Lọc theo nguồn, thiếu ID và SKU: nguồn/SKU có thể phải đọc từ link nên tính cho từng đơn rồi lọc theo _id.
  const channel = text(req.query.source);
  let light = await Order.find(q, 'sku product landingUrl source campaignId adsetId').lean();
  const noId = text(req.query.noid) === '1'; // đơn không thuộc ID nhóm / chiến dịch nào
  const bySource = channel === 'google' || channel === 'facebook';
  if (bySource || noId) {
    light = light.filter((o) => (!bySource || orderChannel(o) === channel) && (!noId || (!o.adsetId && !o.campaignId)));
    q._id = { $in: light.map((o) => o._id) };
  }
  const skus = countSkus(light); // danh sách cho ô chọn, tính trước khi lọc SKU
  const sku = text(req.query.sku).toLowerCase();
  if (sku) q._id = { $in: light.filter((o) => (filterSku(o) || NO_SKU) === sku).map((o) => o._id) };
  const page = Math.max(1, Number(req.query.page) || 1);
  const size = Math.min(200, Math.max(1, Number(req.query.size) || 50));
  const [items, total, sum] = await Promise.all([
    Order.find(q).sort({ time: -1 }).skip((page - 1) * size).limit(size).lean(),
    Order.countDocuments(q),
    Order.aggregate([{ $match: q }, { $group: { _id: null, cod: { $sum: '$total' }, qty: { $sum: '$qty' } } }]),
  ]);
  if (items.length) { // đánh dấu đơn trùng (cùng SĐT + SKU trong 2 ngày) để bảng hiện nhãn
    const dates = items.map((o) => o.date).sort();
    const pool = await Order.find(
      { owner: req.user._id, date: { $gte: addDays(dates[0], -DEDUPE_LOOKBACK), $lte: dates.at(-1) }, phone: { $gt: '' } },
      'owner time date phone sku product landingUrl',
    ).lean();
    const dup = new Map(findDuplicates(pool).flatMap((g) => g.dups.map((o) => [String(o._id), g.kept.time])));
    for (const o of items) if (dup.has(String(o._id))) { o.dup = true; o.dupOf = dup.get(String(o._id)); }
  }
  // Gắn nhãn đơn spam và đếm trong khoảng ngày đang lọc: chỉ đơn trong danh sách đen bị loại khỏi lead.
  let excludedCount = 0;
  let suspectCount = 0;
  const days = items.map((o) => o.date).sort();
  const sFrom = isDate(from) ? from : days[0];
  const sTo = isDate(from) && isDate(to) ? to : days.at(-1);
  if (sFrom) {
    const { flags, ipWarn, orders } = await spamFor([req.user._id], sFrom, sTo);
    for (const o of items) {
      const id = String(o._id);
      if (flags.has(id)) o.spam = flags.get(id).reason;
      if (ipWarn.has(id)) o.ipWarn = ipWarn.get(id);
    }
    for (const o of orders) {
      const f = o.date >= sFrom && o.date <= sTo && flags.get(String(o._id));
      if (!f) continue;
      if (isExcluded(f.reason)) excludedCount += 1;
      else suspectCount += 1;
    }
  }
  // Đơn chỉ có ID chiến dịch (hoặc utm_campaign là số ID): lấy tên từ chiến dịch đã đồng bộ, không ghi vào database.
  await fillAdNames(req.user._id, items);
  res.json({ items, total, page, size, skus, excludedCount, suspectCount, cod: sum[0]?.cod ?? 0, qty: sum[0]?.qty ?? 0 });
});

router.delete('/orders/:id', can('orders.delete'), async (req, res) => {
  if (isId(req.params.id)) await Order.deleteOne({ _id: req.params.id, owner: req.user._id });
  res.json({ ok: true });
});

// ---- Team MKT: admin quản lý mọi team, leader quản lý team của mình ----
const brief = (u) => ({ id: String(u._id), name: u.name || u.username, username: u.username, role: roleOf(u) });

const teamManager = (req, res, next) => {
  if (!['admin', 'leader'].includes(roleOf(req.user))) throw fail(403, 'Chỉ admin và leader được quản lý team');
  next();
};

router.get('/teams', teamManager, async (req, res) => {
  const admin = roleOf(req.user) === 'admin';
  const [all, users] = await Promise.all([
    Team.find().sort('name').lean(),
    User.find().select('name username role team').sort('name username').lean(),
  ]);
  const nameOf = new Map(all.map((t) => [String(t._id), t.name]));
  const byId = new Map(users.map((u) => [String(u._id), u]));
  // Leader chỉ nhận danh sách nhân viên MKT để chọn vào team, không thấy tài khoản khác.
  const people = users.filter((u) => admin || roleOf(u) === 'nhanvienmkt').map((u) => {
    const team = roleOf(u) === 'nhanvienmkt' && nameOf.has(String(u.team)) ? String(u.team) : null;
    return { ...brief(u), team, teamName: team ? nameOf.get(team) : '' };
  });
  const teams = all.filter((t) => admin || String(t.leader) === String(req.user._id)).map((t) => {
    const leader = byId.get(String(t.leader));
    return { id: String(t._id), name: t.name, leader: leader ? brief(leader) : null, members: people.filter((p) => p.team === String(t._id)) };
  });
  res.json({ teams, people });
});

// Kiểm tra dữ liệu gửi lên khi tạo/sửa team; `team` là team đang sửa (null khi tạo mới).
async function readTeam(req, team) {
  const admin = roleOf(req.user) === 'admin';
  const name = text(req.body?.name).replace(/\s+/g, ' ');
  if (name.length < 2 || name.length > 50) throw fail(400, 'Tên team từ 2 đến 50 ký tự');
  const same = await Team.find({ _id: { $ne: team?._id } }).select('name').lean();
  if (same.some((t) => t.name.toLocaleLowerCase('vi') === name.toLocaleLowerCase('vi'))) throw fail(409, `Đã có team tên "${name}"`);

  let leader = req.user;
  if (admin) {
    leader = isId(req.body?.leader) ? await User.findById(req.body.leader) : null;
    if (!leader || !['admin', 'leader'].includes(roleOf(leader))) throw fail(400, 'Hãy chọn người phụ trách là leader hoặc admin');
  }

  const ids = [...new Set((Array.isArray(req.body?.members) ? req.body.members : []).map(text).filter(isId))];
  if (!ids.length) throw fail(400, 'Hãy chọn ít nhất một nhân viên MKT');
  const members = await User.find({ _id: { $in: ids } });
  if (members.length !== ids.length) throw fail(400, 'Có nhân viên không còn tồn tại, hãy tải lại trang');
  const wrong = members.find((u) => roleOf(u) !== 'nhanvienmkt');
  if (wrong) throw fail(400, `${wrong.name || wrong.username} không phải nhân viên MKT`);
  // Leader không được kéo người của team khác về; admin thì chuyển team được.
  if (!admin) {
    const inOther = members.filter((u) => u.team && String(u.team) !== String(team?._id));
    const taken = inOther.length && (await Team.exists({ _id: { $in: inOther.map((u) => u.team) } }));
    if (taken) throw fail(409, `${inOther.map((u) => u.name || u.username).join(', ')} đang thuộc team khác. Nhờ admin chuyển team nếu cần.`);
  }
  return { name, leader: leader._id, ids };
}

async function setMembers(teamId, ids) {
  await User.updateMany({ team: teamId, _id: { $nin: ids } }, { team: null });
  await User.updateMany({ _id: { $in: ids } }, { team: teamId });
}

async function findTeam(req) {
  const team = isId(req.params.id) ? await Team.findById(req.params.id) : null;
  if (!team || (roleOf(req.user) !== 'admin' && String(team.leader) !== String(req.user._id))) throw fail(404, 'Không tìm thấy team');
  return team;
}

router.post('/teams', teamManager, async (req, res) => {
  const { ids, ...values } = await readTeam(req, null);
  const team = await Team.create(values);
  await setMembers(team._id, ids);
  res.status(201).json({ id: String(team._id) });
});

router.put('/teams/:id', teamManager, async (req, res) => {
  const team = await findTeam(req);
  const { ids, ...values } = await readTeam(req, team);
  team.set(values);
  await team.save();
  await setMembers(team._id, ids);
  res.json({ ok: true });
});

router.delete('/teams/:id', teamManager, async (req, res) => {
  const team = await findTeam(req);
  await User.updateMany({ team: team._id }, { team: null });
  await team.deleteOne();
  res.json({ ok: true });
});

// Người đang phụ trách team thì phải đổi leader trước, để không có team bị bỏ trống.
async function assertNoTeams(id) {
  const led = await Team.find({ leader: id }).select('name').lean();
  if (led.length) throw fail(400, `Người này đang phụ trách team ${led.map((t) => t.name).join(', ')}. Hãy đổi leader hoặc xóa team trước.`);
}

// ---- Quản lý đăng nhập: chỉ chủ web ----
// Ngân sách tài khoản Google Ads: admin xem tất cả, người khác chỉ tài khoản của mình.
router.get('/account-budgets', can('accounts.view'), async (req, res) => {
  res.json(await accountBudgetReport({ user: req.user, actor: req.actor || req.user, force: req.query.force === '1' }));
});

router.use(requireAdmin);

router.put('/account-budgets/:actId/excluded', async (req, res) => {
  const { excluded } = req.body || {};
  if (typeof excluded !== 'boolean') throw fail(400, 'Thiếu trạng thái excluded');
  if (!(await setBudgetExcluded(text(req.params.actId), excluded, (req.actor || req.user).username))) throw fail(404, 'Không tìm thấy tài khoản Google Ads');
  res.json({ excluded });
});

// Cảnh báo hạn mức ngân sách: một hạn mức chung cho mọi tài khoản, tin gửi về Telegram và mail của các admin.
async function budgetView(me) {
  const [{ enabled, limit, googleLimit, repeat }, admins, members] = await Promise.all([budgetSetting(), alertAdmins(), User.countDocuments()]);
  return {
    enabled, limit, googleLimit, repeat, members, minutes: config.budgetMinutes, mailReady: mailReady(), mine: { hasToken: Boolean(me.tgToken), chatId: me.tgChatId || '', email: me.alertEmail || '' },
    admins: admins.map((u) => ({ id: u._id, name: u.name || u.username, username: u.username, ready: canReceive(u), telegram: hasTelegram(u), mail: hasMail(u) })),
  };
}
router.put('/google/settings', async (req, res) => {
  const minutes = Number(req.body?.minutes);
  if (!MINUTE_CHOICES.includes(minutes)) throw fail(400, `Chọn một trong các nhịp: ${MINUTE_CHOICES.join(', ')} phút`);
  await AppSetting.updateOne({ key: 'google' }, { $set: { minutes } }, { upsert: true });
  res.json({ ...(await usageToday()), canEdit: true });
});

router.get('/budget-alert', async (req, res) => res.json(await budgetView(req.actor ?? req.user)));

const readAlertEmail = (v) => {
  const email = String(v ?? '').trim().toLowerCase();
  if (email && !isEmail(email)) throw fail(400, 'Địa chỉ mail không hợp lệ');
  return email;
};

// Trường nào không gửi lên thì giữ nguyên: hạn mức, công tắc, nhịp nhắc lại, Telegram và mail được lưu riêng.
router.put('/budget-alert', async (req, res) => {
  const old = await budgetSetting();
  const enabled = req.body?.enabled === undefined ? old.enabled : Boolean(req.body.enabled);
  const limit = req.body?.limit === undefined ? old.limit : Number(req.body.limit);
  if (!Number.isSafeInteger(limit) || limit < 1000 || limit > 1e12) throw fail(400, 'Hạn mức phải là số tiền từ 1.000đ trở lên');
  const googleLimit = req.body?.googleLimit === undefined ? old.googleLimit : Number(req.body.googleLimit);
  if (!Number.isSafeInteger(googleLimit) || googleLimit < 1000 || googleLimit > 1e12) throw fail(400, 'Hạn mức Google Ads phải là số tiền từ 1.000đ trở lên');
  const repeat = req.body?.repeat === undefined ? old.repeat : Number(req.body.repeat);
  if (!REPEATS.includes(repeat)) throw fail(400, 'Nhịp nhắc lại không hợp lệ');
  // Token và Chat ID của chính admin đang bấm, dùng chung với trang Telegram. Để trống token = giữ token cũ.
  const me = req.actor ?? req.user;
  const token = readTgToken(req.body?.token);
  if (token) me.tgToken = encrypt(token, config.jwtSecret);
  if (req.body?.chatId !== undefined) me.tgChatId = readChatId(req.body.chatId);
  if (req.body?.email !== undefined) me.alertEmail = readAlertEmail(req.body.email);
  if (!hasTelegram(me)) me.tgEnabled = false;
  await me.save();
  // Vừa bật lại thì đổi epoch để nhắc lại các nhóm đang vượt (đổi hạn mức, bot, Chat ID cũng báo lại, xem sentMark).
  await AppSetting.updateOne({ key: 'budget' }, { $set: { enabled, limit, googleLimit, repeat, ...(enabled && !old.enabled ? { epoch: Date.now() } : {}) } }, { upsert: true });
  if (enabled) runBudgetAlerts().catch((err) => console.warn('Cảnh báo ngân sách lỗi:', err.message));
  res.json(await budgetView(me));
});

// Gửi một tin mẫu về Telegram và mail của chính admin đang bấm, dùng được cả thông tin vừa nhập mà chưa lưu.
router.post('/budget-alert/test', async (req, res) => {
  const admin = req.actor ?? req.user;
  const token = readTgToken(req.body?.token) || (admin.tgToken ? tokenOf(admin) : '');
  const chatId = req.body?.chatId === undefined ? admin.tgChatId : readChatId(req.body.chatId);
  const email = req.body?.email === undefined ? admin.alertEmail : readAlertEmail(req.body.email);
  const useTg = Boolean(token && chatId);
  if (!useTg && !email) throw fail(400, 'Hãy nhập Bot token và Chat ID, hoặc mail nhận tin trước');
  const google = req.body?.platform === 'google';
  const limit = google
    ? Number(req.body?.googleLimit) || (await budgetSetting()).googleLimit
    : Number(req.body?.limit) || (await budgetSetting()).limit;
  const vnd = google ? Math.round(limit * 1.25) : limit * 10;
  const owners = [{ name: 'Nguyễn Văn A', username: 'nguyenvana' }];
  const sample = google ? {
    key: 'mau', level: 'campaign', vnd, budget: vnd, budgetType: 'daily', currency: 'VND', platform: 'google', limit,
    campaign: 'Chiến dịch mẫu', campaignId: '12000000001', account: 'Tài khoản mẫu', actId: '1000000000', owners,
  } : {
    key: 'mau', level: 'adset', vnd, budget: vnd, budgetType: 'daily', currency: 'VND', platform: 'facebook',
    campaign: 'Chiến dịch mẫu', campaignId: '120000000000001', adset: 'Nhóm quảng cáo mẫu', adsetId: '120000000000002',
    account: 'Tài khoản mẫu', actId: '1000000000', owners,
  };
  const [message] = google ? googleMessages([sample]) : budgetMessages([sample], limit);
  const text = `🧪 <i>Tin gửi thử, số liệu không có thật</i>\n${message.text}`;
  const subject = `[Gửi thử] ${google ? googleSubject([sample]) : mailSubject(1)}`;
  const html = google ? googleMailHtml([sample], { test: true }) : budgetMailHtml([sample], limit, { test: true });
  const sent = [];
  const failed = [];
  const attempt = async (name, send) => {
    try {
      await send();
      sent.push(name);
      console.log(`Gửi thử cảnh báo: ${admin.username} qua ${name} thành công`);
    } catch (err) {
      const reason = String(err.message).replace(/bot\d+:[\w-]+/g, 'bot***');
      failed.push(`${name} báo lỗi: ${reason}`);
      console.warn(`Gửi thử cảnh báo: ${admin.username} qua ${name} lỗi: ${reason}`);
    }
  };
  if (useTg) await attempt('Telegram', () => sendTelegram(token, chatId, text));
  if (email) await attempt('Mail', () => sendMail(email, subject, text, html));
  if (failed.length) throw fail(400, [...failed, ...(sent.length ? [`Đã gửi được qua ${sent.join(', ')}`] : [])].join('. '));
  res.json({ ok: true, sent });
});

router.get('/permissions/catalog', (req, res) => res.json({ pages: PAGES, presets: PRESETS, roles: ROLES }));

router.get('/users', async (req, res) => res.json((await User.find().sort('username')).map(publicUser)));

router.put('/users/:id/meta-token', async (req, res) => {
  const user = isId(req.params.id) && (await User.findById(req.params.id));
  if (!user) throw fail(404, 'Không tìm thấy người dùng');
  await saveToken(user, req.body?.token);
  res.json({ ok: true });
});

router.put('/users/:id/sheet-config', async (req, res) => {
  const user = isId(req.params.id) && (await User.findById(req.params.id));
  if (!user) throw fail(404, 'Không tìm thấy người dùng');
  await saveSheet(user, req.body);
  res.json({ ok: true });
});

router.post('/users', async (req, res) => {
  const { username, name, password, role } = req.body ?? {};
  if (!/^[a-z0-9._-]{3,30}$/i.test(text(username))) throw fail(400, 'Tên đăng nhập 3–30 ký tự, không dấu, không cách');
  if (String(password ?? '').length < 8) throw fail(400, 'Mật khẩu ít nhất 8 ký tự');
  const user = await User.create({
    username: text(username),
    name: text(name),
    role: ROLES.includes(role) ? role : 'nhanvienmkt',
    permissions: Array.isArray(req.body?.permissions) ? sanitize(req.body.permissions) : undefined,
    passwordHash: await hashPassword(String(password)),
  });
  res.status(201).json(publicUser(user));
});

router.put('/users/:id/role', async (req, res) => {
  if (!ROLES.includes(req.body?.role)) throw fail(400, 'Vai trò không hợp lệ');
  const role = req.body.role;
  const user = await User.findById(req.params.id);
  if (!user) throw fail(404, 'Không tìm thấy người dùng');
  if (role !== 'admin' && user.role === 'admin') {
    if (String(user._id) === String((req.actor ?? req.user)._id)) throw fail(400, 'Không thể tự hạ quyền của chính mình');
    if ((await User.countDocuments({ role: 'admin' })) <= 1) throw fail(400, 'Phải còn ít nhất một admin');
  }
  if (['admin', 'leader'].includes(roleOf(user)) && !['admin', 'leader'].includes(role)) await assertNoTeams(user._id);
  if (role !== 'nhanvienmkt') user.team = null;
  user.role = role;
  // Đổi vai trò thì quay về quyền mặc định của vai trò đó, trừ khi gửi kèm quyền riêng.
  user.permissions = role !== 'admin' && Array.isArray(req.body.permissions) ? sanitize(req.body.permissions) : undefined;
  await user.save();
  res.json(publicUser(user));
});

router.put('/users/:id/permissions', async (req, res) => {
  const user = await User.findById(req.params.id);
  if (!user) throw fail(404, 'Không tìm thấy người dùng');
  if (user.role === 'admin') throw fail(400, 'Admin luôn có toàn quyền');
  // Mảng rỗng/không gửi = dùng lại quyền mặc định của vai trò.
  user.permissions = Array.isArray(req.body?.permissions) && req.body.permissions.length ? sanitize(req.body.permissions) : undefined;
  await user.save();
  res.json(publicUser(user));
});

router.put('/users/:id/name', async (req, res) => {
  const name = String(req.body?.name ?? '').trim();
  if (!name) throw fail(400, 'Họ tên không được để trống');
  const user = await User.findByIdAndUpdate(req.params.id, { name: name.slice(0, 80) }, { new: true });
  if (!user) throw fail(404, 'Không tìm thấy người dùng');
  res.json(publicUser(user));
});

router.put('/users/:id/password', async (req, res) => {
  const password = String(req.body?.password ?? '');
  if (password.length < 8) throw fail(400, 'Mật khẩu ít nhất 8 ký tự');
  const user = await User.findByIdAndUpdate(req.params.id, { passwordHash: await hashPassword(password) });
  if (!user) throw fail(404, 'Không tìm thấy người dùng');
  res.json({ ok: true });
});

router.delete('/users/:id', async (req, res) => {
  if (!isId(req.params.id)) throw fail(404, 'Không tìm thấy người dùng');
  if (req.params.id === String((req.actor ?? req.user)._id)) throw fail(400, 'Không thể xóa chính mình');
  await assertNoTeams(req.params.id);
  await User.findByIdAndDelete(req.params.id);
  await AdAccount.updateMany({ owner: req.params.id }, { owner: null });
  await Product.deleteMany({ owner: req.params.id });
  res.json({ ok: true });
});
