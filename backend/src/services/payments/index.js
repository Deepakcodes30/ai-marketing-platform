const env = require('../../config/env');
const AppError = require('../../errors/AppError');

// The provider named by PAYMENT_PROVIDER. Everything else talks to this interface, so another provider (or another country) is one new file:
//   createOrder({ amountPaise, currency, receipt, notes }) -> { providerOrderId, checkout }       checkout = what the browser needs to open the payment
//   verifyCheckout({ orderId, paymentId, signature }) -> boolean                                  the browser's signed callback
//   listPayments({ from, to }) -> [{ providerPaymentId, orderId, amountPaise, status, refundedPaise }]   read-only, for reconciliation
//   parseWebhook(rawBody, headers) -> null (bad signature) | { id, type, orderId, paymentId, amountPaise }
const get = (name = env.payments.provider) => {
  if (name === 'razorpay') return require('./razorpay.provider');
  if (name === 'fake') {
    if (env.nodeEnv === 'production') throw new AppError('The fake payment provider cannot be used in production.', 503, 'PAYMENTS_NOT_CONFIGURED');
    return require('./fake.provider');
  }
  throw new AppError('Payments are not available yet.', 503, 'PAYMENTS_NOT_CONFIGURED');
};

module.exports = { get };
