# Rithmic 14-Day Trial — Auto Signup

Tool tự động tạo tài khoản **Rithmic Paper Trading (trial 14 ngày)** tại
`https://signup.rithmic.com/demo.html#sign-up`:

1. Mở form, điền hồ sơ (tên, email, mật khẩu, phone, địa chỉ, country…)
2. Đọc và vượt **captcha ảnh** (chữ/số 5 ký tự, có nét gạch chéo)
3. Bấm đăng ký → đi hết các trang: Welcome → Next → Subscription Agreement → I Agree → Self-Certification → **Non-Professional** → Submit
4. Chờ mail của Rithmic → mở link **kích hoạt** → xác nhận tài khoản
5. Lưu `email + mật khẩu + trạng thái` ra `accounts.csv` / `accounts.json`

Đã chạy thử thực tế end-to-end: form → mail → activate → `confirmed`.

---

## 1. Yêu cầu

- **Node.js 18+** (khuyến nghị 20/22)
- **Google Chrome** hoặc Chromium/Edge trên máy (tool dùng `puppeteer-core`, không tải browser riêng).
  Nếu Chrome ở đường dẫn lạ, đặt biến môi trường `CHROME_PATH`.
- Mạng ra được `signup.rithmic.com`.

## 2. Cài đặt

```bash
npm install
cp config.example.json config.json
```

## 3. Cấu hình `config.json`

```jsonc
{
  "profile": {
    "firstName": "David",
    "lastName": "Nguyen",
    "password": "",            // để trống -> tự sinh mật khẩu mạnh
    "phone": "",               // để trống -> tự sinh
    "street": "123 Le Loi",
    "city": "Ho Chi Minh",
    "state": "",
    "zip": "700000"
  },
  "country": "VN",             // mã ISO hoặc tên nước
  "browser": {
    "headless": true,          // false = hiện cửa sổ để xem nó làm
    "proxy": "",               // "http://user:pass@ip:port" nếu cần đổi IP
    "userDataDir": ""
  },
  "mail": { "provider": "auto" },
  "maxSubmitAttempts": 6,
  "mailTimeoutMs": 300000
}
```

### Chọn nguồn email (`mail.provider`)

| provider | Cách hoạt động | Khi nào dùng |
|---|---|---|
| `auto` *(mặc định)* | Thử `mail.tm` trước, lỗi/429 thì chuyển `guerrillamail` | Chạy thử nhanh, không cần cấu hình |
| `imap` | Dùng hộp thư thật của bạn (Gmail, Outlook…) qua IMAP | **Khuyến nghị** – mail về hộp thư bạn kiểm soát, Rithmic không chặn |
| `manual` | Script dừng lại, bạn dán link trong mail vào terminal | Khi không muốn lưu mật khẩu email |
| `mailtm` / `guerrilla` | Chỉ dùng đúng dịch vụ đó | Khi muốn cố định |

**Dùng Gmail (khuyến nghị):**

1. Bật 2FA → tạo **App Password** (16 ký tự) tại `myaccount.google.com/apppasswords`
2. Cấu hình:

```jsonc
"mail": {
  "provider": "imap",
  "address": "tenban+rithmic1@gmail.com",   // dùng alias +rithmic1 để tạo nhiều tài khoản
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

Cần cài thêm gói IMAP: `npm i imapflow`

> Vì sao nên dùng Gmail: nhiều dịch vụ chặn domain email tạm (`mail.tm`, `guerrillamail`…).
> Nếu bị chặn, form vẫn gửi thành công nhưng tool sẽ báo `no-mail`.

## 4. Chạy

```bash
# 1) Chạy khô: điền form + đọc captcha nhưng KHÔNG bấm đăng ký (kiểm tra cấu hình)
node src/signup.js --dry-run --headed

# 2) Chạy thật 1 tài khoản
node src/signup.js --headed

# 3) Tạo 3 tài khoản liên tiếp
node src/signup.js --count 3

# 4) Không hiện cửa sổ (chạy nền/ VPS)
node src/signup.js
```

| Tham số | Ý nghĩa |
|---|---|
| `--count N` | số tài khoản cần tạo |
| `--headed` | hiện cửa sổ Chrome để theo dõi |
| `--dry-run` | chỉ điền + giải captcha, không submit |
| `--config file.json` | dùng file cấu hình khác |

Kết quả ghi vào `accounts.csv` (mở bằng Excel) và `accounts.json`:

```csv
"email","password","status","createdAt","mailSubject","confirmLink"
"abc123@euploading.com","xbafF5$pdetZ","confirmed","2026-12-03 05:00:42","Activation Email for your Rithmic User Id...","https://signup.rithmic.com/activate.html#..."
```

`status`:

- `confirmed` – đã kích hoạt xong, dùng được
- `submitted` – Rithmic đã nhận, có mail nhưng link không xác nhận rõ ràng
- `no-mail` – form OK nhưng không nhận được mail (thường do domain mail tạm bị chặn)
- `email-used` – email đã đăng ký trước đó
- `failed` – hết số lần thử (captcha sai liên tục hoặc form đổi cấu trúc)
- `token-captcha-required` – trang đổi sang reCAPTCHA/hCaptcha/Turnstile

## 5. Captcha hoạt động thế nào

Captcha của Rithmic: ảnh PNG 200×50, nền trong suốt, chữ đen đậm, **5 ký tự chữ/số dính nhau**,
một nét gạch chéo mảnh cắt ngang.

Pipeline trong `src/captcha.js`:

1. **Flatten nền trắng** (ảnh gốc RGBA nền trong suốt – nếu bỏ bước này sẽ ra ảnh trắng trơn)
2. Cắt sát khối chữ, xoá nét gạch (run dọc ≤ 3px)
3. 3 ngưỡng nhị phân × ảnh gốc/đã xoá gạch, rồi thêm bản phóng 1.5×/2× nếu chưa chắc
4. OCR `tesseract.js` PSM 7 (đọc cả dòng), tắt từ điển (`load_system_dawg=0`)
5. **Bỏ phiếu**: chuỗi nào nhiều phiếu + confidence cao nhất mới thắng
6. Điểm thấp → tự bấm `Refresh` lấy captcha mới và đọc lại (tối đa 3 lượt/nhiệm vụ)
7. Submit sai → captcha mới → thử lại (tối đa `maxSubmitAttempts`)

Đo trên captcha thật: các ca rõ đọc đúng với confidence 60–100; ca chữ dính + gạch đè nặng sẽ tự
refresh thay vì submit bừa. Test nhanh một ảnh bất kỳ:

```bash
node tools/test-captcha.js captcha.png
# => "90253"  conf=100  votes=5/5  ok=true  350ms
```

Muốn xem từng phiếu OCR: đặt `CAPTCHA_DEBUG=1`.

## 6. Sự cố thường gặp

| Hiện tượng | Cách xử lý |
|---|---|
| `Không tìm thấy Chrome/Edge` | Cài Chrome, hoặc `set CHROME_PATH=...` (Windows) / `export CHROME_PATH=...` |
| Toàn báo `failed` | Chạy `--dry-run --headed` xem form có bị đổi không; mở `debug/*.png` |
| `no-mail` | Đổi sang Gmail + IMAP (mục 3); kiểm tra thư mục Spam |
| `email-used` | Dùng alias khác (`tenban+rithmic2@gmail.com`) |
| Bị chặn/429 | Thêm `browser.proxy` (proxy dân cư) rồi chạy lại; giảm `--count` |
| Captcha đọc sai nhiều | Rithmic đổi kiểu captcha → chỉnh `CONF` trong `src/captcha.js` (length/pattern) rồi test bằng `tools/test-captcha.js` |

## 7. Lưu ý

- Mỗi email chỉ được 1 trial 14 ngày; Rithmic có thể chặn theo IP/thiết bị nếu tạo quá nhiều.
- Trial là **Paper Trading** (tài khoản demo), không phải tài khoản tiền thật.
- Đừng dùng mật khẩu trùng với email/tài khoản quan trọng khác — tool sinh mật khẩu riêng và lưu trong `accounts.csv`.
- Tool không gửi dữ liệu của bạn đi đâu ngoài chính trang đăng ký Rithmic.

## 8. Cấu trúc

```
src/signup.js         luồng chính: form, submit, agreement, mail, lưu kết quả
src/captcha.js        đọc captcha (sharp + tesseract.js + voting) — "não"
src/captcha-remote.js gửi ảnh lên server của bạn để giải (khi bật remote)
src/license.js        machine ID + token 12h (chỉ dùng khi bật remote)
src/browser.js        tìm Chrome, khởi động, chế độ headless / hidden / headed
src/mail.js           mail.tm / guerrillamail / IMAP / nhập tay
server/captcha-service.js  API /health /license /solve (node:http, không Express)
server/make-key.js    tạo / khoá / gia hạn / reset máy cho license key
scripts/build-exe.mjs build + obfuscate + pkg → dist/rithmic-tool.exe
scripts/package.mjs   gom bản phát hành → release/rithmic-tool-vX.zip
tools/test-captcha.js test riêng bộ đọc captcha
tools/test-remote.js  test server từ xa (không cần trình duyệt)
docs/HUONG-DAN.md         hướng dẫn gửi khách
docs/HUONG-DAN-SERVER.md  hướng dẫn treo VPS
assets/selftest-captcha.png  ảnh mẫu cho --selftest
eng.traineddata       dữ liệu OCR tiếng Anh (chạy offline, không cần tải CDN)
```

---

## 9. Kiểm tra máy nhanh (`--selftest`)

```bash
node src/signup.js --selftest              # bản chạy source
rithmic-tool.exe --selftest                # bản exe
rithmic-tool.exe --selftest anh.png        # test bằng ảnh captcha của bạn
```

In ra: Chrome tìm thấy chưa · machine ID · server captcha sống không · OCR đọc ảnh mẫu được không.
Không mở trình duyệt, không đăng ký gì — an toàn để chạy thử.

---

## 10. Đóng gói exe cho khách

```bash
npm run build:linux        # build bản Linux + chạy --selftest luôn (để kiểm tra)
npm run build:win          # build dist/rithmic-tool.exe (Windows x64, ~190MB)
npm run build:package      # gom release/rithmic-tool-v1.0.0.zip
```

Script `scripts/build-exe.mjs` làm 3 việc:

1. Copy `src/` + asset + `node_modules` sang `build/app/`
2. **Obfuscate** toàn bộ `src/*.js` (string array base64 + control flow flattening + split strings)
3. `pkg` → 1 file exe, runtime Node 22 nhúng sẵn (máy khách không cần cài Node)

Vài điểm phải nhớ khi sửa script:

- **`selfDefending` phải để `false`**: nó dùng `Function()` để tự bảo vệ, trong bản đóng gói sẽ **treo im lặng** (không in gì, không lỗi). Đã thử và bỏ.
- **Phải build với `--no-bytecode`**: pkg mặc định biên dịch JS thành bytecode V8 — bytecode sinh trên Linux **không chạy được trên Windows** (`V8 rejected the bytecode cache`). Bản build này dùng `--no-bytecode --public-packages "*" --public`.
- Script tự xoá binary `sharp` của hệ điều hành khác (Linux build bỏ `@img/sharp-win32-*` và ngược lại) → nhẹ ~40MB.
- `controlFlowFlattening` làm code chậm khoảng 2×; captcha vẫn ~0.5–1s/ảnh nên không đáng lo, nhưng nếu sau này thấy chậm thì hạ `controlFlowFlatteningThreshold`.

Test bản Windows mà không có máy Windows:

```bash
export WINEPREFIX=/tmp/zaka-win WINEDEBUG=-all
wine dist/rithmic-tool.exe --selftest > out.txt 2>&1   # (đừng pipe, wine hay lỗi EBADF stderr)
```

---

## 11. Tách "não" captcha lên server (bán tool)

Mục tiêu: khách chỉ có vỏ exe, thuật toán nằm trên VPS của bạn, license gắn máy.

```
khách (exe)  --ảnh-->  POST /solve  -->  VPS của bạn (OCR)  -->  mã captcha
             <--token--  POST /license
```

Bật trong `config.json` của khách:

```jsonc
"remote": {
  "enabled": true,
  "only": true,                                  // true = không dùng OCR local nữa
  "base": "https://captcha.tenmien-cua-ban.com",  // server của bạn
  "key": "ZK-XXXX-XXXX-XXXX",                     // key riêng từng khách
  "timeoutMs": 25000
}
```

- `only: true` → bóc exe cũng không có thuật toán, mất server là tool chết → **nên dùng khi bán**.
- `only: false` → server chết thì fallback OCR local (bảo vệ yếu hơn, khách đỡ kêu).
- License: key gắn `machineId` (hostname + CPU + MAC + platform) ở lần kích hoạt đầu; token TTL 12h;
  copy `.license.json` sang máy khác → `403`.
- Quản lý key: `node server/make-key.js --list | --revoke | --expire | --reset-machine`.
- Hướng dẫn treo VPS + nginx + HTTPS: **`docs/HUONG-DAN-SERVER.md`**.

Test server từ xa (không cần Chrome):

```bash
CAPTCHA_SERVICE_URL=https://captcha.tenmien-cua-ban.com \
LICENSE_KEY=ZK-XXXX-XXXX-XXXX \
node tools/test-remote.js anh-captcha.png
```
