const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const sc = require('../../src/services/campaignScorecard.service');

const NOW = new Date('2026-11-22T10:00:00Z');
const ad = (over = {}) => ({ id: 1, name: 'A1', headline: 'Rain-proof your commute', primaryText: 'A bag that keeps your laptop dry.', description: 'd', ctaType: 'LEARN_MORE', creativeSourceType: 'creative', creativeSourceId: 5, ...over });
const adSet = (over = {}) => ({ id: 10, name: 'Cold', placement: 'AUTOMATIC', allocationPercent: 100, budgetAmount: 30, targeting: { geo_locations: { countries: ['IN'] }, age_min: 25, age_max: 45 }, ads: [ad()], ...over });
const draft = (over = {}) => ({
  id: 1, objective: 'OUTCOME_SALES', goalDescription: 'Sell more backpacks', specialAdCategory: 'NONE', budgetType: 'DAILY', budgetAmount: 30, currency: 'USD', budgetStrategy: 'ABO',
  endDate: '2026-12-20', campaignPlanId: 4, businessBrainVersion: 3,
  planFreshness: { status: 'current', changes: [], reusedAsHistory: false }, planAdherence: { planId: 4, objective: { planned: 'OUTCOME_SALES', final: 'OUTCOME_SALES', kept: true } },
  adSets: [adSet()], ...over,
});
const input = (over = {}, d = {}) => ({ draft: draft(d), organization: { website: 'https://shop.example.com' }, adAccount: { primaryPixelId: 'px1' }, standings: { 1: {} }, placementProblems: {}, claimFacts: { ownWords: '' }, currentBrainVersion: 3, allocationProblem: null, now: NOW, ...over });
const meta = (over, d) => sc.evaluateMeta(input(over, d));
const has = (card, level, re, area) => card.items.some((i) => i.level === level && re.test(`${i.title} ${i.detail || ''}`) && (!area || i.area === area));

describe('a sound Meta campaign', () => {
  test('is ready, with passes and no blockers or warnings, and says it is not a forecast', () => {
    const c = meta();
    assert.equal(c.verdict, 'ready'); assert.equal(c.counts.block, 0); assert.equal(c.counts.warn, 0); assert.ok(c.counts.pass >= 8);
    assert.match(c.note, /does not predict sales, leads or ROAS/);
    assert.ok(c.areas.every((a) => ['pass', 'info'].includes(a.level)));
  });
  test('says what it did not check instead of passing it', () => {
    const c = meta();
    assert.ok(has(c, 'info', /landing page itself is not opened/i, 'landing'));
    assert.ok(has(c, 'info', /minimum budget is checked when you approve/i, 'budget'));
  });
});

describe('blockers (approval is refused)', () => {
  test('no website', () => assert.ok(has(meta({ organization: { website: null } }), 'block', /no website/i, 'landing')));
  test('a conversion objective with no Pixel', () => assert.ok(has(meta({ adAccount: { primaryPixelId: null } }), 'block', /no Pixel chosen/i, 'conversion')));
  test('a traffic objective needs no Pixel', () => assert.equal(meta({ adAccount: { primaryPixelId: null } }, { objective: 'OUTCOME_TRAFFIC' }).counts.block, 0));
  test('an ad set with no location', () => assert.ok(has(meta({}, { adSets: [adSet({ targeting: { age_min: 25, age_max: 45 } })] }), 'block', /no location/i, 'audience')));
  test('ad sets that add up to more than the budget', () => assert.ok(has(meta({ allocationProblem: 'The ad sets add up to 60.00 USD' }), 'block', /add up to more than the budget/i, 'budget')));
  test('an end date under 24 hours away', () => assert.ok(has(meta({}, { endDate: '2026-11-22' }), 'block', /end date is too close/i, 'budget')));
  test('an ad with no creative, a missing creative, a blocked one and a placement problem', () => {
    assert.ok(has(meta({}, { adSets: [adSet({ ads: [ad({ creativeSourceType: null, creativeSourceId: null })] })] }), 'block', /has no creative/i, 'creative'));
    assert.ok(has(meta({ standings: { 1: { missing: true } } }), 'block', /no longer exists/i, 'creative'));
    assert.ok(has(meta({ standings: { 1: { blocked: 'It failed its quality check.' } } }), 'block', /cannot be used.*failed its quality check/is, 'creative'));
    assert.ok(has(meta({ placementProblems: { 10: ['Ad "A1" isn\'t a vertical (9:16) video'] } }), 'block', /Placement problem.*vertical/is, 'creative'));
  });
  test('an ad with no headline or no text', () => assert.ok(has(meta({}, { adSets: [adSet({ ads: [ad({ headline: '' })] })] }), 'block', /no headline or no main text/i, 'copy')));
  test('the verdict is blocked and the gate refuses with the blockers listed', () => {
    const c = meta({ organization: { website: null } });
    assert.equal(c.verdict, 'blocked');
    assert.throws(() => sc.assertNoBlockers(c), (e) => e.statusCode === 400 && e.code === 'CAMPAIGN_REVIEW_BLOCKED' && /no website/i.test(e.message) && e.details.blockers.length === 1 && /Brand Setup/.test(e.details.blockers[0].fix));
  });
  test('the gate lets warnings through', () => assert.doesNotThrow(() => sc.assertNoBlockers(meta({}, { campaignPlanId: 4, planFreshness: { status: 'changed', changes: [{ label: 'The budget is different.' }], reusedAsHistory: true } }))));
});

describe('warnings (shown, not blocking)', () => {
  test('a plan reused only as background, and a departure from the plan objective', () => {
    const c = meta({}, { planFreshness: { status: 'changed', changes: [{ label: 'The budget is different.' }], reusedAsHistory: true }, planAdherence: { planId: 4, objective: { kept: false, reason: 'No Pixel.' } } });
    assert.ok(has(c, 'warn', /out-of-date plan.*background only.*budget is different/is, 'plan'));
    assert.ok(has(c, 'warn', /departs from the plan's objective/i, 'plan'));
    assert.equal(c.verdict, 'ready_with_warnings');
  });
  test('an older plan that cannot be confirmed, and a draft with no record, are information', () => {
    assert.ok(has(meta({}, { planFreshness: { status: 'unverified', changes: [] } }), 'info', /cannot be confirmed/i, 'plan'));
    assert.ok(has(meta({}, { planFreshness: null }), 'info', /whether the plan matched was not recorded/i, 'plan'));
    assert.ok(has(meta({}, { campaignPlanId: null, planFreshness: null, planAdherence: null }), 'info', /without a saved plan/i, 'plan'));
  });
  test('the Business Brain changed since the draft', () => assert.ok(has(meta({ currentBrainVersion: 6 }), 'warn', /business knowledge has changed.*version 3.*version 6/is, 'plan')));
  test('goal fit: sales goal on an attention objective; leads goal on traffic; awareness goal on a sales objective', () => {
    assert.ok(has(meta({}, { objective: 'OUTCOME_AWARENESS' }), 'warn', /goal is about sales/i, 'goal'));
    assert.ok(has(meta({ adAccount: {} }, { objective: 'OUTCOME_TRAFFIC', goalDescription: 'Get more enquiries and bookings' }), 'warn', /enquiries or sign-ups/i, 'goal'));
    assert.ok(has(meta({}, { objective: 'OUTCOME_SALES', goalDescription: 'Build brand awareness in Pune' }), 'warn', /about being known/i, 'goal'));
    assert.ok(has(meta(), 'pass', /fits what you asked for/i, 'goal'));
  });
  test('an old draft with no goal recorded cannot be compared', () => assert.ok(has(meta({}, { goalDescription: null }), 'info', /goal was not recorded/i, 'goal')));
  test('a very narrow age range, and ad sets that target the same people', () => {
    assert.ok(has(meta({}, { adSets: [adSet({ targeting: { geo_locations: { countries: ['IN'] }, age_min: 30, age_max: 33 } })] }), 'warn', /very narrow/i, 'audience'));
    const same = meta({}, { adSets: [adSet({ id: 10, name: 'A' }), adSet({ id: 11, name: 'B', ads: [ad({ id: 2 })] })], budgetStrategy: 'ABO' });
    assert.ok(has(same, 'warn', /exactly the same people/i, 'audience'));
  });
  test('a run of under three days; an insecure website', () => {
    assert.ok(has(meta({}, { endDate: '2026-11-24' }), 'warn', /less than three days/i, 'budget'));
    assert.ok(has(meta({ organization: { website: 'http://shop.example.com' } }), 'warn', /not secure/i, 'landing'));
  });
  test('an unapproved creative the person chose; the same creative in every ad of an ad set', () => {
    assert.ok(has(meta({ standings: { 1: { warning: 'It needs your review before it is used in ads.' } } }), 'warn', /has not been approved/i, 'creative'));
    const twins = meta({ standings: { 1: {}, 2: {} } }, { adSets: [adSet({ ads: [ad({ id: 1, headline: 'One' }), ad({ id: 2, headline: 'Two' })] })] });
    assert.ok(has(twins, 'warn', /same creative/i, 'creative'));
  });
  test('long headlines and identical ads', () => {
    assert.ok(has(meta({}, { adSets: [adSet({ ads: [ad({ headline: 'H'.repeat(55) })] })] }), 'warn', /cut off.*55 characters/is, 'copy'));
    const dup = meta({ standings: { 1: {}, 2: {} } }, { adSets: [adSet({ ads: [ad({ id: 1, creativeSourceId: 5 }), ad({ id: 2, name: 'A2', creativeSourceId: 6 })] })] });
    assert.ok(has(dup, 'warn', /identical wording/i, 'copy'));
  });
  test('a price, discount or guarantee the business has not stated is flagged; one it has stated is not', () => {
    const risky = (text) => meta({}, { adSets: [adSet({ ads: [ad({ primaryText: text })] })] });
    assert.ok(has(risky('Now only ₹999 with 40% off and a lifetime warranty'), 'warn', /promises your business has not stated|promise your business has not stated/i, 'copy'));
    const stated = sc.evaluateMeta(input({ claimFacts: { ownWords: 'price 999 rupees 40% off' } }, { adSets: [adSet({ ads: [ad({ primaryText: 'Only ₹999 now' })] })] }));
    assert.ok(!has(stated, 'warn', /not stated/i, 'copy'));
  });
  test('policy: housing wording with no special category; risky wording', () => {
    assert.ok(has(meta({}, { goalDescription: 'Find tenants for our apartment listings' }), 'warn', /housing advertising/i, 'policy'));
    assert.ok(!has(meta({}, { goalDescription: 'Find tenants for our apartment listings', specialAdCategory: 'HOUSING' }), 'warn', /housing advertising/i, 'policy'));
    assert.ok(has(meta({}, { adSets: [adSet({ ads: [ad({ primaryText: 'Guaranteed results in a week' })] })] }), 'warn', /may be reviewed by Meta/i, 'policy'));
  });
  test('learning: a conversion campaign split across three or more ad sets', () => {
    const three = meta({ standings: { 1: {}, 2: {}, 3: {} } }, { adSets: [10, 11, 12].map((id, i) => adSet({ id, name: `S${i}`, targeting: { geo_locations: { countries: ['IN'] }, age_min: 20 + i * 10, age_max: 30 + i * 10 }, ads: [ad({ id: i + 1, headline: `H${i}` })] })) });
    assert.ok(has(three, 'warn', /split across 3 ad sets/i, 'learning'));
  });
});

describe('Google', () => {
  const gad = (over = {}) => ({ headlines: ['One', 'Two', 'Three'], descriptions: ['Desc one', 'Desc two'], finalUrl: 'https://shop.example.com', ...over });
  const gdraft = (over = {}) => ({
    id: 2, advertisingChannelType: 'SEARCH', goalDescription: 'Sell backpacks', endDate: '2026-12-20', googleCampaignPlanId: 9, businessBrainVersion: 3,
    planFreshness: { status: 'current', changes: [] }, planAdherence: { planId: 9, channelType: { planned: 'SEARCH', final: 'SEARCH', kept: true } },
    bidding: { strategy: 'MAXIMIZE_CLICKS' }, budgetAdvisory: null, negativeKeywords: ['free'],
    adGroups: [{ name: 'Backpacks', keywords: [{ text: 'rain backpack', matchType: 'PHRASE' }], ads: [gad()] }], assetGroups: [], ...over,
  });
  const g = (d, over = {}) => sc.evaluateGoogle({ draft: gdraft(d), claimFacts: {}, currentBrainVersion: 3, now: NOW, ...over });

  test('a sound Search campaign is ready', () => { const c = g(); assert.equal(c.verdict, 'ready'); assert.equal(c.platform, 'google'); });
  test('blockers: no keywords, too few headlines, over-long text, no landing page, too-close end date', () => {
    assert.ok(has(g({ adGroups: [{ name: 'X', keywords: [], ads: [gad()] }] }), 'block', /no keywords/i, 'keywords'));
    assert.ok(has(g({ adGroups: [{ name: 'X', keywords: [{ text: 'k' }], ads: [gad({ headlines: ['One'] })] }] }), 'block', /missing what Google requires.*fewer than 3 headlines/is, 'creative'));
    assert.ok(has(g({ adGroups: [{ name: 'X', keywords: [{ text: 'k' }], ads: [gad({ headlines: ['H'.repeat(31), 'b', 'c'] })] }] }), 'block', /over 30 characters/i, 'creative'));
    assert.ok(has(g({ adGroups: [{ name: 'X', keywords: [{ text: 'k' }], ads: [gad({ finalUrl: null })] }] }), 'block', /no ad has a landing page/i, 'landing'));
    assert.ok(has(g({ endDate: '2026-11-22' }), 'block', /end date is too close/i, 'budget'));
  });
  test('a conversion bidding strategy with no tracking blocks; with tracking it passes', () => {
    assert.ok(has(g({ bidding: { strategy: 'MAXIMIZE_CONVERSIONS', signals: { trackingSetUp: false } } }), 'block', /needs conversion tracking/i, 'conversion'));
    assert.ok(has(g({ bidding: { strategy: 'MAXIMIZE_CONVERSIONS', signals: { trackingSetUp: true } } }), 'pass', /optimises for conversions/i, 'conversion'));
  });
  test('Performance Max: needs both image shapes', () => {
    const pm = g({ advertisingChannelType: 'PERFORMANCE_MAX', adGroups: [], assetGroups: [{ name: 'AG', headlines: ['a', 'b', 'c'], landscapeCreativeIds: [1], squareCreativeIds: [], finalUrl: 'https://shop.example.com' }] });
    assert.ok(has(pm, 'block', /no square \(1:1\) image/i, 'creative'));
  });
  test('warnings: a low daily budget, mostly broad match without conversion bidding, a plan reused as background', () => {
    assert.ok(has(g({ budgetAdvisory: { status: 'low', averageCpa: 20, recommendedDailyBudget: 60, dailyBudget: 30, currency: 'USD' } }), 'warn', /daily budget is low/i, 'budget'));
    assert.ok(has(g({ adGroups: [{ name: 'X', keywords: [{ text: 'a', matchType: 'BROAD' }, { text: 'b', matchType: 'BROAD' }], ads: [gad()] }] }), 'warn', /broad match without conversion-based bidding/i, 'keywords'));
    assert.ok(has(g({ planFreshness: { status: 'changed', changes: [{ label: 'The goal is worded differently.' }], reusedAsHistory: true } }), 'warn', /background only/i, 'plan'));
  });
  test('images chosen while still waiting for review are NOT flagged on Performance Max: there is no approval step', () => {
    const pm = g({ advertisingChannelType: 'PERFORMANCE_MAX', adGroups: [], assetGroups: [{ name: 'AG', headlines: ['a', 'b', 'c'], landscapeCreativeIds: [1], squareCreativeIds: [2], finalUrl: 'https://shop.example.com', creativeSelection: { landscape: [{ source: 'person', qualityStatus: 'needs_review', approvalStatus: 'unreviewed' }], square: [] } }] });
    assert.ok(!has(pm, 'warn', /waiting for review|approv/i, 'creative'));
  });
});

describe('the AI review never forecasts', () => {
  test('the forecast filter catches ROAS, guarantees and percentage promises, and passes ordinary advice', () => {
    for (const bad of ['This should deliver 3x ROAS', 'Expect to get 200 leads', 'You will generate more sales', 'A guaranteed win', 'Results will improve 40% increase in sales']) assert.ok(sc.FORECAST.test(bad), bad);
    for (const ok of ['The headline does not mention the product.', 'The audience is too broad for a niche product.']) assert.ok(!sc.FORECAST.test(ok), ok);
  });
});
