import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import express from 'express';
import mongoose from 'mongoose';
import { ensureAdmin } from './auth.js';
import { migrateOwners } from './models.js';
import { config } from './config.js';
import { backfillTracking } from './orders.js';
import { router } from './routes.js';
import { startScheduler } from './sync.js';
import { watchAccountBudgets } from './accountBudget.js';

if (config.jwtSecret.length < 32) {
  console.error('Đặt JWT_SECRET (ít nhất 32 ký tự) trong file .env');
  process.exit(1);
}

mongoose.set('sanitizeFilter', false);
await mongoose.connect(config.mongoUri);
await ensureAdmin();
await migrateOwners();
const filled = await backfillTracking();
if (filled) console.log(`Đã điền Nguồn/Loại/ID quảng cáo từ link cho ${filled} đơn cũ`);

const app = express();
app.set('trust proxy', 'loopback');
app.disable('x-powered-by');
// Google Ads Script gửi cả tháng số liệu một lần nên cần giới hạn lớn hơn.
app.use('/api/google/script', express.json({ limit: '10mb' }));
app.use(express.json({ limit: '2mb' }));
app.use('/api', router);
app.use('/api', (req, res) => res.status(404).json({ error: 'Không tìm thấy' }));

// Trang công khai (chính sách bảo mật / điều khoản) cho Google xác minh; không có link trong giao diện.
const contact = process.env.PRIVACY_CONTACT_EMAIL
  ? `Email: <a href="mailto:${process.env.PRIVACY_CONTACT_EMAIL}">${process.env.PRIVACY_CONTACT_EMAIL}</a>`
  : 'Please contact the administrator of this service.';
for (const name of ['about', 'privacy', 'terms']) {
  const file = readFileSync(fileURLToPath(new URL(`./pages/${name}.html`, import.meta.url)), 'utf8')
    .replaceAll('{{UPDATED}}', '2026-12-22')
    .replaceAll('{{CONTACT}}', contact);
  app.get(`/${name}`, (req, res) => res.type('html').send(file));
}

const dist = fileURLToPath(new URL('../../client/dist', import.meta.url));
if (existsSync(dist)) {
  app.use(express.static(dist));
  app.use((req, res) => res.sendFile('index.html', { root: dist }));
}

app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  if (err.code === 11000) return res.status(409).json({ error: 'Đã tồn tại' });
  if (err.name === 'CastError' || err.name === 'ValidationError') return res.status(400).json({ error: 'Dữ liệu không hợp lệ' });
  const status = err.status || 500;
  if (status >= 500) console.error(err);
  res.status(status).json({ error: err.message });
});

app.listen(config.port, () => {
  console.log(`AdsReport chạy ở http://localhost:${config.port}`);
  startScheduler();
  watchAccountBudgets();
});
