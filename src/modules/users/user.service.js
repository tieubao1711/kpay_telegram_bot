import { User } from './user.model.js';

export async function upsertTelegramUser(from, adminIds) {
  const telegramUserId = String(from.id);
  return User.findOneAndUpdate(
    { telegramUserId },
    {
      $set: {
        username: from.username || '',
        firstName: from.first_name || '',
        lastName: from.last_name || '',
        role: adminIds.has(telegramUserId) ? 'admin' : 'user',
        lastSeenAt: new Date(),
      },
      $setOnInsert: { status: 'active' },
    },
    { upsert: true, new: true, setDefaultsOnInsert: true },
  );
}

export async function setUserStatus(telegramUserId, status) {
  return User.findOneAndUpdate({ telegramUserId }, { $set: { status } }, { new: true });
}

