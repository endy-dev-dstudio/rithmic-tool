# Máy chủ license và bot Telegram

Chạy Node.js 22 trở lên. Máy chủ mặc định nghe ở `127.0.0.1:8787`. Đặt reverse proxy HTTPS trước API và chuyển yêu cầu `/health` và `/license/check` đến dịch vụ. Bot sử dụng long polling ra Telegram.

## Cấu hình dịch vụ

- `TELEGRAM_BOT_TOKEN` lấy từ BotFather và cất trong secret hoặc file môi trường chỉ admin đọc được.
- `TELEGRAM_ADMIN_IDS` là danh sách Telegram user ID được phép thao tác, cách nhau bằng dấu phẩy. Bot chỉ nhận lệnh trong chat riêng.
- `LICENSE_DATA_FILE` là đường dẫn file dữ liệu bền vững, mặc định `server/license-data.json`. Chạy một tiến trình server cho mỗi file dữ liệu và sao lưu file này.
- `HOST` và `PORT` ghi đè địa chỉ nghe. Nếu reverse proxy cùng máy, giữ bind loopback.

Chạy `npm run server` bằng tài khoản dịch vụ và kiểm tra `GET /health`. Dịch vụ đọc key và máy đã gắn từ `server/keys.json` và `server/bindings.json` khi chưa có kho dữ liệu mới. Dữ liệu quản trị sau đó nằm trong kho mới. Cấp và sửa key qua bot từ thời điểm chuyển sang server mới.

## Lệnh trong chat riêng

| Lệnh | Tác dụng |
|---|---|
| `/issue Tên khách` | Cấp key. Bot hiển thị đầy đủ key lúc cấp để anh gửi riêng cho khách. |
| `/list [trang]` | Liệt kê khách theo trang. |
| `/active [trang]` | Xem khách có thiết bị kết nối trong 10 phút gần nhất. |
| `/show MÃ` | Xem hạn, trạng thái, các máy và lần kết nối gần nhất. |
| `/extend MÃ NGÀY` | Gia hạn từ ngày hết hạn hiện tại hoặc từ hôm nay nếu đã hết hạn. |
| `/lock MÃ CONFIRM` và `/unlock MÃ` | Khóa hoặc mở lại license. |
| `/reset MÃ CONFIRM` | Gỡ các máy đã gắn. Cấp key mới nếu cần thu hồi quyền của người đang giữ key cũ. |
| `/config [NGÀY SỐ_MÁY]` | Xem hoặc đổi mặc định cấp mới. Ban đầu là 30 ngày và 1 máy. |

Dùng mã quản trị bot trả về cho các lệnh quản lý. Máy chủ lưu mã băm của key cùng tên khách, hạn sử dụng, thiết bị và lần kết nối gần nhất. App gửi key và mã thiết bị khi kiểm tra quyền qua HTTPS. Dữ liệu đăng ký Rithmic và thông tin IMAP nằm trên máy khách.

Ứng dụng kiểm tra trước mỗi lượt chạy và gửi tín hiệu mỗi 5 phút. Khóa key chặn lượt tiếp theo. Mục Đang hoạt động phản ánh thiết bị vừa kết nối và có thể còn xuất hiện một thời gian ngắn sau khi app đóng.
