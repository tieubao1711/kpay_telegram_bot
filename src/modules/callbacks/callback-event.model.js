import mongoose from 'mongoose';

const callbackEventSchema = new mongoose.Schema(
  {
    fingerprint: { type: String, required: true, unique: true, index: true },
    outTradeNo: { type: String, default: '', index: true },
    orderNo: { type: String, default: '' },
    signatureValid: { type: Boolean, required: true },
    processed: { type: Boolean, default: false },
    payload: { type: mongoose.Schema.Types.Mixed, required: true },
    error: { type: String, default: '' },
  },
  { timestamps: true },
);

export const CallbackEvent = mongoose.model('CallbackEvent', callbackEventSchema);

