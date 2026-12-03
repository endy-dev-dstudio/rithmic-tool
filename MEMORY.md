# Memory dự án Rithmic Tool

## Quy ước đã chốt

- Đọc file này trước khi sửa code. Ghi lại quyết định anh và em đã thống nhất, rồi cập nhật nhật ký sau mỗi thay đổi với file liên quan, hành vi thay đổi và kết quả kiểm tra.
- Giữ code dễ đọc và bám theo cách chia module hiện có. Dùng lại hàm phù hợp, đặt tên theo nhiệm vụ và giới hạn thay đổi trong phạm vi đã chốt.
- Ghi đề xuất hoặc lỗi phát hiện được vào mục đang mở. Chỉ đưa quyết định vào mục đã chốt sau khi thống nhất với anh. Tránh lưu mật khẩu, token, license key hoặc dữ liệu tài khoản thật vào file này.
- Giữ IMAP tự động làm luồng nhận thư xác nhận. Tool lấy cấu hình từ `config.json` và tự tìm thư trong `INBOX`.

## Hiện trạng đã rà soát

- Tool Node.js tự động đăng ký tài khoản dùng thử Rithmic. `src/signup.js` điều phối CLI, trình duyệt, form, email xác nhận và ghi kết quả. `src/browser.js` mở trình duyệt, `src/mail.js` đọc thư qua IMAP, `src/captcha.js` xử lý ảnh và OCR, còn `src/captcha-remote.js` và `src/license.js` xử lý OCR từ xa và license.
- `config.json` chứa cấu hình đầu vào. `accounts.json` tích lũy kết quả và `accounts.csv` xuất kết quả vào thư mục chạy lệnh. Hai file được ghi cuối lượt chạy và có thể chứa mật khẩu dạng văn bản thường. Thư mục được bàn giao chưa có hai file này.
- `server/keys.json` và `server/bindings.json` lưu cấu hình license và máy đã gắn key. Hai file hiện chưa có bản ghi. Cấu hình đi kèm đang tắt OCR từ xa.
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
