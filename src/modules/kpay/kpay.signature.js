import crypto from 'node:crypto';

function md5Lower(value) {
  return crypto.createHash('md5').update(value, 'utf8').digest('hex').toLowerCase();
}

function join(parts) {
  return `${parts.map((part) => String(part ?? '')).join('|')}|`;
}

export function createOrderSignature({ merchantNo, outTradeNo, type, code = '', amount, timestamp, key }) {
  return md5Lower(join([merchantNo, outTradeNo, type, code, amount, timestamp, key]));
}

export function checkOrderSignature({ merchantNo, outTradeNo, timestamp, key }) {
  return md5Lower(join([merchantNo, outTradeNo, timestamp, key]));
}

export function callbackSignature({ merchantNo, orderNo, outTradeNo, type, code = '', amount, timestamp, key }) {
  return md5Lower(join([merchantNo, orderNo, outTradeNo, type, code, amount, timestamp, key]));
}

export function balanceSignature({ merchantNo, timestamp, key }) {
  return md5Lower(join([merchantNo, timestamp, key]));
}

export function createPayoutSignature({
  merchantNo,
  outTradeNo,
  bankCode,
  bankCardNumber,
  amount,
  timestamp,
  key,
}) {
  return md5Lower(
    join([merchantNo, outTradeNo, bankCode, bankCardNumber, amount, timestamp, key]),
  );
}

export function payoutCallbackSignature({
  merchantNo,
  orderNo,
  outTradeNo,
  bankCode,
  bankCardNumber,
  amount,
  timestamp,
  status,
  key,
}) {
  return md5Lower(
    join([
      merchantNo,
      orderNo,
      outTradeNo,
      bankCode,
      bankCardNumber,
      amount,
      timestamp,
      status,
      key,
    ]),
  );
}

export function payoutStatusSignature({
  merchantNo,
  orderNo,
  outTradeNo,
  amount,
  status,
  timestamp,
  key,
}) {
  return md5Lower(join([merchantNo, orderNo, outTradeNo, amount, status, timestamp, key]));
}

export function signaturesEqual(actual, expected) {
  const left = Buffer.from(String(actual || '').toLowerCase());
  const right = Buffer.from(String(expected || '').toLowerCase());
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

export function callbackFingerprint(payload) {
  return crypto
    .createHash('sha256')
    .update(JSON.stringify({
      merchantNo: payload.merchantNo,
      orderNo: payload.orderNo,
      outTradeNo: payload.outTradeNo,
      amount: payload.amount,
      timestamp: payload.timestamp,
      sign: payload.sign,
    }))
    .digest('hex');
}
