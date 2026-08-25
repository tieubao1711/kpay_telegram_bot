import { escapeHtml, formatDate, formatVnd } from '../utils/format.js';

const statusLabels = {
  creating: 'Đang tạo',
  pending: 'Chờ thanh toán',
  paid: 'Đã thanh toán',
  failed: 'Thất bại',
  expired: 'Hết hạn',
};

export function helpMessage({ admin = false } = {}) {
  const lines = [
    '<b>KPay Bot</b>',
    '',
    '/naptien 50000 - Tạo đơn nạp tiền',
    '/kiemtra KP... - Kiểm tra một đơn',
    '/lichsu - Xem 10 đơn gần nhất',
    '/help - Xem hướng dẫn',
  ];
  if (admin) {
    lines.push(
      '',
      '<b>Lệnh quản trị</b>',
      '/donhang KP... - Tra cứu đơn',
      '/dangcho - Các đơn đang chờ',
      '/thanhcong - Các đơn thành công gần đây',
      '/doanhthu - Doanh thu hôm nay',
      '/sodukpay - Số dư merchant',
      '/kenh - Trạng thái kênh',
      '/khoa TELEGRAM_ID',
      '/mokhoa TELEGRAM_ID',
    );
  }
  return lines.join('\n');
}

export function orderMessage(order, { includePaymentUrl = false } = {}) {
  const lines = [
    '<b>Thông tin đơn hàng</b>',
    '',
    `Mã đơn: <code>${escapeHtml(order.outTradeNo)}</code>`,
    `Số tiền: <b>${formatVnd(order.amount)}</b>`,
    `Trạng thái: <b>${statusLabels[order.status] || escapeHtml(order.status)}</b>`,
    `Tạo lúc: ${formatDate(order.createdAt)}`,
  ];
  if (includePaymentUrl && order.paymentUrl) {
    lines.push('', 'Thanh toán tại:', escapeHtml(order.paymentUrl), '', `Hết hạn: ${formatDate(order.expiresAt)}`);
  }
  return lines.join('\n');
}

export function paidMessage(order) {
  return [
    '<b>Thanh toán thành công</b>',
    '',
    `Mã đơn: <code>${escapeHtml(order.outTradeNo)}</code>`,
    `Số tiền: <b>${formatVnd(order.amount)}</b>`,
    `Thời gian: ${formatDate(order.paidAt || new Date())}`,
  ].join('\n');
}

export function orderListMessage(title, orders) {
  if (!orders.length) return `${title}\n\nKhông có dữ liệu.`;
  return [
    `<b>${escapeHtml(title)}</b>`,
    '',
    ...orders.map(
      (order) =>
        `<code>${escapeHtml(order.outTradeNo)}</code> | ${formatVnd(order.amount)} | ${statusLabels[order.status] || order.status}`,
    ),
  ].join('\n');
}

