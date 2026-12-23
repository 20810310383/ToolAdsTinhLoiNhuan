import { createHmac, timingSafeEqual } from 'node:crypto';
import express from 'express';
import { fileURLToPath } from 'node:url';
import { hashPassword, login, logout, publicUser, requireAdmin, requireUser } from './auth.js';
import { config } from './config.js';
import { normalizeSettings } from './advisor.js';
import { loadAdvisor, loadAdvisorSettings, loadReport, loadTrend, loadTrendGrid, loadCare, loadPriceSheet } from './data.js';
import { addDays, isDate, today } from './dates.js';
import { AdAccount, Adset, AdsetStat, AdvisorSetting, Campaign, DailyStat, Order, Product, ReportOverride, User } from './models.js';
import { countSkus, DEDUPE_DAYS, DEDUPE_LOOKBACK, filterSku, findDuplicates, NO_SKU, newOrderKey, normalizeOrder, withCode } from './orders.js';
import { detectProduct, isGroup } from './report.js';
import { decrypt, encrypt } from './secret.js';
import { accessToken, authUrl, cleanCustomerId, exchangeCode, fetchGoogleAccounts, isCustomerId } from './google.js';
import { fetchAdAccounts } from './meta.js';
import { sendTelegram } from './notify.js';
import { buildMatrix } from './matrix.js';
import { isScriptUrl, pushMatrix, pushSheet, sheetEnabled, targetFor } from './sheet.js';
import { resyncOwner, syncAll } from './sync.js';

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
  return { from, to, group, accountId, product: list(source.product), adset: list(source.adset), campaign: list(source.campaign) };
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
    const refresh = await exchangeCode({ code: String(req.query.code), clientId: config.googleClientId, clientSecret: config.googleClientSecret, redirectUri: googleRedirect(req) });
    user.googleToken = encrypt(refresh, config.jwtSecret);
    await user.save();
    resyncOwner(user._id).catch(() => {});
    res.redirect('/?google=ok');
  } catch (err) {
    res.redirect(`/?google=error&message=${encodeURIComponent(err.message.slice(0, 200))}`);
  }
});

router.use(requireUser);

const googleReady = () => Boolean(config.googleClientId && config.googleClientSecret);

router.get('/google/auth-url', (req, res) => {
  if (!googleReady()) throw fail(400, 'Máy chủ chưa cấu hình Google Ads (xem mục Hướng dẫn)');
  res.json({ url: authUrl({ clientId: config.googleClientId, redirectUri: googleRedirect(req), state: signState(String(req.user._id)) }) });
});

router.get('/google/adaccounts', async (req, res) => {
  if (!req.user.googleToken) throw fail(400, 'Hãy kết nối Google Ads trước');
  try {
    const token = await accessToken({ refreshToken: decrypt(req.user.googleToken, config.jwtSecret), clientId: config.googleClientId, clientSecret: config.googleClientSecret });
    res.json(await fetchGoogleAccounts({ token, devToken: config.googleDevToken, version: config.googleVersion }));
  } catch (err) {
    throw fail(400, err.message);
  }
});

router.delete('/me/google-token', async (req, res) => {
  req.user.googleToken = '';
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
  const viewing = req.actor ? { id: String(req.user._id), name: req.user.name || req.user.username } : null;
  res.json({ ...publicUser(req.user), role: (req.actor ?? req.user).role, viewing, sheet: sheetEnabled(req.user), token: req.user.role === 'admin' && Boolean(config.metaToken), tokenError });
});

// Token chỉ ghi vào, không bao giờ trả ra ngoài. Gửi chuỗi rỗng để xóa.
async function saveToken(user, value) {
  const token = text(value);
  if (token && !/^[\x21-\x7e]{20,2000}$/.test(token)) throw fail(400, 'Token không hợp lệ, hãy dán nguyên chuỗi Meta cấp');
  user.metaToken = token ? encrypt(token, config.jwtSecret) : '';
  await user.save();
  if (token) await resyncOwner(user._id);
}

router.put('/me/meta-token', async (req, res) => {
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

router.put('/me/sheet-config', async (req, res) => {
  await saveSheet(req.user, req.body);
  res.json({ ok: true });
});

router.put('/me/sheet-mode', async (req, res) => {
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

router.get('/me/telegram', (req, res) => {
  const u = req.user;
  res.json({
    hasToken: Boolean(u.tgToken), chatId: u.tgChatId || '', enabled: Boolean(u.tgEnabled), codes: u.tgCodes || [],
    quietFrom: u.tgQuietFrom ?? null, quietTo: u.tgQuietTo ?? null, summaryHour: u.tgSummaryHour ?? 22, alertOver: u.tgAlertOver !== false, alertNoLead: u.tgAlertNoLead !== false,
  });
});

// Token chỉ ghi vào, không trả ra. Không gửi token (hoặc để trống) thì giữ token cũ.
router.put('/me/telegram', async (req, res) => {
  const b = req.body ?? {};
  const u = req.user;
  const token = text(b.token);
  if (token) {
    if (!/^\d{5,}:[\w-]{20,}$/.test(token)) throw fail(400, 'Token bot không đúng dạng 123456:ABC… (lấy từ @BotFather)');
    u.tgToken = encrypt(token, config.jwtSecret);
  }
  if (b.clearToken) { u.tgToken = ''; u.tgEnabled = false; }
  const chatId = text(b.chatId);
  if (chatId && !/^-?\d{5,20}$/.test(chatId)) throw fail(400, 'Chat ID là một dãy số (nhóm thì bắt đầu bằng dấu −)');
  u.tgChatId = chatId;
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

router.post('/me/telegram/test', async (req, res) => {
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
  req.user.passwordHash = await hashPassword(password);
  await req.user.save();
  res.json({ ok: true });
});

// ---- Mỗi người (kể cả chủ web) tự cài và chỉ thấy dữ liệu của mình ----
router.get('/report', async (req, res) => {
  const live = config.liveMinutes || config.syncMinutes;
  res.json({ ...(await loadReport({ ...reportParams(req.query), ownerId: req.user._id, leadSource: leadSourceOf(req) })), refreshMinutes: live });
});

router.get('/advisor', async (req, res) => {
  const { from, to, accountId } = reportParams(req.query);
  const level = text(req.query.level) === 'adset' ? 'adset' : 'campaign';
  const onlyActive = text(req.query.onlyActive) !== '0';
  const live = config.liveMinutes || config.syncMinutes;
  res.json({ ...(await loadAdvisor({ from, to, level, accountId, onlyActive, ownerId: req.user._id, leadSource: leadSourceOf(req) })), refreshMinutes: live });
});

// Chỉ chủ web được xem người khác: userId = id một người, hoặc "all". Nhân viên luôn chỉ thấy của mình.
const trendOwner = (req) => {
  const u = text(req.query.userId);
  if ((req.actor ?? req.user).role !== 'admin' || !u) return req.user._id;
  if (u === 'all') return 'all';
  if (!isId(u)) throw fail(400, 'Người dùng không hợp lệ');
  return u;
};

/** Nguồn lead người dùng chọn trên màn hình: 'meta' | 'orders'; rỗng = theo cài đặt mặc định. */
const leadSourceOf = (req) => {
  if (['meta', 'orders'].includes(req.query.leadSource)) return req.query.leadSource;
  // Admin xem dữ liệu của người khác: không giấu gì, luôn tính lead từ đơn hàng (trừ khi tự chọn Meta).
  const u = text(req.query.userId);
  return ((req.user.role === 'admin') && u && u !== String(req.user._id)) ? 'orders' : '';
};

router.get('/trend', async (req, res) => {
  const date = isDate(req.query.date) ? req.query.date : today();
  const live = config.liveMinutes || config.syncMinutes;
  const accountId = isId(req.query.accountId) ? text(req.query.accountId) : '';
  res.json({ ...(await loadTrend({ date, productCode: text(req.query.productCode), accountId, campaignId: /^\d+$/.test(text(req.query.campaignId)) ? text(req.query.campaignId) : '', ownerId: trendOwner(req), leadSource: leadSourceOf(req) })), refreshMinutes: live });
});

router.get('/care', async (req, res) => {
  const date = isDate(req.query.date) ? req.query.date : today();
  const accountId = isId(req.query.accountId) ? text(req.query.accountId) : '';
  res.json({ ...(await loadCare({ date, accountId, ownerId: trendOwner(req), leadSource: leadSourceOf(req) })), refreshMinutes: 2 });
});

router.get('/price-sheet', async (req, res) => {
  const date = isDate(req.query.date) ? req.query.date : today();
  const accountId = isId(req.query.accountId) ? text(req.query.accountId) : '';
  const live = config.liveMinutes || config.syncMinutes;
  res.json({ ...(await loadPriceSheet({ date, accountId, ownerId: trendOwner(req), leadSource: leadSourceOf(req) })), refreshMinutes: live });
});

router.get('/trend-grid', async (req, res) => {
  const to = isDate(req.query.to) ? text(req.query.to) : today();
  const from = isDate(req.query.from) ? text(req.query.from) : addDays(to, -6);
  if (from > to) throw fail(400, 'Khoảng ngày không hợp lệ');
  if (to > addDays(from, 92)) throw fail(400, 'Chọn tối đa 3 tháng');
  const live = config.liveMinutes || config.syncMinutes;
  const accountId = isId(req.query.accountId) ? text(req.query.accountId) : '';
  res.json({ ...(await loadTrendGrid({ from, to, productCode: text(req.query.productCode), accountId, ownerId: trendOwner(req), leadSource: leadSourceOf(req) })), refreshMinutes: live });
});

router.get('/advisor/settings', async (req, res) => {
  res.json(await loadAdvisorSettings(req.user._id));
});

router.put('/advisor/settings', async (req, res) => {
  const values = normalizeSettings(req.body);
  await AdvisorSetting.findOneAndUpdate({ owner: req.user._id }, { values }, { upsert: true });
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
router.put('/overrides/:kind', async (req, res) => {
  const kind = text(req.params.kind);
  if (!OVERRIDE_KINDS.has(kind)) throw fail(400, 'Loại không hợp lệ');
  const values = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
  await ReportOverride.findOneAndUpdate({ owner: req.user._id, kind }, { json: JSON.stringify(values), values: {} }, { upsert: true });
  res.json(values);
});

router.post('/sync', async (req, res) => {
  const until = text(req.body?.to) || today();
  const since = text(req.body?.from) || until;
  if (!isDate(since) || !isDate(until) || since > until) throw fail(400, 'Khoảng ngày không hợp lệ');
  if (until > addDays(since, 92)) throw fail(400, 'Mỗi lần kéo tối đa 3 tháng');
  res.json(await syncAll({ since, until, ownerId: req.user._id }));
});

router.post('/sheet', async (req, res) => {
  await pushSheet(targetFor(req.user), { tab: 'Báo cáo', ...reportParams(req.body ?? {}) });
  res.json({ ok: true });
});

router.get('/report/matrix', async (req, res) => {
  const end = isDate(req.query.to) ? req.query.to : today();
  const start = isDate(req.query.from) ? req.query.from : `${end.slice(0, 8)}01`;
  if (start > end) throw fail(400, 'Khoảng ngày không hợp lệ');
  const report = await loadReport({ from: start, to: end, group: 'daily', ownerId: req.user._id, leadSource: leadSourceOf(req) });
  res.json({ from: start, to: end, ...buildMatrix(report.rows) });
});

router.post('/sheet/matrix', async (req, res) => {
  const { from, to } = req.body ?? {};
  if ((from && !isDate(from)) || (to && !isDate(to)) || (from && to && from > to)) throw fail(400, 'Khoảng ngày không hợp lệ');
  const url = await pushMatrix(targetFor(req.user), { from, to });
  res.json({ ok: true, url });
});

router.get('/meta/adaccounts', async (req, res) => {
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
  DailyStat.deleteMany({ account }),
  Adset.deleteMany({ account }),
  AdsetStat.deleteMany({ account }),
]);

router.get('/accounts', async (req, res) => {
  res.json(await AdAccount.find({ owner: req.user._id }).sort('name').lean());
});

router.post('/accounts', async (req, res) => {
  const google = text(req.body?.platform).toLowerCase() === 'google';
  const actId = google ? cleanCustomerId(req.body?.actId) : text(req.body?.actId).replace(/^act_/, '');
  if (google ? !isCustomerId(actId) : !/^\d{5,25}$/.test(actId)) throw fail(400, google ? 'ID khách hàng Google Ads gồm 10 chữ số (xxx-xxx-xxxx)' : 'ID tài khoản quảng cáo là dãy số');
  const fields = { ...accountFields(req.body), owner: req.user._id };
  if (google && !text(req.body?.leadAction)) fields.leadAction = 'conversions';
  // Chỉ báo trùng khi chính người này đã thêm; tài khoản của người khác không liên quan.
  if (await AdAccount.exists({ actId, owner: req.user._id })) throw fail(409, 'Tài khoản quảng cáo này đã được thêm rồi');
  res.status(201).json(await AdAccount.create({ actId, ...fields }));
});

// Đổi hệ số chi tiêu (x%) cho nhiều tài khoản một lúc, bất kể nền tảng nào.
router.patch('/accounts', async (req, res) => {
  const spendFactor = Number(req.body?.spendFactor);
  if (!(spendFactor > 0)) throw fail(400, 'Hệ số chi tiêu phải lớn hơn 0');
  const ids = (Array.isArray(req.body?.ids) ? req.body.ids : []).filter(isId);
  if (!ids.length) throw fail(400, 'Chưa chọn tài khoản');
  const done = await AdAccount.updateMany({ _id: { $in: ids }, owner: req.user._id }, { spendFactor });
  res.json({ ok: true, updated: done.modifiedCount });
});

router.put('/accounts/:id', async (req, res) => {
  const account = isId(req.params.id) && (await AdAccount.findOneAndUpdate(
    { _id: req.params.id, owner: req.user._id }, accountFields(req.body), { returnDocument: 'after' }));
  if (!account) throw fail(404, 'Không tìm thấy tài khoản');
  res.json(account);
});

router.delete('/accounts/:id', async (req, res) => {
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

router.put('/products', async (req, res) => {
  const code = text(req.body?.code).toUpperCase();
  const breakeven = Number(req.body?.breakeven);
  if (!code || !(breakeven > 0)) throw fail(400, 'Nhập mã sản phẩm và giá hòa vốn');
  res.json(await Product.findOneAndUpdate(
    { owner: req.user._id, code }, { breakeven, ...(req.body?.name === undefined ? {} : { name: text(req.body.name) }) }, { upsert: true, returnDocument: 'after' }));
});

router.delete('/products/:id', async (req, res) => {
  if (isId(req.params.id)) await Product.deleteOne({ _id: req.params.id, owner: req.user._id });
  res.json({ ok: true });
});

router.get('/campaigns', async (req, res) => {
  const [campaigns, products] = await Promise.all([
    Campaign.find({ account: { $in: await myAccountIds(req.user) } }).populate('account', 'name').sort({ _id: -1 }).lean(),
    Product.find({ owner: req.user._id }).lean(),
  ]);
  const codes = products.map((p) => p.code);
  res.json(campaigns.map((c) => ({ ...c, account: c.account?.name ?? '', detected: detectProduct(c.name, codes) })));
});

router.put('/campaigns/:id', async (req, res) => {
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

router.get('/me/orders-api', async (req, res) => {
  await ensureKey(req.user);
  res.json({ url: `${publicBase(req)}/api/orders/ingest/${req.user.orderKey}`, leadSource: req.user.leadSource || 'meta', dedupeOrders: Boolean(req.user.dedupeOrders), dedupeDays: DEDUPE_DAYS });
});

router.post('/me/orders-api/regenerate', async (req, res) => {
  req.user.orderKey = newOrderKey();
  await req.user.save();
  res.json({ url: `${publicBase(req)}/api/orders/ingest/${req.user.orderKey}`, leadSource: req.user.leadSource || 'meta' });
});

router.put('/me/lead-source', async (req, res) => {
  if (!['meta', 'orders'].includes(req.body?.leadSource)) throw fail(400, 'Nguồn lead không hợp lệ');
  req.user.leadSource = req.body.leadSource;
  await req.user.save();
  res.json({ ok: true });
});

router.put('/me/order-dedupe', async (req, res) => {
  req.user.dedupeOrders = req.body?.on === true;
  await req.user.save();
  res.json({ ok: true, dedupeOrders: req.user.dedupeOrders });
});

/** Các nhóm đơn trùng (cùng SĐT + cùng SKU trong 2 ngày) có đơn trùng nằm trong khoảng ngày đang xem. */
router.get('/orders/duplicates', async (req, res) => {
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

router.get('/orders', async (req, res) => {
  const from = text(req.query.from);
  const to = text(req.query.to) || from;
  const q = { owner: req.user._id };
  if (isDate(from) && isDate(to)) q.date = { $gte: from, $lte: to };
  const adsetId = text(req.query.adsetId);
  if (adsetId) q.adsetId = adsetId;
  const search = text(req.query.search).slice(0, 100);
  if (search) {
    const re = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    q.$or = ['name', 'phone', 'address', 'product', 'sku', 'orderCode', 'campaignName', 'adsetId', 'campaignId'].map((f) => ({ [f]: re }));
  }
  // Lọc theo SKU: SKU có thể nằm trong link nên phải tính cho từng đơn rồi lọc theo _id.
  const light = await Order.find(q, 'sku product landingUrl').lean();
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
  res.json({ items, total, page, size, skus, cod: sum[0]?.cod ?? 0, qty: sum[0]?.qty ?? 0 });
});

router.delete('/orders/:id', async (req, res) => {
  if (isId(req.params.id)) await Order.deleteOne({ _id: req.params.id, owner: req.user._id });
  res.json({ ok: true });
});

// ---- Quản lý đăng nhập: chỉ chủ web ----
router.use(requireAdmin);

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
    role: role === 'admin' ? 'admin' : 'staff',
    passwordHash: await hashPassword(String(password)),
  });
  res.status(201).json(publicUser(user));
});

router.put('/users/:id/role', async (req, res) => {
  const role = req.body?.role === 'admin' ? 'admin' : 'staff';
  const user = await User.findById(req.params.id);
  if (!user) throw fail(404, 'Không tìm thấy người dùng');
  if (role === 'staff' && user.role === 'admin') {
    if (String(user._id) === String(req.user._id)) throw fail(400, 'Không thể tự hạ quyền của chính mình');
    if ((await User.countDocuments({ role: 'admin' })) <= 1) throw fail(400, 'Phải còn ít nhất một admin');
  }
  user.role = role;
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
  if (req.params.id === String(req.user._id)) throw fail(400, 'Không thể xóa chính mình');
  await User.findByIdAndDelete(req.params.id);
  await AdAccount.updateMany({ owner: req.params.id }, { owner: null });
  await Product.deleteMany({ owner: req.params.id });
  res.json({ ok: true });
});
