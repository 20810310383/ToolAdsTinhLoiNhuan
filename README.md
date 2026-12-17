# AdsReport — lợi nhuận quảng cáo theo ngày, theo chiến dịch

Tự lấy chi tiêu và số lead từ Meta Marketing API (chỉ đọc), tính lợi nhuận, hiển thị trên web và Google Sheet.

Cài **một lần trên máy chủ**, nhiều người dùng chung: người khác chỉ cần đường link và tài khoản, mở bằng trình duyệt trên máy tính hoặc điện thoại, không cài gì.

```
Giá số          = chi tiêu ÷ số lead
Lãi mỗi lead    = hòa vốn − giá số
Tổng lợi nhuận  = hòa vốn × số lead − chi tiêu
```

Số lead là số Meta ghi nhận (mặc định: sự kiện "Hoàn tất đăng ký" của Pixel), không phải số đơn đã giao thành công.

## 1. Cần chuẩn bị

| Thứ cần | Lấy ở đâu |
|---|---|
| ID tài khoản quảng cáo | Trình quản lý quảng cáo, số sau `act=` trên thanh địa chỉ |
| Token quyền `ads_read` | Xem mục 2 |
| Giá hòa vốn từng mã | Bạn tự khai trong web |
| Danh sách người dùng | Bạn tạo trong web |
| MongoDB | Cài trên VPS |

## 2. Lấy token Meta

1. Tại developers.facebook.com → **My Apps** → tạo app loại Business, thêm sản phẩm **Marketing API**.
2. Trong business.facebook.com → **Cài đặt doanh nghiệp** → **Người dùng** → **Người dùng hệ thống** → thêm một người dùng hệ thống.
3. **Gán tài sản**: chọn từng tài khoản quảng cáo, cấp quyền xem hiệu quả.
4. **Tạo token** cho app ở bước 1, chỉ chọn quyền `ads_read`.
5. Dán token vào `META_TOKEN` trong file `.env` trên máy chủ (token chung). Không gửi token qua chat, email hay commit lên git.

**Token riêng từng người** (khi tài khoản quảng cáo của họ không nằm trong doanh nghiệp của bạn): người đó làm các bước 1–4 trong doanh nghiệp của họ, đăng nhập web rồi bấm **Token Meta** trên đầu trang và dán vào. Admin cũng nhập hộ được ở tab **Người dùng**. Không cần sửa `.env` hay khởi động lại.

- Tài khoản ads lấy số bằng token của **người phụ trách**; người đó không có token riêng thì dùng token chung.
- Token được mã hóa bằng khóa suy ra từ `JWT_SECRET`; đổi `JWT_SECRET` thì mọi người phải nhập lại token.

Cách khác, không cần token riêng: họ chia sẻ tài khoản quảng cáo (quyền đối tác) cho doanh nghiệp của bạn, rồi bạn gán cho người dùng hệ thống.

Tài khoản quảng cáo thuộc doanh nghiệp của bạn thường dùng được ở mức truy cập mặc định. Tài khoản của người/doanh nghiệp khác có thể cần Meta duyệt (Advanced Access) — xem App Dashboard → App Review.

## 3. Chạy

```bash
cp .env.example .env      # rồi điền JWT_SECRET, ADMIN_PASSWORD, META_TOKEN (nếu dùng token chung)
npm run setup
npm run build
npm start                 # http://localhost:4100
```

Trên VPS:

```bash
pm2 start npm --name adsreport --cwd /duong/dan/AdsReport -- start
pm2 save
```

Sửa `.env` hay code server thì `pm2 restart adsreport`; sửa client thì `npm run build`.

### Cho người khác truy cập (Nginx + HTTPS)

Trỏ một tên miền phụ (ví dụ `ads.tenmien.com`) về IP của VPS, tạo file `/etc/nginx/sites-available/adsreport`:

```nginx
server {
    listen 80;
    server_name ads.tenmien.com;
    location / {
        proxy_pass http://127.0.0.1:4100;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 300s;
    }
}
```

```bash
sudo ln -s /etc/nginx/sites-available/adsreport /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
sudo certbot --nginx -d ads.tenmien.com
```

Gửi cho mỗi người link `https://ads.tenmien.com` và tài khoản của họ. Trên điện thoại, chọn **Thêm vào màn hình chính** để mở như một ứng dụng.

## 4. Cài đặt trong web

Ai dùng (kể cả chủ web) cũng tự làm ở mục **Cài đặt**, lần lượt 5 bước:

1. Dán token Meta.
2. Tích các tài khoản quảng cáo cần thống kê.
3. Nhập mã sản phẩm và giá hòa vốn.
4. Kết nối Google Sheet: tạo Sheet → **Tiện ích mở rộng** → **Apps Script**, bấm **Chép đoạn mã** trên web (mã bí mật đã nằm sẵn trong đó) rồi dán vào; **Triển khai** → **Ứng dụng web** (thực thi: *Tôi*, quyền truy cập: *Bất kỳ ai*); dán URL vào web.
5. Lấy số và đẩy sang Sheet.

Token, URL và mã bí mật chỉ ghi vào, không hiện lại, và được mã hóa khi lưu. Mỗi người chỉ thấy dữ liệu của mình. Chủ web có thêm mục **Người dùng** để tạo tài khoản đăng nhập.

Sau đó hệ thống tự kéo lại 3 ngày gần nhất mỗi 30 phút (Meta còn điều chỉnh số trong vài ngày).
So một ngày với Trình quản lý quảng cáo; nếu số lead lệch, đổi ô "Tính là 1 lead".
Ngày được tính theo múi giờ của tài khoản quảng cáo.

## 5. Các tab trong Google Sheet

Hai tab **Theo ngày** (30 ngày gần nhất) và **Hôm nay** tự cập nhật; bấm **Đẩy sang Google Sheet** để ghi tab **Báo cáo** theo bộ lọc đang xem. Các tab này bị ghi đè mỗi lần, đừng gõ tay vào đó.

## Kiểm thử

```bash
npm test
```
