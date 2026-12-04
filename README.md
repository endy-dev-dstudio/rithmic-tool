# Rithmic Tool

Ứng dụng desktop hỗ trợ điền form Rithmic, nhận thư xác nhận qua IMAP và lưu kết quả trên máy khách. Khách xác minh và gửi form trong cửa sổ Rithmic.

## Chạy app desktop

Mở **Rithmic Tool.app** trên Mac hoặc giải nén bản Windows và mở **Rithmic Tool.exe**. Vào **Cấu hình** để nhập địa chỉ server, license key, hộp thư IMAP và hồ sơ đăng ký. Xem kết quả trong **Lịch sử**.

## Chạy và đóng gói từ mã nguồn

Dùng Node.js 22.12 trở lên. Chạy `npm install` rồi `npm run desktop`.

- `npm run build:desktop -- win32 x64` đóng gói bản Windows x64.
- `npm run build:desktop -- darwin x64` đóng gói bản Mac Intel. Dùng `darwin arm64` cho Mac Apple Silicon.

Các bản đóng gói nằm trong `dist`. File `accounts.json` và `accounts.csv` nằm trong thư mục dữ liệu của ứng dụng và có thể chứa mật khẩu Rithmic dạng văn bản thường.

[Xem hướng dẫn Windows](HUONG-DAN.md) và [hướng dẫn máy chủ license](HUONG-DAN-SERVER.md).
