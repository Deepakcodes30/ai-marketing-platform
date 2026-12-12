// A stand-in store provider for tests. It signs with a fixed key and never talks to anyone, so the server refuses it in production.
const crypto = require('crypto');

const KEY = 'fake-store-signing-key';
const sign = (raw) => crypto.createHmac('sha256', KEY).update(raw).digest('hex');

module.exports = {
  name: 'fake',
  label: 'Fake store',
  isConfigured: () => true,
  // tests can set these to make the next call fail
  failInstall: false,
  failWebhooks: false,
  registered: [],
  normalizeShop: (input) => { const s = String(input || '').trim().toLowerCase(); if (!/^[a-z0-9-]+\.fake-shop\.test$/.test(s)) { const e = new (require('../../errors/AppError'))('Enter a fake shop address.', 422, 'VALIDATION_ERROR'); throw e; } return s; },
  buildInstallUrl: ({ shop, state }) => `https://${shop}/install?state=${encodeURIComponent(state)}`,
  async completeInstall({ query }) {
    if (module.exports.failInstall || query.sig !== 'ok') throw new (require('../../errors/AppError'))('This connection could not be verified. Please start again.', 400, 'VALIDATION_ERROR');
    return { shopDomain: query.shop, accessToken: 'fake-token', refreshToken: null, expiresAt: null, scopes: 'read_orders' };
  },
  async registerWebhooks(conn, callbackUrl) {
    if (module.exports.failWebhooks) throw new (require('../../errors/AppError'))('Connected, but we could not receive your orders. Please reconnect.', 502, 'STORE_PROVIDER_ERROR');
    module.exports.registered.push({ shop: conn.shopDomain, callbackUrl });
  },
  signWebhook: sign,
  // body is JSON: { kind, shop, order?, externalOrderId? } and the order is already in the common shape (dates as ISO strings)
  parseWebhook(raw, headers) {
    const given = String(headers['x-fake-signature'] || '');
    const want = sign(raw);
    if (given.length !== want.length || !crypto.timingSafeEqual(Buffer.from(given), Buffer.from(want))) return null;
    const b = JSON.parse(raw.toString('utf8'));
    return { shopDomain: b.shop, kind: b.kind, externalOrderId: b.externalOrderId, order: b.order ? { ...b.order, placedAt: new Date(b.order.placedAt) } : undefined };
  },
};
