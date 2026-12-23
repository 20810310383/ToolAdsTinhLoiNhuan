// Cách thứ hai để lấy số Google Ads: một đoạn Google Ads Script dán vào tài khoản quảng cáo,
// tự chạy mỗi giờ và gửi số về web. Không cần OAuth, khóa bảo mật hay developer token.
import { STATUS_QUERIES, cleanCustomerId, insightQueries, isCustomerId, toInsightRows, toStatuses } from './google.js';

export const FIRST_DAYS = 30;
const MAX_DAYS = 31;
const MAX_ROWS = 50000;
const DAY = 86400000;
const LEVELS = ['campaign', 'adset'];

/** Số ngày script cần gửi: lần đầu lấy 30 ngày, sau đó bù đủ khoảng bị lỡ (ít nhất 3 ngày). */
export function scriptDays(lastScriptAt, now = Date.now()) {
  if (!lastScriptAt) return FIRST_DAYS;
  const missed = Math.ceil((now - new Date(lastScriptAt).getTime()) / DAY);
  return Math.min(FIRST_DAYS, Math.max(3, missed + 3));
}

/** Nội dung script để dán vào Google Ads. Câu truy vấn dùng chung với cách gọi API. */
export function buildScript(url) {
  const queries = Object.fromEntries(LEVELS.map((level) => [level, {
    ...insightQueries({ level, since: '1111-11-11', until: '2222-22-22' }),
    statuses: STATUS_QUERIES[level],
  }]));
  return `// Gửi số Google Ads về web báo cáo. Đặt lịch chạy: Hàng giờ.
// Đường link dưới đây là khóa riêng của bạn, không gửi cho người khác.
var WEB_URL = ${JSON.stringify(url)};

var QUERIES = ${JSON.stringify(queries, null, 2)};

function main() {
  // Tài khoản người quản lý (MCC): chạy lần lượt mọi tài khoản con.
  if (typeof AdsManagerApp === 'undefined') {
    sendAccount();
    return;
  }
  var accounts = AdsManagerApp.accounts().get();
  var errors = [];
  while (accounts.hasNext()) {
    var account = accounts.next();
    AdsManagerApp.select(account);
    try {
      sendAccount();
    } catch (e) {
      errors.push(account.getCustomerId() + ': ' + e.message);
    }
  }
  if (errors.length) throw new Error(errors.join(' | '));
}

function sendAccount() {
  var account = AdsApp.currentAccount();
  var customerId = account.getCustomerId();
  var zone = account.getTimeZone();
  var days = request(WEB_URL + '?customerId=' + encodeURIComponent(customerId), {}).days;
  var now = new Date();
  var until = Utilities.formatDate(now, zone, 'yyyy-MM-dd');
  var since = Utilities.formatDate(new Date(now.getTime() - (days - 1) * 86400000), zone, 'yyyy-MM-dd');

  var body = { customerId: customerId, name: account.getName(), currency: account.getCurrencyCode(), since: since, until: until };
  ['campaign', 'adset'].forEach(function (level) {
    var q = QUERIES[level];
    var part = {
      metrics: rows(dated(q.metrics, since, until)),
      byAction: rows(dated(q.byAction, since, until))
    };
    try {
      part.statuses = rows(q.statuses);
    } catch (e) {
      Logger.log('Không lấy được trạng thái: ' + e.message);
    }
    body[level] = part;
  });

  var result = request(WEB_URL, { method: 'post', contentType: 'application/json', payload: JSON.stringify(body) });
  Logger.log(customerId + ': ' + result.message);
}

function dated(query, since, until) {
  return query.split('1111-11-11').join(since).split('2222-22-22').join(until);
}

function rows(query) {
  var out = [];
  var search = AdsApp.search(query);
  while (search.hasNext()) out.push(search.next());
  return out;
}

function request(url, options) {
  options.muteHttpExceptions = true;
  var response = UrlFetchApp.fetch(url, options);
  var code = response.getResponseCode();
  var text = response.getContentText();
  if (code !== 200) throw new Error('Web trả lỗi ' + code + ': ' + text.slice(0, 300));
  return JSON.parse(text);
}
`;
}

const bad = (message) => Object.assign(new Error(message), { status: 400 });
const isDate = (d) => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d));
const isNumericId = (id) => /^\d{1,20}$/.test(id);

function list(value) {
  if (!Array.isArray(value) || value.length > MAX_ROWS) throw bad('Dữ liệu script gửi lên không đúng');
  return value.filter((r) => r && typeof r === 'object');
}

/**
 * Kiểm tra và đổi dữ liệu script gửi lên thành đúng dạng như khi gọi API.
 * Thiếu danh sách số liệu thì từ chối, để không xóa nhầm số đang có.
 */
export function parsePayload(body) {
  const actId = cleanCustomerId(body?.customerId);
  if (!isCustomerId(actId)) throw bad('Mã khách hàng Google Ads không đúng');
  const { since, until } = body;
  const span = isDate(since) && isDate(until) ? (Date.parse(until) - Date.parse(since)) / DAY : -1;
  if (span < 0 || span >= MAX_DAYS) throw bad('Khoảng ngày không đúng');

  const data = {
    actId,
    name: String(body.name ?? '').trim().slice(0, 100) || actId,
    currency: /^[A-Z]{3}$/.test(body.currency) ? body.currency : '',
    since,
    until,
  };
  for (const level of LEVELS) {
    const part = body[level];
    const rows = toInsightRows(list(part?.metrics), list(part?.byAction), level).filter((r) => (
      r.date >= since && r.date <= until && isNumericId(r.campaignId) && (level !== 'adset' || isNumericId(r.adsetId))
    ));
    let statuses = null;
    if (Array.isArray(part.statuses)) {
      statuses = toStatuses(list(part.statuses), level);
      statuses.complete = true;
    }
    data[level] = { rows, statuses };
  }
  return data;
}

/** Tài khoản không chạy gì (không số, không chiến dịch đang bật) thì khỏi tự thêm vào web. */
export function hasActivity(data) {
  return data.campaign.rows.length > 0
    || [...(data.campaign.statuses?.values() ?? [])].some((s) => s.status === 'ACTIVE');
}
