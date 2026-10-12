// Loads Razorpay's checkout script once, on demand (never on pages that do not sell anything), and opens the payment window for an order the SERVER created.
// The browser never decides an amount: it passes back what the server returned.
const SRC = 'https://checkout.razorpay.com/v1/checkout.js';
let loading = null;

export const loadRazorpay = () => {
  if (typeof window === 'undefined') return Promise.reject(new Error('no window'));
  if (window.Razorpay) return Promise.resolve(window.Razorpay);
  if (!loading) {
    loading = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = SRC;
      s.async = true;
      s.onload = () => (window.Razorpay ? resolve(window.Razorpay) : reject(new Error('Razorpay did not load')));
      s.onerror = () => { loading = null; s.remove(); reject(new Error('Razorpay could not be loaded')); };
      document.head.appendChild(s);
    });
  }
  return loading;
};

// Resolves { orderId, paymentId, signature } when the person pays, or rejects with { cancelled: true } when they close the window,
// or { failed: true, message } when the payment fails inside the window.
export const openCheckout = async ({ checkout, description, prefill }) => {
  const Razorpay = await loadRazorpay();
  return new Promise((resolve, reject) => {
    const rz = new Razorpay({
      key: checkout.key,
      order_id: checkout.orderId,
      amount: checkout.amount,
      currency: checkout.currency || 'INR',
      name: 'AI Marketing Platform',
      description,
      prefill: prefill || {},
      theme: { color: '#4f46e5' },
      handler: (r) => resolve({ orderId: r.razorpay_order_id, paymentId: r.razorpay_payment_id, signature: r.razorpay_signature }),
      modal: { ondismiss: () => reject({ cancelled: true }) },
    });
    if (typeof rz.on === 'function') rz.on('payment.failed', (e) => reject({ failed: true, message: e && e.error && e.error.description ? String(e.error.description) : '' }));
    rz.open();
  });
};
