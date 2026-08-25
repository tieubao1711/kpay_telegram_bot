export function commandArgument(text, command) {
  const match = String(text || '').match(new RegExp(`^/${command}(?:@[A-Za-z0-9_]+)?(?:\\s+(.+))?$`, 'i'));
  return match?.[1]?.trim() || '';
}

export function parseDepositAmount(text, limits) {
  const raw = commandArgument(text, 'naptien').replace(/[.,\s]/g, '');
  if (!/^\d+$/.test(raw)) {
    return { ok: false, message: 'Cú pháp: /naptien 50000' };
  }
  const amount = Number(raw);
  if (!Number.isSafeInteger(amount)) {
    return { ok: false, message: 'Số tiền không hợp lệ.' };
  }
  if (amount < limits.minDepositAmount || amount > limits.maxDepositAmount) {
    return {
      ok: false,
      message: `Số tiền phải từ ${formatPlain(limits.minDepositAmount)} đến ${formatPlain(limits.maxDepositAmount)} VND.`,
    };
  }
  return { ok: true, amount };
}

function formatPlain(value) {
  return new Intl.NumberFormat('vi-VN').format(value);
}

