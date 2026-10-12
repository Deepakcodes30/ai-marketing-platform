const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { buildSecurityHeaders, buildContentSecurityPolicy, originOf } = require('../security-headers');

const csp = (opts) => Object.fromEntries(buildContentSecurityPolicy(opts).split('; ').map((d) => { const [k, ...v] = d.split(' '); return [k, v]; }));
const header = (opts, key) => buildSecurityHeaders(opts).find((h) => h.key === key)?.value;
const PROD = { isDev: false, apiUrl: 'https://api.example.com/api/v1' };

describe('required headers', () => {
  test('every header the app is meant to send is present', () => {
    const keys = buildSecurityHeaders(PROD).map((h) => h.key);
    for (const k of ['Content-Security-Policy', 'Strict-Transport-Security', 'X-Content-Type-Options', 'Referrer-Policy', 'Permissions-Policy', 'X-Frame-Options', 'Cross-Origin-Opener-Policy']) assert.ok(keys.includes(k), k);
  });
  test('simple headers have the right values', () => {
    assert.equal(header(PROD, 'X-Content-Type-Options'), 'nosniff');
    assert.equal(header(PROD, 'Referrer-Policy'), 'strict-origin-when-cross-origin');
    assert.equal(header(PROD, 'X-Frame-Options'), 'DENY');
    assert.match(header(PROD, 'Strict-Transport-Security'), /max-age=63072000; includeSubDomains/);
    assert.doesNotMatch(header(PROD, 'Strict-Transport-Security'), /preload/);
  });
  test('Permissions-Policy turns off powerful features entirely', () => {
    const p = header(PROD, 'Permissions-Policy');
    for (const f of ['camera', 'microphone', 'geolocation', 'usb']) assert.match(p, new RegExp(`${f}=\\(\\)`));
  });
  test('payment is allowed only for this app and Razorpay, and popups cannot reach back into the page', () => {
    assert.match(header(PROD, 'Permissions-Policy'), /payment=\(self "https:\/\/api\.razorpay\.com" "https:\/\/checkout\.razorpay\.com"\)/);
    assert.equal(header(PROD, 'Cross-Origin-Opener-Policy'), 'same-origin-allow-popups');
  });
});

describe('Content-Security-Policy in production', () => {
  test('scripts come only from our own origin: no inline, no eval, no wildcard', () => {
    assert.deepEqual(csp(PROD)['script-src'], ["'self'", 'https://checkout.razorpay.com']); // the one outside script: the payment window
  });
  test('nobody can frame the app, and plugins/base tags/foreign forms are shut off', () => {
    const c = csp(PROD);
    assert.deepEqual(c['frame-ancestors'], ["'none'"]);
    assert.deepEqual(c['object-src'], ["'none'"]);
    assert.deepEqual(c['base-uri'], ["'self'"]);
    assert.deepEqual(c['form-action'], ["'self'"]);
    assert.deepEqual(c['frame-src'], ['https://api.razorpay.com', 'https://checkout.razorpay.com']); // only the payment window may be framed
    assert.ok(c['connect-src'].includes('https://lumberjack.razorpay.com'));
    assert.deepEqual(c['default-src'], ["'self'"]);
  });
  test('fetch/XHR may reach only the app and the API origin (derived from NEXT_PUBLIC_API_URL)', () => {
    assert.deepEqual(csp(PROD)['connect-src'], ["'self'", 'https://api.example.com', 'https://lumberjack.razorpay.com', 'https://api.razorpay.com']);
  });
  test('inline <style> elements are not allowed (only style attributes)', () => {
    const c = csp(PROD);
    assert.ok(!c['style-src-elem'].includes("'unsafe-inline'"));
    assert.deepEqual(c['style-src-attr'], ["'unsafe-inline'"]);
    assert.ok(c['style-src-elem'].includes('https://fonts.googleapis.com'));
  });
  test('media and image origins: API, Cloudinary and configured CDNs; images may be any https', () => {
    const c = csp({ ...PROD, mediaOrigins: ['https://cdn.example.com/path', 'not a url'] });
    assert.deepEqual(c['media-src'], ["'self'", 'blob:', 'https://api.example.com', 'https://res.cloudinary.com', 'https://cdn.example.com']);
    assert.ok(c['img-src'].includes('https:') && c['img-src'].includes('blob:') && c['img-src'].includes('data:'));
    assert.ok(!c['img-src'].includes('http:'), 'plain http images are not allowed');
  });
  test('an unusable API URL leaves the policy closed rather than open', () => {
    const c = csp({ isDev: false, apiUrl: 'not a url' });
    assert.deepEqual(c['connect-src'], ["'self'", 'https://lumberjack.razorpay.com', 'https://api.razorpay.com']);
  });
  test('falls back to the local API when none is configured', () => {
    assert.deepEqual(csp({ isDev: false })['connect-src'], ["'self'", 'http://localhost:5050', 'https://lumberjack.razorpay.com', 'https://api.razorpay.com']);
  });
  test('no directive is a bare wildcard', () => {
    for (const [k, v] of Object.entries(csp(PROD))) assert.ok(!v.includes('*'), `${k} has a wildcard`);
  });
});

describe('development', () => {
  test('only dev gets eval/inline scripts and websockets, and the other headers are unchanged', () => {
    const dev = csp({ ...PROD, isDev: true });
    assert.ok(dev['script-src'].includes("'unsafe-eval'"));
    assert.ok(dev['connect-src'].includes('ws:'));
    assert.deepEqual(dev['frame-ancestors'], ["'none'"]);
    assert.ok(!csp(PROD)['connect-src'].includes('ws:'));
    assert.ok(!csp(PROD)['script-src'].includes("'unsafe-eval'"));
  });
});

describe('originOf', () => {
  test('keeps scheme, host and port only', () => {
    assert.equal(originOf('http://localhost:5050/api/v1'), 'http://localhost:5050');
    assert.equal(originOf('nope'), null);
    assert.equal(originOf(undefined), null);
  });
});

describe('next.config.js wiring', () => {
  test('applies the headers to every route and hides the framework', async () => {
    const cfg = require('../next.config.js');
    const rules = await cfg.headers();
    assert.equal(rules[0].source, '/:path*');
    assert.ok(rules[0].headers.some((h) => h.key === 'Content-Security-Policy'));
    assert.equal(cfg.poweredByHeader, false);
    assert.equal(cfg.reactStrictMode, true);
  });
});
