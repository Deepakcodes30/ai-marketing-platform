// The optional same-origin API proxy (for a test deployment without a custom domain): off unless API_PROXY_TARGET is set, and the page policy still works with a relative API address.
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { buildContentSecurityPolicy } = require('../security-headers');

const rewritesWith = async (value) => {
  const saved = process.env.API_PROXY_TARGET;
  if (value === undefined) delete process.env.API_PROXY_TARGET; else process.env.API_PROXY_TARGET = value;
  delete require.cache[require.resolve('../next.config.js')];
  try { return await require('../next.config.js').rewrites(); } finally { if (saved === undefined) delete process.env.API_PROXY_TARGET; else process.env.API_PROXY_TARGET = saved; delete require.cache[require.resolve('../next.config.js')]; }
};

describe('API proxy rewrite', () => {
  test('off by default: nothing is proxied', async () => {
    assert.deepEqual(await rewritesWith(undefined), []);
    assert.deepEqual(await rewritesWith('  '), []);
  });
  test('on: only /api/v1 is forwarded to the backend, with a trailing slash tolerated', async () => {
    assert.deepEqual(await rewritesWith('https://svc.up.railway.app/'), [{ source: '/api/v1/:path*', destination: 'https://svc.up.railway.app/api/v1/:path*' }]);
    assert.deepEqual(await rewritesWith('https://svc.up.railway.app'), [{ source: '/api/v1/:path*', destination: 'https://svc.up.railway.app/api/v1/:path*' }]);
  });
  test('a target that is not an http(s) address is refused at build time', async () => {
    await assert.rejects(() => rewritesWith('svc.up.railway.app'), /must start with http/);
  });
});

describe('page policy with a relative API address', () => {
  test('stays closed: connections only to this site (plus payments), no stray API origin', () => {
    const csp = Object.fromEntries(buildContentSecurityPolicy({ isDev: false, apiUrl: '/api/v1' }).split('; ').map((d) => { const [k, ...v] = d.split(' '); return [k, v]; }));
    assert.ok(csp['connect-src'].includes("'self'"));
    assert.ok(!csp['connect-src'].some((x) => /^https?:\/\/(?!lumberjack\.razorpay|api\.razorpay)/.test(x)), csp['connect-src'].join(' '));
  });
});
