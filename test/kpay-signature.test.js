import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  callbackSignature,
  checkOrderSignature,
  createOrderSignature,
  createPayoutSignature,
  payoutCallbackSignature,
  payoutStatusSignature,
  signaturesEqual,
} from '../src/modules/kpay/kpay.signature.js';

function md5(value) {
  return crypto.createHash('md5').update(value).digest('hex');
}

test('creates the documented create-order signature', () => {
  const input = {
    merchantNo: 'merchant1',
    outTradeNo: 'KP123',
    type: 'bank_qr',
    code: '',
    amount: 50000,
    timestamp: 1667362672,
    key: 'secret',
  };
  assert.equal(
    createOrderSignature(input),
    md5('merchant1|KP123|bank_qr||50000|1667362672|secret|'),
  );
});

test('creates check-order and callback signatures in exact field order', () => {
  assert.equal(
    checkOrderSignature({ merchantNo: 'm', outTradeNo: 'o', timestamp: 1, key: 'k' }),
    md5('m|o|1|k|'),
  );
  assert.equal(
    callbackSignature({ merchantNo: 'm', orderNo: 's', outTradeNo: 'o', type: 't', code: 'c', amount: 1, timestamp: 2, key: 'k' }),
    md5('m|s|o|t|c|1|2|k|'),
  );
});

test('compares signatures without leaking partial matches', () => {
  assert.equal(signaturesEqual('abc', 'ABC'), true);
  assert.equal(signaturesEqual('abc', 'abd'), false);
  assert.equal(signaturesEqual('abc', 'abcd'), false);
});

test('creates payout signatures in documented field order', () => {
  assert.equal(
    createPayoutSignature({
      merchantNo: 'm', outTradeNo: 'po', bankCode: 'VCB', bankCardNumber: '123456',
      amount: 100000, timestamp: 2, key: 'k',
    }),
    md5('m|po|VCB|123456|100000|2|k|'),
  );
  assert.equal(
    payoutCallbackSignature({
      merchantNo: 'm', orderNo: 'sys', outTradeNo: 'po', bankCode: 'VCB',
      bankCardNumber: '123456', amount: 100000, timestamp: 2, status: 1, key: 'k',
    }),
    md5('m|sys|po|VCB|123456|100000|2|1|k|'),
  );
  assert.equal(
    payoutStatusSignature({
      merchantNo: 'm', orderNo: 'sys', outTradeNo: 'po', amount: 100000,
      status: 1, timestamp: 2, key: 'k',
    }),
    md5('m|sys|po|100000|1|2|k|'),
  );
});
