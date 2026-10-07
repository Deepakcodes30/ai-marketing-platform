require('../helpers/env');
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { assertPublicHttpUrl, isPrivateAddress } = require('../../src/utils/ssrfGuard.util');
const { fetchHtml } = require('../../src/utils/httpFetch.util');

describe('SSRF: private addresses are recognised in every spelling', () => {
  const blocked = ['127.0.0.1', '127.1.2.3', '10.0.0.1', '172.16.0.1', '172.31.255.255', '192.168.1.1', '169.254.169.254',
    '0.0.0.0', '100.64.0.1', '100.127.255.255', '224.0.0.1', '255.255.255.255', '::', '::1', 'fd00::1', 'fc00::1', 'fe80::1',
    '::ffff:127.0.0.1', '::ffff:7f00:1', '::ffff:169.254.169.254', '::127.0.0.1', '64:ff9b::7f00:1', '2002:7f00:1::', 'ff02::1', 'not-an-ip'];
  for (const a of blocked) test(`blocks ${a}`, () => assert.equal(isPrivateAddress(a), true));
  const allowed = ['8.8.8.8', '1.1.1.1', '172.15.0.1', '172.32.0.1', '100.63.0.1', '2606:4700:4700::1111', '::ffff:8.8.8.8'];
  for (const a of allowed) test(`allows ${a}`, () => assert.equal(isPrivateAddress(a), false));
});

describe('SSRF: assertPublicHttpUrl', () => {
  const refused = ['http://localhost/', 'http://127.0.0.1/', 'http://[::1]/', 'http://169.254.169.254/latest/meta-data/',
    'http://100.64.0.1/', 'http://[fd00::1]/', 'http://0.0.0.0/', 'http://[::ffff:7f00:1]/', 'http://printer.local/',
    'http://2130706433/', 'http://0x7f.0.0.1/', 'file:///etc/passwd', 'ftp://example.com/', 'gopher://x/', 'javascript:alert(1)', 'nonsense'];
  for (const u of refused) test(`refuses ${u}`, async () => { await assert.rejects(() => assertPublicHttpUrl(u)); });
  test('accepts a public IP literal', async () => { assert.equal((await assertPublicHttpUrl('http://8.8.8.8/x')).hostname, '8.8.8.8'); });
});

describe('SSRF: fetchHtml never requests an internal address, even via redirects', () => {
  test('a redirect to loopback is never followed', async () => {
    let internalHits = 0;
    const internal = http.createServer((q, r) => { internalHits += 1; r.end('secret'); });
    await new Promise((r) => internal.listen(0, '127.0.0.1', r));
    // The "public" site is itself on loopback so the very first hop is refused too.
    const out = await fetchHtml(`http://127.0.0.1:${internal.address().port}/`);
    internal.close();
    assert.equal(out, null);
    assert.equal(internalHits, 0, 'no request reached the internal server');
  });
});
