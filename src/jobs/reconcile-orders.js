import { Order } from '../modules/orders/order.model.js';
import { refreshOrderFromKpay } from '../modules/orders/order.service.js';
import { Payout } from '../modules/payouts/payout.model.js';
import { refreshPayoutFromKpay } from '../modules/payouts/payout.service.js';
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

      const payouts = await Payout.find({
        status: { $in: ['processing', 'unknown'] },
        updatedAt: { $lte: new Date(Date.now() - 60_000) },
        createdAt: { $gte: new Date(Date.now() - 24 * 60 * 60_000) },
      })
        .sort({ updatedAt: 1 })
        .limit(20);
      for (const payout of payouts) {
        try {
          const previousStatus = payout.status;
          const current = await refreshPayoutFromKpay(payout, kpay);
          if (
            !['success', 'failed'].includes(previousStatus) &&
            ['success', 'failed'].includes(current.status)
          ) {
            await bot.notifyPayoutResult(current).catch((error) => {
              logger.error('reconcile payout notification failed', {
                error,
                outTradeNo: current.outTradeNo,
              });
            });
          }
        } catch (error) {
          logger.warn('reconcile payout failed', { error, outTradeNo: payout.outTradeNo });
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
