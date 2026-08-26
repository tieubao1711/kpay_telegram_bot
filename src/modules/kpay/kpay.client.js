import {
  balanceSignature,
  callbackSignature,
  checkOrderSignature,
  createOrderSignature,
  createPayoutSignature,
  payoutCallbackSignature,
  payoutStatusSignature,
  signaturesEqual,
} from './kpay.signature.js';

export class KpayError extends Error {
  constructor(message, { code = '', response = null } = {}) {
    super(message);
    this.name = 'KpayError';
    this.code = code;
    this.response = response;
  }
}

export class KpayClient {
  constructor(config) {
    this.config = config;
  }

  timestamp() {
    return Math.floor(Date.now() / 1000);
  }

  async request(path, { method = 'POST', body } = {}) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.config.timeoutMs);
    try {
      const response = await fetch(`${this.config.baseUrl}${path}`, {
        method,
        headers: body ? { 'content-type': 'application/json; charset=utf-8' } : undefined,
        body: body ? JSON.stringify(body) : undefined,
        signal: controller.signal,
      });
      const text = await response.text();
      let data;
      try {
        data = text ? JSON.parse(text) : {};
      } catch {
        throw new KpayError(`KPay returned non-JSON response (HTTP ${response.status})`, {
          code: String(response.status),
          response: text.slice(0, 500),
        });
      }
      if (!response.ok || String(data.code) !== '200') {
        throw new KpayError(data.message || `KPay HTTP ${response.status}`, {
          code: String(data.code || response.status),
          response: data,
        });
      }
      return data;
    } catch (error) {
      if (error?.name === 'AbortError') throw new KpayError('KPay request timed out');
      throw error;
    } finally {
      clearTimeout(timer);
    }
  }

  async createOrder({ outTradeNo, amount }) {
    const timestamp = this.timestamp();
    const payload = {
      merchantNo: this.config.merchantNo,
      outTradeNo,
      type: this.config.defaultType,
      code: this.config.defaultBankCode,
      amount,
      timestamp,
    };
    if (this.config.notifyUrl) payload.notifyUrl = this.config.notifyUrl;
    payload.sign = createOrderSignature({ ...payload, key: this.config.key });
    if (this.config.redirectUrl) payload.redirect = this.config.redirectUrl;
    return this.request('/trade/create', { body: payload });
  }

  async checkOrder(outTradeNo) {
    const timestamp = this.timestamp();
    const payload = {
      merchantNo: this.config.merchantNo,
      outTradeNo,
      timestamp,
    };
    payload.sign = checkOrderSignature({ ...payload, key: this.config.key });
    return this.request('/trade/pay/orderInfo', { body: payload });
  }

  verifyOrderStatus(data) {
    const expected = callbackSignature({ ...data, key: this.config.key });
    return (
      String(data.merchantNo || '') === this.config.merchantNo &&
      signaturesEqual(data.sign, expected)
    );
  }

  async getBalance() {
    const timestamp = this.timestamp();
    const payload = { merchantNo: this.config.merchantNo, timestamp };
    payload.sign = balanceSignature({ ...payload, key: this.config.key });
    return this.request('/trade/balance', { body: payload });
  }

  async getChannelStatus() {
    return this.request(`/trade/channel/status/${encodeURIComponent(this.config.merchantNo)}`, {
      method: 'GET',
    });
  }

  async createPayout({ outTradeNo, bankCode, bankCardNumber, amount, username, notifyUrl }) {
    const timestamp = this.timestamp();
    const payload = {
      merchantNo: this.config.merchantNo,
      outTradeNo,
      bankCode,
      bankCardNumber,
      amount,
      timestamp,
      notifyUrl,
      username,
    };
    payload.sign = createPayoutSignature({ ...payload, key: this.config.key });
    return this.request('/trade/payout/create', { body: payload });
  }

  async checkPayout(outTradeNo) {
    const timestamp = this.timestamp();
    const payload = { merchantNo: this.config.merchantNo, outTradeNo, timestamp };
    payload.sign = checkOrderSignature({ ...payload, key: this.config.key });
    return this.request('/trade/payout/orderInfo', { body: payload });
  }

  verifyPayoutCallback(payload) {
    const expected = payoutCallbackSignature({ ...payload, key: this.config.key });
    return (
      String(payload.merchantNo || '') === this.config.merchantNo &&
      signaturesEqual(payload.sign, expected)
    );
  }

  verifyPayoutStatus(data) {
    const expected = payoutStatusSignature({ ...data, key: this.config.key });
    return (
      String(data.merchantNo || '') === this.config.merchantNo &&
      signaturesEqual(data.sign, expected)
    );
  }
}
