// Browser-facing security policy for the Next.js app. The backend's Helmet protects API responses; these headers protect the PAGES the browser renders,
// which the API never serves. Pure and dependency-free so it can be tested without starting Next.

const RAZORPAY_SCRIPT = 'https://checkout.razorpay.com';
const RAZORPAY_FRAME = ['https://api.razorpay.com', 'https://checkout.razorpay.com'];
const RAZORPAY_CONNECT = ['https://lumberjack.razorpay.com', 'https://api.razorpay.com'];

const DEFAULT_API_URL = 'http://localhost:5050/api/v1';

// "https://api.example.com/api/v1" -> "https://api.example.com". Anything unparseable falls back to nothing (and the policy stays closed).
const originOf = (value) => {
  try { return new URL(value).origin; } catch { return null; }
};

const buildContentSecurityPolicy = ({ isDev = false, apiUrl = DEFAULT_API_URL, mediaOrigins = [] } = {}) => {
  const api = originOf(apiUrl);
  const media = [...new Set([api, 'https://res.cloudinary.com', ...mediaOrigins.map(originOf)].filter(Boolean))];

  const directives = {
    'default-src': ["'self'"],
    // Production: only our own scripts. Next's pages router emits no executable inline script (its __NEXT_DATA__ block is JSON), so no
    // 'unsafe-inline' and no nonce is needed. Dev needs eval (React Fast Refresh) and inline bootstrap, so only dev gets them.
    // The one outside script is Razorpay's checkout (loaded only on the billing page), which is how a card/UPI payment is taken without our servers ever seeing card details.
    'script-src': isDev ? ["'self'", "'unsafe-eval'", "'unsafe-inline'", RAZORPAY_SCRIPT] : ["'self'", RAZORPAY_SCRIPT],
    // Stylesheets: ours plus the Google Fonts stylesheet imported in globals.css. React `style={{}}` attributes are inline styles, so those are
    // allowed separately and only as attributes (style-src-attr), never as injectable <style> elements.
    // The one hash is the fixed stylesheet of Next's own "Application error" fallback screen, so a crash is still readable instead of unstyled.
    'style-src-elem': isDev ? ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'] : ["'self'", 'https://fonts.googleapis.com', "'sha256-Z5XTK23DFuEMs0PwnyZDO9SWxemQ5HxcpVaBNuUJyWY='"],
    'style-src-attr': ["'unsafe-inline'"],
    'font-src': ["'self'", 'https://fonts.gstatic.com', 'data:'],
    // Images are passive and come from many places (our uploads, Cloudinary, a merchant's own product photos), so https: is allowed; blob:/data: are
    // for local upload previews.
    'img-src': ["'self'", 'data:', 'blob:', 'https:', ...(api ? [api] : [])],
    'media-src': ["'self'", 'blob:', ...media],
    // fetch/XHR may go only to this app and the API.
    'connect-src': ["'self'", ...(api ? [api] : []), ...RAZORPAY_CONNECT, ...(isDev ? ['ws:', 'wss:'] : [])],
    // Razorpay's payment window is an iframe from these two origins; nothing else may be framed.
    'frame-src': RAZORPAY_FRAME,
    'frame-ancestors': ["'none'"], // nobody may embed this app (clickjacking)
    'object-src': ["'none'"],
    'base-uri': ["'self'"],
    'form-action': ["'self'"],
    'worker-src': ["'self'", 'blob:'],
    'manifest-src': ["'self'"],
  };
  return Object.entries(directives).map(([k, v]) => `${k} ${v.join(' ')}`).join('; ');
};

const buildSecurityHeaders = (options = {}) => {
  const headers = [
    { key: 'Content-Security-Policy', value: buildContentSecurityPolicy(options) },
    // Ignored by browsers over plain http, so it is safe to send everywhere. No "preload": that is a one-way commitment for the whole domain.
    { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' },
    { key: 'X-Content-Type-Options', value: 'nosniff' },
    { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
    // Nothing in the app needs these powerful features, so no page (or embedded content) can ask for them.
    { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=(self "https://api.razorpay.com" "https://checkout.razorpay.com"), usb=(), serial=(), bluetooth=(), accelerometer=(), gyroscope=(), magnetometer=(), interest-cohort=(), browsing-topics=()' },
    // Legacy equivalent of frame-ancestors for browsers that predate CSP2.
    { key: 'X-Frame-Options', value: 'DENY' },
    // OAuth is a full-page redirect, so we never need to talk to a popup ourselves. Some bank pages inside the payment window open a popup of their own though,
    // so popups are allowed to open but still cannot reach back into this page.
    { key: 'Cross-Origin-Opener-Policy', value: 'same-origin-allow-popups' },
    { key: 'X-DNS-Prefetch-Control', value: 'off' },
    { key: 'X-Permitted-Cross-Domain-Policies', value: 'none' },
  ];
  return headers;
};

module.exports = { buildSecurityHeaders, buildContentSecurityPolicy, originOf };
