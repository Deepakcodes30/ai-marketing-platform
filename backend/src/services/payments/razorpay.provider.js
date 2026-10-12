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
