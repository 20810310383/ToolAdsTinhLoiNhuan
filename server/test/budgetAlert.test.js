import test from 'node:test';
import assert from 'node:assert/strict';
import { coalesce, budgetMessages, budgetVnd, findOver, overToSave, sentItems, sentMark, splitSent, statusFields, canReceive, mailSubject, DEFAULT_GOOGLE_LIMIT } from '../src/budgetAlert.js';
import { customerId, googleMailHtml, googleMessages, googleSubject } from '../src/budgetGoogle.js';
import { config } from '../src/config.js';
import { isEmail, mailBody } from '../src/mail.js';
import { fetchStatuses } from '../src/meta.js';
import { buildReport } from '../src/report.js';

const an = { _id: 'u1', name: 'Trần An', username: 'an' };
const binh = { _id: 'u2', name: '', username: 'binh' };
const accounts = [
  { _id: 'A', name: 'TK VNĐ', actId: '111', platform: 'facebook', currency: 'VND', spendFactor: 1.1, owner: an },
  { _id: 'B', name: 'TK USD', actId: '222', platform: 'facebook', currency: 'USD', spendFactor: 26000, owner: binh },
  { _id: 'C', name: 'TK VNĐ', actId: '111', platform: 'facebook', currency: 'VND', spendFactor: 1, owner: binh },
];
const camp = (account, campaignId, more = {}) => ({ account, campaignId, name: `CD ${campaignId}`, status: 'ACTIVE', budget: 0, budgetType: '', ...more });
const set = (account, campaignId, adsetId, budget, more = {}) => ({ account, campaignId, adsetId, name: `Nhóm ${adsetId}`, status: 'ACTIVE', budget, budgetType: 'daily', ...more });
const limit = 10_000_000;

test('ngân sách VNĐ không cộng thuế, ngoại tệ nhân tỷ giá', () => {
  assert.equal(budgetVnd(10_000_000, accounts[0]), 10_000_000);
  assert.equal(budgetVnd(500, accounts[1]), 13_000_000);
  assert.equal(budgetVnd(5, { currency: '', spendFactor: 1.1 }), 5);
});

test('báo cả nhóm đang tắt, bỏ mục đã xóa/lưu trữ, bằng hạn mức thì không', () => {
  const adsets = [
    set('A', '1', 's1', 10_000_000), set('A', '1', 's2', 20_000_000),
    set('A', '1', 's3', 30_000_000, { status: 'PAUSED' }), set('A', '2', 's4', 30_000_000), set('B', '3', 's5', 500),
    set('A', '1', 's6', 40_000_000, { status: 'DELETED' }), set('A', '4', 's7', 40_000_000),
  ];
  const campaigns = [camp('A', '1', { budget: 30_000_000, budgetType: 'daily' }), camp('A', '2', { status: 'PAUSED' }), camp('B', '3'), camp('A', '4', { status: 'ARCHIVED' })];
  const over = findOver({ adsets, campaigns, accounts, limit });
  assert.deepEqual(over.map((x) => [x.key, x.off]), [['a_s3', true], ['a_s4', true], ['a_s2', false], ['a_s5', false]]);
  assert.match(budgetMessages(over, limit)[0].text, /Đang tắt/);
});

test('ngân sách cài ở chiến dịch thì báo theo chiến dịch', () => {
  const over = findOver({ adsets: [], campaigns: [camp('A', '9', { budget: 15_000_000, budgetType: 'lifetime' })], accounts, limit });
  assert.equal(over[0].level, 'campaign');
  assert.match(budgetMessages(over, limit)[0].text, /15\.000\.000đ\/trọn đời/);
});

test('hai người cùng thêm một tài khoản thì chỉ một mục, ghi đủ hai tên', () => {
  const over = findOver({ adsets: [set('A', '1', 's1', 2e7), set('C', '1', 's1', 2e7)], campaigns: [camp('A', '1'), camp('C', '1')], accounts, limit });
  assert.equal(over.length, 1);
  assert.match(budgetMessages(over, limit)[0].text, /Trần An \(an\), binh/);
});

test('tin nhắn đủ thông tin và không vỡ HTML', () => {
  const [item] = findOver({ adsets: [set('A', '1', 's1', 1e8, { name: 'Giày <b> & dép' })], campaigns: [camp('A', '1')], accounts, limit });
  const [{ text }] = budgetMessages([item], limit);
  for (const part of ['Trần An (an)', 'CD 1', 'Giày &lt;b&gt; &amp; dép', '100.000.000đ/ngày', '10.000.000đ', '90.000.000đ', 'gấp 10 lần', 'TK VNĐ', '111']) assert.ok(text.includes(part), part);
});

test('nhiều mục thì tách tin dưới 4096 ký tự và không mất mục nào', () => {
  const adsets = Array.from({ length: 40 }, (_, i) => set('A', '1', `s${i}`, 2e7 + i, { name: 'x'.repeat(180) }));
  const messages = budgetMessages(findOver({ adsets, campaigns: [camp('A', '1')], accounts, limit }), limit);
  assert.ok(messages.length > 1);
  assert.ok(messages.every((m) => m.text.length < 4050));
  assert.equal(messages.flatMap((m) => m.items).length, 40);
  assert.deepEqual(budgetMessages([], limit), []);
});

test('đã báo rồi thì thôi, đổi ngân sách thì báo lại, về dưới mức thì quên', () => {
  const items = [{ key: 'a_1', budget: 2e7 }, { key: 'a_2', budget: 3e7 }, { key: 'a_3', budget: 4e7 }];
  const { fresh, again, keep } = splitSent(items, { a_1: { budget: 2e7, at: 5 }, a_2: 25e6, a_9: 9e7 });
  assert.deepEqual(fresh.map((x) => x.key), ['a_2', 'a_3']);
  assert.deepEqual(again, []);
  assert.deepEqual(keep, { a_1: { budget: 2e7, at: 5 } });
});

test('còn vượt thì nhắc lại đúng nhịp, chỉ khi đã lấy được số mới', () => {
  const at = 1_000_000;
  const items = [{ key: 'a_1', budget: 2e7, accounts: ['A', 'C'] }];
  const due = (minutes, repeat, fetched = [['C', at + 1]], sent = { a_1: { budget: 2e7, at } }) =>
    splitSent(items, sent, { repeat, now: at + minutes * 60000, fetched: new Map(fetched) }).again.length;
  assert.equal(due(2, 1), 1);
  assert.equal(due(2, 0), 0);
  assert.equal(due(4, 5), 0);
  assert.equal(due(4.5, 5), 1); // vòng dò đến sớm một chút vẫn tính
  assert.equal(due(60, 1, []), 0);
  assert.equal(due(60, 1, [['A', at - 1]]), 0);
  assert.equal(due(2, 1, [['A', 1]], { a_1: 2e7 }), 1); // bản lưu cũ chỉ có con số
  assert.match(budgetMessages(findOver({ adsets: [set('A', '1', 's1', 2e7)], campaigns: [camp('A', '1')], accounts, limit }), limit, true)[0].text, /VẪN CÒN VƯỢT/);
});

test('đổi hạn mức, bot, Chat ID hoặc bật lại thì báo lại từ đầu; giữ nguyên thì im', () => {
  const now = { limit, epoch: 5, chatId: '99', token: '123:bi-mat' };
  const saved = { for: sentMark(now), items: { a_1: 2e7 } };
  const fresh = (more) => splitSent([{ key: 'a_1', budget: 2e7 }], sentItems(saved, sentMark({ ...now, ...more }))).fresh.length;
  assert.equal(fresh({}), 0);
  assert.equal(fresh({ token: '123:cap-lai' }), 0);
  for (const more of [{ limit: 5e6 }, { epoch: 6 }, { chatId: '100' }, { token: '456:bi-mat' }]) assert.equal(fresh(more), 1, JSON.stringify(more));
  assert.deepEqual(sentItems({ a_1: 2e7 }, sentMark(now)), {});
  assert.deepEqual(sentItems(undefined, sentMark(now)), {});
  assert.ok(!sentMark(now).includes('bi-mat'));
});

test('nhóm vừa tạo chưa tiêu tiền: lưu mục vượt hạn mức kể cả đang tắt, kèm chiến dịch của nó', () => {
  const s = (more) => ({ name: 'x', campaignId: '', status: 'ACTIVE', daily: 0, lifetime: 0, ...more });
  const out = overToSave({
    account: accounts[1], unit: 100, limit: 10_000_000,
    campaigns: new Map([['c1', s({ name: 'Mẹ' })], ['c2', s({ daily: 100000 })], ['c3', s({ daily: 100000, status: 'PAUSED' })], ['c4', s({ daily: 1000 })], ['c5', s({ daily: 100000, status: 'ARCHIVED' })]]),
    adsets: new Map([['a1', s({ name: 'Con', campaignId: 'c1', daily: 50000 })], ['a2', s({ campaignId: 'c4', daily: 1000 })]]),
  });
  assert.deepEqual(out.adsets, [{ adsetId: 'a1', campaignId: 'c1', name: 'Con', status: 'ACTIVE', budget: 500, budgetType: 'daily' }]);
  assert.deepEqual(out.campaigns.map((c) => c.campaignId), ['c1', 'c2', 'c3']);
  assert.deepEqual(statusFields(s({ lifetime: 700 }), 100), { status: 'ACTIVE', budget: 7, budgetType: 'lifetime' });
});

test('lấy trạng thái từ Meta có tên và chiến dịch của nhóm; lỗi thì trả rỗng', async () => {
  const urls = [];
  const opts = { actId: '1', level: 'adset', token: 't', version: 'v1', base: 'https://x.vn' };
  const ok = async (url) => { urls.push(url); return { ok: true, json: async () => ({ data: [{ id: '9', name: 'N', campaign_id: '8', effective_status: 'ACTIVE', daily_budget: '500' }] }) }; };
  const map = await fetchStatuses({ ...opts, fetchImpl: ok });
  assert.deepEqual(map.get('9'), { name: 'N', campaignId: '8', status: 'ACTIVE', daily: 500, lifetime: 0 });
  assert.match(decodeURIComponent(urls[0]), /campaign_id/);
  assert.equal((await fetchStatuses({ ...opts, fetchImpl: async () => { throw new Error('mạng'); } })).size, 0);
});

test('coalesce: số mới về lúc đang gửi thì chạy thêm đúng một lượt, lỗi xong vẫn chạy lại được', async () => {
  let runs = 0;
  let release;
  const gate = new Promise((r) => { release = r; });
  const run = coalesce(async () => { runs += 1; if (runs === 1) await gate; if (runs === 3) throw new Error('x'); });
  const first = run();
  await run();
  await run();
  assert.equal(runs, 1);
  release();
  await first;
  assert.equal(runs, 2);
  await assert.rejects(run());
  await run();
  assert.equal(runs, 4);
});

test('chiến dịch có ngân sách riêng vẫn báo dù nhóm đã xóa còn ngân sách cũ', () => {
  const accounts = [{ _id: 'a1', name: 'TK', actId: '1', platform: 'meta', currency: 'VND', owner: 'u' }];
  const campaigns = [{ account: 'a1', campaignId: 'c1', name: 'CD', status: 'ACTIVE', budget: 900000, budgetType: 'daily', ownBudget: true }];
  const adsets = [{ account: 'a1', campaignId: 'c1', adsetId: 'cu', status: 'ACTIVE', budget: 800000 }];
  assert.deepEqual(findOver({ accounts, campaigns, adsets, limit: 500000 }).map((i) => i.key), ['c_c1']);
});

test('báo cáo theo chiến dịch mang theo ngân sách cài ở chiến dịch', () => {
  const fact = { date: '2026-12-23', campaignId: 'c1', campaignName: 'CD', account: 'TK', productCode: '', breakeven: null, spend: 1, leads: 0, budgetVnd: 900000, budgetLevel: 'campaign', budgetType: 'daily' };
  for (const group of ['daily', 'campaign']) assert.equal(buildReport([fact], group).rows[0].budgetVnd, 900000);
  assert.equal(buildReport([{ ...fact, budgetLevel: 'adset' }], 'campaign').rows[0].budgetVnd, 0);
});

test('mail cảnh báo: kiểm tra địa chỉ, đổi tin Telegram sang mail, kênh nhận tin', () => {
  assert.ok(isEmail('sep@congty.vn'));
  for (const bad of ['', 'sep', 'sep@congty', 'a@b.vn, c@d.vn', 'a b@c.vn', 'Sep <a@b.vn>']) assert.equal(isEmail(bad), false, bad);
  const mail = mailBody('Vượt', '<b>A &amp; B</b>\n<code>&lt;1&gt;</code>');
  assert.equal(mail.text, 'A & B\n<1>');
  assert.ok(mail.html.includes('<b>A &amp; B</b>'));
  assert.match(mailSubject(1), /^🚨 Vượt hạn mức ngân sách$/);
  assert.match(mailSubject(3, true), /Vẫn còn vượt.*\(3 mục\)/);

  const before = [config.emailUser, config.emailPass];
  try {
    Object.assign(config, { emailUser: 'gui@gmail.com', emailPass: 'x' });
    assert.equal(canReceive({ alertEmail: 'sep@congty.vn' }), true);
    assert.equal(canReceive({ tgToken: 't', tgChatId: '1' }), true);
    assert.equal(canReceive({ tgChatId: '1', alertEmail: '' }), false);
    config.emailPass = '';
    assert.equal(canReceive({ alertEmail: 'sep@congty.vn' }), false);
  } finally {
    Object.assign(config, { emailUser: before[0], emailPass: before[1] });
  }
});

const gg = [{ _id: 'G', name: 'TK Google', actId: '1234567890', platform: 'google', currency: 'VND', spendFactor: 1, owner: an }];

test('Google Ads có hạn mức riêng, không đụng tới hạn mức Meta', () => {
  assert.equal(DEFAULT_GOOGLE_LIMIT, 20_000_000);
  const campaigns = [camp('G', '1', { budget: 25_000_000, budgetType: 'daily' }), camp('G', '2', { budget: 20_000_000, budgetType: 'daily' })];
  const adsets = [set('A', '3', 's3', 15_000_000)];
  const over = findOver({ adsets, campaigns, accounts: [...accounts, ...gg], limit, googleLimit: DEFAULT_GOOGLE_LIMIT });
  assert.deepEqual(over.map((x) => [x.key, x.limit]), [['c_1', 20_000_000], ['a_s3', 10_000_000]]);
});

test('tin và mail Google Ads: mã khách hàng, hạn mức, mức chi tối đa', () => {
  assert.equal(customerId('1234567890'), '123-456-7890');
  const over = findOver({ adsets: [], campaigns: [camp('G', '1', { budget: 25_000_000, budgetType: 'daily' })], accounts: gg, limit, googleLimit: DEFAULT_GOOGLE_LIMIT });
  const [{ text, items }] = googleMessages(over);
  assert.equal(items.length, 1);
  for (const part of [/GOOGLE ADS/, /123-456-7890/, /CD 1/]) assert.match(text, part);
  assert.match(googleMailHtml(over), /123-456-7890/);
  assert.match(googleSubject(over), /\[Google Ads\]/);
});

test('dòng báo cáo mang nền tảng để chọn đúng hạn mức', () => {
  const fact = { date: '2026-12-23', campaignId: 'c1', campaignName: 'CD', adsetId: 's1', account: 'TK', platform: 'google', productCode: '', breakeven: null, spend: 1, leads: 0 };
  for (const group of ['daily', 'campaign', 'adset', 'adsetAll']) assert.equal(buildReport([fact], group).rows[0].platform, 'google');
});
