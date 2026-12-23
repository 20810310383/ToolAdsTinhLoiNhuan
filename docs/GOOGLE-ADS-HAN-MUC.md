# Google Ads API: hạn mức gọi và nhịp tự đọc số

Cập nhật ngày 24/12/2026. Hạn mức của Google có thể đổi, nên xem lại link ở cuối trước khi quyết định.

## 1. Hạn mức là của cái gì

- Là hạn mức của **Google Ads API**, tính theo **cấp truy cập** của project trên Google Cloud.
- Tính **chung cho cả project**: mọi người và mọi tài khoản Google Ads trong tool dùng chung.
- Meta không tính vào đây.
- Publish màn hình OAuth không làm tăng hạn mức.

| Cấp truy cập | Lượt/ngày (tài khoản thật) | Ghi chú |
|---|---|---|
| Test | Không đọc được tài khoản thật | Chỉ dùng tài khoản thử |
| Explorer | 2.880 | |
| **Basic** | **15.000** | **Đang dùng (24/12/2026)** |
| Standard | Không giới hạn | Phải nộp đơn, Google xét khoảng 10-15 ngày làm việc |

Xem cấp hiện tại: https://console.cloud.google.com/google/ads-apis/overview

## 2. Một lần đọc tốn bao nhiêu

- Một lần tự đọc một tài khoản Google Ads: khoảng **6 lượt**.
- Đếm theo số tài khoản đã thêm vào tool, không theo số người. Hai người cùng thêm một tài khoản thì tính là 2.
- Bấm đồng bộ tay cũng tốn lượt và không bị giới hạn theo nhịp.

## 3. Nhịp nên cài

Ước tính mỗi ngày: số tài khoản × 6 × (1440 / số phút).

| Nhịp | 7 tài khoản | 14 tài khoản |
|---|---|---|
| 10 phút | ~6.050 | ~12.100 |
| **15 phút (mặc định)** | **~4.030** | **~8.060** |
| 30 phút | ~2.020 | ~4.030 |

## 4. Cài trên web

Vào **Cài đặt → thẻ Google Ads**:

- Kết nối Google và thêm tài khoản của mình. Tài khoản ai thêm thì chỉ người đó thấy. Cần quyền sửa trang Cài đặt.
- Xem lượt còn lại, lượt đã dùng và lượt đọc của từng người trong ngày. Ai xem được trang Cài đặt đều thấy.
- Đổi nhịp tự đọc (10, 15, 20, 30, 60 phút). Chỉ admin đổi được, áp dụng cho cả web, chỉ cho Google Ads. Meta giữ nhịp cũ.

Bộ đếm sang ngày mới theo giờ Việt Nam thì về 0. Nó chỉ đếm lượt gọi từ server này, nên có thể lệch so với số Google tính. Google không công bố giờ làm mới hạn mức.

Đổi hạn mức hiển thị (ví dụ khi đổi cấp): thêm `GOOGLE_ADS_DAILY_LIMIT` vào `.env` rồi `pm2 restart adsreport`. Mặc định 15000.

## 5. Còn để ngỏ

- Phần Google Ads chưa được thử trên tài khoản thật.

## Nguồn

- Hạn mức: https://developers.google.com/google-ads/api/docs/best-practices/quotas
- Các cấp truy cập: https://developers.google.com/google-ads/api/docs/access-levels
