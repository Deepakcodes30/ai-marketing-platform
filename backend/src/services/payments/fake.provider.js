// A stand-in payment provider for tests and local development. It never talks to anyone and signs with a fixed key, so it must never be used for real money:
// the server refuses PAYMENT_PROVIDER=fake in production.
const crypto = require('crypto');

const KEY = 'fake-provider-signing-key';
const hmac = (data) => crypto.createHmac('sha256', KEY).update(data).digest('hex');
let n = 0;
const orders = {}; // orderId -> amountPaise, so a default 'captured' answer matches the order

module.exports = {
  name: 'fake',
  async createOrder({ amountPaise, currency, receipt }) {
    n += 1;
    const id = `order_fake_${Date.now().toString(36)}_${n}`;
    orders[id] = amountPaise;
    return { providerOrderId: id, checkout: { provider: 'fake', orderId: id, amount: amountPaise, currency, receipt } };
  },
  // what the provider "has on record" for reconciliation tests: set module.exports.remote to an array of the same shape the real provider returns
  remote: [],
  // optional per-item capturedAt (Date) lets tests exercise windowing; module.exports.pageLimit simulates the provider's cap (more than that in a window -> WINDOW_TRUNCATED)
  pageLimit: Infinity,
  async listPayments({ from, to } = {}) {
    const items = module.exports.remote.filter((r) => !r.capturedAt || !from || (r.capturedAt >= from && r.capturedAt < to));
    if (items.length > module.exports.pageLimit) throw new (require('../../errors/AppError'))('Too many payments in that window to check at once.', 422, 'WINDOW_TRUNCATED');
    return items;
  },
  // what the provider says about one payment. Tests set module.exports.paymentStatus[paymentId] = { status, amountPaise, orderId } to simulate authorized / other-order / other-amount;
  // otherwise it answers 'captured' for the hinted order at the order's own amount.
  paymentStatus: {},
  async fetchPayment(paymentId, hint = {}) {
    const set = module.exports.paymentStatus[paymentId];
    if (set && set.throws) throw new (require('../../errors/AppError'))('We could not confirm the payment with the provider yet.', 502, 'PAYMENT_PROVIDER_ERROR');
    return { providerPaymentId: paymentId, orderId: hint.orderId || null, amountPaise: orders[hint.orderId] ?? null, currency: 'INR', status: 'captured', ...(set || {}) };
  },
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
