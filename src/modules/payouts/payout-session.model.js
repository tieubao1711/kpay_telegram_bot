import mongoose from 'mongoose';

const payoutSessionSchema = new mongoose.Schema(
  {
    tokenHash: { type: String, required: true, unique: true, index: true },
    telegramUserId: { type: String, required: true, index: true },
    chatId: { type: String, required: true },
    status: {
      type: String,
      enum: ['draft', 'otp_sent', 'processing', 'completed', 'failed', 'expired', 'locked'],
      default: 'draft',
      index: true,
    },
    bankCode: { type: String, default: '' },
    bankCardNumber: { type: String, default: '' },
    username: { type: String, default: '' },
    amount: { type: Number, default: null },
    otpHash: { type: String, default: '', select: false },
    otpExpiresAt: { type: Date, default: null },
    otpAttempts: { type: Number, default: 0 },
    otpSendCount: { type: Number, default: 0 },
    lastOtpSentAt: { type: Date, default: null },
    expiresAt: { type: Date, required: true, index: true },
    payoutId: { type: mongoose.Schema.Types.ObjectId, ref: 'Payout', default: null },
  },
  { timestamps: true },
);

export const PayoutSession = mongoose.model('PayoutSession', payoutSessionSchema);

