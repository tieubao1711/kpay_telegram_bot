import mongoose from 'mongoose';

const payoutSchema = new mongoose.Schema(
  {
    outTradeNo: { type: String, required: true, unique: true, index: true },
    systemOrderNo: { type: String, unique: true, sparse: true },
    telegramUserId: { type: String, required: true, index: true },
    chatId: { type: String, required: true },
    bankCode: { type: String, required: true },
    bankCardNumber: { type: String, required: true },
    username: { type: String, required: true },
    amount: { type: Number, required: true, min: 1 },
    status: {
      type: String,
      enum: ['creating', 'processing', 'success', 'failed', 'unknown'],
      default: 'creating',
      index: true,
    },
    kpayStatus: { type: Number, default: 0 },
    rawCreateResponse: { type: mongoose.Schema.Types.Mixed, default: null },
    rawStatusResponse: { type: mongoose.Schema.Types.Mixed, default: null },
    failureReason: { type: String, default: '' },
    completedAt: { type: Date, default: null },
  },
  { timestamps: true },
);

payoutSchema.index({ telegramUserId: 1, createdAt: -1 });
payoutSchema.index({ status: 1, updatedAt: 1 });

export const Payout = mongoose.model('Payout', payoutSchema);

