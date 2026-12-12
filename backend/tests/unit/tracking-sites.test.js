const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { hostOf, registrableDomain, sameSite, isOnKnownSite } = require('../../src/utils/siteMatch.util');
const { domainsFromPixelStats } = require('../../src/services/trackingSites.service');
const sc = require('../../src/services/campaignScorecard.service');

const NOW = new Date('2026-11-22T10:00:00Z');

describe('which website is a link on?', () => {
  test('www, subdomains, ports, paths, case and a missing protocol all reduce to the same site', () => {
    ['https://www.Shop.com/p/1?x=1', 'shop.com', 'http://checkout.shop.com:8443/cart', 'SHOP.COM.', 'https://m.shop.com'].forEach((u) => assert.equal(registrableDomain(u), 'shop.com', u));
  });
  test('multi-part endings keep their third label: shop.co.uk is not co.uk, and shop.com is not shop.co.uk', () => {
    assert.equal(registrableDomain('https://www.shop.co.uk/x'), 'shop.co.uk');
    assert.equal(registrableDomain('https://store.example.com.au'), 'example.com.au');
    assert.equal(registrableDomain('https://www.shop.co.in'), 'shop.co.in');
    assert.equal(sameSite('https://shop.co.uk', 'https://shop.com'), false);
  });
  test('shops on a hosting platform are different sites: one myshopify.com shop is not another', () => {
    assert.equal(registrableDomain('https://a-shop.myshopify.com/products/x'), 'a-shop.myshopify.com');
    assert.equal(sameSite('https://a-shop.myshopify.com', 'https://b-shop.myshopify.com'), false);
    assert.equal(sameSite('https://a-shop.myshopify.com/x', 'a-shop.myshopify.com'), true);
    assert.equal(registrableDomain('https://my-site.vercel.app'), 'my-site.vercel.app');
  });
  test('things that are not a public site give an empty answer rather than a wrong match', () => {
    ['', null, undefined, 'localhost', 'http://192.168.0.1/x', 'http://[::1]/', 'http://printer.local/', 'not a url at all', 'ftp://', 'javascript:alert(1)'].forEach((u) => assert.equal(registrableDomain(u), '', String(u)));
    assert.equal(sameSite('', ''), false);
    assert.equal(isOnKnownSite('', ['shop.com']), false);
    assert.equal(hostOf('https://Shop.com:99/a'), 'shop.com');
  });
  test('isOnKnownSite matches any of the known sites, ignoring www and paths', () => {
    assert.equal(isOnKnownSite('https://www.shop.com/p', ['other.com', 'shop.com']), true);
    assert.equal(isOnKnownSite('https://shop.net/p', ['other.com', 'shop.com']), false);
    assert.equal(isOnKnownSite('https://shop.com', []), false);
    assert.equal(isOnKnownSite('https://shop.com', null), false);
  });
});

describe("reading Meta's host report", () => {
  const bucket = (rows) => ({ aggregation: 'host', start_time: '2026-11-20T10:00:00+0000', data: rows.map(([value, count]) => ({ value, count: String(count) })) });
  test('adds up the hourly buckets, merges www and checkout into one site, most fires first', () => {
    const d = domainsFromPixelStats([bucket([['www.shop.com', 40], ['checkout.shop.com', 10], ['blog.other.org', 20]]), bucket([['shop.com', 30], ['blog.other.org', 5]])]);
    assert.deepEqual(d, ['shop.com', 'other.org']);
  });
  test('drops stray hosts with under 1% of the fires, and anything that is not a public site', () => {
    const d = domainsFromPixelStats([bucket([['shop.com', 1000], ['preview.tool.io', 5], ['localhost', 400], ['10.0.0.1', 400], ['', 9]])]);
    assert.deepEqual(d, ['shop.com']);
  });
  test('an empty or odd report is an empty list, never an error', () => {
    assert.deepEqual(domainsFromPixelStats([]), []);
    assert.deepEqual(domainsFromPixelStats(null), []);
    assert.deepEqual(domainsFromPixelStats([{ data: null }, null, bucket([['shop.com', 'lots'], ['shop.com', -3], ['shop.com', 0]])]), []);
  });
});

// ---- the review wording --------------------------------------------------------------------------------------------------------------------------------------------
const ad = (over = {}) => ({ id: 1, name: 'A1', headline: 'Rain-proof your commute', primaryText: 'A bag that keeps your laptop dry.', description: 'd', ctaType: 'LEARN_MORE', creativeSourceType: 'creative', creativeSourceId: 5, ...over });
const adSet = (over = {}) => ({ id: 10, name: 'Cold', placement: 'AUTOMATIC', allocationPercent: 100, budgetAmount: 30, targeting: { geo_locations: { countries: ['IN'] }, age_min: 25, age_max: 45 }, ads: [ad()], ...over });
const mdraft = (over = {}) => ({
  id: 1, objective: 'OUTCOME_SALES', goalDescription: 'Sell more backpacks', specialAdCategory: 'NONE', budgetType: 'DAILY', budgetAmount: 30, currency: 'USD', budgetStrategy: 'ABO',
  endDate: '2026-12-20', campaignPlanId: 4, businessBrainVersion: 3,
  planFreshness: { status: 'current', changes: [], reusedAsHistory: false }, planAdherence: { planId: 4, objective: { planned: 'OUTCOME_SALES', final: 'OUTCOME_SALES', kept: true } },
  adSets: [adSet()], ...over,
});
const meta = (tracking, d = {}, over = {}) => sc.evaluateMeta({ draft: mdraft(d), organization: { website: 'https://www.shop.com' }, adAccount: { primaryPixelId: 'px1' }, tracking, standings: { 1: {}, 2: {} }, placementProblems: {}, claimFacts: { ownWords: '' }, currentBrainVersion: 3, allocationProblem: null, now: NOW, ...over });
const conv = (card) => card.items.filter((i) => i.area === 'conversion');
const known = (domains, extra = {}) => ({ known: true, source: 'pixel', domains, days: 7, ...extra });

describe('Meta review: is the Pixel where the ads send people?', () => {
  test('nothing was looked up -> no new check and no change to a sound review', () => {
    const c = meta(undefined);
    assert.equal(conv(c).length, 1);
    assert.equal(c.verdict, 'ready');
  });
  test('the ads go to the business website and the Pixel was seen there -> a pass naming the sites', () => {
    const c = meta(known(['shop.com']));
    const item = conv(c).find((i) => i.level === 'pass' && /where your Pixel was recently active/.test(i.title));
    assert.ok(item); assert.match(item.detail, /last 7 days.*shop\.com/);
    assert.equal(c.verdict, 'ready');
  });
  test("an ad whose own link is on another site -> a warning that says which site, which ad, and what to do; approval is not blocked", () => {
    const c = meta(known(['shop.com']), { adSets: [adSet({ ads: [ad(), ad({ id: 2, name: 'Second', headline: 'h2', destinationUrl: 'https://partner-store.io/products/bag' })] })] });
    const w = conv(c).find((i) => i.level === 'warn');
    assert.ok(w);
    assert.match(w.title, /^An ad sends people to a site where your Pixel was not seen: partner-store\.io\.$/);
    assert.match(w.detail, /recorded visits on shop\.com.*not counted unless the Pixel is installed there \("Second"\)/s);
    assert.match(w.fix, /Install the same Pixel on partner-store\.io, or send these ads to a page on shop\.com/);
    assert.equal(c.counts.block, 0); assert.equal(c.verdict, 'ready_with_warnings');
    assert.doesNotThrow(() => sc.assertNoBlockers(c));
  });
  test('a link on a subdomain of the Pixel site, with a different protocol or www, is the same site', () => {
    const c = meta(known(['shop.com']), { adSets: [adSet({ ads: [ad({ destinationUrl: 'http://checkout.shop.com/cart' }), ad({ id: 2, destinationUrl: 'https://www.shop.com/p' })] })] });
    assert.ok(!conv(c).some((i) => i.level === 'warn'));
  });
  test('several ads on several other sites are counted once each and the names are shortened', () => {
    const ads = ['a.com', 'b.com', 'c.com', 'd.com'].map((h, i) => ad({ id: i + 1, name: `Ad ${i + 1}`, headline: `h${i}`, destinationUrl: `https://${h}/x` }));
    const w = conv(meta(known(['shop.com']), { adSets: [adSet({ ads })] })).find((i) => i.level === 'warn');
    assert.match(w.title, /^4 ads send people to sites where your Pixel was not seen: a\.com, b\.com, c\.com, d\.com\.$/);
    assert.match(w.detail, /"Ad 1", "Ad 2", "Ad 3" and 1 more/);
  });
  test('a Pixel that recorded nothing is its own warning, and the sites are not compared', () => {
    const c = meta(known([]));
    const w = conv(c).find((i) => i.level === 'warn');
    assert.match(w.title, /has not recorded any visits in the last 7 days/);
    assert.match(w.fix, /Events Manager/);
    assert.equal(conv(c).filter((i) => i.level === 'warn').length, 1);
  });
  test("when Meta could not be asked, it says so (information, not a warning) and only for conversion objectives", () => {
    const c = meta({ known: false, reason: 'unavailable' });
    assert.ok(conv(c).some((i) => i.level === 'info' && /could not be checked just now/.test(i.title)));
    assert.equal(c.counts.warn, 0);
    const traffic = meta({ known: false, reason: 'unavailable' }, { objective: 'OUTCOME_TRAFFIC' }, { adAccount: {} });
    assert.ok(!conv(traffic).some((i) => /Pixel is installed on|could not be checked/.test(i.title)));
  });
  test('no Pixel chosen -> only the existing blocker, no tracking-site noise', () => {
    const c = meta(known(['shop.com']), {}, { adAccount: { primaryPixelId: null } });
    assert.equal(conv(c).length, 1);
    assert.equal(conv(c)[0].level, 'block');
  });
  test('an ad with no destination and no website is left to the landing-page check', () => {
    const c = meta(known(['shop.com']), {}, { organization: { website: null } });
    assert.ok(c.items.some((i) => i.area === 'landing' && i.level === 'block'));
    assert.ok(!conv(c).some((i) => /where your Pixel/.test(i.title)));
  });
});

describe('Google review: is the conversion tag where the ads send people?', () => {
  const gad = (over = {}) => ({ headlines: ['One', 'Two', 'Three'], descriptions: ['Desc one', 'Desc two'], finalUrl: 'https://shop.com/p', ...over });
  const gdraft = (over = {}) => ({
    id: 2, advertisingChannelType: 'SEARCH', goalDescription: 'Sell backpacks', endDate: '2026-12-20', googleCampaignPlanId: 9, businessBrainVersion: 3,
    planFreshness: { status: 'current', changes: [] }, planAdherence: { planId: 9, channelType: { planned: 'SEARCH', final: 'SEARCH', kept: true } },
    bidding: { strategy: 'MAXIMIZE_CONVERSIONS', signals: { trackingSetUp: true } }, budgetAdvisory: null, negativeKeywords: ['free'],
    adGroups: [{ name: 'Backpacks', keywords: [{ text: 'rain backpack', matchType: 'PHRASE' }], ads: [gad()] }], assetGroups: [], ...over,
  });
  const g = (tracking, d = {}) => sc.evaluateGoogle({ draft: gdraft(d), tracking, claimFacts: {}, currentBrainVersion: 3, now: NOW });
  const store = (domains) => ({ known: true, source: 'store', domains });

  test('not looked up -> nothing added', () => assert.ok(!conv(g(undefined)).some((i) => /store|tag/i.test(i.title))));
  test("the ad group's page is on the store's site -> a pass that says this is judged from the store", () => {
    const item = conv(g(store(['shop.com']))).find((i) => /store\'s sales come from/.test(i.title));
    assert.ok(item); assert.equal(item.level, 'pass'); assert.match(item.detail, /does not say where a conversion tag is installed, so this is judged from your store/);
  });
  test('an ad group or Performance Max asset group on another site -> a warning naming the group', () => {
    const c = g(store(['shop.com']), { adGroups: [{ name: 'Partner', keywords: [{ text: 'k' }], ads: [gad({ finalUrl: 'https://other-brand.net/x' })] }], assetGroups: [{ name: 'PMax group', finalUrl: 'https://shop.com/y', headline: 'x' }] });
    const w = conv(c).find((i) => i.level === 'warn' && /conversion tag was not seen/.test(i.title));
    assert.ok(w); assert.match(w.title, /other-brand\.net/); assert.match(w.detail, /"Partner"/); assert.doesNotMatch(w.detail, /PMax group/);
    assert.equal(c.counts.block, 0);
  });
  test('only conversion-based bidding is checked; click bidding and a campaign with no tracking set up are left alone', () => {
    const clicks = g(store(['shop.com']), { bidding: { strategy: 'MAXIMIZE_CLICKS' }, adGroups: [{ name: 'P', keywords: [{ text: 'k' }], ads: [gad({ finalUrl: 'https://other-brand.net/x' })] }] });
    assert.ok(!conv(clicks).some((i) => /conversion tag/.test(i.title)));
    const none = g(store(['shop.com']), { bidding: { strategy: 'MAXIMIZE_CONVERSIONS', signals: { trackingSetUp: false } }, adGroups: [{ name: 'P', keywords: [{ text: 'k' }], ads: [gad({ finalUrl: 'https://other-brand.net/x' })] }] });
    assert.ok(conv(none).some((i) => i.level === 'block'));
    assert.ok(!conv(none).some((i) => /conversion tag was not seen/.test(i.title)));
  });
  test('without a connected store (or orders) the limit is stated; a failed lookup says nothing', () => {
    ['no_store', 'no_orders'].forEach((reason) => assert.ok(conv(g({ known: false, reason })).some((i) => i.level === 'info' && /does not say which website your conversion tag is on/.test(i.title)), reason));
    assert.ok(!conv(g({ known: false, reason: 'unavailable' })).some((i) => /conversion tag/.test(i.title)));
  });
});
