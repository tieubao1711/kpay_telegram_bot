import mongoose from 'mongoose';

const orderSchema = new mongoose.Schema(
  {
    outTradeNo: { type: String, required: true, unique: true, index: true },
    systemOrderNo: { type: String, unique: true, sparse: true },
    telegramUserId: { type: String, required: true, index: true },
    chatId: { type: String, required: true },
    amount: { type: Number, required: true, min: 1 },
    userAmount: { type: mongoose.Schema.Types.Decimal128, default: null },
    channelType: { type: String, required: true },
    bankCode: { type: String, default: '' },
    status: {
      type: String,
      enum: ['creating', 'pending', 'paid', 'failed', 'expired'],
      default: 'creating',
      index: true,
    },
    paymentUrl: { type: String, default: '' },
    qrCode: { type: String, default: '' },
    rawCreateResponse: { type: mongoose.Schema.Types.Mixed, default: null },
    rawStatusResponse: { type: mongoose.Schema.Types.Mixed, default: null },
    failureReason: { type: String, default: '' },
    expiresAt: { type: Date, required: true, index: true },
    paidAt: { type: Date, default: null },
  },
  { timestamps: true },
);

orderSchema.index({ telegramUserId: 1, createdAt: -1 });
orderSchema.index({ status: 1, createdAt: -1 });

export const Order = mongoose.model('Order', orderSchema);
