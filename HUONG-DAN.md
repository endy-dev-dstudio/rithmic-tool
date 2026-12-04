# Rithmic Trial Tool trên Windows

Hướng dẫn này áp dụng cho bản phát hành có kiểm tra license qua server. Mở Command Prompt trong thư mục chứa chương trình và `config.json`.

1. Cài Chrome hoặc Edge.
2. Điền `license.base` và `license.key` do người phát hành cấp.
3. Điền hồ sơ và cấu hình hộp thư IMAP. Cấu hình Gmail thông thường dùng `imap.gmail.com`, cổng 993, TLS, địa chỉ Gmail và App Password.
4. Chạy `rithmic-tool.exe --selftest` để kiểm tra Chrome và máy chủ.
5. Chạy `rithmic-tool.exe`. Trong cửa sổ Rithmic, hoàn thành xác minh và tự bấm đăng ký. App tiếp tục chờ thư qua IMAP.

File `accounts.json` và `accounts.csv` xuất hiện trong thư mục chạy lệnh. Chúng có thể chứa mật khẩu Rithmic dạng văn bản thường. Nếu license báo đã đủ số máy, liên hệ người cấp key để gỡ máy cũ.
