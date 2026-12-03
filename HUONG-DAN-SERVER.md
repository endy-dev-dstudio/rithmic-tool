# Treo server captcha + license trên VPS

Mục đích: **não giải captcha chạy trên server của bạn**. Khách chỉ có vỏ exe.
Đóng exe ra cũng không thấy thuật toán; key sai / hết hạn / khác máy là tool không giải được.

VPS tối thiểu: **1 vCPU / 512MB RAM / Ubuntu 22.04** (đủ dùng, mỗi ảnh OCR ~0.5–1s).

---

## 1. Cài trên VPS

```bash
# Node 20+ (nếu chưa có)
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt install -y nodejs

# copy thư mục tool lên VPS (ví dụ /opt/rithmic), rồi:
cd /opt/rithmic
npm install --omit=dev         # cần: sharp, tesseract.js
```

Cấu trúc cần có trên VPS:

```
/opt/rithmic/
├── server/captcha-service.js
├── server/make-key.js
├── server/keys.json
├── server/bindings.json
├── src/                       (bộ đọc captcha)
├── eng.traineddata            (dữ liệu OCR, chạy offline)
└── package.json
```

---

## 2. Tạo khoá ký + chạy thử

```bash
export LICENSE_SECRET="$(openssl rand -hex 32)"   # LƯU LẠI chuỗi này, đổi là mọi token cũ chết
PORT=8787 node server/captcha-service.js
```

Mở terminal khác test:

```bash
curl http://127.0.0.1:8787/health
# {"ok":true,...}
```

### Các biến môi trường

| Biến | Mặc định | Ý nghĩa |
|---|---|---|
| `PORT` | `8787` | cổng lắng nghe |
| `HOST` | `0.0.0.0` | địa chỉ bind (đặt `127.0.0.1` nếu có nginx phía trước) |
| `LICENSE_SECRET` | — | **bắt buộc**, khoá ký token |
| `TOKEN_TTL_HOURS` | `12` | token sống bao lâu |
| `KEYS_FILE` | `./keys.json` | file license key |
| `BIND_MACHINE` | `1` | 1 = mỗi key chỉ chạy trên 1 máy |
| `RATE_PER_MIN` | `60` | số lần `/solve` mỗi key mỗi phút |
| `OCR_CONCURRENCY` | `1` | số ảnh OCR song song (VPS 512MB để 1) |

### API

| Endpoint | Body | Trả về |
|---|---|---|
| `GET /health` | — | `{ ok, keys, uptime }` |
| `POST /license` | `{ machineId, key }` | `{ token, exp }` |
| `POST /solve` | `{ image: base64, length? }` + `Authorization: Bearer <token>` | `{ code, confidence, votes, ok }` |
| `POST /solve/batch` | `{ images: [base64] }` | `{ results: [...] }` |

---

## 3. Quản lý key cho từng khách

```bash
node server/make-key.js "khách A - 3 tháng"     # tạo key mới
node server/make-key.js --list                  # xem tất cả key
node server/make-key.js --expire ZK-... 90      # hết hạn sau 90 ngày
node server/make-key.js --revoke ZK-...         # khoá key (khách quỵt tiền)
node server/make-key.js --reset-machine ZK-...  # khách đổi máy -> bỏ gắn máy
```

- Key gắn với **machine ID** của máy khách ở lần kích hoạt đầu tiên.
  Copy thư mục sang máy khác → machine ID khác → server trả `403`.
- Khách đổi máy: chạy `--reset-machine` để cho phép gắn lại.

---

## 4. Chạy 24/7 bằng systemd

`/etc/systemd/system/rithmic-captcha.service`:

```ini
[Unit]
Description=Rithmic captcha service
After=network.target

[Service]
Type=simple
WorkingDirectory=/opt/rithmic
Environment=PORT=8787
Environment=HOST=127.0.0.1
Environment=LICENSE_SECRET=THAY_BANG_CHUOI_RANDOM_CUA_BAN
Environment=TOKEN_TTL_HOURS=12
ExecStart=/usr/bin/node server/captcha-service.js
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
```

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now rithmic-captcha
sudo systemctl status rithmic-captcha
journalctl -u rithmic-captcha -f     # xem log
```

---

## 5. HTTPS (bắt buộc nếu khách chạy ngoài mạng)

Exe gọi `https://...`, nên cần domain + TLS. Nginx:

```nginx
server {
    server_name captcha.tenmien-cua-ban.com;

    location / {
        proxy_pass http://127.0.0.1:8787;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        client_max_body_size 4m;
        proxy_read_timeout 60s;
    }
}
```

```bash
sudo apt install -y nginx certbot python3-certbot-nginx
sudo certbot --nginx -d captcha.tenmien-cua-ban.com
```

Test từ ngoài:

```bash
curl https://captcha.tenmien-cua-ban.com/health
```

---

## 6. Nối exe của khách vào server

Trong `config.json` gửi khách:

```jsonc
"remote": {
  "enabled": true,
  "only": true,                                  // true = chỉ giải trên server (không có não trong exe)
  "base": "https://captcha.tenmien-cua-ban.com",
  "key": "ZK-XXXX-XXXX-XXXX",                    // key riêng của khách đó
  "timeoutMs": 25000
}
```

- `only: true` → **khuyến nghị khi bán**: exe không dùng OCR local nữa, mất server là tool không chạy.
- `only: false` → server chết thì tự giải local (khách đỡ kêu, nhưng bảo vệ yếu hơn).

Kiểm tra nhanh từ máy bạn (không cần mở trình duyệt):

```bash
CAPTCHA_SERVICE_URL=https://captcha.tenmien-cua-ban.com \
LICENSE_KEY=ZK-XXXX-XXXX-XXXX \
node tools/test-remote.js anh-captcha.png
```

---

## 7. Vận hành

| Việc | Cách làm |
|---|---|
| Xem khách nào đang dùng | `node server/make-key.js --list` |
| Khách quỵt tiền | `--revoke ZK-...` (token còn hạn tối đa 12h rồi chết; muốn chết ngay thì restart service sau khi đổi `LICENSE_SECRET`) |
| Bán theo thời hạn | `--expire ZK-... 90` |
| Backup | copy `server/keys.json` + `server/bindings.json` |
| Server quá tải | tăng `OCR_CONCURRENCY` (cần thêm RAM) hoặc nâng VPS |

---

## 8. Bảo mật

- **Không** đưa thư mục `server/` và `src/` cho khách — đó là phần não.
- Khách chỉ nhận: `rithmic-tool.exe`, `config.json`, `HUONG-DAN.md`.
- `LICENSE_SECRET` để trong biến môi trường, không commit lên git.
- Đặt `HOST=127.0.0.1` + nginx phía trước để không lộ cổng trực tiếp.
