require('../helpers/env');
const { test, describe, beforeEach, afterEach, mock } = require('node:test');
const assert = require('node:assert/strict');
const axios = require('axios');
const dns = require('dns').promises;
const sharp = require('sharp');

const env = require('../../src/config/env');
const { fetchPublicImage } = require('../../src/utils/httpFetch.util');
const { colorFamilyOfUrl } = require('../../src/services/contentDna/image');
const vision = require('../../src/services/contentDna/vision');

// Picture addresses come from outside (a post's image as Meta reports it), so they get the same protection as a website address.
const PUBLIC = '93.184.216.34';
const OWN = `${env.appUrl}/uploads/`;
let requested;
let routes;
let png;

beforeEach(async () => {
  requested = [];
  routes = {};
  png = png || await sharp({ create: { width: 20, height: 20, channels: 3, background: '#cc2222' } }).png().toBuffer();
  mock.method(dns, 'lookup', async (host) => [{ address: host === 'rebind.example' ? '10.0.0.5' : PUBLIC, family: 4 }]);
  mock.method(axios, 'get', async (url) => {
    requested.push(url);
    const hit = routes[url];
    if (!hit) return { status: 404, headers: {}, data: '' };
    return { status: hit.status || 200, headers: hit.headers || {}, data: hit.data };
  });
});
afterEach(() => mock.restoreAll());

const reached = (needle) => requested.some((u) => u.includes(needle));

describe('picture downloads cannot reach internal addresses', () => {
  for (const [label, url, needle] of [
    ['loopback', 'http://127.0.0.1/a.png', '127.0.0.1'],
    ['cloud metadata', 'http://169.254.169.254/latest/meta-data/', '169.254.169.254'],
    ['private IPv4', 'http://192.168.1.10/a.png', '192.168.1.10'],
    ['private IPv6', 'http://[fd00::5]/a.png', 'fd00'],
    ['a name that resolves to a private address', 'http://rebind.example/a.png', 'rebind.example'],
    ['a different port on the app itself', `${env.appUrl}/api/admin`, '/api/admin'],
    ['a non-http scheme', 'file:///etc/passwd', 'passwd'],
  ]) {
    test(label, async () => {
      assert.equal(await fetchPublicImage(url), null);
      assert.equal(reached(needle), false);
    });
  }

  test('a public picture that redirects to a private address is not followed there', async () => {
    routes['https://cdn.example/a.png'] = { status: 302, headers: { location: 'http://169.254.169.254/x' } };
    assert.equal(await fetchPublicImage('https://cdn.example/a.png'), null);
    assert.deepEqual(requested, ['https://cdn.example/a.png']);
  });

  test('a picture over the size limit is refused', async () => {
    routes['https://cdn.example/big.png'] = { data: Buffer.alloc(2000, 1) };
    assert.equal(await fetchPublicImage('https://cdn.example/big.png', { maxBytes: 1000 }), null);
  });

  test('a normal public picture is returned', async () => {
    routes['https://cdn.example/ok.png'] = { data: png };
    const buf = await fetchPublicImage('https://cdn.example/ok.png');
    assert.ok(Buffer.isBuffer(buf));
    assert.ok(buf.equals(png));
  });

  test('empty and non-string input is just "no picture"', async () => {
    for (const bad of [null, undefined, '', 42, {}]) assert.equal(await fetchPublicImage(bad), null);
    assert.equal(requested.length, 0);
  });
});

describe('the app\'s own uploads still work (this is "localhost" on a development machine)', () => {
  test('a picture under the uploads folder is fetched', async () => {
    routes[`${OWN}social-posts/a.png`] = { data: png };
    assert.ok(Buffer.isBuffer(await fetchPublicImage(`${OWN}social-posts/a.png`)));
  });

  test('the exception cannot be stretched: other paths, ../ tricks, look-alike hosts and user-info tricks are all refused', async () => {
    const origin = env.appUrl;
    const host = origin.replace(/^https?:\/\//, '');
    for (const url of [
      `${origin}/admin`,
      `${origin}/uploads/../admin`,
      `${origin}/uploads/%2e%2e/admin`,
      `${origin}.evil.example/uploads/a.png`,
      `${origin.replace('://', '://x@')}/api`,
      `http://${host}@evil.example/uploads/a.png`,
    ]) {
      requested.length = 0;
      routes[url] = { data: png };
      await fetchPublicImage(url);
      // Only the HOST a request really goes to matters ("localhost:5000@evil.example" goes to evil.example, a public site).
      const hosts = requested.map((u) => new URL(u).hostname);
      assert.ok(hosts.every((h) => h !== 'localhost' && !h.startsWith('127.')), `${url} reached ${hosts.join(',')}`);
    }
  });

  test('a redirect away from the uploads folder is checked like any address', async () => {
    routes[`${OWN}r.png`] = { status: 302, headers: { location: 'http://169.254.169.254/x' } };
    assert.equal(await fetchPublicImage(`${OWN}r.png`), null);
    assert.equal(reached('169.254.169.254'), false);
  });
});

describe('the two places that read a post\'s picture', () => {
  test('the colour reader gives "no colour" for a blocked address and never contacts it', async () => {
    assert.equal(await colorFamilyOfUrl('http://127.0.0.1/a.png'), null);
    assert.equal(await colorFamilyOfUrl('http://169.254.169.254/x'), null);
    assert.equal(requested.length, 0);
  });

  test('the colour reader still reads a real public picture', async () => {
    routes['https://scontent.example/p.png'] = { data: png };
    assert.ok(await colorFamilyOfUrl('https://scontent.example/p.png'));
  });

  test('the vision reader reports the picture as unreadable for a blocked address, and the AI is never called', async () => {
    let called = 0;
    const ai = { capabilities: { vision: true }, generateText: async () => { called += 1; return '{}'; } };
    const r = await vision.describe({ ai, url: 'http://169.254.169.254/latest/meta-data/' });
    assert.deepEqual(r, { status: 'unavailable', reason: 'picture_unreadable' });
    assert.equal(called, 0);
    assert.equal(requested.length, 0);
  });
});
