import { createBot } from './bot/bot.js';
import { connectDatabase, disconnectDatabase } from './config/database.js';
import { KpayClient } from './modules/kpay/kpay.client.js';
import { createHttpServer } from './http/server.js';
import { startReconcileJob } from './jobs/reconcile-orders.js';
import { logger } from './utils/logger.js';

export async function startApp(config) {
  await connectDatabase(config.mongodbUri, { production: config.nodeEnv === 'production' });
  logger.info('mongodb connected');

  const kpay = new KpayClient(config.kpay);
  const bot = createBot({ config, kpay });
  const app = createHttpServer({ config, bot, kpay });
  let server;
  try {
    server = await new Promise((resolve, reject) => {
      const instance = app.listen(config.port, () => resolve(instance));
      instance.once('error', reject);
    });
    logger.info('http server started', { port: config.port });

    await bot.telegram.deleteWebhook();
    await bot.telegram.getMe();
    void bot.launch({ dropPendingUpdates: false }).catch((error) => {
      logger.error('telegram long polling stopped unexpectedly', { error });
    });
    logger.info('telegram long polling started');

    await bot.telegram.setMyCommands([
      { command: 'naptien', description: 'Tạo đơn nạp tiền, ví dụ /naptien 50000' },
      { command: 'kiemtra', description: 'Kiểm tra trạng thái đơn' },
      { command: 'lichsu', description: 'Xem 10 đơn gần nhất' },
      { command: 'help', description: 'Xem hướng dẫn' },
      { command: 'ruttien', description: 'Tạo link payout có OTP (admin)' },
      { command: 'kiemtrarut', description: 'Kiểm tra payout (admin)' },
    ]);
  } catch (error) {
    try {
      bot.stop('startup failure');
    } catch {
      // Bot may not have started yet.
    }
    if (server) await new Promise((resolve) => server.close(resolve));
    await disconnectDatabase();
    throw error;
  }

  const stopReconcile = startReconcileJob({ kpay, bot });
  let stopping = false;
  const stop = async (signal = 'shutdown') => {
    if (stopping) return;
    stopping = true;
    logger.info('stopping application', { signal });
    stopReconcile();
    try {
      bot.stop(signal);
    } catch {
      // Webhook mode has no polling loop to stop.
    }
    await new Promise((resolve) => server.close(resolve));
    await disconnectDatabase();
  };

  return { app, bot, server, stop };
}
