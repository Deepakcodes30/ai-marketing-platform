// Razorpay (https://razorpay.com/docs/api/). Orders are created on the server; the browser pays with Razorpay Checkout; the result is confirmed twice, by the browser's
// signed callback (instant) and by Razorpay's signed webhook (reliable). Both end in the same idempotent settlement, so whichever arrives first wins and the other is a no-op.
const crypto = require('crypto');
const axios = require('axios');
const env = require('../../config/env');
const AppError = require('../../errors/AppError');

const eq = (a, b) => { const x = Buffer.from(a); const y = Buffer.from(String(b || '')); return x.length === y.length && crypto.timingSafeEqual(x, y); };
const hmac = (secret, data) => crypto.createHmac('sha256', secret).update(data).digest('hex');

module.exports = {
  name: 'razorpay',
  async createOrder({ amountPaise, currency, receipt, notes }) {
    const { razorpayKeyId, razorpayKeySecret } = env.payments;
    if (!razorpayKeyId || !razorpayKeySecret) throw new AppError('Payments are not configured.', 503, 'PAYMENTS_NOT_CONFIGURED');
    try {
      const r = await axios.post('https://api.razorpay.com/v1/orders', { amount: amountPaise, currency, receipt: String(receipt).slice(0, 40), notes }, { auth: { username: razorpayKeyId, password: razorpayKeySecret }, timeout: 15000 });
      return { providerOrderId: r.data.id, checkout: { provider: 'razorpay', key: razorpayKeyId, orderId: r.data.id, amount: amountPaise, currency } };
    } catch (err) {
      // never pass the provider's message through (it can echo request details)
      const httpStatus = err && err.response ? err.response.status : null;
      console.error(JSON.stringify({ event: 'payment_order_failed', provider: 'razorpay', httpStatus }));
      throw new AppError('We could not start the payment. Please try again.', 502, 'PAYMENT_PROVIDER_ERROR');
    }
  },
  // What Razorpay says it took in a time window: [{ providerPaymentId, orderId, amountPaise, status: 'captured'|'failed'|'authorized'|..., refundedPaise }]. Read-only.
  async listPayments({ from, to }) {
    const { razorpayKeyId, razorpayKeySecret } = env.payments;
    if (!razorpayKeyId || !razorpayKeySecret) throw new AppError('Payments are not configured.', 503, 'PAYMENTS_NOT_CONFIGURED');
    const out = [];
    try {
      for (let skip = 0; skip < 5000; skip += 100) { // 50 pages of 100 is the most one check reads
        const r = await axios.get('https://api.razorpay.com/v1/payments', { params: { from: Math.floor(from.getTime() / 1000), to: Math.floor(to.getTime() / 1000), count: 100, skip }, auth: { username: razorpayKeyId, password: razorpayKeySecret }, timeout: 20000 });
        const items = (r.data && r.data.items) || [];
        for (const p of items) out.push({ providerPaymentId: p.id, orderId: p.order_id || null, amountPaise: p.amount, status: p.status, refundedPaise: Number.isInteger(p.amount_refunded) ? p.amount_refunded : 0 });
        if (items.length < 100) return out;
      }
      throw new AppError('Too many payments in that window to check at once. Use a shorter window.', 422, 'VALIDATION_ERROR');
    } catch (err) {
      if (err instanceof AppError) throw err;
      const httpStatus = err && err.response ? err.response.status : null;
      console.error(JSON.stringify({ event: 'payment_list_failed', provider: 'razorpay', httpStatus }));
      throw new AppError('Could not read payments from the provider.', 502, 'PAYMENT_PROVIDER_ERROR');
    }
  },
  verifyCheckout({ orderId, paymentId, signature }) {
    return !!env.payments.razorpayKeySecret && eq(hmac(env.payments.razorpayKeySecret, `${orderId}|${paymentId}`), signature);
  },
  parseWebhook(raw, headers) {
    const secret = env.payments.razorpayWebhookSecret;
    if (!secret || !eq(hmac(secret, raw), headers['x-razorpay-signature'])) return null;
    const body = JSON.parse(raw.toString('utf8'));
    const pay = body.payload && body.payload.payment && body.payload.payment.entity;
    const ref = body.payload && body.payload.refund && body.payload.refund.entity;
    const id = headers['x-razorpay-event-id'] || null;
    const map = { 'payment.captured': 'payment.captured', 'order.paid': 'payment.captured', 'payment.failed': 'payment.failed', 'refund.processed': 'payment.refunded' };
    return {
      id, type: map[body.event] || body.event,
      orderId: pay ? pay.order_id : null,
      paymentId: pay ? pay.id : (ref ? ref.payment_id : null),
      amountPaise: pay ? pay.amount : null,
      refundAmountPaise: ref && Number.isInteger(ref.amount) ? ref.amount : null,
    };
  },
};
