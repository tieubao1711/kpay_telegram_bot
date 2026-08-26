# KPay Telegram Bot

Bot Telegram command-only để tạo và kiểm tra đơn nhận thanh toán KPay.

## Commands

User:

```text
/start
/help
/naptien 50000
/kiemtra KP123456789
/lichsu
```

Admin (Telegram ID phải có trong `ADMIN_TELEGRAM_IDS`):

```text
/donhang KP123456789
/dangcho
/thanhcong
/doanhthu
/sodukpay
/kenh
/khoa TELEGRAM_ID
/mokhoa TELEGRAM_ID
/ruttien
/kiemtrarut PO123456789
/lichsurut
```

## Local setup

Yêu cầu Node.js 20+ và MongoDB.

```bash
npm install
copy .env.example .env
npm test
npm run dev
```

Điền `TELEGRAM_BOT_TOKEN`, `KPAY_MERCHANT_NO` và `KPAY_KEY` vào `.env`.

- Telegram luôn dùng long polling, không cần webhook hoặc domain.
- Local có thể để trống `KPAY_NOTIFY_URL`. Một số tài khoản KPay có thể từ chối tạo đơn nếu thiếu trường này.
- Khi chạy VPS, đặt `KPAY_NOTIFY_URL=https://domain-cua-ban.com/webhooks/kpay` để nhận callback thanh toán.

Hoặc chạy bằng Docker Compose sau khi tạo `.env`:

```bash
docker compose up -d --build
```

## HTTP endpoints

- `GET /healthz`
- `POST /webhooks/kpay`
- `GET /payout/:token`
- `POST /payout/:token/request-otp`
- `POST /payout/:token/confirm`
- `POST /webhooks/kpay-payout`

## Payout có OTP

Payout chỉ dành cho admin và lệnh `/ruttien` chỉ hoạt động trong chat riêng. Bot tạo link ngẫu nhiên dùng một lần; sau khi nhập ngân hàng, tài khoản, tên người nhận và số tiền, OTP 6 số chỉ được gửi tới Telegram ID đã tạo link. OTP được lưu dạng HMAC, hết hạn và bị khóa sau nhiều lần nhập sai.

Trên VPS cần thêm:

```env
APP_PUBLIC_URL=https://bot.example.com
KPAY_PAYOUT_NOTIFY_URL=https://bot.example.com/webhooks/kpay-payout
PAYOUT_OTP_SECRET=chuoi-ngau-nhien-dai-toi-thieu-32-byte
MIN_PAYOUT_AMOUNT=100000
MAX_PAYOUT_AMOUNT=300000000
```

Tạo secret bằng `openssl rand -hex 32`. Reverse proxy phải cung cấp HTTPS cho `APP_PUBLIC_URL`. Không chạy nhiều instance long polling với cùng bot token.

Ví dụ Nginx tối thiểu:

```nginx
server {
    listen 443 ssl;
    server_name bot.example.com;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

Sau khi cập nhật `.env`, chạy `npm run sync-indexes` một lần rồi restart bot.

## Production

1. Tạo `.env` production và không commit file này.
2. Chạy `npm run sync-indexes` trong bước deploy.
3. Khởi động bằng `npm start` hoặc process manager/container.
4. Theo dõi log JSON, endpoint health và callback lỗi.

Tài liệu KPay có một số lỗi đánh máy trong công thức ký. Bộ ký hiện dùng thứ tự trường hợp lý theo tài liệu; phải xác nhận bằng request mẫu của KPay trước khi nhận tiền thật.
