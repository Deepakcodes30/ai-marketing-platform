// The Shopify app file is checked against the server's own addresses before it is deployed.
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'); const path = require('path');
const { check, parseToml } = require('../../src/services/shopifyConfigCheck.service');

const S = { appUrl: 'https://api.example.com', clientUrl: 'https://app.example.com', clientId: 'abc123', production: true };
const good = `
name = "x"
client_id = "abc123"
application_url = "https://app.example.com"
[access_scopes]
scopes = "read_orders"
[auth]
redirect_urls = ["https://api.example.com/api/v1/stores/callback/shopify"]
[webhooks]
api_version = "2026-10"
  [[webhooks.subscriptions]]
  compliance_topics = ["customers/data_request", "customers/redact", "shop/redact"]
  uri = "https://api.example.com/api/v1/stores/webhooks/shopify"
`;
const fails = (text, s = S) => check(text, s).filter((x) => x.level === 'fail').map((x) => x.id);

describe('shopify.app.toml', () => {
  test('a file that matches the server has nothing to fix', () => { assert.deepEqual(fails(good), []); assert.ok(check(good, S).every((x) => x.level === 'ok')); });
  test('the placeholder Client ID, a different one from the server\'s, and a server with none are each caught', () => {
    assert.deepEqual(fails(good.replace('abc123', 'REPLACE_WITH_SHOPIFY_CLIENT_ID')), ['client-id']);
    assert.deepEqual(fails(good.replace('client_id = "abc123"', 'client_id = "zzz999"')), ['client-id-match']);
    assert.deepEqual(check(good, { ...S, clientId: '' }).filter((x) => x.level === 'warn').map((x) => x.id), ['client-id-server']);
  });
  test('a wrong application, redirect or webhook address is caught, with what is expected', () => {
    assert.deepEqual(fails(good.replace('https://app.example.com', 'https://old.example.com')), ['application-url']);
    const r = check(good.replace('api.example.com/api/v1/stores/callback', 'api.example.com/api/v1/stores/callbackx'), S).find((x) => x.id === 'redirect-url'); assert.equal(r.level, 'fail'); assert.match(r.message, /https:\/\/api\.example\.com\/api\/v1\/stores\/callback\/shopify/);
    assert.deepEqual(fails(good.replace('stores/webhooks/shopify', 'stores/hooks')), ['webhook-uri']);
    assert.deepEqual(fails(good.replace('https://api.example.com/api/v1/stores/callback/shopify"', 'https://api.example.com/api/v1/stores/callback/shopify/"')), [], 'a trailing slash is the same address');
  });
  test('all three privacy topics are required, and read_orders is the only scope asked for', () => {
    assert.deepEqual(fails(good.replace('"shop/redact"', '"shop/other"')), ['compliance-topics']);
    assert.deepEqual(fails(good.replace('  compliance_topics', '  topics')), ['compliance-topics']);
    assert.deepEqual(fails(good.replace('read_orders', 'read_products')), ['scopes']);
    assert.ok(check(good.replace('"read_orders"', '"read_orders,write_orders"'), S).some((x) => x.id === 'scopes-extra' && x.level === 'warn'));
  });
  test('addresses on this computer fail in production; http is a warning outside it', () => {
    assert.ok(fails(good, { ...S, appUrl: 'http://localhost:5050' }).includes('local-urls'));
    assert.equal(check(good.replace('https://app', 'http://app'), { ...S, clientUrl: 'http://app.example.com', production: false }).find((x) => x.id === 'application-url-https').level, 'warn');
  });
  test('the parser reads the real file in the repository, and the file there is still the template (so it is caught until the Client ID is filled in)', () => {
    const real = fs.readFileSync(path.join(__dirname, '../../../shopify/shopify.app.toml'), 'utf8'); const t = parseToml(real);
    assert.equal(t.webhooks.api_version, '2026-10'); assert.deepEqual(t.webhooks.subscriptions[0].compliance_topics, ['customers/data_request', 'customers/redact', 'shop/redact']); assert.equal(t.access_scopes.scopes, 'read_orders');
    assert.ok(fails(real, { appUrl: 'https://ai-marketing-platform-production-0b531bf3.up.railway.app', clientUrl: 'https://ai-marketing-platform-mocha.vercel.app', clientId: '', production: true }).includes('client-id'));
  });
});
