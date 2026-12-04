# Memory dự án Rithmic Tool

## Quy ước đã chốt

- Đọc file này trước khi sửa code. Ghi lại quyết định anh và em đã thống nhất, rồi cập nhật nhật ký sau mỗi thay đổi với file liên quan, hành vi thay đổi và kết quả kiểm tra.
- Giữ code dễ đọc và bám theo cách chia module hiện có. Dùng lại hàm phù hợp, đặt tên theo nhiệm vụ và giới hạn thay đổi trong phạm vi đã chốt.
- Khi duyệt giao diện trên máy, dùng một cửa sổ Rithmic Tool (Dev) để tự cập nhật sau mỗi lần sửa.
- Ghi đề xuất hoặc lỗi phát hiện được vào mục đang mở. Chỉ đưa quyết định vào mục đã chốt sau khi thống nhất với anh. Tránh lưu mật khẩu, token, license key hoặc dữ liệu tài khoản thật vào file này.
- Khôi phục bản desktop để sử dụng. Luồng hiện tại tự tạo hộp thư tạm qua Mail.tm và khách xác minh trực tiếp trên trang Rithmic. Dữ liệu đăng ký Rithmic lưu phía khách.
- Giao diện desktop dùng ba mục Tạo tài khoản, Lịch sử và Cài đặt. Căn nút Tạo tài khoản và Dừng sang phải. Trong phần kết quả, đặt nút Xem lịch sử cùng hàng với Kết quả gần nhất và đặt dòng Trạng thái dưới Mật khẩu. Trạng thái kết quả chỉ gồm Thành công và Thất bại. Sidebar có dòng Developed by Phan Đình Vàng bên dưới đường phân cách.
- Chốt giao diện desktop anh đã duyệt trong cửa sổ Rithmic Tool (Dev) làm giao diện phát hành Rithmic Tool 1.0.0, tại commit `c73130c`.
- Cố định URL máy chủ license trong gói desktop. Khách chỉ nhập license key trong phần license. Gói phát hành nhận URL HTTPS từ `LICENSE_SERVER_URL` lúc đóng gói. Phiên Dev mặc định dùng máy chủ cục bộ.
- Cài đặt desktop chỉ nhập license key. Luồng Rithmic đọc hồ sơ từ `config.json` khi bắt đầu một lượt và tự tạo hộp thư tạm cho lượt đó qua Mail.tm.
- Bản web và Supabase vẫn là phương án đã phác thảo. Cách tích hợp hộp thư cho bản web chưa chốt.

## Hiện trạng đã rà soát

- `src/signup.js` là mã Node để mở form, chờ người dùng xác minh và gửi form, đọc thư qua Mail.tm rồi lưu kết quả cục bộ. Cấu hình hồ sơ nằm trong `config.json`. `accounts.json` và `accounts.csv` có thể chứa mật khẩu Rithmic dạng văn bản thường.
- Mã desktop và bản build Mac Intel, Windows x64 đã được khôi phục. API license và bot Telegram đi kèm dùng kho JSON. Luồng desktop kiểm tra license qua API trước khi bắt đầu đăng ký. Các module giải CAPTCHA cũ vẫn đã được gỡ.
- Rà soát tĩnh chưa thấy dấu hiệu mã độc rõ trong mã nguồn và phần mã ứng dụng nhúng đã kiểm tra. `rithmic-tool.exe` không có chữ ký số, mã nhúng đã được làm rối và thiếu script build để đối chiếu bản phát hành. Chưa chạy hoặc xác minh toàn bộ file thực thi.

## Phong cách code cần giữ

- Mã nguồn dùng JavaScript ESM và `async/await`. Phần lớn file dùng thụt hai dấu cách, dấu nháy kép và dấu chấm phẩy. Theo định dạng của file đang sửa để diff dễ xem.
- Đặt logic vào module đang chịu trách nhiệm. Thay đổi cách ghi kết quả thì bắt đầu ở `save()` trong `src/signup.js`. Thay đổi cách đọc email thì bắt đầu ở `src/mail.js`. Chỉ tách hàm khi có một nhiệm vụ rõ ràng hoặc có chỗ cần dùng lại.
- `src/signup.js` điều phối luồng Node hiện có. Khi sửa, giữ luồng chính dễ đọc, ưu tiên thoát sớm ở nhánh lỗi và tránh tăng số tầng lồng. Giữ các export và định dạng dữ liệu mà các luồng hiện tại đang dùng, trừ phần được yêu cầu đổi.
- Khi sửa dữ liệu lưu trữ, kiểm tra cả file chưa tồn tại, dữ liệu từ lần chạy trước và kết quả ghi sau nhiều lượt. Khi có thể, dùng dữ liệu mẫu cục bộ để kiểm tra mà không đăng ký tài khoản thật.

## Phát hiện đang mở

- `accounts.csv` hiện ghi nối kết quả mới. Các dòng hoặc dòng tiêu đề từng bị bản cũ ghi đè không được tái tạo tự động.
- Kết quả chỉ được ghi cuối lượt chạy. Nếu tiến trình dừng giữa chừng, các kết quả mới có thể chưa được lưu.
- Kết quả Rithmic có thể lưu mật khẩu dạng văn bản thường. Link mở từ email chưa được kiểm tra tên miền. Bản desktop mới dùng sandbox mặc định của Chrome.

## Nhật ký

### 2026-12-03

- Tạo `MEMORY.md` và ghi lại kết quả rà soát mã nguồn, cách lưu dữ liệu và quy ước sửa code. Thay đổi duy nhất của lượt này là file memory. Đã kiểm tra nội dung file và không chạy tool.
- Bỏ nhập link thủ công và các nguồn mail tạm trong `src/mail.js`, giữ cấu hình IMAP hiện có và dùng địa chỉ do module mail trả về trong `src/signup.js`. Chuyển thông tin đăng nhập vào `auth` của ImapFlow và đọc thư theo UID. Bổ sung các dependency đang được import, cập nhật hướng dẫn và kiểm tra CLI cùng luồng IMAP bằng dữ liệu giả lập. Chưa thử trên Gmail thật hoặc đóng gói lại `.exe`.

### 2026-12-04

- Thêm API license, kho dữ liệu và bot Telegram để cấp key, xem hoạt động, gia hạn, khóa, mở khóa, đổi máy và chỉnh mặc định. Bỏ gọi OCR khỏi luồng chạy app và dùng bước xác minh trên trang Rithmic. Máy chủ mặc định chạy API license. Các script OCR cũ nằm ngoài luồng chạy mới.
- Kiểm tra API trên loopback và bot bằng Telegram giả lập. Chưa có bot token, admin ID hay đích deploy để kiểm tra bản chạy thật.
- Thêm app Electron với các màn hình Đăng ký, Lịch sử và Cấu hình. Tách `runRegistration()` để GUI và CLI dùng chung kiểm tra license và lưu kết quả. Đóng gói Windows x64 và Mac Intel với danh sách file client riêng. Kiểm tra giao diện Electron và IPC trên máy Mac, cùng luồng nhập cấu hình và lịch sử bằng dữ liệu giả lập. Chưa chạy trên Windows thật hoặc gửi đăng ký Rithmic thật.
- Chốt chuyển sang web. Đưa mã desktop chưa commit và bản build ra khỏi repo vào Thùng rác để có thể khôi phục. Xóa API license cũ, bot quản trị cũ, các file key và gắn máy mẫu rỗng, cùng các module OCR không còn được dùng. Giữ IMAP và mã tham chiếu xác minh thủ công. Kiểm tra source và lệnh kiểm tra Chrome cục bộ.
- Khôi phục mã desktop và bản build từ bản sao trong Thùng rác, lấy lại API license và bot Telegram đi kèm từ Git. Kiểm tra source, bản Mac và API license cục bộ. Chưa deploy hoặc cập nhật GitHub.
- Áp dụng bản thiết kế đã duyệt vào Electron. Lịch sử đọc được dữ liệu cũ và lọc theo loại. Số lượng là số lượt người dùng muốn thực hiện, mỗi lượt bắt đầu riêng. Finamark và AMPGlobal mở trang chính thức để khách thực hiện và tự lưu email đã xác nhận. Thêm kiểm tra key đã lưu và hủy chờ thư IMAP, sửa CSV để giữ các kết quả trước. Tên tác giả đang chờ URL. Đã đóng gói Mac Intel và Windows x64, kiểm tra Electron và luồng giả lập.
- Chỉnh lại các thành phần desktop để ô nhập, nút bấm, nhãn và bảng cùng căn lề. Thiết lập bố cục cho cửa sổ hẹp, giữ tiêu đề cột cùng hướng với dữ liệu và làm nút chép gọn hơn. Kiểm tra ba màn hình ở bốn chiều rộng với giao diện sáng và tối.
- Chuẩn hóa hai ô chọn Loại tài khoản ở màn hình Tạo tài khoản và Lịch sử. Dùng chiều rộng 184 px khi đủ chỗ, chừa khoảng cách giữa chữ và mũi tên, căn mũi tên giữa chiều cao của ô. Kiểm tra ở mật độ 1× và 2×.
- Electron dev theo dõi HTML, CSS, renderer và preload. Thay đổi tải lại đúng cửa sổ và giữ mục đang xem. Tạm hoãn tải lại trong lượt đang chạy. Phiên dev dùng thư mục dữ liệu riêng. Đã thử chỉnh CSS khi đang xem Lịch sử và kiểm tra cửa sổ giữ nguyên.
- Gắn liên kết Telegram `https://t.me/phandinhvang` vào tên Phan Đình Vàng ở chân sidebar. Electron mở đúng URL này bằng trình duyệt mặc định.
- Dùng PNG do anh gửi làm icon ở sidebar và Dock của phiên Dev. Đóng gói cùng hình thành ICNS cho Mac và ICO cho Windows.
- Ghi nhận duyệt phát hành giao diện desktop 1.0.0. Đối chiếu 12 file ứng dụng trong mỗi gói Mac Intel và Windows x64 với mã nguồn đã duyệt. Kiểm tra tính toàn vẹn của ZIP Windows và đối chiếu file thực thi cùng gói mã nhúng với bản đóng gói trong `dist`.
- Bỏ ô địa chỉ máy chủ license trong `desktop/index.html` và dùng URL đóng gói qua `desktop/main.js` cùng `desktop/package.js`. `desktop/settings.js` bỏ qua URL cũ và giữ key, mật khẩu IMAP đã lưu. `src/license-check.js` kiểm tra desktop theo cấu hình cố định và giữ cơ chế ghi đè của CLI. Đã mở phiên Dev riêng để kiểm tra giao diện, thử cấu hình cũ bằng dữ liệu mẫu và kiểm tra từ chối đóng gói khi thiếu URL HTTPS hợp lệ. Chờ URL phát hành để tạo lại bản Mac và Windows.
- Bỏ form IMAP và hồ sơ cùng CSS liên quan trong `desktop/index.html` và `desktop/styles.css`. `desktop/main.js` đọc cấu hình đăng ký từ `config.json`. `desktop/package.js` đưa cấu hình đăng ký vào gói. Cài đặt desktop chỉ hiển thị và cập nhật trạng thái license key. Đã kiểm tra đọc key từ dữ liệu cũ và xác nhận key thử hợp lệ trong cửa sổ Dev mới. Chưa chạy IMAP thật hoặc đóng gói lại.
- Kiểm tra lượt Dev bị lỗi và xác nhận Gmail từ chối thông tin IMAP trong cấu hình mẫu. `src/mail.js` diễn giải lỗi xác thực, `desktop/renderer.js` hiển thị nguyên nhân dưới nút tạo tài khoản và `src/signup.js` giữ loại tài khoản khi lưu lỗi. Đã xác nhận thông báo với máy chủ IMAP giả lập.
- Khôi phục luồng tự tạo hộp thư Mail.tm và bỏ hoàn toàn cấu hình Gmail IMAP khỏi `config.json`, mã desktop và gói cài đặt. Đã tạo và đọc một hộp thư thử qua API rồi dọn hộp thư đó. Đã thử đọc thư xác nhận giả lập và hủy chờ. Chưa gửi đăng ký Rithmic thật.
