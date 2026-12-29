/** Gọi Google Ads API (chỉ đọc) qua REST. Trả dữ liệu cùng dạng với meta.js để phần còn lại dùng chung. */
import { createHash } from 'node:crypto';
import { fetchRetry } from './retry.js';

const OAUTH_TOKEN = 'https://oauth2.googleapis.com/token';
const ADS_BASE = 'https://googleads.googleapis.com';
export const GOOGLE_SCOPE = 'https://www.googleapis.com/auth/adwords';

// Mã tài khoản Google Ads: 10 chữ số, người dùng hay gõ dạng 123-456-7890.
export const cleanCustomerId = (value) => String(value ?? '').replace(/[\s-]/g, '');
export const isCustomerId = (value) => /^\d{10}$/.test(cleanCustomerId(value));

const micros = (v) => (Number(v) || 0) / 1e6;
const num = (v) => Number(v) || 0;

function googleError(body, status) {
  const e = Array.isArray(body) ? body[0]?.error : body?.error;
  const detail = e?.details?.[0]?.errors?.[0]?.message;
  const msg = detail || e?.message || (typeof e === 'string' ? `${e}: ${body.error_description || ''}` : '');
  const hint = /invalid_grant|UNAUTHENTICATED|expired|revoked/i.test(JSON.stringify(body ?? '')) ? ' (token Google hết hạn hoặc bị thu hồi, hãy kết nối lại)' : '';
  return new Error(msg ? `Google Ads lỗi: ${msg}${hint}` : `Google Ads trả về HTTP ${status}`);
}

// Access token sống 1 giờ: giữ lại ~50 phút theo từng refresh token.
const accessCache = new Map();
export async function accessToken({ refreshToken, clientId, clientSecret, fetchImpl = fetch }) {
  const key = createHash('sha256').update(refreshToken).digest('hex');
  const hit = accessCache.get(key);
  if (hit && hit.until > Date.now()) return hit.token;
  const res = await fetchRetry(OAUTH_TOKEN, {
    fetchImpl,
    service: 'Google',
    timeout: 30000,
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, refresh_token: refreshToken, grant_type: 'refresh_token' }),
  });
  const body = await res.json().catch(() => null);
  if (!res.ok || !body?.access_token) throw googleError(body, res.status);
  accessCache.set(key, { token: body.access_token, until: Date.now() + Math.min(50 * 60, (body.expires_in || 3600) - 300) * 1000 });
  return body.access_token;
}

// Đổi mã ủy quyền (sau khi người dùng bấm Cho phép) lấy refresh token.
export async function exchangeCode({ code, clientId, clientSecret, redirectUri, fetchImpl = fetch }) {
  const res = await fetchImpl(OAUTH_TOKEN, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ code, client_id: clientId, client_secret: clientSecret, redirect_uri: redirectUri, grant_type: 'authorization_code' }),
    signal: AbortSignal.timeout(30000),
  });
  const body = await res.json().catch(() => null);
  if (!res.ok || !body) throw googleError(body, res.status);
  if (!body.refresh_token) throw new Error('Google không trả refresh token: vào myaccount.google.com/permissions gỡ quyền của ứng dụng rồi kết nối lại');
  // Google cho bỏ tích từng quyền: thiếu quyền Google Ads thì token này vô dụng.
  if (body.scope && !body.scope.split(' ').includes(GOOGLE_SCOPE)) {
    throw new Error('Chưa cấp quyền Google Ads: kết nối lại và tích ô quyền xem, quản lý Google Ads');
  }
  return { refreshToken: body.refresh_token, email: idTokenEmail(body.id_token) };
}

// id_token lấy thẳng từ máy chủ Google qua HTTPS nên chỉ cần đọc phần nội dung.
function idTokenEmail(idToken) {
  try {
    return String(JSON.parse(Buffer.from(idToken.split('.')[1], 'base64url')).email || '').toLowerCase();
  } catch {
    return '';
  }
}

export function authUrl({ clientId, redirectUri, state }) {
  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  url.search = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    // email: để phân biệt các Gmail đã kết nối.
    scope: `openid email ${GOOGLE_SCOPE}`,
    access_type: 'offline',
    prompt: 'consent select_account',
    include_granted_scopes: 'true',
    state,
  });
  return url.toString();
}

const headers = ({ token, devToken, loginCustomerId }) => ({
  Authorization: `Bearer ${token}`,
  ...(devToken && { 'developer-token': devToken }),
  'Content-Type': 'application/json',
  ...(loginCustomerId && { 'login-customer-id': cleanCustomerId(loginCustomerId) }),
});

/** Chạy một câu GAQL, tự lật trang. opts: { customerId, token, devToken, loginCustomerId, version, fetchImpl } */
export async function search(query, { customerId, version, fetchImpl = fetch, onCall, ...auth }) {
  const url = `${ADS_BASE}/${version}/customers/${cleanCustomerId(customerId)}/googleAds:search`;
  const rows = [];
  let pageToken;
  // Đếm hạn mức: một câu hỏi là một lượt, các trang sau (nextPageToken) Google không tính.
  await onCall?.();
  for (let page = 0; page === 0 || pageToken; page += 1) {
    if (page >= 200) throw new Error('Google Ads trả về quá nhiều trang');
    const res = await fetchRetry(url, {
      fetchImpl,
      service: 'Google Ads',
      timeout: 60000,
      method: 'POST',
      headers: headers(auth),
      body: JSON.stringify({ query, ...(pageToken && { pageToken }) }),
    });
    const body = await res.json().catch(() => null);
    if (!res.ok || !body || body.error) throw googleError(body, res.status);
    rows.push(...(body.results ?? []));
    pageToken = body.nextPageToken;
  }
  return rows;
}

const between = (since, until) => `segments.date BETWEEN '${since}' AND '${until}'`;
const safeDate = (d) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) throw new Error('Ngày không hợp lệ');
  return d;
};

export function insightQueries({ level = 'campaign', since, until }) {
  const where = between(safeDate(since), safeDate(until));
  const from = level === 'adset' ? 'ad_group' : 'campaign';
  const ids = level === 'adset' ? 'campaign.id, campaign.name, ad_group.id, ad_group.name' : 'campaign.id, campaign.name';
  return {
    metrics: `SELECT segments.date, ${ids}, customer.currency_code, metrics.cost_micros, metrics.impressions, metrics.clicks, metrics.conversions FROM ${from} WHERE ${where}`,
    byAction: `SELECT segments.date, ${ids}, segments.conversion_action_name, metrics.conversions FROM ${from} WHERE ${where} AND metrics.conversions > 0`,
  };
}

/**
 * Gộp hai kết quả thành các dòng giống meta.js. Hành động:
 * - "conversions": tổng chuyển đổi (cột Chuyển đổi trong Google Ads)
 * - "conv:<tên hành động chuyển đổi>": từng hành động riêng
 */
export function toInsightRows(metricRows, actionRows, level = 'campaign') {
  const keyOf = (r) => `${r.segments?.date}|${level === 'adset' ? r.adGroup?.id : r.campaign?.id}`;
  const actions = new Map();
  for (const r of actionRows) {
    const name = r.segments?.conversionActionName;
    if (!name) continue;
    const list = actions.get(keyOf(r)) ?? [];
    list.push({ type: `conv:${name}`, value: num(r.metrics?.conversions) });
    actions.set(keyOf(r), list);
  }
  return metricRows.map((r) => {
    const conversions = num(r.metrics?.conversions);
    return {
      date: r.segments?.date,
      campaignId: String(r.campaign?.id ?? ''),
      campaignName: r.campaign?.name || '',
      currency: r.customer?.currencyCode || '',
      adsetId: level === 'adset' ? String(r.adGroup?.id ?? '') : '',
      adsetName: level === 'adset' ? r.adGroup?.name || '' : '',
      spend: micros(r.metrics?.costMicros),
      impressions: num(r.metrics?.impressions),
      clicks: num(r.metrics?.clicks),
      frequency: 0,
      actions: [{ type: 'conversions', value: conversions }, ...(actions.get(keyOf(r)) ?? [])],
    };
  });
}

export async function fetchGoogleInsights({ level = 'campaign', since, until, ...opts }) {
  const q = insightQueries({ level, since, until });
  const [metricRows, actionRows] = await Promise.all([search(q.metrics, opts), search(q.byAction, opts)]);
  return toInsightRows(metricRows, actionRows, level);
}

const STATUS = { ENABLED: 'ACTIVE', PAUSED: 'PAUSED', REMOVED: 'DELETED' };

/** Trạng thái + ngân sách hiện tại; lỗi thì trả Map rỗng như meta.js. Ngân sách đã quy ra tiền (không phải micros). */
export function toStatuses(rows, level = 'campaign') {
  const out = new Map();
  for (const r of rows) {
    if (level === 'adset') {
      const on = r.adGroup?.status === 'ENABLED' && r.campaign?.status === 'ENABLED';
      out.set(String(r.adGroup?.id), { status: on ? 'ACTIVE' : 'PAUSED', daily: 0, lifetime: 0 });
    } else {
      const b = r.campaignBudget ?? {};
      const total = micros(b.totalAmountMicros);
      out.set(String(r.campaign?.id), {
        name: r.campaign?.name || '',
        status: STATUS[r.campaign?.status] || r.campaign?.status || '',
        daily: total ? 0 : micros(b.amountMicros),
        lifetime: total,
      });
    }
  }
  return out;
}

export const STATUS_QUERIES = {
  campaign: "SELECT campaign.id, campaign.name, campaign.status, campaign_budget.amount_micros, campaign_budget.total_amount_micros FROM campaign WHERE campaign.status != 'REMOVED'",
  adset: "SELECT ad_group.id, ad_group.status, campaign.status FROM ad_group WHERE ad_group.status != 'REMOVED'",
};

export async function fetchGoogleStatuses({ level = 'campaign', ...opts }) {
  const query = STATUS_QUERIES[level === 'adset' ? 'adset' : 'campaign'];
  try {
    const map = toStatuses(await search(query, opts), level);
    map.complete = true;
    return map;
  } catch (err) {
    console.warn('Không lấy được trạng thái Google Ads:', err.message);
    return new Map();
  }
}

/** Các tài khoản Google Ads mà người dùng truy cập được (kể cả tài khoản con dưới MCC). */
export async function fetchGoogleAccounts({ token, devToken, version, fetchImpl = fetch, onCall }) {
  await onCall?.();
  const res = await fetchRetry(`${ADS_BASE}/${version}/customers:listAccessibleCustomers`, {
    fetchImpl,
    service: 'Google Ads',
    timeout: 30000,
    headers: headers({ token, devToken }),
  });
  const body = await res.json().catch(() => null);
  if (!res.ok || !body || body.error) throw googleError(body, res.status);
  const roots = (body.resourceNames ?? []).map((n) => n.split('/')[1]).slice(0, 30);
  const found = new Map();
  for (const root of roots) {
    const rows = await search(
      'SELECT customer_client.id, customer_client.descriptive_name, customer_client.currency_code, customer_client.manager, customer_client.status FROM customer_client WHERE customer_client.level <= 1',
      { customerId: root, loginCustomerId: root, token, devToken, version, fetchImpl, onCall },
    ).catch(() => []);
    for (const r of rows) {
      const c = r.customerClient ?? {};
      const id = String(c.id ?? '');
      if (!id || c.manager || (c.status && c.status !== 'ENABLED') || found.has(id)) continue;
      // Tài khoản truy cập trực tiếp thì không cần login-customer-id; tài khoản con thì đi qua MCC.
      found.set(id, { actId: id, name: c.descriptiveName || id, currency: c.currencyCode || '', loginCustomerId: id === root ? '' : root });
    }
  }
  return [...found.values()];
}
