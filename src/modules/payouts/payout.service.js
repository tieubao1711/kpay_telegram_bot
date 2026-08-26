import crypto from 'node:crypto';
import { PayoutCallbackEvent } from './payout-callback-event.model.js';
import { PAYOUT_BANK_CODES } from './payout-banks.js';
import { PayoutSession } from './payout-session.model.js';
import { Payout } from './payout.model.js';

export class PayoutValidationError extends Error {
  constructor(message, { statusCode = 400 } = {}) {
    super(message);
    this.name = 'PayoutValidationError';
    this.statusCode = statusCode;
  }
}

export class PayoutSubmissionError extends Error {
  constructor(message, { payout, cause } = {}) {
    super(message, { cause });
    this.name = 'PayoutSubmissionError';
    this.payout = payout;
  }
}

function sha256(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}

function otpDigest(sessionId, otp, secret) {
  return crypto.createHmac('sha256', secret).update(`${sessionId}:${otp}`).digest('hex');
}

function safeEqual(left, right) {
  const a = Buffer.from(String(left || ''));
  const b = Buffer.from(String(right || ''));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function payoutFingerprint(payload) {
  return sha256(
    JSON.stringify({
      merchantNo: payload.merchantNo,
      orderNo: payload.orderNo,
      outTradeNo: payload.outTradeNo,
      amount: payload.amount,
      timestamp: payload.timestamp,
      status: payload.status,
      sign: payload.sign,
    }),
  );
}

function payoutOrderNo() {
  return `PO${Date.now()}${crypto.randomInt(1000, 10_000)}`;
}

export function validatePayoutDraft(input, config) {
  const bankCode = String(input.bankCode || '').trim().toUpperCase();
  const bankCardNumber = String(input.bankCardNumber || '').replace(/\s+/g, '');
  const username = String(input.username || '').trim().replace(/\s+/g, ' ').toUpperCase();
  const formattedAmount = String(input.amount || '').trim();
  if (!/^\d+$/.test(formattedAmount) && !/^\d{1,3}([., ]\d{3})+$/.test(formattedAmount)) {
    throw new PayoutValidationError('Số tiền phải là số nguyên VND; chỉ dùng dấu phân cách hàng nghìn.');
  }
  const amountRaw = formattedAmount.replace(/[.,\s]/g, '');
  const amount = Number(amountRaw);

  if (!PAYOUT_BANK_CODES.has(bankCode)) throw new PayoutValidationError('Ngân hàng không hợp lệ.');
  if (!/^[0-9]{6,25}$/.test(bankCardNumber)) {
    throw new PayoutValidationError('Số tài khoản phải gồm 6-25 chữ số.');
  }
  if (username.length < 3 || username.length > 100) {
    throw new PayoutValidationError('Tên người nhận phải từ 3-100 ký tự.');
  }
  if (!/^[\p{L}\s.'-]+$/u.test(username)) {
    throw new PayoutValidationError('Tên người nhận chứa ký tự không hợp lệ.');
  }
  if (!Number.isSafeInteger(amount)) throw new PayoutValidationError('Số tiền không hợp lệ.');
  if (amount < config.payout.minAmount || amount > config.payout.maxAmount) {
    throw new PayoutValidationError(
      `Số tiền phải từ ${config.payout.minAmount} đến ${config.payout.maxAmount} VND.`,
    );
  }
  return { bankCode, bankCardNumber, username, amount };
}

export async function createPayoutFormSession({ telegramUserId, chatId, config }) {
  if (!config.payout.enabled) {
    throw new PayoutValidationError(
      'Payout chưa được cấu hình. Cần APP_PUBLIC_URL HTTPS và PAYOUT_OTP_SECRET tối thiểu 32 ký tự.',
    );
  }
  const token = crypto.randomBytes(32).toString('hex');
  await PayoutSession.create({
    tokenHash: sha256(token),
    telegramUserId,
    chatId,
    expiresAt: new Date(Date.now() + config.payout.formExpireMinutes * 60_000),
  });
  return { token, url: `${config.payout.appPublicUrl}/payout/${token}` };
}

export async function getPayoutFormSession(token, { includeOtp = false } = {}) {
  if (!/^[a-f0-9]{64}$/i.test(String(token || ''))) return null;
  let query = PayoutSession.findOne({ tokenHash: sha256(token) });
  if (includeOtp) query = query.select('+otpHash');
  const session = await query;
  if (session && session.expiresAt <= new Date() && !['completed', 'failed'].includes(session.status)) {
    session.status = 'expired';
    await session.save();
  }
  return session;
}

export async function issuePayoutOtp({ token, input, config }) {
  const session = await getPayoutFormSession(token, { includeOtp: true });
  if (!session) throw new PayoutValidationError('Link không hợp lệ.', { statusCode: 404 });
  if (!['draft', 'otp_sent'].includes(session.status)) {
    throw new PayoutValidationError('Link đã hết hiệu lực hoặc đã được sử dụng.');
  }
  if (session.expiresAt <= new Date()) throw new PayoutValidationError('Link đã hết hạn.');
  if (session.otpSendCount >= config.payout.otpMaxSends) {
    throw new PayoutValidationError('Đã vượt quá số lần gửi OTP. Hãy tạo link mới.');
  }
  const resendAt = new Date(Date.now() - config.payout.otpResendSeconds * 1000);
  if (session.lastOtpSentAt && session.lastOtpSentAt > resendAt) {
    throw new PayoutValidationError(`Vui lòng chờ ${config.payout.otpResendSeconds} giây trước khi gửi lại OTP.`);
  }

  const draft = validatePayoutDraft(input, config);
  const otp = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
  const now = new Date();
  const updated = await PayoutSession.findOneAndUpdate(
    {
      _id: session._id,
      status: { $in: ['draft', 'otp_sent'] },
      expiresAt: { $gt: now },
      otpSendCount: { $lt: config.payout.otpMaxSends },
      $or: [{ lastOtpSentAt: null }, { lastOtpSentAt: { $lte: resendAt } }],
    },
    {
      $set: {
        ...draft,
        status: 'otp_sent',
        otpHash: otpDigest(session._id, otp, config.payout.otpSecret),
        otpExpiresAt: new Date(Date.now() + config.payout.otpExpireMinutes * 60_000),
        otpAttempts: 0,
        lastOtpSentAt: now,
      },
      $inc: { otpSendCount: 1 },
    },
    { new: true },
  );
  if (!updated) throw new PayoutValidationError('Không thể gửi OTP lúc này. Hãy thử lại sau.');
  return { session: updated, otp };
}

export async function cancelIssuedPayoutOtp(sessionId) {
  await PayoutSession.updateOne(
    { _id: sessionId, status: 'otp_sent' },
    {
      $set: {
        status: 'draft',
        otpHash: '',
        otpExpiresAt: null,
        otpAttempts: 0,
        lastOtpSentAt: null,
      },
      $inc: { otpSendCount: -1 },
    },
  );
}

export async function confirmPayoutOtp({ token, otp, config, kpay }) {
  const session = await getPayoutFormSession(token, { includeOtp: true });
  if (!session) throw new PayoutValidationError('Link không hợp lệ.', { statusCode: 404 });
  if (session.status !== 'otp_sent') {
    throw new PayoutValidationError('Yêu cầu này không còn chờ OTP.');
  }
  if (!/^\d{6}$/.test(String(otp || ''))) throw new PayoutValidationError('OTP phải gồm 6 chữ số.');
  if (!session.otpExpiresAt || session.otpExpiresAt <= new Date()) {
    throw new PayoutValidationError('OTP đã hết hạn.');
  }

  const expected = otpDigest(session._id, otp, config.payout.otpSecret);
  if (!safeEqual(session.otpHash, expected)) {
    const attempted = await PayoutSession.findOneAndUpdate(
      { _id: session._id, status: 'otp_sent' },
      { $inc: { otpAttempts: 1 } },
      { new: true },
    );
    const attempts = attempted?.otpAttempts ?? config.payout.otpMaxAttempts;
    if (attempts >= config.payout.otpMaxAttempts) {
      await PayoutSession.updateOne(
        { _id: session._id, status: 'otp_sent' },
        { $set: { status: 'locked', otpHash: '' } },
      );
    }
    throw new PayoutValidationError(
      attempts >= config.payout.otpMaxAttempts ? 'Sai OTP quá nhiều lần. Link đã bị khóa.' : 'OTP không chính xác.',
    );
  }

  const locked = await PayoutSession.findOneAndUpdate(
    {
      _id: session._id,
      status: 'otp_sent',
      otpHash: session.otpHash,
      otpExpiresAt: { $gt: new Date() },
    },
    { $set: { status: 'processing', otpHash: '' } },
    { new: true },
  );
  if (!locked) throw new PayoutValidationError('Yêu cầu đang được xử lý hoặc đã hết hiệu lực.');

  let payout;
  try {
    payout = await Payout.create({
      outTradeNo: payoutOrderNo(),
      telegramUserId: locked.telegramUserId,
      chatId: locked.chatId,
      bankCode: locked.bankCode,
      bankCardNumber: locked.bankCardNumber,
      username: locked.username,
      amount: locked.amount,
    });
  } catch (error) {
    locked.status = 'failed';
    await locked.save();
    throw error;
  }
  locked.payoutId = payout._id;
  await locked.save();

  try {
    const response = await kpay.createPayout({
      outTradeNo: payout.outTradeNo,
      bankCode: payout.bankCode,
      bankCardNumber: payout.bankCardNumber,
      amount: payout.amount,
      username: payout.username,
      notifyUrl: config.payout.notifyUrl,
    });
    const responseData = response.data || response.Data || {};
    const createFields = { status: 'processing', rawCreateResponse: response };
    if (responseData.orderNo) createFields.systemOrderNo = String(responseData.orderNo);
    const updated = await Payout.findOneAndUpdate(
      { _id: payout._id, status: 'creating' },
      { $set: createFields },
      { new: true },
    );
    payout = updated || (await Payout.findById(payout._id));
    locked.status = 'completed';
    await locked.save();
    return payout;
  } catch (error) {
    const uncertain = await Payout.findOneAndUpdate(
      { _id: payout._id, status: 'creating' },
      {
        $set: {
          status: 'unknown',
          failureReason: error.message,
          rawCreateResponse: error.response || null,
        },
      },
      { new: true },
    );
    payout = uncertain || (await Payout.findById(payout._id));
    if (['success', 'failed'].includes(payout.status)) {
      locked.status = 'completed';
      await locked.save();
      return payout;
    }
    locked.status = 'failed';
    await locked.save();
    throw new PayoutSubmissionError(
      `Không xác định được kết quả gửi lệnh. Không được gửi lại cùng giao dịch; hãy kiểm tra mã ${payout.outTradeNo}.`,
      { payout, cause: error },
    );
  }
}

export async function processPayoutCallback(payload, { config, kpay }) {
  for (const field of [
    'merchantNo',
    'orderNo',
    'outTradeNo',
    'bankCode',
    'bankCardNumber',
    'amount',
    'timestamp',
    'status',
    'sign',
  ]) {
    if (payload[field] === undefined || payload[field] === null || payload[field] === '') {
      throw new PayoutValidationError(`Callback payout thiếu trường ${field}.`);
    }
  }
  const signatureValid = kpay.verifyPayoutCallback(payload);
  const fingerprint = payoutFingerprint(payload);
  await PayoutCallbackEvent.updateOne(
    { fingerprint },
    {
      $setOnInsert: {
        fingerprint,
        outTradeNo: String(payload.outTradeNo || ''),
        orderNo: String(payload.orderNo || ''),
        signatureValid,
        payload,
      },
    },
    { upsert: true },
  );
  if (!signatureValid) {
    await PayoutCallbackEvent.updateOne({ fingerprint }, { $set: { error: 'Invalid signature' } });
    throw new PayoutValidationError('Callback payout có chữ ký không hợp lệ.');
  }

  const payout = await Payout.findOne({ outTradeNo: String(payload.outTradeNo || '') });
  if (!payout) throw new PayoutValidationError('Không tìm thấy lệnh payout.');
  if (
    Number(payload.amount) !== payout.amount ||
    String(payload.bankCode) !== payout.bankCode ||
    String(payload.bankCardNumber) !== payout.bankCardNumber
  ) {
    throw new PayoutValidationError('Thông tin callback payout không khớp lệnh gốc.');
  }

  const kpayStatus = Number(payload.status);
  if (![1, 2].includes(kpayStatus)) throw new PayoutValidationError('Trạng thái payout không hợp lệ.');
  const status = kpayStatus === 1 ? 'success' : 'failed';
  const transitioned = await Payout.findOneAndUpdate(
    { _id: payout._id, status: { $nin: ['success', 'failed'] } },
    {
      $set: {
        status,
        kpayStatus,
        systemOrderNo: String(payload.orderNo || payout.systemOrderNo || ''),
        rawStatusResponse: payload,
        completedAt: new Date(),
      },
    },
    { new: true },
  );
  await PayoutCallbackEvent.updateOne({ fingerprint }, { $set: { processed: true, error: '' } });
  return { payout: transitioned || payout, transitioned: Boolean(transitioned) };
}

export async function refreshPayoutFromKpay(payout, kpay) {
  const response = await kpay.checkPayout(payout.outTradeNo);
  const data = response.data || {};
  if (!kpay.verifyPayoutStatus(data)) {
    throw new PayoutValidationError('Chữ ký trạng thái payout từ KPay không hợp lệ.');
  }
  const kpayStatus = Number(data.status);
  const status = kpayStatus === 1 ? 'success' : kpayStatus === 2 ? 'failed' : 'processing';
  payout.status = status;
  payout.kpayStatus = kpayStatus;
  payout.systemOrderNo = data.orderNo ? String(data.orderNo) : payout.systemOrderNo;
  payout.rawStatusResponse = response;
  if (['success', 'failed'].includes(status)) payout.completedAt = payout.completedAt || new Date();
  await payout.save();
  return payout;
}
