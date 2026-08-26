import { Telegraf } from 'telegraf';
import { KpayError } from '../modules/kpay/kpay.client.js';
import { Order } from '../modules/orders/order.model.js';
import {
  createDepositOrder,
  OrderValidationError,
  refreshOrderFromKpay,
} from '../modules/orders/order.service.js';
import { Payout } from '../modules/payouts/payout.model.js';
import {
  createPayoutFormSession,
  refreshPayoutFromKpay,
} from '../modules/payouts/payout.service.js';
import { setUserStatus, upsertTelegramUser } from '../modules/users/user.service.js';
import { commandArgument, parseDepositAmount } from '../utils/commands.js';
import { escapeHtml, formatVnd } from '../utils/format.js';
import { logger } from '../utils/logger.js';
import {
  helpMessage,
  orderListMessage,
  orderMessage,
  paidMessage,
  payoutListMessage,
  payoutMessage,
} from './messages.js';

function isAdmin(ctx, config) {
  return config.telegram.adminIds.has(String(ctx.from?.id));
}

function adminOnly(config, handler) {
  return async (ctx) => {
    if (!isAdmin(ctx, config)) return ctx.reply('Bạn không có quyền sử dụng lệnh này.');
    return handler(ctx);
  };
}

async function replyHtml(ctx, message) {
  return ctx.reply(message, { parse_mode: 'HTML', link_preview_options: { is_disabled: true } });
}

function vietnamDayStart() {
  const now = new Date();
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const value = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return new Date(`${value.year}-${value.month}-${value.day}T00:00:00+07:00`);
}

export function createBot({ config, kpay }) {
  const bot = new Telegraf(config.telegram.token);

  bot.use(async (ctx, next) => {
    if (!ctx.from) return next();
    const user = await upsertTelegramUser(ctx.from, config.telegram.adminIds);
    ctx.state.user = user;
    if (user.status === 'blocked' && !isAdmin(ctx, config)) {
      return ctx.reply('Tài khoản của bạn đã bị khóa.');
    }
    return next();
  });

  bot.start((ctx) => replyHtml(ctx, helpMessage({ admin: isAdmin(ctx, config) })));
  bot.help((ctx) => replyHtml(ctx, helpMessage({ admin: isAdmin(ctx, config) })));

  bot.command('naptien', async (ctx) => {
    const parsed = parseDepositAmount(ctx.message.text, config.limits);
    if (!parsed.ok) return ctx.reply(parsed.message);
    const waiting = await ctx.reply('Đang tạo đơn thanh toán...');
    try {
      const order = await createDepositOrder({
        telegramUserId: String(ctx.from.id),
        chatId: String(ctx.chat.id),
        amount: parsed.amount,
        config,
        kpay,
      });
      await ctx.telegram.deleteMessage(ctx.chat.id, waiting.message_id).catch(() => {});
      return replyHtml(ctx, orderMessage(order, { includePaymentUrl: true }));
    } catch (error) {
      await ctx.telegram.deleteMessage(ctx.chat.id, waiting.message_id).catch(() => {});
      logger.error('create order failed', { error, telegramUserId: String(ctx.from.id) });
      const message =
        error instanceof OrderValidationError
          ? error.message
          : isAdmin(ctx, config) && error instanceof KpayError
            ? `KPay từ chối yêu cầu: ${error.message}${error.code ? ` [${error.code}]` : ''}`
            : 'Không thể tạo đơn lúc này. Vui lòng thử lại sau.';
      return ctx.reply(message);
    }
  });

  bot.command('kiemtra', async (ctx) => {
    const outTradeNo = commandArgument(ctx.message.text, 'kiemtra');
    if (!outTradeNo) return ctx.reply('Cú pháp: /kiemtra KP123456789');
    const query = { outTradeNo };
    if (!isAdmin(ctx, config)) query.telegramUserId = String(ctx.from.id);
    const order = await Order.findOne(query);
    if (!order) return ctx.reply('Không tìm thấy đơn hàng.');
    try {
      if (order.status === 'pending') await refreshOrderFromKpay(order, kpay);
      const current = await Order.findById(order._id);
      return replyHtml(ctx, orderMessage(current, { includePaymentUrl: current.status === 'pending' }));
    } catch (error) {
      logger.error('check order failed', { error, outTradeNo });
      return replyHtml(ctx, `${orderMessage(order)}\n\nKhông thể kết nối KPay để làm mới trạng thái.`);
    }
  });

  bot.command('lichsu', async (ctx) => {
    const orders = await Order.find({ telegramUserId: String(ctx.from.id) }).sort({ createdAt: -1 }).limit(10).lean();
    return replyHtml(ctx, orderListMessage('10 đơn gần nhất', orders));
  });

  bot.command(
    'ruttien',
    adminOnly(config, async (ctx) => {
      if (ctx.chat?.type !== 'private') {
        return ctx.reply('Vì lý do bảo mật, chỉ dùng /ruttien trong chat riêng với bot.');
      }
      if (!config.payout.enabled) {
        return ctx.reply(
          'Payout chưa được cấu hình. Cần APP_PUBLIC_URL HTTPS và PAYOUT_OTP_SECRET tối thiểu 32 ký tự.',
        );
      }
      const form = await createPayoutFormSession({
        telegramUserId: String(ctx.from.id),
        chatId: String(ctx.chat.id),
        config,
      });
      return replyHtml(
        ctx,
        [
          '<b>Link rút tiền dùng một lần</b>',
          '',
          escapeHtml(form.url),
          '',
          `Link hết hạn sau ${config.payout.formExpireMinutes} phút. OTP chỉ gửi vào cuộc trò chuyện này.`,
          'Không chuyển tiếp link hoặc OTP cho người khác.',
        ].join('\n'),
      );
    }),
  );

  bot.command(
    'kiemtrarut',
    adminOnly(config, async (ctx) => {
      const outTradeNo = commandArgument(ctx.message.text, 'kiemtrarut');
      if (!outTradeNo) return ctx.reply('Cú pháp: /kiemtrarut PO123456789');
      const payout = await Payout.findOne({ outTradeNo });
      if (!payout) return ctx.reply('Không tìm thấy lệnh payout.');
      if (['processing', 'unknown'].includes(payout.status)) {
        try {
          await refreshPayoutFromKpay(payout, kpay);
        } catch (error) {
          logger.error('check payout failed', { error, outTradeNo });
        }
      }
      const current = await Payout.findById(payout._id);
      return replyHtml(ctx, payoutMessage(current));
    }),
  );

  bot.command(
    'lichsurut',
    adminOnly(config, async (ctx) => {
      const payouts = await Payout.find({}).sort({ createdAt: -1 }).limit(20).lean();
      return replyHtml(ctx, payoutListMessage('20 lệnh payout gần nhất', payouts));
    }),
  );

  bot.command(
    'donhang',
    adminOnly(config, async (ctx) => {
      const outTradeNo = commandArgument(ctx.message.text, 'donhang');
      if (!outTradeNo) return ctx.reply('Cú pháp: /donhang KP123456789');
      const order = await Order.findOne({ outTradeNo });
      return order ? replyHtml(ctx, orderMessage(order, { includePaymentUrl: true })) : ctx.reply('Không tìm thấy đơn.');
    }),
  );

  bot.command(
    'dangcho',
    adminOnly(config, async (ctx) => {
      const orders = await Order.find({ status: 'pending' }).sort({ createdAt: -1 }).limit(20).lean();
      return replyHtml(ctx, orderListMessage('Đơn đang chờ', orders));
    }),
  );

  bot.command(
    'thanhcong',
    adminOnly(config, async (ctx) => {
      const orders = await Order.find({ status: 'paid' }).sort({ paidAt: -1 }).limit(20).lean();
      return replyHtml(ctx, orderListMessage('Đơn thành công gần đây', orders));
    }),
  );

  bot.command(
    'doanhthu',
    adminOnly(config, async (ctx) => {
      const [result] = await Order.aggregate([
        { $match: { status: 'paid', paidAt: { $gte: vietnamDayStart() } } },
        { $group: { _id: null, total: { $sum: '$amount' }, count: { $sum: 1 } } },
      ]);
      return replyHtml(
        ctx,
        `<b>Doanh thu hôm nay</b>\n\nSố đơn: ${result?.count || 0}\nTổng tiền: <b>${formatVnd(result?.total || 0)}</b>`,
      );
    }),
  );

  bot.command(
    'sodukpay',
    adminOnly(config, async (ctx) => {
      const response = await kpay.getBalance();
      return replyHtml(ctx, `<b>Số dư KPay</b>\n\n${formatVnd(Number(response.data?.allBalance || 0))}`);
    }),
  );

  bot.command(
    'kenh',
    adminOnly(config, async (ctx) => {
      const response = await kpay.getChannelStatus();
      const channels = Array.isArray(response.data) ? response.data : [];
      const lines = channels.map((item) => `${escapeHtml(item.type)}: ${Number(item.isOpen ?? item.status) === 1 ? 'mở' : 'đóng'}`);
      return replyHtml(ctx, `<b>Trạng thái kênh</b>\n\n${lines.join('\n') || 'Không có dữ liệu.'}`);
    }),
  );

  for (const [command, status] of [
    ['khoa', 'blocked'],
    ['mokhoa', 'active'],
  ]) {
    bot.command(
      command,
      adminOnly(config, async (ctx) => {
        const telegramUserId = commandArgument(ctx.message.text, command);
        if (!/^\d+$/.test(telegramUserId)) return ctx.reply(`Cú pháp: /${command} TELEGRAM_ID`);
        const user = await setUserStatus(telegramUserId, status);
        return ctx.reply(user ? `Đã cập nhật ${telegramUserId}: ${status}.` : 'Không tìm thấy người dùng.');
      }),
    );
  }

  bot.catch((error, ctx) => {
    logger.error('telegram handler failed', { error, updateId: ctx.update?.update_id });
    return ctx.reply('Có lỗi xảy ra. Vui lòng thử lại sau.').catch(() => {});
  });

  bot.notifyPaidOrder = async (order) => {
    await bot.telegram.sendMessage(order.chatId, paidMessage(order), { parse_mode: 'HTML' });
  };
  bot.notifyPayoutOtp = async (session, otp) => {
    await bot.telegram.sendMessage(
      session.chatId,
      [
        '<b>OTP xác nhận payout</b>',
        '',
        `Mã OTP: <code>${otp}</code>`,
        `Ngân hàng: ${escapeHtml(session.bankCode)}`,
        `Tài khoản: <code>${escapeHtml(session.bankCardNumber)}</code>`,
        `Người nhận: ${escapeHtml(session.username)}`,
        `Số tiền: <b>${formatVnd(session.amount)}</b>`,
        '',
        `OTP hết hạn sau ${config.payout.otpExpireMinutes} phút. Không chia sẻ mã này.`,
      ].join('\n'),
      { parse_mode: 'HTML' },
    );
  };
  bot.notifyPayoutSubmitted = async (payout) => {
    await bot.telegram.sendMessage(
      payout.telegramUserId,
      `${payoutMessage(payout)}\n\nKPay đã tiếp nhận; chờ callback kết quả cuối cùng.`,
      { parse_mode: 'HTML' },
    );
  };
  bot.notifyPayoutUncertain = async (payout, message) => {
    await bot.telegram.sendMessage(
      payout.telegramUserId,
      `${payoutMessage(payout)}\n\n<b>Cảnh báo:</b> ${escapeHtml(message)}`,
      { parse_mode: 'HTML' },
    );
  };
  bot.notifyPayoutResult = async (payout) => {
    await bot.telegram.sendMessage(payout.telegramUserId, payoutMessage(payout), {
      parse_mode: 'HTML',
    });
  };
  return bot;
}
