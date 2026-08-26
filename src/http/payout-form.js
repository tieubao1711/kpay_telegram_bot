import { PAYOUT_BANKS } from '../modules/payouts/payout-banks.js';

function htmlEscape(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function layout(title, body) {
  return `<!doctype html>
<html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${htmlEscape(title)}</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#f3f5f7;color:#16202a;font-family:Arial,sans-serif}.wrap{max-width:560px;margin:32px auto;padding:0 16px}.card{background:#fff;border:1px solid #dfe5eb;border-radius:14px;padding:24px;box-shadow:0 8px 28px rgba(25,40,55,.08)}h1{font-size:24px;margin:0 0 8px}p{line-height:1.5}.muted{color:#687785}.alert{padding:12px 14px;border-radius:8px;background:#fff1f0;color:#9b1c1c;margin:16px 0}.ok{background:#eefbf3;color:#176b38}.field{margin:15px 0}label{display:block;font-weight:700;margin-bottom:7px}input,select{width:100%;height:44px;border:1px solid #bdc8d2;border-radius:8px;padding:0 12px;font-size:16px;background:#fff}button{width:100%;height:46px;border:0;border-radius:8px;background:#1473e6;color:#fff;font-size:16px;font-weight:700;cursor:pointer}.note{font-size:13px;color:#687785;margin-top:14px}.summary{background:#f7f9fb;border-radius:8px;padding:12px 14px;line-height:1.7}code{word-break:break-all}</style>
</head><body><main class="wrap"><section class="card">${body}</section></main></body></html>`;
}

export function renderPayoutForm({ token, error = '', values = {}, limits }) {
  const options = PAYOUT_BANKS.map(
    ([code, name]) => `<option value="${code}"${values.bankCode === code ? ' selected' : ''}>${htmlEscape(name)} (${code})</option>`,
  ).join('');
  return layout(
    'Tạo lệnh rút tiền',
    `<h1>Tạo lệnh rút tiền</h1><p class="muted">Nhập chính xác thông tin người nhận. OTP sẽ chỉ được gửi về Telegram của admin đã tạo link.</p>
${error ? `<div class="alert">${htmlEscape(error)}</div>` : ''}
<form method="post" action="/payout/${htmlEscape(token)}/request-otp" autocomplete="off">
<div class="field"><label for="bankCode">Ngân hàng</label><select id="bankCode" name="bankCode" required><option value="">Chọn ngân hàng</option>${options}</select></div>
<div class="field"><label for="bankCardNumber">Số tài khoản</label><input id="bankCardNumber" name="bankCardNumber" inputmode="numeric" pattern="[0-9]{6,25}" minlength="6" maxlength="25" value="${htmlEscape(values.bankCardNumber || '')}" required></div>
<div class="field"><label for="username">Tên thật người nhận</label><input id="username" name="username" maxlength="100" value="${htmlEscape(values.username || '')}" required></div>
<div class="field"><label for="amount">Số tiền (VND)</label><input id="amount" name="amount" inputmode="numeric" pattern="[0-9., ]+" value="${htmlEscape(values.amount || '')}" required></div>
<button type="submit">Gửi OTP về Telegram</button>
<p class="note">Hạn mức: ${Number(limits.minAmount).toLocaleString('vi-VN')} - ${Number(limits.maxAmount).toLocaleString('vi-VN')} VND. Link chỉ dùng một lần.</p>
</form>`,
  );
}

export function renderOtpForm({ token, session, error = '' }) {
  const masked = `${'*'.repeat(Math.max(0, session.bankCardNumber.length - 4))}${session.bankCardNumber.slice(-4)}`;
  return layout(
    'Xác nhận OTP',
    `<h1>Xác nhận OTP</h1><p class="muted">OTP đã được gửi riêng về Telegram của admin.</p>
${error ? `<div class="alert">${htmlEscape(error)}</div>` : ''}
<div class="summary">Ngân hàng: <b>${htmlEscape(session.bankCode)}</b><br>Số tài khoản: <b>${htmlEscape(masked)}</b><br>Người nhận: <b>${htmlEscape(session.username)}</b><br>Số tiền: <b>${Number(session.amount).toLocaleString('vi-VN')} VND</b></div>
<form method="post" action="/payout/${htmlEscape(token)}/confirm" autocomplete="off">
<div class="field"><label for="otp">Mã OTP 6 số</label><input id="otp" name="otp" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" required autofocus></div>
<button type="submit">Xác nhận và tạo lệnh payout</button>
<p class="note">Không chia sẻ OTP. Không tải lại hoặc gửi form nhiều lần sau khi bấm xác nhận.</p>
</form>`,
  );
}

export function renderPayoutResult({ payout, error = '' }) {
  if (error) {
    return layout(
      'Chưa xác định kết quả',
      `<h1>Chưa xác định kết quả</h1><div class="alert">${htmlEscape(error)}</div>${payout ? `<p>Mã đối soát: <code>${htmlEscape(payout.outTradeNo)}</code></p>` : ''}<p class="note">Không tạo lại cùng giao dịch. Hãy kiểm tra trạng thái trên Telegram.</p>`,
    );
  }
  if (['success', 'failed'].includes(payout.status)) {
    const success = payout.status === 'success';
    return layout(
      success ? 'Payout thành công' : 'Payout thất bại',
      `<h1>${success ? 'Payout thành công' : 'Payout thất bại'}</h1><div class="alert ${success ? 'ok' : ''}">${success ? 'KPay xác nhận chuyển tiền thành công.' : 'KPay xác nhận lệnh chuyển tiền thất bại.'}</div><p>Mã lệnh: <code>${htmlEscape(payout.outTradeNo)}</code></p>`,
    );
  }
  return layout(
    'Đã gửi lệnh payout',
    `<h1>Đã gửi lệnh payout</h1><div class="alert ok">KPay đã tiếp nhận yêu cầu. Đây chưa phải xác nhận chuyển tiền thành công.</div><p>Mã lệnh: <code>${htmlEscape(payout.outTradeNo)}</code></p><p>Trạng thái: <b>Đang xử lý</b></p><p class="note">Kết quả cuối cùng sẽ được gửi về Telegram.</p>`,
  );
}

export function renderClosedForm(message, statusCode = 400) {
  return { statusCode, html: layout('Link không khả dụng', `<h1>Link không khả dụng</h1><div class="alert">${htmlEscape(message)}</div>`) };
}
