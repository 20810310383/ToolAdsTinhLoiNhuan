import mongoose from 'mongoose';

const { Schema, model } = mongoose;

export const User = model('User', new Schema({
  username: { type: String, required: true, unique: true, lowercase: true, trim: true },
  name: { type: String, default: '' },
  passwordHash: { type: String, required: true },
  role: { type: String, enum: ['admin', 'leader', 'nhanvienmkt', 'sale', 'staff'], default: 'nhanvienmkt' },
  // Quyền riêng dạng 'trang.chucnang'; để trống = dùng quyền mặc định của vai trò.
  permissions: { type: [String], default: undefined },
  // Token Meta riêng (đã mã hóa); để trống thì dùng META_TOKEN chung của máy chủ.
  metaToken: { type: String, default: '' },
  googleToken: { type: String, default: '' },
  // Các Gmail kết nối thêm để đọc Google Ads (token đã mã hóa). googleToken ở trên là Gmail kết nối từ trước.
  googleLogins: [{ email: { type: String, default: '' }, token: { type: String, required: true } }],
  // Khóa trong đường link mà Google Ads Script dùng để gửi số về (cách thứ hai, không cần kết nối).
  adsScriptKey: { type: String, default: '', index: true },
  // Google Sheet riêng của người này (URL Apps Script và mã bí mật đã mã hóa).
  sheetUrl: { type: String, default: '' },
  sheetSecret: { type: String, default: '' },
  // 'server': ghi số đã tính sẵn; 'formula': ghi công thức để Sheet tự tính.
  sheetMode: { type: String, enum: ['server', 'formula'], default: 'server' },
  // Thông báo Telegram: token bot (đã mã hóa), nơi nhận, mã cần báo (trống = tất cả), giờ im lặng, giờ tóm tắt (-1 = tắt).
  tgToken: { type: String, default: '' },
  tgChatId: { type: String, default: '' },
  // Mail nhận cảnh báo ngân sách (chỉ admin dùng).
  alertEmail: { type: String, default: '' },
  tgEnabled: { type: Boolean, default: false },
  tgCodes: { type: [String], default: [] },
  tgQuietFrom: { type: Number, default: null },
  tgQuietTo: { type: Number, default: null },
  tgAlertNoLead: { type: Boolean, default: true },
  tgAlertOver: { type: Boolean, default: true },
  tgSummaryHour: { type: Number, default: 22 },
  tgState: { type: Schema.Types.Mixed, default: {} },
  // Khóa để web khách đẩy đơn hàng về (POST /api/orders/ingest/:khóa) và nguồn tính lead: 'meta' hoặc 'orders'.
  orderKey: { type: String, default: '', index: true },
  // Lọc trùng đơn khi tính lead: cùng SĐT + cùng SKU trong vòng 2 ngày chỉ tính đơn sớm nhất.
  dedupeOrders: { type: Boolean, default: false },
  // Team của nhân viên MKT (mỗi người chỉ thuộc một team).
  team: { type: Schema.Types.ObjectId, ref: 'Team', default: null, index: true },
}, { timestamps: true, minimize: false }));

// Team MKT: leader xem được số liệu của các nhân viên có User.team trỏ về đây.
export const Team = model('Team', new Schema({
  name: { type: String, required: true, trim: true },
  leader: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
}, { timestamps: true }));

const order = new Schema({
  owner: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  time: { type: Date, required: true },
  // Ngày theo giờ Việt Nam (YYYY-MM-DD) để gộp lead theo ngày.
  date: { type: String, required: true },
  name: String, phone: String, address: String, note: String,
  product: String, sku: String, color: String, size: String,
  qty: Number, unitPrice: Number, bundle: String,
  subtotal: Number, ship: Number, bundleAmount: Number, total: Number,
  campaignId: { type: String, default: '' }, campaignName: String,
  adsetId: { type: String, default: '' }, adsetName: String, adId: String,
  source: String, type: String, landingUrl: String,
  ip: String, systemId: String,
  orderCode: { type: String, default: '' },
}, { timestamps: true });
order.index({ owner: 1, date: 1, adsetId: 1 });
order.index({ owner: 1, time: -1 });
// Cùng một mã đơn gửi lại thì không tạo thêm (chỉ áp dụng khi có mã).
order.index({ owner: 1, orderCode: 1 }, { unique: true, partialFilterExpression: { orderCode: { $gt: '' } } });
export const Order = model('Order', order);

// Danh sách đen (SĐT, IP) và số được khôi phục khi lọc đơn spam. owner = null: áp dụng cả đội.
const spamRuleSchema = new Schema({
  owner: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  kind: { type: String, enum: ['phone', 'ip'], required: true },
  value: { type: String, required: true },
  type: { type: String, enum: ['block', 'allow'], required: true },
  by: String,
}, { timestamps: true });
spamRuleSchema.index({ owner: 1, kind: 1, value: 1 }, { unique: true });
export const SpamRule = model('SpamRule', spamRuleSchema);

const adAccount = new Schema({
  actId: { type: String, required: true },
  // Gmail nào đọc tài khoản Google Ads này (xem googleLogins.js).
  googleLogin: { type: String, default: '' },
  loginCustomerId: { type: String, default: '' },
  name: { type: String, required: true, trim: true },
  owner: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  // Nền tảng quảng cáo của tài khoản: facebook | google | zalo ... (hiện chỉ Facebook có kéo số).
  platform: { type: String, default: 'facebook', trim: true, lowercase: true },
  // Loại hành động của Meta được tính là 1 lead (khách đặt hàng).
  leadAction: { type: String, default: 'offsite_conversion.fb_pixel_complete_registration' },
  // Nhân vào chi tiêu: 1 = giữ nguyên, 1.1 = cộng 10% thuế/phí, tài khoản USD thì nhập tỷ giá.
  spendFactor: { type: Number, default: 1, min: 0 },
  currency: { type: String, default: '' },
  lastSyncAt: Date,
  lastError: { type: String, default: '' },
  // 'script' = Google Ads Script tự gửi số; lastScriptAt là lần nhận gần nhất.
  feed: { type: String, default: '' },
  lastScriptAt: Date,
}, { timestamps: true });
// Mỗi người tự thêm tài khoản của mình, hai người được cùng có một tài khoản quảng cáo.
adAccount.index({ owner: 1, actId: 1 }, { unique: true });
export const AdAccount = model('AdAccount', adAccount);

const product = new Schema({
  owner: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  code: { type: String, required: true, uppercase: true, trim: true },
  name: { type: String, default: '' },
  breakeven: { type: Number, required: true, min: 0 },
});
// Mỗi người có bảng giá hòa vốn riêng, được trùng mã với người khác.
product.index({ owner: 1, code: 1 }, { unique: true });
export const Product = model('Product', product);

/** Dữ liệu từ bản cũ (chưa có chủ) được giao cho admin đầu tiên; đổi luôn chỉ mục mã sản phẩm. */
export async function migrateOwners() {
  const admin = await User.findOne({ role: 'admin' }).sort('_id');
  await Product.updateMany({ owner: null }, { owner: admin._id });
  await AdAccount.updateMany({ owner: null }, { owner: admin._id });
  await Product.syncIndexes();
  // Bỏ chỉ mục duy nhất toàn cục cũ của tài khoản / chiến dịch / nhóm quảng cáo, thay bằng duy nhất theo chủ.
  await Promise.all([AdAccount, Campaign, Adset].map((m) => m.syncIndexes()));
}

const campaign = new Schema({
  ownBudget: { type: Boolean, default: false }, // ngân sách cài ngay ở chiến dịch
  campaignId: { type: String, required: true },
  account: { type: Schema.Types.ObjectId, ref: 'AdAccount', required: true, index: true },
  name: { type: String, default: '' },
  // Người dùng gán tay; để trống thì tự nhận diện theo tên chiến dịch.
  productCode: { type: String, default: '' },
  // Trạng thái chạy trên Meta (ACTIVE, PAUSED...), cập nhật mỗi lần đồng bộ.
  status: { type: String, default: '' },
  // Ngân sách hiện tại trên Meta: số tiền và loại ('daily' | 'lifetime'); trống nếu ngân sách nằm ở nhóm quảng cáo.
  budget: { type: Number, default: 0 },
  budgetType: { type: String, default: '' },
});
campaign.index({ account: 1, campaignId: 1 }, { unique: true });
export const Campaign = model('Campaign', campaign);

const adset = new Schema({
  adsetId: { type: String, required: true },
  campaignId: { type: String, default: '' },
  account: { type: Schema.Types.ObjectId, ref: 'AdAccount', required: true, index: true },
  name: { type: String, default: '' },
  status: { type: String, default: '' },
  budget: { type: Number, default: 0 },
  budgetType: { type: String, default: '' },
  // Giai đoạn máy học của Meta: LEARNING | SUCCESS | FAIL, và số chuyển đổi đã có trong đợt học.
  learningStatus: { type: String, default: '' },
  learningConversions: { type: Number, default: 0 },
});
adset.index({ account: 1, adsetId: 1 }, { unique: true });
export const Adset = model('Adset', adset);

/** Lịch sử đổi ngân sách ngày/trọn đời của nhóm hoặc chiến dịch. Số tiền đã quy về đơn vị tiền của tài khoản. */
const budgetLog = new Schema({
  account: { type: Schema.Types.ObjectId, ref: 'AdAccount', required: true },
  level: { type: String, enum: ['adset', 'campaign'], required: true },
  objectId: { type: String, required: true },
  at: { type: Date, required: true },
  from: { type: Number, required: true },
  to: { type: Number, required: true },
  by: { type: String, default: '' }, // người đổi, chỉ có khi đọc từ nhật ký của Meta
  source: { type: String, enum: ['sync', 'meta'], required: true },
});
budgetLog.index({ account: 1, level: 1, objectId: 1, at: 1, source: 1 }, { unique: true });
export const BudgetLog = model('BudgetLog', budgetLog);

const dailyStat = new Schema({
  account: { type: Schema.Types.ObjectId, ref: 'AdAccount', required: true },
  campaignId: { type: String, required: true },
  date: { type: String, required: true },
  spend: { type: Number, default: 0 },
  // Lưu nguyên danh sách hành động để đổi cách tính lead không cần kéo lại.
  actions: [{ _id: false, type: { type: String }, value: Number }],
  impressions: { type: Number, default: 0 },
  clicks: { type: Number, default: 0 },
  frequency: { type: Number, default: 0 },
  syncedAt: Date,
});
dailyStat.index({ account: 1, date: 1, campaignId: 1 }, { unique: true });

export const DailyStat = model('DailyStat', dailyStat);

// Số theo nhóm quảng cáo (adset), cùng dạng với DailyStat.
const adsetStat = new Schema({
  account: { type: Schema.Types.ObjectId, ref: 'AdAccount', required: true },
  adsetId: { type: String, required: true },
  campaignId: { type: String, default: '' },
  date: { type: String, required: true },
  spend: { type: Number, default: 0 },
  actions: [{ _id: false, type: { type: String }, value: Number }],
  impressions: { type: Number, default: 0 },
  clicks: { type: Number, default: 0 },
  frequency: { type: Number, default: 0 },
  syncedAt: Date,
});
adsetStat.index({ account: 1, date: 1, adsetId: 1 }, { unique: true });

export const AdsetStat = model('AdsetStat', adsetStat);

// Ngưỡng đánh giá của từng người; chỉ lưu giá trị đã chuẩn hóa (xem advisor.js).
export const AdvisorSetting = model('AdvisorSetting', new Schema({
  owner: { type: Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
  values: { type: Schema.Types.Mixed, default: {} },
}, { timestamps: true }));

// Các mục sửa %/giá trị theo ý người dùng ở Báo cáo, Đề xuất, Theo ngày (mỗi "kind" một bộ, cache ở client + lưu ở đây).
const reportOverride = new Schema({
  owner: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  kind: { type: String, required: true },
  values: { type: Schema.Types.Mixed, default: {} },
  json: { type: String, default: '' },
}, { timestamps: true });
reportOverride.index({ owner: 1, kind: 1 }, { unique: true });

export const ReportOverride = model('ReportOverride', reportOverride);

// Ảnh chụp số lũy kế trong ngày theo từng giờ, để vẽ biểu đồ biến động giá số.
// Mỗi lần đồng bộ trực tiếp ghi đè ảnh của giờ hiện tại.
const snapshot = new Schema({
  account: { type: Schema.Types.ObjectId, ref: 'AdAccount', required: true },
  campaignId: { type: String, required: true },
  date: { type: String, required: true },
  hour: { type: Number, required: true },
  spend: { type: Number, default: 0 },
  actions: [{ _id: false, type: { type: String }, value: Number }],
  syncedAt: Date,
});
snapshot.index({ account: 1, date: 1, hour: 1, campaignId: 1 }, { unique: true });
export const PriceSnapshot = model('PriceSnapshot', snapshot);

// Như PriceSnapshot nhưng theo nhóm quảng cáo (adset).
const adsetSnapshot = new Schema({
  account: { type: Schema.Types.ObjectId, ref: 'AdAccount', required: true },
  adsetId: { type: String, required: true },
  campaignId: { type: String, default: '' },
  date: { type: String, required: true },
  hour: { type: Number, required: true },
  spend: { type: Number, default: 0 },
  actions: [{ _id: false, type: { type: String }, value: Number }],
  syncedAt: Date,
});
adsetSnapshot.index({ account: 1, date: 1, hour: 1, adsetId: 1 }, { unique: true });
export const AdsetSnapshot = model('AdsetSnapshot', adsetSnapshot);

// Cài đặt chung của cả web, mỗi mục một bản ghi (khóa = `key`). Hiện có: 'budget' (cảnh báo hạn mức ngân sách), 'google' (nhịp tự đọc Google Ads).
const appSetting = new Schema({
  key: { type: String, required: true, unique: true },
  enabled: { type: Boolean, default: false },
  limit: { type: Number, default: 10000000, min: 0 },
  // Hạn mức riêng cho ngân sách chiến dịch Google Ads.
  googleLimit: { type: Number, default: 20000000, min: 0 },
  // Còn vượt thì bao nhiêu phút nhắc lại một lần: 0 = không nhắc, 1 = mỗi lần dò.
  repeat: { type: Number, default: 1, min: 0 },
  // Mục 'google': bao nhiêu phút tự đọc số liệu hôm nay một lần.
  minutes: { type: Number, default: 15 },
  // Đổi mỗi lần bật lại cảnh báo, để các mục đang vượt được báo lại từ đầu.
  epoch: { type: Number, default: 0 },
  // Đã báo những gì cho từng admin: { <id admin>: { for: dấu nhận biết (sentMark), items: { <khóa nhóm>: { budget, at } } } }.
  sent: { type: Schema.Types.Mixed, default: {} },
}, { timestamps: true, minimize: false });
export const AppSetting = model('AppSetting', appSetting);

// Số lượt gọi Google Ads API của từng người trong từng ngày (giờ Việt Nam) — hạn mức dùng chung cho cả web.
const googleUsage = new Schema({
  day: { type: String, required: true },
  user: { type: Schema.Types.ObjectId, ref: 'User' },
  ops: { type: Number, default: 0 },
});
googleUsage.index({ day: 1, user: 1 }, { unique: true });
export const GoogleUsage = model('GoogleUsage', googleUsage);

// Ngân sách tài khoản Google Ads đọc được gần nhất, cùng lịch sử nạp (lưu theo tài khoản của từng người).
const accountBudget = new Schema({
  account: { type: Schema.Types.ObjectId, ref: 'AdAccount', required: true, unique: true },
  budgets: { type: [Schema.Types.Mixed], default: [] },
  proposals: { type: [Schema.Types.Mixed], default: [] },
  log: { type: [Schema.Types.Mixed], default: [] },
  today: Schema.Types.Mixed,
  days: { type: [Schema.Types.Mixed], default: [] },
  ticks: { type: [Schema.Types.Mixed], default: [] },
  checkedAt: Date,
  proposalsAt: Date,
  error: { type: String, default: '' },
  historyError: { type: String, default: '' },
});
export const AccountBudget = model('AccountBudget', accountBudget);

// Tài khoản Google Ads bị bỏ khỏi các số tổng của trang ngân sách (vẫn hiện trong bảng). Theo ID Google Ads nên ai thêm tài khoản đó cũng được áp dụng.
export const BudgetExclusion = model('BudgetExclusion', new Schema({
  actId: { type: String, required: true, unique: true },
  by: String,
}, { timestamps: true }));
