// A stand-in payment provider for tests and local development. It never talks to anyone and signs with a fixed key, so it must never be used for real money:
// the server refuses PAYMENT_PROVIDER=fake in production.
const crypto = require('crypto');

const KEY = 'fake-provider-signing-key';
const hmac = (data) => crypto.createHmac('sha256', KEY).update(data).digest('hex');
let n = 0;

module.exports = {
  name: 'fake',
  async createOrder({ amountPaise, currency, receipt }) {
    n += 1;
    const id = `order_fake_${Date.now().toString(36)}_${n}`;
    return { providerOrderId: id, checkout: { provider: 'fake', orderId: id, amount: amountPaise, currency, receipt } };
  },
  // what the provider "has on record" for reconciliation tests: set module.exports.remote to an array of the same shape the real provider returns
  remote: [],
  async listPayments() { return module.exports.remote.slice(); },
  // what the browser sends back after paying
  checkoutSignature: ({ orderId, paymentId }) => hmac(`${orderId}|${paymentId}`),
  verifyCheckout({ orderId, paymentId, signature }) {
    const want = Buffer.from(hmac(`${orderId}|${paymentId}`));
    const got = Buffer.from(String(signature || ''));
    return want.length === got.length && crypto.timingSafeEqual(want, got);
  },
  // webhooks: the raw body signed with the key
  signWebhook: (raw) => hmac(raw),
  parseWebhook(raw, headers) {
    const want = Buffer.from(hmac(raw));
    const got = Buffer.from(String(headers['x-fake-signature'] || ''));
    if (want.length !== got.length || !crypto.timingSafeEqual(want, got)) return null;
    return normalize(JSON.parse(raw.toString('utf8')));
  },
};

// { id, type: 'payment.captured'|'payment.failed'|'payment.refunded', orderId, paymentId, amountPaise, refundAmountPaise }
const normalize = (e) => ({ id: e.id, type: e.type, orderId: e.orderId, paymentId: e.paymentId, amountPaise: e.amountPaise, refundAmountPaise: Number.isInteger(e.refundAmountPaise) ? e.refundAmountPaise : null });
module.exports.normalize = normalize;
