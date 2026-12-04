# Rithmic Trial Tool

Ứng dụng hỗ trợ điền form dùng thử Rithmic, chờ thư xác nhận qua IMAP và lưu kết quả trên máy khách. Khách tự hoàn thành bước xác minh và bấm đăng ký trong trình duyệt.

## Chạy từ mã nguồn

1. Cài Node.js 22 trở lên và Chrome hoặc Edge.
2. Chạy `npm install`.
3. Điền địa chỉ máy chủ HTTPS và key trong `config.json` tại `license.base` và `license.key`. Có thể dùng biến môi trường `LICENSE_SERVER_URL` và `LICENSE_KEY`.
4. Điền hồ sơ và thông tin hộp thư trong `mail.imap`. Với Gmail, dùng App Password nếu tài khoản hỗ trợ. Địa chỉ đăng ký mặc định lấy từ `mail.imap.user`. Có thể đặt `mail.address` nếu thư vẫn về cùng hộp thư.
5. Chạy `node src/signup.js`. Khi cửa sổ Rithmic mở, hoàn thành xác minh và tự bấm đăng ký.

`--selftest` kiểm tra Chrome và đường dẫn máy chủ. `--dry-run` chỉ điền form. `--config đường-dẫn.json` dùng cấu hình khác.

Ứng dụng kiểm tra license trước mỗi lượt và cập nhật trạng thái hoạt động mỗi 5 phút khi đang chạy. Nếu server từ chối hoặc không kết nối được, app dừng trước lượt tiếp theo. Kết quả nằm trong `accounts.json` và `accounts.csv` ở thư mục chạy lệnh. Các file có thể chứa mật khẩu dạng văn bản thường.

Xem [hướng dẫn server và bot Telegram](HUONG-DAN-SERVER.md). Xem [hướng dẫn cho khách Windows](HUONG-DAN.md) khi đã có bản phát hành tương ứng.
