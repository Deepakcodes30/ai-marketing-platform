require('../helpers/env');
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const conv = require('../../src/services/googleConversionSetup.service');
const neg = require('../../src/services/googleNegativeKeywords.service');
const pmax = require('../../src/services/googlePerformanceMax.service');
const builder = require('../../src/services/googleCampaignBuilder.service');

const act = (id, category, o = {}) => ({ id, name: `Action ${id}`, category, origin: 'WEBSITE', primary: true, conversions30: 10, resourceName: `customers/1/conversionActions/${id}`, ...o });
const setup = (actions, o = {}) => ({ actions, conversionCustomer: '1', trackingStatus: 'CONVERSION_TRACKING_MANAGED_BY_SELF', metricsUnavailable: false, ...o });
const select = (o) => conv.validateSelection({ goalType: 'PURCHASE', businessGoal: 'SALES', selectedIds: ['1'], setup: setup([act('1', 'PURCHASE')]), customerId: '1', ...o });
const refuses = (o) => assert.throws(() => select(o), (e) => (e.statusCode ?? e.status) === 400);

describe('Google conversion goals', () => {
  test('a matching action is accepted', () => assert.equal(select({}).selected[0].id, '1'));
  test('an unknown goal type is refused', () => refuses({ goalType: 'MAGIC' }));
  test('nothing selected is refused', () => { refuses({ selectedIds: [] }); refuses({ selectedIds: undefined }); });
  test('more than 3 actions is refused', () => refuses({ selectedIds: ['1', '2', '3', '4'], setup: setup(['1', '2', '3', '4'].map((i) => act(i, 'PURCHASE'))) }));
  test('an action that is not in THIS account (or not enabled) is refused', () => refuses({ selectedIds: ['999'] }));
  test('a lead action cannot be used for a purchase goal', () => refuses({ setup: setup([act('1', 'SUBMIT_LEAD_FORM')]) }));
  test('an account whose tracking is owned by another account is refused', () => {
    refuses({ setup: setup([act('1', 'PURCHASE')], { conversionCustomer: '999' }) });
    assert.equal(conv.isCrossAccount(setup([], { conversionCustomer: '12-3' }), '123'), false);
  });
  test('duplicate ids count once', () => assert.equal(select({ selectedIds: ['1', '1'] }).selected.length, 1));
  test('a goal that does not fit the business goal only warns', () => {
    const r = select({ goalType: 'LEAD', businessGoal: 'SALES', setup: setup([act('1', 'SUBMIT_LEAD_FORM')]) });
    assert.ok(r.warnings.length > 0);
  });
  test('add-to-cart for a sales goal is explained as a poor target', () => assert.match(conv.checkGoalFit('SALES', 'ADD_TO_CART'), /before the sale/));
  test('fitting goals produce no warning, OTHER never warns', () => {
    assert.equal(conv.checkGoalFit('SALES', 'PURCHASE'), null);
    assert.equal(conv.checkGoalFit('LEADS', 'PHONE_CALL'), null);
    assert.equal(conv.checkGoalFit('SALES', 'OTHER'), null);
  });
  test('a secondary action, or one with no recent conversions, is warned about', () => {
    const r = select({ setup: setup([act('1', 'PURCHASE', { primary: false, conversions30: 0 })]) });
    assert.ok(r.warnings.length >= 2);
  });
});

describe('Google negative keywords', () => {
  const T = neg.tokens;
  const n = (text, matchType) => ({ tokens: T(text), matchType });
  test('exact blocks only the whole query', () => {
    assert.equal(neg.wouldBlock(n('leather wallet', 'EXACT'), T('leather wallet')), true);
    assert.equal(neg.wouldBlock(n('leather wallet', 'EXACT'), T('buy leather wallet')), false);
  });
  test('phrase blocks contiguous, in-order words', () => {
    assert.equal(neg.wouldBlock(n('leather wallet', 'PHRASE'), T('buy leather wallet online')), true);
    assert.equal(neg.wouldBlock(n('leather wallet', 'PHRASE'), T('wallet leather')), false);
    assert.equal(neg.wouldBlock(n('leather wallet', 'PHRASE'), T('leather coin wallet')), false);
  });
  test('broad blocks all the words in any order', () => {
    assert.equal(neg.wouldBlock(n('leather wallet', 'BROAD'), T('wallet for leather')), true);
    assert.equal(neg.wouldBlock(n('leather wallet', 'BROAD'), T('leather bag')), false);
  });
  test('empty input blocks nothing', () => { assert.equal(neg.wouldBlock(n('', 'PHRASE'), T('x y')), false); assert.equal(neg.wouldBlock(n('x', 'PHRASE'), []), false); });

  const biz = 'We sell handmade leather wallets and bags online for customers across the country every day of the week';
  const run = (candidates, o = {}) => neg.evaluate({ candidates, positiveKeywords: ['leather wallets', 'leather bags'], businessText: biz, campaignText: '', ...o });
  test('a negative that would block your own keyword is never applied', () => {
    const r = run([{ term: 'wallets', matchType: 'PHRASE' }, { term: 'leather', matchType: 'PHRASE' }, { term: 'leather bags', matchType: 'EXACT' }]);
    assert.equal(r.applied.length + r.suggested.length, 0);
    assert.ok(r.rejected.every((x) => x.reasons.some((y) => y.code === 'BLOCKS_OWN_KEYWORD')));
  });
  test('a negative the business itself uses is rejected', () => assert.ok(run([{ term: 'handmade', matchType: 'PHRASE' }]).rejected.length === 1));
  test('job seekers are applied for a business that does not hire', () => assert.ok(run([{ term: 'jobs', matchType: 'PHRASE', intent: 'JOB_SEEKER' }]).applied.some((a) => a.term === 'jobs')));
  test('"free" is only a suggestion without evidence of waste', () => {
    const r = run([{ term: 'free', matchType: 'PHRASE', intent: 'FREEBIE' }]);
    assert.equal(r.applied.length, 0);
    assert.equal(r.suggested.length, 1);
  });
  test('a BROAD negative is never created (widest allowed is phrase)', () => {
    const r = run([{ term: 'jobs', matchType: 'BROAD', intent: 'JOB_SEEKER' }]);
    assert.ok([...r.applied, ...r.suggested].every((x) => x.matchType !== 'BROAD'));
  });
  test('garbage candidates never throw', () => assert.doesNotThrow(() => run([null, undefined, {}, { term: 5 }, { term: '' }, 'x'])));
  test('with almost no business text nothing is auto-applied on thin evidence', () => {
    const r = run([{ term: 'jobs', matchType: 'PHRASE', intent: 'JOB_SEEKER' }], { businessText: 'shop' });
    assert.equal(r.applied.length, 0);
  });
  test('buildPlan never applies a term that blocks a positive keyword, whatever the source', () => {
    const plan = neg.buildPlan({ aiCandidates: [{ term: 'wallets', matchType: 'PHRASE', intent: 'OTHER' }], legacyTerms: ['leather bags'], positiveKeywords: ['leather wallets', 'leather bags'], businessText: biz, campaignText: '', searchTerms: null });
    assert.deepEqual(neg.appliedTerms(plan).filter((t) => /wallets?|leather bags/.test(t.term ?? t)), []);
  });
});

describe('Google Search ad text limits (RSA)', () => {
  const L = builder.RSA_LIMITS;
  const s = (n) => 'a'.repeat(n);
  test('limits are Google\'s: 30 / 90, up to 15 headlines and 4 descriptions', () => {
    assert.deepEqual([L.HEADLINE_CHARS, L.DESCRIPTION_CHARS, L.MAX_HEADLINES, L.MAX_DESCRIPTIONS], [30, 90, 15, 4]);
  });
  test('a 30-character headline passes and 31 is dropped', () => {
    const r = builder.cleanRsaText({ headlines: [s(30), s(31)], descriptions: [] });
    assert.deepEqual(r.headlines, [s(30)]);
  });
  test('a 90-character description passes and 91 is dropped', () => {
    const r = builder.cleanRsaText({ headlines: [], descriptions: [s(90), s(91)] });
    assert.deepEqual(r.descriptions, [s(90)]);
  });
  test('counts are capped at 15 and 4', () => {
    const r = builder.cleanRsaText({ headlines: Array.from({ length: 30 }, (_, i) => `Headline ${i}`), descriptions: Array.from({ length: 9 }, (_, i) => `Description ${i}`) });
    assert.equal(r.headlines.length, 15);
    assert.equal(r.descriptions.length, 4);
  });
  test('duplicates, blanks and non-strings are removed', () => {
    const r = builder.cleanRsaText({ headlines: ['Buy now', 'buy now', '  ', '', null, 7, {}, 'Shop wallets'], descriptions: null });
    assert.deepEqual(r.headlines, ['Buy now', 'Shop wallets']);
    assert.deepEqual(r.descriptions, []);
  });
  test('missing input never throws', () => assert.doesNotThrow(() => builder.cleanRsaText({})));
  test('callouts and snippet values are limited to 25 characters', () => {
    const r = builder.cleanSearchExtensions({ callouts: [s(25), s(26), ' Free shipping '], structuredSnippet: { header: 'Types', values: [s(25), s(26), 'a', 'b', 'c'] } });
    assert.deepEqual(r.callouts, [s(25), 'Free shipping']);
    assert.deepEqual(r.structuredSnippet.values, [s(25), 'a', 'b', 'c']);
  });
  test('only the two safe snippet headers are allowed, and at least 3 values', () => {
    assert.equal(builder.cleanSearchExtensions({ structuredSnippet: { header: 'Brands', values: ['a', 'b', 'c'] } }).structuredSnippet, null);
    assert.equal(builder.cleanSearchExtensions({ structuredSnippet: { header: 'Types', values: ['a', 'b'] } }).structuredSnippet, null);
  });
});

describe('Google Performance Max copy limits', () => {
  const P = pmax.PMAX;
  const good = () => ({
    headlines: ['Short one', 'Second headline', 'Third headline here'],
    longHeadlines: ['A long headline that explains what the business offers'],
    descriptions: ['Short description', 'A longer description that says a little more about the offer.'],
  });
  const fails = (o) => assert.throws(() => pmax.cleanAndValidateTextAssets({ ...good(), ...o }), (e) => e.code === 'AI_PARSE_ERROR');
  test('valid copy passes', () => assert.equal(pmax.cleanAndValidateTextAssets(good()).headlines.length, 3));
  test('limits match Google\'s', () => { assert.equal(P.HEADLINE.chars, 30); assert.equal(P.LONG_HEADLINE.chars, 90); assert.equal(P.DESCRIPTION.chars, 90); assert.equal(P.BUSINESS_NAME_CHARS, 25); });
  test('fewer than 3 usable headlines fails (over-long ones are dropped, never clipped)', () => fails({ headlines: ['ok headline', 'x'.repeat(31), 'y'.repeat(40)] }));
  test('no long headline fails', () => fails({ longHeadlines: ['z'.repeat(91)] }));
  test('fewer than 2 descriptions fails', () => fails({ descriptions: ['only one'] }));
  test('at least one short headline (15) and short description (60) is required', () => {
    fails({ headlines: ['a'.repeat(20), 'b'.repeat(21), 'c'.repeat(22)] });
    fails({ descriptions: ['d'.repeat(70), 'e'.repeat(80)] });
  });
  test('counts are capped (15 headlines, 5 long headlines, 5 descriptions)', () => {
    const r = pmax.cleanAndValidateTextAssets({ headlines: Array.from({ length: 30 }, (_, i) => `Head ${i}`), longHeadlines: Array.from({ length: 9 }, (_, i) => `Long headline number ${i}`), descriptions: Array.from({ length: 9 }, (_, i) => `Desc ${i}`) });
    assert.deepEqual([r.headlines.length, r.longHeadlines.length, r.descriptions.length], [15, 5, 5]);
  });
  test('business name is never truncated: too long is refused', () => {
    assert.equal(pmax.resolveBusinessName('A'.repeat(25), 'x'), 'A'.repeat(25));
    assert.throws(() => pmax.resolveBusinessName('A'.repeat(26), 'x'), (e) => e.statusCode === 400 || e.status === 400);
    assert.throws(() => pmax.resolveBusinessName('', ''));
  });
  test('search themes: over-long / over-wordy / duplicate themes are dropped, never clipped', () => {
    const r = pmax.cleanSearchThemes(['leather wallets', 'Leather Wallets', 'one two three four five six', 'x'.repeat(81), 42, null, 'good theme!!']);
    assert.deepEqual(r, ['leather wallets', 'good theme']);
  });
  test('at most 25 themes', () => assert.equal(pmax.cleanSearchThemes(Array.from({ length: 40 }, (_, i) => `theme ${String.fromCharCode(97 + (i % 26))}${'x'.repeat(i)}`)).length, 25));
});

describe('Google budget advisory', () => {
  test('no history gives no opinion (never an invented one)', () => {
    assert.equal(pmax.computeBudgetAdvisory({ dailyBudget: 10, costMicros: 100e6, conversions: 4, currency: 'USD' }), null);
    assert.equal(pmax.computeBudgetAdvisory({ dailyBudget: 10, costMicros: 0, conversions: 50, currency: 'USD' }), null);
  });
  test('a budget under 3x CPA is flagged low, with the number', () => {
    const r = pmax.computeBudgetAdvisory({ dailyBudget: 20, costMicros: 1000e6, conversions: 20, currency: 'USD' }); // CPA 50
    assert.equal(r.status, 'low');
    assert.equal(r.averageCpa, 50);
    assert.equal(r.recommendedDailyBudget, 150);
  });
  test('a budget at 3x CPA is ok', () => assert.equal(pmax.computeBudgetAdvisory({ dailyBudget: 150, costMicros: 1000e6, conversions: 20, currency: 'USD' }).status, 'ok'));
});

describe('Google campaign type and what is created', () => {
  test('only Search and Performance Max are valid channel types', () => {
    const src = require('node:fs').readFileSync(require.resolve('../../src/services/googleCampaignPlanner.service'), 'utf8');
    assert.match(src, /VALID_CHANNEL_TYPES = \['SEARCH', 'PERFORMANCE_MAX'\]/);
  });
  const ops = (o = {}) => pmax.buildPerformanceMaxOperations({
    customerId: '123', draft: { name: 'Test', finalUrl: 'https://example.com', biddingFocus: 'CONVERSIONS', ...o.draft }, assetGroup: { name: 'AG', finalUrls: ['https://example.com'], headlines: ['a', 'b', 'c'], longHeadlines: ['l'], descriptions: ['d', 'e'], businessName: 'Biz' },
    budgetMicros: 50_000_000, startDate: '2030-01-01', endDate: '2030-02-01', locationPlan: { legacy: 'geoTargetConstants/2356' }, languageConstant: 'languageConstants/1000', images: { landscape: [], square: [], logo: [] }, ...o,
  }).operations;
  test('the campaign is always created PAUSED, as a Performance Max channel', () => {
    const c = ops().find((x) => x.campaignOperation).campaignOperation.create;
    assert.equal(c.status, 'PAUSED');
    assert.equal(c.advertisingChannelType, 'PERFORMANCE_MAX');
  });
  test('the budget is the exact amount asked for and not shared', () => {
    const b = ops().find((x) => x.campaignBudgetOperation).campaignBudgetOperation.create;
    assert.equal(b.amountMicros, 50_000_000);
    assert.equal(b.explicitlyShared, false);
  });
  test('Performance Max never gets a click-bidding strategy', () => {
    const c = JSON.stringify(ops().find((x) => x.campaignOperation).campaignOperation.create);
    assert.ok(!/maximizeClicks|manualCpc/i.test(c));
    assert.match(c, /maximizeConversions/);
  });
  test('value focus uses Maximize Conversion Value', () => assert.match(JSON.stringify(ops({ draft: { biddingFocus: 'CONVERSION_VALUE' } }).find((x) => x.campaignOperation)), /maximizeConversionValue/));
  const campaignOf = (o) => ops(o).find((x) => x.campaignOperation).campaignOperation.create;
  const fue = (c) => (c.assetAutomationSettings || []).filter((a) => a.assetAutomationType === 'FINAL_URL_EXPANSION_TEXT_ASSET_AUTOMATION');
  test('the removed campaign-level URL expansion field is never sent', () => {
    for (const urlExpansionOptOut of [true, false, undefined]) {
      const c = campaignOf({ draft: { urlExpansionOptOut } });
      assert.ok(!('urlExpansionOptOut' in c) && !('url_expansion_opt_out' in c));
      assert.ok(!/urlExpansionOptOut|url_expansion_opt_out/i.test(JSON.stringify(ops({ draft: { urlExpansionOptOut } }))));
    }
  });
  test('URL expansion is carried by the asset automation setting, stated exactly once', () => {
    assert.deepEqual(fue(campaignOf({ draft: { urlExpansionOptOut: true } })).map((a) => a.assetAutomationStatus), ['OPTED_OUT']);
    assert.deepEqual(fue(campaignOf({ draft: { urlExpansionOptOut: false } })).map((a) => a.assetAutomationStatus), ['OPTED_IN']);
    assert.deepEqual(fue(campaignOf({ draft: {} })).map((a) => a.assetAutomationStatus), ['OPTED_OUT'], 'opted out unless the person allowed it');
  });
  test('a caller-supplied URL expansion setting is not duplicated', () => {
    const supplied = [{ assetAutomationType: 'FINAL_URL_EXPANSION_TEXT_ASSET_AUTOMATION', assetAutomationStatus: 'OPTED_IN' }];
    const c = pmax.buildPerformanceMaxOperations({ ...{ customerId: '1' }, draft: { name: 'T', finalUrl: 'https://e.com', biddingFocus: 'CONVERSIONS', urlExpansionOptOut: true }, assetGroup: { name: 'AG', finalUrls: ['https://e.com'], headlines: [], longHeadlines: [], descriptions: [], businessName: 'B' }, budgetMicros: 1, startDate: '2030-01-01', endDate: '2030-02-01', locationPlan: { legacy: 'geoTargetConstants/2356' }, languageConstant: 'languageConstants/1000', images: { landscape: [], square: [], logos: [] }, assetAutomationSettings: supplied }).operations.find((x) => x.campaignOperation).campaignOperation.create;
    assert.equal(fue(c).length, 1);
  });
  test('no operation enables anything', () => assert.ok(!JSON.stringify(ops()).includes('"ENABLED"')));
});
