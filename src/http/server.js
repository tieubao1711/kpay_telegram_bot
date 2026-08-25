import express from 'express';
import { processKpayCallback, OrderValidationError } from '../modules/orders/order.service.js';
import { logger } from '../utils/logger.js';

export function createHttpServer({ config, bot }) {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '256kb' }));
  app.use(express.urlencoded({ extended: false, limit: '256kb' }));

  app.get('/healthz', (_req, res) => res.json({ ok: true }));

  app.post('/webhooks/kpay', async (req, res) => {
    try {
      const result = await processKpayCallback(req.body, config);
      res.type('text/plain').send('success');
      if (result.transitioned && result.order) {
        bot.notifyPaidOrder(result.order).catch((error) => {
          logger.error('failed to notify paid order', { error, outTradeNo: result.order.outTradeNo });
        });
      }
    } catch (error) {
      const status = error instanceof OrderValidationError ? 400 : 500;
      logger.error('kpay callback failed', {
        error,
        outTradeNo: String(req.body?.outTradeNo || ''),
      });
      res.status(status).type('text/plain').send('failed');
    }
  });

  app.use((_req, res) => res.status(404).json({ error: 'Not found' }));
  return app;
}
