import mongoose from 'mongoose';

const userSchema = new mongoose.Schema(
  {
    telegramUserId: { type: String, required: true, unique: true, index: true },
    username: { type: String, default: '' },
    firstName: { type: String, default: '' },
    lastName: { type: String, default: '' },
    role: { type: String, enum: ['user', 'admin'], default: 'user' },
    status: { type: String, enum: ['active', 'blocked'], default: 'active', index: true },
    lastSeenAt: { type: Date, default: Date.now },
  },
  { timestamps: true },
);

export const User = mongoose.model('User', userSchema);

