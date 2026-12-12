// "Does this link load?" — how one visit becomes a verdict, and how the checks are shared, capped and remembered. No test here touches the internet.
require('../helpers/env');
const { test, describe, beforeEach, after } = require('node:test');
const assert = require('node:assert/strict');
const pc = require('../../src/services/pageCheck.service');

after(() => pc.useProbe(null));
beforeEach(() => pc.clearCache());

describe('one visit becomes one verdict', () => {
  const v = (url, r) => pc.judge(url, r).verdict;
  test('opens, missing, gone, server error', () => {
    assert.equal(v('https://shop.com/a', { status: 200, finalUrl: 'https://shop.com/a' }), 'ok');
    assert.equal(v('https://shop.com/a', { status: 404, finalUrl: 'https://shop.com/a' }), 'missing');
    assert.equal(v('https://shop.com/a', { status: 410, finalUrl: 'https://shop.com/a' }), 'missing');
    assert.equal(v('https://shop.com/a', { status: 503, finalUrl: 'https://shop.com/a' }), 'error');
  });
  test('a site that turns our visit away is "unsure", never a problem', () => {
    for (const status of [401, 403, 429, 451]) assert.equal(v('https://shop.com/a', { status, finalUrl: 'https://shop.com/a' }), 'unsure');
    assert.equal(v('https://shop.com/a', { error: 'network' }), 'unsure');
    assert.equal(v('https://shop.com/a', { error: 'redirects' }), 'unsure');
    assert.equal(v('https://shop.com/a', undefined), 'unsure');
  });
  test('address problems and timeouts', () => {
    assert.equal(v('https://nope.example', { error: 'dns' }), 'no_site');
    assert.equal(v('http://10.0.0.1/', { error: 'blocked' }), 'not_public');
    assert.equal(v('https://slow.com/', { error: 'timeout' }), 'slow');
  });
  test('redirects: within the same site is fine, to another site or a deep page landing on the home page is "moved"', () => {
    assert.equal(v('https://shop.com/a', { status: 200, finalUrl: 'https://www.shop.com/a/' }), 'ok');
    assert.equal(v('http://shop.com/a', { status: 200, finalUrl: 'https://shop.com/a' }), 'ok');
    const other = pc.judge('https://shop.com/a', { status: 200, finalUrl: 'https://elsewhere.net/landing' });
    assert.equal(other.verdict, 'moved'); assert.equal(other.reason, 'site'); assert.equal(other.to, 'https://elsewhere.net/landing');
    const home = pc.judge('https://shop.com/products/old-bag', { status: 200, finalUrl: 'https://shop.com/' });
    assert.equal(home.verdict, 'moved'); assert.equal(home.reason, 'home');
    assert.equal(v('https://shop.com/', { status: 200, finalUrl: 'https://shop.com/' }), 'ok', 'a link to the home page that stays there is fine');
    assert.equal(v('https://shop.com/?ref=a', { status: 200, finalUrl: 'https://shop.com/' }), 'ok');
  });
});

describe('check(): off in tests, shared, capped and remembered', () => {
  test('with no stand-in visit installed it does nothing (tests never reach the network)', async () => {
    pc.useProbe(null);
    assert.deepEqual(await pc.check(['https://shop.com/a']), { checked: false });
  });
  test('each address is opened once even if listed many times; non-web addresses are ignored', async () => {
    const seen = [];
    pc.useProbe(async (u) => { seen.push(u); return { status: 200, finalUrl: u }; });
    const r = await pc.check(['https://shop.com/a', 'https://shop.com/a', 'https://shop.com/b', 'ftp://x/y', 'javascript:alert(1)', '', null, 7]);
    assert.equal(r.checked, true);
    assert.deepEqual(seen.sort(), ['https://shop.com/a', 'https://shop.com/b']);
    assert.deepEqual(Object.keys(r.results).sort(), seen.sort());
  });
  test('the same address again within a few minutes is not opened again; slow and unsure answers are tried again', async () => {
    let n = 0; let mode = 'ok';
    pc.useProbe(async (u) => { n++; return mode === 'ok' ? { status: 200, finalUrl: u } : mode === 'slow' ? { error: 'timeout' } : { status: 403, finalUrl: u }; });
    await pc.check(['https://shop.com/a']); await pc.check(['https://shop.com/a']);
    assert.equal(n, 1);
    mode = 'slow'; await pc.check(['https://shop.com/b']); await pc.check(['https://shop.com/b']);
    assert.equal(n, 3);
    mode = 'blocked'; await pc.check(['https://shop.com/c']); await pc.check(['https://shop.com/c']);
    assert.equal(n, 5);
  });
  test('no more than the cap are opened, and no more than four at a time', async () => {
    let live = 0; let peak = 0; let opened = 0;
    pc.useProbe(async (u) => { opened++; live++; peak = Math.max(peak, live); await new Promise((r) => setTimeout(r, 5)); live--; return { status: 200, finalUrl: u }; });
    await pc.check(Array.from({ length: 40 }, (_, i) => `https://shop.com/p${i}`));
    assert.equal(opened, pc.MAX_URLS);
    assert.ok(peak <= 4, `peak was ${peak}`);
  });
  test('a visit that throws is "unsure", and does not break the others', async () => {
    pc.useProbe(async (u) => { if (u.endsWith('/bad')) throw new Error('boom'); return { status: 404, finalUrl: u }; });
    const r = await pc.check(['https://shop.com/bad', 'https://shop.com/gone']);
    assert.equal(r.results['https://shop.com/bad'].verdict, 'unsure');
    assert.equal(r.results['https://shop.com/gone'].verdict, 'missing');
  });
});
