import mongoose from 'mongoose';
import { loadConfig } from '../config/env.js';
import { connectDatabase, disconnectDatabase } from '../config/database.js';
import '../modules/callbacks/callback-event.model.js';
import '../modules/ledger/transaction.model.js';
import '../modules/orders/order.model.js';
import '../modules/payouts/payout-callback-event.model.js';
import '../modules/payouts/payout-session.model.js';
import '../modules/payouts/payout.model.js';
import '../modules/users/user.model.js';

const config = loadConfig();
await connectDatabase(config.mongodbUri, { production: true });

for (const model of Object.values(mongoose.models)) {
  const result = await model.syncIndexes();
  console.log(`${model.modelName}:`, result);
}

await disconnectDatabase();
