import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const t = await import('../src/utils/destinationLink.js');
const read = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8');

describe('checking a link as it is typed (the same rules as the server)', () => {
  test('blank is fine and means the default', () => { for (const v of ['', '   ', null, undefined]) assert.deepEqual(t.checkLink(v), { ok: true, url: null, problem: '' }); });
  test('a missing protocol is added; a real link is kept as it is', () => {
    assert.equal(t.checkLink('shop.example.com/p/blue-bag').url, 'https://shop.example.com/p/blue-bag');
    assert.equal(t.checkLink(' https://shop.example.com/p/1?color=blue&size=m ').url, 'https://shop.example.com/p/1?color=blue&size=m');
    assert.equal(t.checkLink('http://shop.example.com/').url, 'http://shop.example.com/');
  });
  test('what would make a broken or unsafe ad is refused, each in its own words', () => {
    const cases = [['javascript:alert(1)', /http/], ['data:text/html,hi', /http/], ['ftp://x.com/a', /http/], ['https://a b.com', /space/], ['http://localhost:3000/x', /own computer/],
      ['https://127.0.0.1/x', /numeric/], ['https://u:p@shop.com/', /username/], ['https://nodots/x', /website name/], [`https://x.com/${'a'.repeat(2100)}`, /too long/]];
    for (const [input, re] of cases) { const r = t.checkLink(input); assert.equal(r.ok, false, input.slice(0, 30)); assert.match(r.problem, re, input.slice(0, 30)); assert.equal(r.url, null); }
  });
});

describe('saying where an ad goes', () => {
  test('its own link, else the fallback, else nowhere', () => {
    assert.deepEqual(t.whereItGoes('https://a.com/p/1', 'https://site.com'), { url: 'https://a.com/p/1', own: true, text: 'a.com/p/1' });
    assert.deepEqual(t.whereItGoes(null, 'https://site.com/'), { url: 'https://site.com/', own: false, text: 'site.com' });
    assert.deepEqual(t.whereItGoes('', null), { url: null, own: false, text: '' });
  });
  test('a link on another site is noticed, www and case are not', () => {
    assert.equal(t.isOtherSite('https://other.org/x', 'https://brand.com'), true);
    assert.equal(t.isOtherSite('https://www.Brand.com/p', 'https://brand.com'), false);
    assert.equal(t.isOtherSite(null, 'https://brand.com'), false); assert.equal(t.isOtherSite('https://a.com', null), false);
  });
  test('product pages offered as suggestions are only real web addresses', () => {
    const list = t.productLinks([{ name: 'Bag', url: 'https://s.com/p/bag' }, { name: 'No page' }, { name: 'Bad', url: 'javascript:1' }, { url: 'http://s.com/x' }, null]);
    assert.deepEqual(list.map((l) => l.url), ['https://s.com/p/bag', 'http://s.com/x']); assert.equal(list[1].name, 's.com/x'); assert.deepEqual(t.productLinks(undefined), []);
  });
});

describe('the screens use it', () => {
  const panel = read('../src/components/ads/panels/CampaignBuilderPanel.js');
  test('both generate forms have the link field and cannot be sent with a bad link', () => {
    assert.match(panel, /id="metaDestinationUrl"/); assert.match(panel, /id="finalUrl" value=\{finalUrl\}/);
    assert.match(panel, /destinationUrl: destinationUrl\.trim\(\) \|\| undefined/); assert.match(panel, /!checkLink\(destinationUrl\)\.ok/); assert.match(panel, /!checkLink\(finalUrl\)\.ok/);
  });
  test('Meta ads, Google Search ads and Performance Max asset groups can each be changed', () => {
    assert.match(panel, /<MetaAdLink ad=\{ad\}/); assert.match(panel, /<GoogleAdLink ad=\{ad\}/); assert.match(panel, /<PmaxAssetLink group=\{group\}/);
  });
  test('both platforms show the one business website as the fallback (either setting; the server keeps them equal)', () => {
    assert.match(panel, /useGetBrandProfileQuery\(organizationId[^)]*\)\.data\?\.brandProfile\?\.website \|\| orgData\?\.website/); assert.match(panel, /orgData\?\.website/); assert.match(panel, /orgData\?\.role !== 'viewer'/);
  });
  test('the endpoints are the ones the server has', () => {
    assert.match(read('../src/store/api/campaignBuilderApi.js'), /campaign-drafts\/ads\/\$\{adId\}\/destination/); assert.match(read('../src/store/api/googleCampaignBuilderApi.js'), /google-campaign-drafts\/ads\/\$\{adId\}\/final-url/);
  });
});
