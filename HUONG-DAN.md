# Rithmic Trial Tool — Hướng dẫn sử dụng

Tool tự động tạo tài khoản **Rithmic Paper Trading (trial 14 ngày)**:
mở form → điền hồ sơ → giải captcha → đăng ký → xác nhận mail → lưu tài khoản.

---

## 1. Máy cần gì

- **Windows 10/11 64-bit**
- **Google Chrome** (bản mới). Tool dùng Chrome có sẵn trên máy, không cài thêm trình duyệt riêng.
  Nếu Chrome nằm ở đường dẫn lạ, tạo biến môi trường `CHROME_PATH` trỏ tới `chrome.exe`.
- Mạng vào được `signup.rithmic.com`

Không cần cài Node.js — runtime đã nhúng trong `rithmic-tool.exe`.

---

## 2. Cài đặt

1. Giải nén thư mục này ra chỗ bạn muốn (ví dụ `D:\rithmic-tool`).
2. Mở `config.json` bằng Notepad, sửa phần `profile` theo thông tin bạn muốn dùng:

```jsonc
"profile": {
  "firstName": "David",
  "lastName": "Nguyen",
  "password": "",        // để trống -> tự sinh mật khẩu mạnh
  "phone": "",           // để trống -> tự sinh
  "street": "123 Le Loi",
  "city": "Ho Chi Minh",
  "state": "",
  "zip": "700000"
},
"country": "VN"
```

3. Phần `mail`: xem mục 5 bên dưới (nên dùng Gmail cho chắc).

> ⚠️ `config.json` phải nằm **cùng thư mục** với `rithmic-tool.exe`.

---

## 3. Kiểm tra máy trước khi chạy (nên làm)

Mở **Command Prompt** tại thư mục vừa giải nén, chạy:

```bat
rithmic-tool.exe --selftest
```

Kết quả tốt trông như sau:

```
===== KIỂM TRA MÁY =====
Chrome       : OK — C:\Program Files\Google\Chrome\Application\chrome.exe
Machine ID   : 8c4edf8f8bdd468a7693f393dd350888
Server       : OK — https://captcha.tenvps-cua-ban.com/health → HTTP 200
OCR local    : "wynny"  conf=64  votes=3/3  846ms  → OK
===== XONG =====
```

- `Chrome : LỖI` → cài Google Chrome, hoặc đặt `CHROME_PATH`.
- `OCR local : THẤP` → bình thường, khi chạy thật tool sẽ tự đổi ảnh khác.
- `Server : KHÔNG KẾT NỐI ĐƯỢC` → kiểm tra mạng / báo lại người bán (tool vẫn chạy được bằng OCR local nếu `remote.only` = false).

---

## 4. Chạy

```bat
:: tạo 1 tài khoản, chạy ẩn (không thấy cửa sổ Chrome)
rithmic-tool.exe --hidden

:: tạo 3 tài khoản liên tiếp
rithmic-tool.exe --hidden --count 3

:: xem nó làm việc (hiện cửa sổ Chrome)
rithmic-tool.exe --headed

:: chỉ điền form + giải captcha, KHÔNG bấm đăng ký
rithmic-tool.exe --dry-run --headed
```

| Tham số | Ý nghĩa |
|---|---|
| `--count N` | số tài khoản cần tạo |
| `--hidden` | chạy Chrome thật nhưng đẩy cửa sổ ra ngoài màn hình — không thấy gì mà trang vẫn thấy trình duyệt thật (tốt hơn headless khi captcha nặng) |
| `--headed` | hiện cửa sổ Chrome để theo dõi |
| `--dry-run` | điền + giải captcha nhưng không submit |
| `--selftest` | kiểm tra máy (Chrome / OCR / server / license) |
| `--config file.json` | dùng file cấu hình khác |

Kết quả ghi ra **`accounts.csv`** (mở bằng Excel) và `accounts.json` trong cùng thư mục:

```csv
"email","password","status","createdAt"
"abc123@euploading.com","xbafF5$pdetZ","confirmed","2026-12-03 05:00:42"
```

| status | Nghĩa |
|---|---|
| `confirmed` | đã kích hoạt xong, dùng được |
| `submitted` | Rithmic nhận rồi, có mail nhưng link xác nhận không rõ |
| `no-mail` | form OK nhưng không nhận được mail (thường do mail tạm bị chặn) |
| `email-used` | email đã đăng ký trước đó |
| `failed` | hết số lần thử (captcha sai liên tục / form đổi cấu trúc) |

---

## 5. Nên dùng Gmail (mail tạm hay bị chặn)

1. Bật 2FA → tạo **App Password** 16 ký tự: `myaccount.google.com/apppasswords`
2. Sửa `config.json`:

```jsonc
"mail": {
  "provider": "imap",
  "address": "tenban+rithmic1@gmail.com",
  "imap": {
    "host": "imap.gmail.com",
    "port": 993,
    "secure": true,
    "user": "tenban@gmail.com",
    "pass": "app-password-16-ky-tu",
    "address": "tenban+rithmic1@gmail.com"
  }
}
```

Dùng alias `+rithmic1`, `+rithmic2`… để tạo nhiều tài khoản về cùng hộp thư.

| provider | Cách hoạt động |
|---|---|
| `auto` | thử `mail.tm` rồi `guerrillamail` (nhanh, hay bị chặn) |
| `imap` | hộp thư thật của bạn — **khuyến nghị** |
| `manual` | tool dừng lại, bạn tự dán link trong mail |
| `mailtm` / `guerrilla` | cố định một dịch vụ |

---

## 6. Lỗi thường gặp

| Hiện tượng | Cách xử lý |
|---|---|
| Nhấp đúp file exe, cửa sổ tắt ngay | Chạy trong Command Prompt: `rithmic-tool.exe --selftest` để xem lỗi thật |
| `Không tìm thấy Chrome/Edge` | Cài Chrome hoặc `set CHROME_PATH=C:\...\chrome.exe` |
| `không đọc được config.json` | File `config.json` phải nằm cùng thư mục với exe (đổi tên từ `config.example.json` nếu thiếu) |
| Toàn `failed` | Chạy `--dry-run --headed` xem form có bị đổi; captcha đọc sai nhiều thì giảm `--count` và thêm `browser.proxy` |
| `no-mail` | Đổi sang Gmail + IMAP (mục 5), kiểm tra Spam |
| `email-used` | Đổi alias (`+rithmic2`, `+rithmic3`…) |
| Bị chặn / 429 | Thêm `browser.proxy` (proxy dân cư) rồi chạy lại |
| `LỖI: không kết nối được server` / `license thất bại` | Báo người bán: server có thể đang tắt, hoặc key hết hạn / đã gắn máy khác |

---

## 7. Lưu ý

- Mỗi email chỉ được 1 trial 14 ngày; Rithmic có thể chặn theo IP/thiết bị nếu tạo quá nhiều cùng lúc.
  Chạy `--count 1` rồi giãn cách là an toàn nhất.
- Trial là tài khoản **demo (Paper Trading)**, không phải tiền thật.
- Đừng dùng mật khẩu trùng với tài khoản quan trọng khác — tool sinh mật khẩu riêng và lưu trong `accounts.csv`.
- Tool chỉ gửi dữ liệu tới `signup.rithmic.com` và server captcha của người bán.

---

## 8. Nếu có bản cập nhật

Thay file `rithmic-tool.exe` mới, giữ nguyên `config.json`, `accounts.csv`. Không cần cài lại gì.
