# Memory dự án Rithmic Tool

## Quy ước đã chốt

- Đọc file này trước khi sửa code. Ghi lại quyết định anh và em đã thống nhất, rồi cập nhật nhật ký sau mỗi thay đổi với file liên quan, hành vi thay đổi và kết quả kiểm tra.
- Giữ code dễ đọc và bám theo cách chia module hiện có. Dùng lại hàm phù hợp, đặt tên theo nhiệm vụ và giới hạn thay đổi trong phạm vi đã chốt.
- Ghi đề xuất hoặc lỗi phát hiện được vào mục đang mở. Chỉ đưa quyết định vào mục đã chốt sau khi thống nhất với anh. Tránh lưu mật khẩu, token, license key hoặc dữ liệu tài khoản thật vào file này.
- Giữ IMAP tự động làm luồng nhận thư xác nhận. Tool lấy cấu hình từ `config.json` và tự tìm thư trong `INBOX`.
- Quản trị khách, key và hoạt động qua bot Telegram. Dữ liệu đăng ký và thông tin IMAP lưu trên máy khách. Yêu cầu OCR trên server được ghi riêng vì chưa triển khai.

## Hiện trạng đã rà soát

- `src/signup.js` mở form Rithmic, chờ người dùng xác minh và gửi form, đọc thư qua IMAP rồi lưu kết quả. Luồng này kiểm tra license qua `src/license-check.js` trước mỗi lượt và gửi tín hiệu mỗi 5 phút.
- `config.json` chứa cấu hình đầu vào. `accounts.json` tích lũy kết quả và `accounts.csv` xuất kết quả vào thư mục chạy lệnh. Hai file được ghi cuối lượt chạy và có thể chứa mật khẩu dạng văn bản thường. Thư mục được bàn giao chưa có hai file này.
- `npm run server` chạy `server/license-service.js`. Bot Telegram và API kiểm tra license dùng chung kho `license-data.json`. Kho có thể nhập dữ liệu từ `server/keys.json` và `server/bindings.json` ở lần khởi tạo.
- Rà soát tĩnh chưa thấy dấu hiệu mã độc rõ trong mã nguồn và phần mã ứng dụng nhúng đã kiểm tra. `rithmic-tool.exe` không có chữ ký số, mã nhúng đã được làm rối và thiếu script build để đối chiếu bản phát hành. Chưa chạy hoặc xác minh toàn bộ file thực thi.

## Phong cách code cần giữ

- Mã nguồn dùng JavaScript ESM và `async/await`. Phần lớn file dùng thụt hai dấu cách, dấu nháy kép và dấu chấm phẩy. Theo định dạng của file đang sửa để diff dễ xem.
- Đặt logic vào module đang chịu trách nhiệm. Thay đổi cách ghi kết quả thì bắt đầu ở `save()` trong `src/signup.js`. Thay đổi cách đọc email thì bắt đầu ở `src/mail.js`. Chỉ tách hàm khi có một nhiệm vụ rõ ràng hoặc có chỗ cần dùng lại.
- `src/signup.js` và `src/captcha.js` là hai file dài nhất. Khi sửa, giữ luồng chính dễ đọc, ưu tiên thoát sớm ở nhánh lỗi và tránh tăng số tầng lồng. Giữ các export, cờ CLI và định dạng dữ liệu mà các luồng hiện tại đang dùng, trừ phần được yêu cầu đổi.
- Khi sửa dữ liệu lưu trữ, kiểm tra cả file chưa tồn tại, dữ liệu từ lần chạy trước và kết quả ghi sau nhiều lượt. Khi có thể, dùng dữ liệu mẫu cục bộ để kiểm tra mà không đăng ký tài khoản thật.

## Phát hiện đang mở

- `accounts.csv` dùng `writeFile()` cả khi file đã tồn tại. Lần chạy sau ghi đè lịch sử CSV và làm mất dòng tiêu đề. `accounts.json` tích lũy lịch sử riêng. Chưa chốt cách sửa hoặc định dạng lưu trữ mới.
- Kết quả chỉ được ghi cuối lượt chạy. Nếu tiến trình dừng giữa chừng, các kết quả mới có thể chưa được lưu.
- Tool lưu và in mật khẩu Rithmic dạng văn bản thường. Link mở từ email chưa được kiểm tra tên miền và trình duyệt được mở với sandbox bị tắt. Chưa chốt phạm vi xử lý các điểm này.

## Nhật ký

### 2026-12-03

- Tạo `MEMORY.md` và ghi lại kết quả rà soát mã nguồn, cách lưu dữ liệu và quy ước sửa code. Thay đổi duy nhất của lượt này là file memory. Đã kiểm tra nội dung file và không chạy tool.
- Bỏ nhập link thủ công và các nguồn mail tạm trong `src/mail.js`, giữ cấu hình IMAP hiện có và dùng địa chỉ do module mail trả về trong `src/signup.js`. Chuyển thông tin đăng nhập vào `auth` của ImapFlow và đọc thư theo UID. Bổ sung các dependency đang được import, cập nhật hướng dẫn và kiểm tra CLI cùng luồng IMAP bằng dữ liệu giả lập. Chưa thử trên Gmail thật hoặc đóng gói lại `.exe`.

### 2026-12-04

- Thêm API license, kho dữ liệu và bot Telegram để cấp key, xem hoạt động, gia hạn, khóa, mở khóa, đổi máy và chỉnh mặc định. Bỏ gọi OCR khỏi luồng chạy app và dùng bước xác minh trên trang Rithmic. Máy chủ mặc định chạy API license. Các script OCR cũ nằm ngoài luồng chạy mới.
- Kiểm tra API trên loopback và bot bằng Telegram giả lập. Chưa có bot token, admin ID hay đích deploy để kiểm tra bản chạy thật.
