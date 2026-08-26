import 'dotenv/config';

function integer(name, fallback, { min = 0 } = {}) {
  const raw = process.env[name];
  const value = raw === undefined || raw === '' ? fallback : Number(raw);
  if (!Number.isSafeInteger(value) || value < min) {
    throw new Error(`${name} must be an integer >= ${min}`);
  }
  return value;
}

function required(name) {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Missing required environment variable: ${name}`);
  return value;
}

function optionalUrl(name) {
  const value = process.env[name]?.trim();
  if (!value) return '';
  return value.replace(/\/+$/, '');
}

export function loadConfig() {
  const minDepositAmount = integer('MIN_DEPOSIT_AMOUNT', 10_000, { min: 1 });
  const maxDepositAmount = integer('MAX_DEPOSIT_AMOUNT', 50_000_000, { min: 1 });
  if (maxDepositAmount < minDepositAmount) {
    throw new Error('MAX_DEPOSIT_AMOUNT must be >= MIN_DEPOSIT_AMOUNT');
  }
  const appPublicUrl = optionalUrl('APP_PUBLIC_URL');
  const minPayoutAmount = integer('MIN_PAYOUT_AMOUNT', 100_000, { min: 1 });
  const maxPayoutAmount = integer('MAX_PAYOUT_AMOUNT', 300_000_000, { min: 1 });
  if (maxPayoutAmount < minPayoutAmount) {
    throw new Error('MAX_PAYOUT_AMOUNT must be >= MIN_PAYOUT_AMOUNT');
  }

  const config = {
    nodeEnv: process.env.NODE_ENV || 'development',
    port: integer('PORT', 3000, { min: 1 }),
    mongodbUri: required('MONGODB_URI'),
    telegram: {
      token: required('TELEGRAM_BOT_TOKEN'),
      adminIds: new Set(
        (process.env.ADMIN_TELEGRAM_IDS || '')
          .split(',')
          .map((value) => value.trim())
          .filter(Boolean),
      ),
    },
    kpay: {
      baseUrl: optionalUrl('KPAY_BASE_URL') || 'https://channel.kpayvn.com',
      merchantNo: required('KPAY_MERCHANT_NO'),
      key: required('KPAY_KEY'),
      notifyUrl:
        process.env.KPAY_NOTIFY_URL?.trim() || '',
      redirectUrl: process.env.KPAY_REDIRECT_URL?.trim() || '',
      defaultType: process.env.DEFAULT_PAYMENT_TYPE?.trim() || 'bank_qr',
      defaultBankCode: process.env.DEFAULT_BANK_CODE?.trim() || '',
      timeoutMs: integer('KPAY_TIMEOUT_MS', 15_000, { min: 1000 }),
    },
    limits: {
      minDepositAmount,
      maxDepositAmount,
      orderExpireMinutes: integer('ORDER_EXPIRE_MINUTES', 15, { min: 1 }),
      createOrderCooldownSeconds: integer('CREATE_ORDER_COOLDOWN_SECONDS', 10, { min: 0 }),
    },
    payout: {
      appPublicUrl,
      notifyUrl:
        process.env.KPAY_PAYOUT_NOTIFY_URL?.trim() ||
        (appPublicUrl ? `${appPublicUrl}/webhooks/kpay-payout` : ''),
      otpSecret: process.env.PAYOUT_OTP_SECRET?.trim() || '',
      minAmount: minPayoutAmount,
      maxAmount: maxPayoutAmount,
      formExpireMinutes: integer('PAYOUT_FORM_EXPIRE_MINUTES', 10, { min: 1 }),
      otpExpireMinutes: integer('PAYOUT_OTP_EXPIRE_MINUTES', 5, { min: 1 }),
      otpMaxAttempts: integer('PAYOUT_OTP_MAX_ATTEMPTS', 5, { min: 1 }),
      otpMaxSends: integer('PAYOUT_OTP_MAX_SENDS', 3, { min: 1 }),
      otpResendSeconds: integer('PAYOUT_OTP_RESEND_SECONDS', 60, { min: 1 }),
    },
  };

  config.payout.enabled = Boolean(
    config.payout.appPublicUrl.startsWith('https://') &&
      config.payout.notifyUrl.startsWith('https://') &&
      config.payout.otpSecret.length >= 32,
  );

  return config;
}
