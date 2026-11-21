require('../helpers/env');
const { test, describe, beforeEach, afterEach, mock } = require('node:test');
const assert = require('node:assert/strict');
const axios = require('axios');
const dns = require('dns').promises;

const { extractBrandStyle } = require('../../src/services/brandStyleExtractor.service');
const { fetchGuarded } = require('../../src/utils/httpFetch.util');
const { pinnedLookup } = require('../../src/utils/ssrfGuard.util');

// A public page links a stylesheet. The page is fine; where the stylesheet
// points is what a hostile site controls, so no request may ever reach an
// internal address - not directly, not by redirect, not by a name that
// resolves to one.

const PUBLIC = '93.184.216.34';
let requested;
let routes;

beforeEach(() => {
  requested = [];
  routes = {};
  mock.method(dns, 'lookup', async (host) => [{ address: host === 'rebind.example' ? '10.0.0.5' : PUBLIC, family: 4 }]);
  mock.method(axios, 'get', async (url) => {
    requested.push(url);
    const hit = routes[url];
    if (!hit) return { status: 404, headers: {}, data: '' };
    return { status: hit.status || 200, headers: hit.headers || {}, data: hit.data || '' };
  });
});
afterEach(() => mock.restoreAll());

const pageLinking = (href) => `<html><head><link rel="stylesheet" href="${href}"></head><body></body></html>`;
const reached = (needle) => requested.some((u) => u.includes(needle));

describe('stylesheet links cannot reach internal addresses', () => {
  for (const [label, href, needle] of [
    ['loopback', 'http://127.0.0.1/a.css', '127.0.0.1'],
    ['cloud metadata', 'http://169.254.169.254/latest/meta-data/', '169.254.169.254'],
    ['private IPv4', 'http://10.1.2.3/a.css', '10.1.2.3'],
    ['private IPv6', 'http://[fd00::1]/a.css', 'fd00'],
    ['IPv6 loopback', 'http://[::1]/a.css', '[::1]'],
    ['IPv4-mapped IPv6', 'http://[::ffff:127.0.0.1]/a.css', 'ffff'],
    ['localhost', 'http://localhost/a.css', 'localhost'],
    ['a name that resolves to a private address', 'http://rebind.example/a.css', 'rebind.example'],
    ['a non-http scheme', 'file:///etc/passwd', 'etc/passwd'],
  ]) {
    test(label, async () => {
      const style = await extractBrandStyle(pageLinking(href), 'https://shop.example');
      assert.equal(reached(needle), false, `${label} was requested`);
      assert.deepEqual(style.colors, []);
    });
  }

  test('a public stylesheet that redirects to a private address is never followed there', async () => {
    routes['https://cdn.example/a.css'] = { status: 302, headers: { location: 'http://169.254.169.254/latest/' } };
    const style = await extractBrandStyle(pageLinking('https://cdn.example/a.css'), 'https://shop.example');
    assert.deepEqual(requested, ['https://cdn.example/a.css']);
    assert.deepEqual(style.colors, []);
  });

  test('a redirect through a relative path to a private host is refused too', async () => {
    routes['https://cdn.example/a.css'] = { status: 301, headers: { location: '//127.0.0.1/x.css' } };
    await extractBrandStyle(pageLinking('https://cdn.example/a.css'), 'https://shop.example');
    assert.equal(reached('127.0.0.1'), false);
  });

  test('a redirect loop stops after a few hops instead of running forever', async () => {
    routes['https://loop.example/a.css'] = { status: 302, headers: { location: 'https://loop.example/a.css' } };
    assert.equal(await fetchGuarded('https://loop.example/a.css'), null);
    assert.ok(requested.length <= 6, `${requested.length} requests`);
  });
});

describe('the allowed path still works', () => {
  test('a public stylesheet is read and its brand colour is found', async () => {
    routes['https://shop.example/theme.css'] = { data: '.a{color:#ff5500}.b{color:#ff5500}.c{background:#ff5500}' };
    const style = await extractBrandStyle(pageLinking('/theme.css'), 'https://shop.example');
    assert.ok(style.colors.includes('#ff5500'), JSON.stringify(style));
  });

  test('a safe same-site redirect is followed', async () => {
    routes['https://shop.example/old.css'] = { status: 301, headers: { location: '/new.css' } };
    routes['https://shop.example/new.css'] = { data: 'a{color:#00aa88}b{color:#00aa88}' };
    assert.match(await fetchGuarded('https://shop.example/old.css'), /00aa88/);
  });

  test('every request is made with the pinned lookup and no automatic redirects', async () => {
    routes['https://shop.example/t.css'] = { data: 'a{}' };
    await fetchGuarded('https://shop.example/t.css');
    const cfg = axios.get.mock.calls[0].arguments[1];
    assert.equal(cfg.lookup, pinnedLookup);
    assert.equal(cfg.maxRedirects, 0);
  });
});

describe('pinnedLookup (the connection-time check, so DNS cannot change its answer)', () => {
  const run = (host, opts) => new Promise((resolve) => pinnedLookup(host, opts, (err, a, f) => resolve({ err, a, f })));

  test('hands back the vetted public address', async () => {
    const r = await run('ok.example', {});
    assert.equal(r.err, null);
    assert.equal(r.a, PUBLIC);
    assert.equal(r.f, 4);
  });

  test('supports the all:true form that modern Node uses', async () => {
    const r = await run('ok.example', { all: true });
    assert.deepEqual(r.a, [{ address: PUBLIC, family: 4 }]);
  });

  test('refuses a private answer', async () => {
    const r = await run('rebind.example', {});
    assert.equal(r.err.code, 'ESSRFBLOCKED');
  });

  test('refuses when ANY answer is private, even if another is public', async () => {
    dns.lookup.mock.mockImplementation(async () => [{ address: PUBLIC, family: 4 }, { address: '127.0.0.1', family: 4 }]);
    const r = await run('mixed.example', { all: true });
    assert.equal(r.err.code, 'ESSRFBLOCKED');
  });

  test('works when called with only a callback', async () => {
    const r = await new Promise((resolve) => pinnedLookup('ok.example', (err, a) => resolve({ err, a })));
    assert.equal(r.a, PUBLIC);
  });
});
