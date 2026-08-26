import express from 'express';
import { processKpayCallback, OrderValidationError } from '../modules/orders/order.service.js';
import {
  cancelIssuedPayoutOtp,
  confirmPayoutOtp,
  getPayoutFormSession,
  issuePayoutOtp,
  processPayoutCallback,
  PayoutSubmissionError,
  PayoutValidationError,
} from '../modules/payouts/payout.service.js';
import { logger } from '../utils/logger.js';
import {
  renderClosedForm,
  renderOtpForm,
  renderPayoutForm,
  renderPayoutResult,
} from './payout-form.js';

export function createHttpServer({ config, bot, kpay }) {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '256kb' }));
  app.use(express.urlencoded({ extended: false, limit: '256kb' }));

  app.get('/healthz', (_req, res) => res.json({ ok: true }));

  const secureFormResponse = (_req, res, next) => {
    res.set({
      'Cache-Control': 'no-store, max-age=0',
      Pragma: 'no-cache',
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
      'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
    });
    next();
  };

  app.use('/payout', secureFormResponse);

  app.get('/payout/:token', async (req, res) => {
    try {
      const session = await getPayoutFormSession(req.params.token);
      if (!session) {
        const result = renderClosedForm('Link không tồn tại.', 404);
        return res.status(result.statusCode).type('html').send(result.html);
      }
      if (session.status === 'otp_sent') {
        return res.type('html').send(renderOtpForm({ token: req.params.token, session }));
      }
      if (session.status !== 'draft') {
        const result = renderClosedForm('Link đã hết hạn, bị khóa hoặc đã được sử dụng.');
        return res.status(result.statusCode).type('html').send(result.html);
      }
      return res.type('html').send(
        renderPayoutForm({ token: req.params.token, limits: config.payout }),
      );
    } catch (error) {
      logger.error('render payout form failed', { error });
      const result = renderClosedForm('Không thể mở form lúc này.', 500);
      return res.status(result.statusCode).type('html').send(result.html);
    }
  });

  app.post('/payout/:token/request-otp', async (req, res) => {
    try {
      const { session, otp } = await issuePayoutOtp({
        token: req.params.token,
        input: req.body,
        config,
      });
      try {
        await bot.notifyPayoutOtp(session, otp);
      } catch (error) {
        await cancelIssuedPayoutOtp(session._id);
        logger.error('send payout otp to Telegram failed', { error });
        return res.status(502).type('html').send(
          renderPayoutForm({
            token: req.params.token,
            error: 'Không gửi được OTP về Telegram. Vui lòng thử lại.',
            values: req.body,
            limits: config.payout,
          }),
        );
      }
      return res.type('html').send(renderOtpForm({ token: req.params.token, session }));
    } catch (error) {
      logger.error('issue payout otp failed', { error });
      if (error instanceof PayoutValidationError) {
        const session = await getPayoutFormSession(req.params.token);
        if (!session) {
          const result = renderClosedForm(error.message, error.statusCode);
          return res.status(result.statusCode).type('html').send(result.html);
        }
        if (session?.status === 'otp_sent') {
          return res.status(error.statusCode).type('html').send(
            renderOtpForm({ token: req.params.token, session, error: error.message }),
          );
        }
        return res.status(error.statusCode).type('html').send(
          renderPayoutForm({
            token: req.params.token,
            error: error.message,
            values: req.body,
            limits: config.payout,
          }),
        );
      }
      const result = renderClosedForm('Không thể gửi OTP lúc này.', 500);
      return res.status(500).type('html').send(result.html);
    }
  });

  app.post('/payout/:token/confirm', async (req, res) => {
    try {
      const payout = await confirmPayoutOtp({
        token: req.params.token,
        otp: req.body.otp,
        config,
        kpay,
      });
      const notify = ['success', 'failed'].includes(payout.status)
        ? bot.notifyPayoutResult(payout)
        : bot.notifyPayoutSubmitted(payout);
      await notify.catch((error) => {
        logger.error('notify payout submission failed', { error, outTradeNo: payout.outTradeNo });
      });
      return res.type('html').send(renderPayoutResult({ payout }));
    } catch (error) {
      logger.error('confirm payout otp failed', { error });
      if (error instanceof PayoutSubmissionError) {
        await bot.notifyPayoutUncertain(error.payout, error.message).catch(() => {});
        return res.status(502).type('html').send(
          renderPayoutResult({ payout: error.payout, error: error.message }),
        );
      }
      if (error instanceof PayoutValidationError) {
        const session = await getPayoutFormSession(req.params.token);
        if (session?.status === 'otp_sent') {
          return res.status(error.statusCode).type('html').send(
            renderOtpForm({ token: req.params.token, session, error: error.message }),
          );
        }
        const result = renderClosedForm(error.message, error.statusCode);
        return res.status(result.statusCode).type('html').send(result.html);
      }
      const result = renderClosedForm('Không thể xác nhận payout lúc này.', 500);
      return res.status(500).type('html').send(result.html);
    }
  });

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

  app.post('/webhooks/kpay-payout', async (req, res) => {
    try {
      const result = await processPayoutCallback(req.body, { config, kpay });
      res.type('text/plain').send('success');
      if (result.transitioned) {
        bot.notifyPayoutResult(result.payout).catch((error) => {
          logger.error('failed to notify payout result', { error, outTradeNo: result.payout.outTradeNo });
        });
      }
    } catch (error) {
      const status = error instanceof PayoutValidationError ? error.statusCode : 500;
      logger.error('kpay payout callback failed', {
        error,
        outTradeNo: String(req.body?.outTradeNo || ''),
      });
      res.status(status).type('text/plain').send('failed');
    }
  });

  app.use((_req, res) => res.status(404).json({ error: 'Not found' }));
  return app;
}
