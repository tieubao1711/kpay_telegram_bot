import crypto from 'node:crypto';
import { CallbackEvent } from '../callbacks/callback-event.model.js';
import { Transaction } from '../ledger/transaction.model.js';
import {
  callbackFingerprint,
  callbackSignature,
  signaturesEqual,
} from '../kpay/kpay.signature.js';
import { Order } from './order.model.js';

export class OrderValidationError extends Error {
  constructor(message) {
    super(message);
    this.name = 'OrderValidationError';
  }
}

function createOutTradeNo() {
  const suffix = crypto.randomInt(1000, 10_000);
  return `KP${Date.now()}${suffix}`;
}

export async function createDepositOrder({ telegramUserId, chatId, amount, config, kpay }) {
  const cooldownFrom = new Date(Date.now() - config.limits.createOrderCooldownSeconds * 1000);
  const recent = await Order.findOne({
    telegramUserId,
    status: { $in: ['creating', 'pending'] },
    createdAt: { $gte: cooldownFrom },
  }).lean();
  if (recent) {
    throw new OrderValidationError(
      `Bạn vừa tạo đơn ${recent.outTradeNo}. Vui lòng chờ một chút trước khi tạo đơn mới.`,
    );
  }

  const order = await Order.create({
    outTradeNo: createOutTradeNo(),
    telegramUserId,
    chatId,
    amount,
    channelType: config.kpay.defaultType,
    bankCode: config.kpay.defaultBankCode,
    expiresAt: new Date(Date.now() + config.limits.orderExpireMinutes * 60_000),
  });

  try {
    const response = await kpay.createOrder({ outTradeNo: order.outTradeNo, amount });
    const paymentUrl = typeof response.data === 'string' ? response.data : response.data?.url || '';
    if (!paymentUrl) throw new Error('KPay did not return a payment URL');
    order.status = 'pending';
    order.paymentUrl = paymentUrl;
    order.rawCreateResponse = response;
    await order.save();
    return order;
  } catch (error) {
    order.status = 'failed';
    order.failureReason = error.message;
    order.rawCreateResponse = error.response || null;
    await order.save();
    throw error;
  }
}

export async function markOrderPaid({
  outTradeNo,
  systemOrderNo,
  amount,
  userAmount,
  rawStatusResponse,
}) {
  const existing = await Order.findOne({ outTradeNo });
  if (!existing) throw new OrderValidationError('Không tìm thấy đơn hàng.');
  if (Number(amount) !== existing.amount) {
    throw new OrderValidationError('Số tiền callback không khớp với đơn hàng.');
  }

  const paidAt = existing.paidAt || new Date();
  const paidFields = {
    status: 'paid',
    paidAt,
    userAmount: userAmount === undefined || userAmount === null ? existing.userAmount : userAmount,
    rawStatusResponse: rawStatusResponse || existing.rawStatusResponse,
  };
  if (systemOrderNo) paidFields.systemOrderNo = systemOrderNo;
  const transitioned = await Order.findOneAndUpdate(
    { _id: existing._id, status: { $ne: 'paid' } },
    {
      $set: paidFields,
    },
    { new: true },
  );
  const order = transitioned || (await Order.findById(existing._id));

  await Transaction.updateOne(
    { orderId: order._id },
    {
      $setOnInsert: {
        orderId: order._id,
        telegramUserId: order.telegramUserId,
        type: 'deposit',
        amount: order.amount,
        reference: order.outTradeNo,
      },
    },
    { upsert: true },
  );

  return { order, transitioned: Boolean(transitioned) };
}

export async function processKpayCallback(payload, config) {
  const expected = callbackSignature({ ...payload, key: config.kpay.key });
  const signatureValid =
    String(payload.merchantNo || '') === config.kpay.merchantNo &&
    signaturesEqual(payload.sign, expected);
  const fingerprint = callbackFingerprint(payload);

  await CallbackEvent.updateOne(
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
    await CallbackEvent.updateOne({ fingerprint }, { $set: { error: 'Invalid signature' } });
    throw new OrderValidationError('Callback signature is invalid');
  }
  if (Number(payload.status) !== 1) {
    await CallbackEvent.updateOne(
      { fingerprint },
      { $set: { processed: true, error: `Ignored status: ${payload.status}` } },
    );
    return { ignored: true, transitioned: false, order: null };
  }

  try {
    const result = await markOrderPaid({
      outTradeNo: String(payload.outTradeNo),
      systemOrderNo: String(payload.orderNo || ''),
      amount: payload.amount,
      userAmount: payload.userAmount,
      rawStatusResponse: payload,
    });
    await CallbackEvent.updateOne(
      { fingerprint },
      { $set: { processed: true, error: '' } },
    );
    return { ...result, ignored: false };
  } catch (error) {
    await CallbackEvent.updateOne(
      { fingerprint },
      { $set: { processed: false, error: error.message } },
    );
    throw error;
  }
}

export async function refreshOrderFromKpay(order, kpay) {
  const response = await kpay.checkOrder(order.outTradeNo);
  const data = response.data || {};
  if (Number(data.status) === 1) {
    if (!kpay.verifyOrderStatus(data)) {
      throw new OrderValidationError('Chữ ký trạng thái đơn từ KPay không hợp lệ.');
    }
    return markOrderPaid({
      outTradeNo: order.outTradeNo,
      systemOrderNo: String(data.orderNo || ''),
      amount: data.amount,
      userAmount: data.userAmount,
      rawStatusResponse: response,
    });
  }
  order.rawStatusResponse = response;
  if (order.expiresAt <= new Date()) order.status = 'expired';
  await order.save();
  return { order, transitioned: false };
}
