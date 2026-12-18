# Mở rộng AdsReport sang Google Ads và Zalo Ads (ý tưởng, chưa làm)

## Ý tưởng chung

Tách phần "lấy số" khỏi phần "tính lãi".

- Hiện tại tool lấy số từ Meta, rồi tính chi tiêu, số lead, giá số, lãi.
- Khi thêm Google và Zalo, mỗi nền tảng chỉ cần một bộ lấy số riêng (adapter), trả về cùng một dạng dòng:
  `ngày, giờ, tài khoản, chiến dịch, chi tiêu, số kết quả`.
- Báo cáo, giá số, giá số theo giờ, Care ads và Sheet dùng chung cho cả ba nền tảng.
- Mã sản phẩm, hòa vốn, hệ số chi tiêu giữ nguyên, vì dựa vào tên chiến dịch. Tên chiến dịch ở Google và Zalo cũng phải chứa mã sản phẩm (K226…) để tự nhận.

## Google Ads

Có hai cách.

### Cách 1: Google Ads API (chuẩn, tự động hoàn toàn)

Cần chuẩn bị:
- Một tài khoản quản lý (MCC) để xin **Developer Token**. Google duyệt quyền Basic access mất vài ngày.
- Một project trên Google Cloud, bật Google Ads API, tạo **OAuth Client ID và Secret**.
- Mỗi nhân viên bấm "Đăng nhập Google" một lần để lấy **refresh token**. Token này không hết hạn như token Meta. Các tài khoản ads được liên kết vào MCC.
- **Customer ID** của từng tài khoản ads.
- Quyết định "chuyển đổi" nào được tính là lead (giống bước chọn lead action bên Meta).
- Google có số theo giờ (`segments.hour`) nên làm được cả "giá số theo giờ".

### Cách 2: Google Ads Script (nhẹ, không cần Developer Token)

- Dán một đoạn script vào từng tài khoản ads, cứ 1 giờ nó đẩy số về tool hoặc về Sheet.
- Ít thủ tục nhưng phải cài tay cho từng tài khoản, và chỉ chạy theo giờ, không realtime từng phút.

## Zalo Ads

Phần này chưa chắc, cần tra tài liệu trước khi làm.

- Zalo có API quảng cáo nhưng có vẻ chỉ mở cho đối tác hoặc phải đăng ký.
- Hướng 1: xin quyền Zalo Ads API (cần ứng dụng trên Zalo for Developers và được duyệt).
- Hướng 2: xuất báo cáo CSV/Excel từ Zalo Ads rồi tải lên tool, hoặc dán vào Sheet để tool đọc. Làm được ngay nhưng không realtime.

## Việc cần làm trong tool

- Thêm trường "nền tảng" cho mỗi tài khoản (Meta, Google, Zalo).
- Mỗi người dùng có thêm kết nối (token) riêng cho từng nền tảng.
- Các trang thêm bộ lọc theo nền tảng, và xem được tổng hợp gộp cả ba.

## Đề xuất

Làm Google trước: dùng Ads API nếu chịu xin Developer Token, muốn chạy ngay thì dùng Ads Script. Zalo để sau khi xác nhận có API hay không.

## Câu hỏi cần trả lời trước khi làm

1. Đã có tài khoản MCC chưa?
2. Zalo đang xem số ở đâu (Zalo Ads Manager hay qua đối tác)?
