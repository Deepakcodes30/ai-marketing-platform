const env = require('../../config/env');
const AppError = require('../../errors/AppError');

// A "store provider" is one kind of online store a business can connect. Everything else in the app (connecting, receiving orders, reporting purchases to
// the ad platforms) talks only to this interface, so supporting another store (WooCommerce, BigCommerce, a custom shop) is one new file here plus one line below.
//
//   name, label                                   what the app and the screen call it
//   isConfigured() -> boolean                     false = its keys are not set, so the screen hides "Connect"
//   normalizeShop(input) -> shopId                tidies what the person typed into the store's one stable id (throws a plain-words AppError)
//   buildInstallUrl({ shop, state, redirectUri }) -> url      where to send the person to approve the connection
//   completeInstall({ query }) -> { shopDomain, accessToken, refreshToken?, expiresAt?, scopes }   verifies the return and trades it for access
//   registerWebhooks({ shopDomain, accessToken }, callbackUrl) -> void    asks the store to send us new orders (safe to repeat)
//   parseWebhook(rawBody, headers) -> null | { shopDomain, kind, order?, externalOrderId? }
//        null = the signature is wrong. kind: 'order_created' | 'order_cancelled' | 'uninstalled' | 'shop_erased' | 'ignored'
//        | 'customer_data_request' { requestId, customer:{id,email,phone}, ordersRequested } | 'customer_redact' { customer, ordersToRedact }   (the store's privacy requests)
//        order is always in the same shape whichever store it came from:
//        { externalId, orderNumber, placedAt:Date, total:number, currency, customer:{id,email,phone,firstName,lastName,city,state,zip,country},
//          ip, userAgent, landingUrl, pageUrl, items:[{id,quantity,price}], isTest, cancelled }
const REGISTRY = {
  shopify: () => require('./shopify.provider'),
  fake: () => {
    if (env.nodeEnv === 'production') throw new AppError('The fake store provider cannot be used in production.', 503, 'STORES_NOT_CONFIGURED');
    return require('./fake.provider');
  },
};

const get = (name) => {
  const make = REGISTRY[String(name || '')];
  if (!make) throw new AppError('That store type is not supported.', 404, 'NOT_FOUND');
  return make();
};

// what the screen offers (the fake one is for tests only and never listed)
const listAvailable = () => ['shopify'].map((n) => { const p = get(n); return { provider: p.name, label: p.label, available: p.isConfigured() }; });

module.exports = { get, listAvailable };
