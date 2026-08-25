import { Order } from '../modules/orders/order.model.js';
import { refreshOrderFromKpay } from '../modules/orders/order.service.js';
import { logger } from '../utils/logger.js';

export function startReconcileJob({ kpay, bot, intervalMs = 60_000 }) {
  let running = false;

  const run = async () => {
    if (running) return;
    running = true;
    try {
      const orders = await Order.find({
        status: 'pending',
        updatedAt: { $lte: new Date(Date.now() - 60_000) },
      })
        .sort({ updatedAt: 1 })
        .limit(20);

      for (const order of orders) {
        try {
          const result = await refreshOrderFromKpay(order, kpay);
          if (result.transitioned) {
            await bot.notifyPaidOrder(result.order).catch((error) => {
              logger.error('reconcile notification failed', { error, outTradeNo: order.outTradeNo });
            });
          }
        } catch (error) {
          logger.warn('reconcile order failed', { error, outTradeNo: order.outTradeNo });
        }
      }
    } finally {
      running = false;
    }
  };

  const timer = setInterval(() => void run(), intervalMs);
  timer.unref();
  return () => clearInterval(timer);
}

