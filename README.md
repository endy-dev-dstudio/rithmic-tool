# Rithmic Tool

Ứng dụng desktop hỗ trợ điền form Rithmic, nhận thư xác nhận qua IMAP và lưu kết quả trên máy khách. Khách xác minh và gửi form trong cửa sổ Rithmic.

## Chạy app desktop

Mở **Rithmic Tool.app** trên Mac hoặc giải nén bản Windows và mở **Rithmic Tool.exe**. Vào **Cài đặt** để nhập địa chỉ server và license key. Mở phần **IMAP và hồ sơ đăng ký Rithmic** khi dùng luồng Rithmic trực tiếp.

Chọn loại tài khoản và số lượt dự định. Mỗi lượt cần bấm **Tạo tài khoản** riêng. Với Finamark và AMPGlobal, hoàn thành đăng ký trên trang chính thức rồi nhập email đã xác nhận để lưu. Xem và lọc kết quả trong **Lịch sử**. Dữ liệu cũ thiếu thông tin loại sẽ hiện **Chưa phân loại**.

## Chạy và đóng gói từ mã nguồn

Dùng Node.js 22.12 trở lên. Chạy `npm install` rồi `npm run desktop`.

Cửa sổ **Rithmic Tool (Dev)** dùng hồ sơ riêng và tự tải lại khi sửa giao diện hoặc preload. App giữ mục đang xem và đợi lượt đăng ký hiện tại kết thúc trước khi tải lại. Đổi mã tiến trình chính hoặc backend thì khởi động lại phiên dev.

- `npm run build:desktop -- win32 x64` đóng gói bản Windows x64.
- `npm run build:desktop -- darwin x64` đóng gói bản Mac Intel. Dùng `darwin arm64` cho Mac Apple Silicon.

Các bản đóng gói nằm trong `dist`. File `accounts.json` và `accounts.csv` nằm trong thư mục dữ liệu của ứng dụng và có thể chứa mật khẩu Rithmic dạng văn bản thường.

[Xem hướng dẫn Windows](HUONG-DAN.md) và [hướng dẫn máy chủ license](HUONG-DAN-SERVER.md).
