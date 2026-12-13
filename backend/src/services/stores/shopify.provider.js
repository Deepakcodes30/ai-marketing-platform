// Shopify as a connected store. Everything Shopify-specific lives here; the rest of the app talks to the interface described in ./index.js.
const crypto = require('crypto');
const axios = require('axios');
const env = require('../../config/env');
const AppError = require('../../errors/AppError');
const { logHttpError } = require('../../utils/httpErrorLog.util');

const cfg = () => env.stores.shopify;
const SHOP_RE = /^[a-z0-9][a-z0-9-]*\.myshopify\.com$/;
const safeEqual = (a, b) => { const x = Buffer.from(String(a)); const y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };

const isConfigured = () => Boolean(cfg().clientId && cfg().clientSecret);

// "mystore", "mystore.myshopify.com" or a pasted admin / https link -> "mystore.myshopify.com". Only Shopify's own domain is accepted: a custom domain cannot be installed on.
const normalizeShop = (input) => {
  let s = String(input || '').trim().toLowerCase().replace(/^https?:\/\//, '');
  // a pasted admin link (admin.shopify.com/store/mystore/...) names the store in its path
  const admin = s.match(/^admin\.shopify\.com\/store\/([a-z0-9][a-z0-9-]*)/);
  if (admin) s = admin[1];
  s = s.split(/[/?#]/)[0];
  if (s && !s.includes('.')) s = `${s}.myshopify.com`;
  if (!SHOP_RE.test(s)) throw new AppError('Enter your store\'s Shopify address, like mystore.myshopify.com.', 422, 'VALIDATION_ERROR');
  return s;
};

const buildInstallUrl = ({ shop, state, redirectUri }) => {
  const p = new URLSearchParams({ client_id: cfg().clientId, scope: cfg().scopes, redirect_uri: redirectUri, state });
  return `https://${shop}/admin/oauth/authorize?${p.toString()}`;
};

// Shopify signs the callback's query string: every parameter except `hmac`, sorted, joined as key=value&..., HMAC-SHA256 with the app secret, hex.
const verifyCallbackSignature = (query) => {
  const { hmac, ...rest } = query || {};
  if (!hmac) return false;
  const message = Object.keys(rest).sort().map((k) => `${k}=${Array.isArray(rest[k]) ? rest[k].join(',') : rest[k]}`).join('&');
  const want = crypto.createHmac('sha256', cfg().clientSecret).update(message).digest('hex');
  return safeEqual(want, hmac);
};

const completeInstall = async ({ query }) => {
  if (!verifyCallbackSignature(query)) throw new AppError('This Shopify connection could not be verified. Please start again.', 400, 'VALIDATION_ERROR');
  const shop = normalizeShop(query.shop);
  if (!query.code) throw new AppError('Shopify did not approve the connection.', 400, 'VALIDATION_ERROR');
  let data;
  try {
    const res = await axios.post(`https://${shop}/admin/oauth/access_token`, new URLSearchParams({
      client_id: cfg().clientId, client_secret: cfg().clientSecret, code: String(query.code), expiring: '1',
    }).toString(), { headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' }, timeout: 20000 });
    data = res.data;
  } catch (err) {
    logHttpError('shopify token exchange', err);
    throw new AppError('Shopify did not accept the connection. Please try again.', 502, 'STORE_PROVIDER_ERROR');
  }
  if (!data || !data.access_token) throw new AppError('Shopify did not accept the connection. Please try again.', 502, 'STORE_PROVIDER_ERROR');
  return {
    shopDomain: shop,
    accessToken: data.access_token,
    refreshToken: data.refresh_token || null,
    expiresAt: data.expires_in ? new Date(Date.now() + Number(data.expires_in) * 1000) : null,
    scopes: data.scope || cfg().scopes,
  };
};

const WEBHOOKS = [['ORDERS_CREATE', 'orders/create'], ['ORDERS_CANCELLED', 'orders/cancelled'], ['APP_UNINSTALLED', 'app/uninstalled']];

// Asks Shopify to send new orders (and cancellations / uninstalls) to us. Safe to run again: "already subscribed" counts as done.
const registerWebhooks = async ({ shopDomain, accessToken }, callbackUrl) => {
  const mutation = `mutation($topic: WebhookSubscriptionTopic!, $sub: WebhookSubscriptionInput!) {
    webhookSubscriptionCreate(topic: $topic, webhookSubscription: $sub) { userErrors { field message } webhookSubscription { id } } }`;
  for (const [topic] of WEBHOOKS) {
    let out;
    try {
      const res = await axios.post(`https://${shopDomain}/admin/api/${cfg().apiVersion}/graphql.json`,
        { query: mutation, variables: { topic, sub: { callbackUrl, format: 'JSON' } } },
        { headers: { 'X-Shopify-Access-Token': accessToken, 'Content-Type': 'application/json' }, timeout: 20000 });
      out = res.data;
    } catch (err) {
      logHttpError('shopify webhook subscribe', err);
      throw new AppError('Connected, but Shopify would not let us receive your orders. Please reconnect.', 502, 'STORE_PROVIDER_ERROR');
    }
    const errors = (out && out.data && out.data.webhookSubscriptionCreate && out.data.webhookSubscriptionCreate.userErrors) || [];
    const gqlErrors = (out && out.errors) || [];
    const real = errors.filter((e) => !/already been taken/i.test(e.message || ''));
    if (real.length || gqlErrors.length) {
      throw new AppError('Connected, but Shopify would not let us receive your orders. Check the app\'s permissions and reconnect.', 502, 'STORE_PROVIDER_ERROR');
    }
  }
};

const normalizeOrder = (o) => {
  const addr = o.billing_address || o.shipping_address || {};
  const cust = o.customer || {};
  const placedAt = new Date(o.processed_at || o.created_at || Date.now());
  let origin = null;
  try { origin = o.order_status_url ? new URL(o.order_status_url).origin : null; } catch { origin = null; }
  return {
    externalId: String(o.id),
    orderNumber: o.name || (o.order_number ? `#${o.order_number}` : null),
    placedAt,
    total: Number(o.total_price),
    currency: String(o.currency || '').toUpperCase(),
    customer: {
      id: cust.id,
      email: o.email || o.contact_email || cust.email,
      phone: o.phone || cust.phone || addr.phone,
      firstName: cust.first_name || addr.first_name,
      lastName: cust.last_name || addr.last_name,
      city: addr.city, state: addr.province_code || addr.province, zip: addr.zip, country: addr.country_code,
    },
    ip: o.browser_ip || null,
    userAgent: (o.client_details && o.client_details.user_agent) || null,
    landingUrl: o.landing_site || null,
    pageUrl: origin ? `${origin}/` : null,
    items: (o.line_items || []).filter((li) => li.product_id).map((li) => ({ id: String(li.product_id), quantity: Number(li.quantity) || 1, price: Number(li.price) || 0 })),
    isTest: Boolean(o.test),
    cancelled: Boolean(o.cancelled_at),
  };
};

// Shopify signs the exact bytes it sends (base64 HMAC-SHA256 with the app secret). null = not from Shopify.
const parseWebhook = (rawBody, headers) => {
  const given = headers['x-shopify-hmac-sha256'];
  if (!given || !cfg().clientSecret || !Buffer.isBuffer(rawBody)) return null;
  const want = crypto.createHmac('sha256', cfg().clientSecret).update(rawBody).digest('base64');
  if (!safeEqual(want, given)) return null;
  const topic = String(headers['x-shopify-topic'] || '');
  const shopDomain = String(headers['x-shopify-shop-domain'] || '').toLowerCase();
  let body = {};
  try { body = JSON.parse(rawBody.toString('utf8')); } catch { body = {}; }
  if (topic === 'orders/create') return { shopDomain, kind: 'order_created', order: normalizeOrder(body) };
  if (topic === 'orders/cancelled') return { shopDomain, kind: 'order_cancelled', externalOrderId: String(body.id) };
  if (topic === 'app/uninstalled') return { shopDomain, kind: 'uninstalled' };
  // The three privacy topics (set in the app's configuration, see shopify/shopify.app.toml - they cannot be subscribed per store). Their body names the shop; the shop header is not covered by the
  // signature, so a request whose body and header disagree is refused (a captured signed body must not be replayable against another shop - least of all one that erases a shop).
  if (topic === 'customers/data_request' || topic === 'customers/redact' || topic === 'shop/redact') {
    if (!body.shop_domain || String(body.shop_domain).toLowerCase() !== shopDomain) return null;
    if (topic === 'shop/redact') return { shopDomain, kind: 'shop_erased' };
    const customer = body.customer && typeof body.customer === 'object' ? { id: body.customer.id, email: body.customer.email, phone: body.customer.phone } : {};
    if (topic === 'customers/data_request') return { shopDomain, kind: 'customer_data_request', requestId: body.data_request && body.data_request.id != null ? String(body.data_request.id) : null, customer, ordersRequested: body.orders_requested || [] };
    return { shopDomain, kind: 'customer_redact', customer, ordersToRedact: body.orders_to_redact || [] };
  }
  return { shopDomain, kind: 'ignored' };
};

module.exports = { name: 'shopify', label: 'Shopify', isConfigured, normalizeShop, buildInstallUrl, completeInstall, registerWebhooks, parseWebhook, _verifyCallbackSignature: verifyCallbackSignature };
