import mongoose from 'mongoose';

export async function connectDatabase(uri, { production = false } = {}) {
  mongoose.set('strictQuery', true);
  mongoose.set('autoIndex', !production);
  await mongoose.connect(uri, {
    serverSelectionTimeoutMS: 10_000,
    maxPoolSize: 20,
  });
  return mongoose.connection;
}

export async function disconnectDatabase() {
  await mongoose.disconnect();
}

