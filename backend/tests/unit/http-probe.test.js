// The visit itself (httpFetch.probeUrl), against a throw-away server on this machine. The address guard is the same one every fetch uses, so the server is let in
// through a stand-in lookup and the one real private-address case is tested without any server at all.
require('../helpers/env');
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const dns = require('dns').promises;
const guard = require('../../src/utils/ssrfGuard.util');

let server; let port; let calls;
const realLookup = dns.lookup;
before(async () => {
  server = http.createServer((req, res) => {
    calls.push(`${req.method} ${req.url}`);
    if (req.url === '/ok') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end('x'.repeat(50000)); }
    if (req.url === '/gone') { res.writeHead(404); return res.end('nope'); }
    if (req.url === '/hop') { res.writeHead(302, { location: '/ok' }); return res.end(); }
    if (req.url === '/loop') { res.writeHead(302, { location: '/loop' }); return res.end(); }
    if (req.url === '/inward') { res.writeHead(302, { location: 'http://169.254.169.254/latest/meta-data' }); return res.end(); }
    if (req.url === '/hang') return undefined;
    res.writeHead(500); return res.end();
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  port = server.address().port;
});
after(() => { dns.lookup = realLookup; server.closeAllConnections?.(); return new Promise((r) => server.close(r)); });

describe('probeUrl', () => {
  const { probeUrl } = require('../../src/utils/httpFetch.util');
  test('a private address is refused before any request is made', async () => {
    calls = [];
    const r = await probeUrl(`http://127.0.0.1:${port}/ok`);
    assert.deepEqual({ error: r.error }, { error: 'blocked' });
    assert.equal(calls.length, 0);
    assert.equal((await probeUrl('http://localhost:1/x')).error, 'blocked');
    assert.equal((await probeUrl('http://169.254.169.254/latest')).error, 'blocked');
  });
  test('a name that does not exist is "dns"', async () => {
    assert.equal((await probeUrl('https://this-name-does-not-exist.invalid/')).error, 'dns');
  });
  test('open with a stand-in for the guard: status, redirects followed and checked, the body not kept, loops and slow pages ended', async () => {
    // let the local server through the guard only for these checks
    const orig = guard.assertPublicHttpUrl;
    const origPinned = guard.pinnedLookup;
    delete require.cache[require.resolve('../../src/utils/httpFetch.util')];
    guard.assertPublicHttpUrl = async (u) => { const p = new URL(u); if (p.hostname === '127.0.0.1') return p; return orig(u); };
    guard.pinnedLookup = (host, o, cb) => (host === '127.0.0.1' ? (typeof o === 'function' ? o : cb)(null, '127.0.0.1', 4) : origPinned(host, o, cb));
    try {
      const { probeUrl: probe } = require('../../src/utils/httpFetch.util');
      calls = [];
      const ok = await probe(`http://127.0.0.1:${port}/ok`);
      assert.equal(ok.status, 200); assert.equal(ok.hops, 0); assert.deepEqual(calls, ['GET /ok']);
      assert.equal((await probe(`http://127.0.0.1:${port}/gone`)).status, 404);
      const hop = await probe(`http://127.0.0.1:${port}/hop`);
      assert.equal(hop.status, 200); assert.equal(hop.hops, 1); assert.equal(hop.finalUrl, `http://127.0.0.1:${port}/ok`);
      assert.equal((await probe(`http://127.0.0.1:${port}/loop`)).error, 'redirects');
      const inward = await probe(`http://127.0.0.1:${port}/inward`);
      assert.equal(inward.error, 'blocked'); assert.ok(!calls.some((c) => c.includes('meta-data')), 'the internal address was never requested');
      assert.equal((await probe(`http://127.0.0.1:${port}/hang`, { timeoutMs: 300 })).error, 'timeout');
      assert.equal((await probe(`http://127.0.0.1:${port}/boom`)).status, 500);
    } finally {
      guard.assertPublicHttpUrl = orig; guard.pinnedLookup = origPinned;
      delete require.cache[require.resolve('../../src/utils/httpFetch.util')];
    }
  });
});
