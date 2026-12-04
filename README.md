# Rithmic Tool

Dự án đang chuyển sang web. Mã còn lại là phần mở form Rithmic, chờ người dùng trực tiếp xác minh, đọc thư xác nhận qua IMAP và lưu kết quả cục bộ.

Phần web và kho dữ liệu quản lý mới sẽ được triển khai riêng. Hướng đã thống nhất là dùng Supabase để quản lý khách hàng và trạng thái hoạt động. Xem [MEMORY.md](MEMORY.md) để theo dõi quyết định và nhật ký.

## Mã còn lại

- `src/signup.js` điều phối luồng điền form, xác nhận và lưu kết quả.
- `src/browser.js` mở Chrome hoặc Edge.
- `src/mail.js` đọc thư xác nhận trong hộp thư IMAP.
- `config.json` là cấu hình đầu vào cho mã Node hiện có.

Có thể kiểm tra mã cũ trên máy phát triển bằng `npm install` và `node src/signup.js --help`. Kết quả chạy vẫn ghi vào `accounts.json` và `accounts.csv` cục bộ.
