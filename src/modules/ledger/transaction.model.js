import mongoose from 'mongoose';

const transactionSchema = new mongoose.Schema(
  {
    orderId: { type: mongoose.Schema.Types.ObjectId, ref: 'Order', required: true, unique: true },
    telegramUserId: { type: String, required: true, index: true },
    type: { type: String, enum: ['deposit', 'adjustment'], default: 'deposit' },
    amount: { type: Number, required: true },
    reference: { type: String, required: true, index: true },
  },
  { timestamps: true, immutable: true },
);

export const Transaction = mongoose.model('Transaction', transactionSchema);

