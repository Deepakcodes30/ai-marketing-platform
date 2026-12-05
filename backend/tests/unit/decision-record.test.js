const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const shared = require('../../src/services/decisionRecord/shared');
const meta = require('../../src/services/decisionRecord/meta');
const google = require('../../src/services/decisionRecord/google');
const { diffLines } = require('../../src/utils/lineDiff.util');

describe('line diff between two Business Brain versions', () => {
  test('lists what was added and removed, in order, and counts what stayed', () => {
    const d = diffLines('a\nb\nc\nd', 'a\nB\nc\nd\ne');
    assert.deepEqual(d.changes, [{ type: 'removed', text: 'b' }, { type: 'added', text: 'B' }, { type: 'added', text: 'e' }]);
    assert.equal(d.unchanged, 3);
  });
  test('identical texts have no changes', () => assert.deepEqual(diffLines('x\ny', 'x\ny').changes, []));
  test('blank lines and trailing spaces are not changes', () => assert.deepEqual(diffLines('a  \n\nb', 'a\nb').changes, []));
  test('a huge text falls back to a set comparison instead of stalling', () => {
    const big = Array.from({ length: 3000 }, (_, i) => `line ${i}`).join('\n');
    const d = diffLines(big, `${big}\nextra`);
    assert.equal(d.approximate, true);
    assert.deepEqual(d.changes, [{ type: 'added', text: 'extra' }]);
  });
});

describe('reasoning from the AI is cleaned, never invented', () => {
  test('missing reasons stay null', () => {
    const r = shared.sanitizeReasoning(undefined, ['objectiveWhy', 'audienceWhy']);
    assert.equal(r.objectiveWhy, null);
    assert.deepEqual(r.risks, []);
  });
  test('wrong types are dropped, long text is cut, risks are capped', () => {
    const r = shared.sanitizeReasoning({ objectiveWhy: 'x'.repeat(5000), audienceWhy: 42, risks: ['a', '', 7, 'b', 'c', 'd', 'e', 'f'] }, ['objectiveWhy', 'audienceWhy']);
    assert.equal(r.objectiveWhy.length, shared.MAX_WHY_LENGTH);
    assert.equal(r.audienceWhy, null);
    assert.deepEqual(r.risks, ['a', 'b', 'c', 'd', 'e']);
  });
  test('a "confidence" claimed by the AI is not part of what is kept', () => {
    assert.equal(shared.sanitizeReasoning({ confidence: 'high' }, ['objectiveWhy']).confidence, undefined);
  });
});

describe('confidence is computed from evidence', () => {
  const f = (points, max, applicable) => ({ key: 'k', label: 'l', points, max, note: 'n', applicable });
  test('strong evidence is high, weak is low, in between is medium', () => {
    assert.equal(shared.scoreConfidence([f(2, 2), f(2, 2), f(1, 1)]).level, 'high');
    assert.equal(shared.scoreConfidence([f(1, 2), f(1, 2), f(1, 2)]).level, 'medium');
    assert.equal(shared.scoreConfidence([f(0, 2), f(0, 2), f(1, 2)]).level, 'low');
  });
  test('a factor that does not apply is left out, not counted as a free point', () => {
    const c = shared.scoreConfidence([f(0, 2), f(1, 1, false)]);
    assert.equal(c.max, 2);
    assert.equal(c.level, 'low');
  });
});

const baseMeta = (over = {}) => {
  const adSets = [
    { id: 1, name: 'Cold', budgetAmount: 60, allocationPercent: 60, placement: 'AUTOMATIC', optimizationGoal: 'LINK_CLICKS', billingEvent: 'IMPRESSIONS', targeting: { geo_locations: { countries: ['IN'] }, age_min: 25, age_max: 45, interests: [{ id: '1', name: 'Diwali' }] },
      ads: [{ id: 11, headline: 'H1', primaryText: 'P1', ctaType: 'LEARN_MORE', creativeSourceType: 'creative', creativeSourceId: 5, angle: 'benefit_led', hookType: 'question', offer: 'none' }] },
    { id: 2, name: 'Warm', budgetAmount: 40, allocationPercent: 40, placement: 'AUTOMATIC', optimizationGoal: 'LINK_CLICKS', billingEvent: 'IMPRESSIONS', targeting: { geo_locations: { countries: ['IN'] } },
      ads: [{ id: 12, headline: 'H2', primaryText: 'P2', ctaType: 'LEARN_MORE', creativeSourceType: 'creative', creativeSourceId: 5, angle: 'social_proof', hookType: 'stat', offer: 'none' }] },
  ];
  return {
    data: { goalDescription: 'Sell diyas', endDate: '2026-12-01', specialAdCategory: 'NONE' },
    currency: 'INR',
    draft: { objective: 'OUTCOME_TRAFFIC', budgetStrategy: 'ABO', budgetType: 'DAILY', budgetAmount: 100 },
    adSets,
    reasoning: { objectiveWhy: 'Traffic fits.', audienceWhy: 'Two audiences.', creativeWhy: 'Benefit led.', budgetWhy: 'Cold gets more.', risks: ['Seasonal demand may fade.'] },
    allocation: { usedEqualSplit: false },
    inputs: { brain: { version: 18, characters: 2000, createdAt: new Date() }, dna: { version: 7, adsAnalyzed: 42, winners: [{ dimension: 'angle', value: 'benefit_led' }] }, strategy: { version: 3, goal: 'grow' } },
    learning: { selections: [{ learningId: 1, mode: 'steer' }] },
    interests: { count: 6, lookupFailed: false },
    retargeting: null, plan: null,
    assetCounts: { creatives: 3, carousels: 0, videos: 0 },
    hasPixel: true, minimums: null, scheduledDays: 10, categoryRules: { restrictsDemographics: false },
    ...over,
  };
};

describe('Meta decision record', () => {
  test('names the exact versions and data the campaign was built from', () => {
    const { record } = meta.buildMetaDecisionRecord(baseMeta());
    const labels = record.dataUsed.map((d) => d.label);
    assert.ok(labels.includes('Business information v18'));
    assert.ok(labels.includes('Creative DNA v7'));
    assert.ok(labels.includes('Marketing strategy v3'));
    assert.ok(labels.some((l) => /Audience data from Meta interest search/.test(l)));
  });
  test('budget shares are the stored amounts, and the person is recorded as the decider', () => {
    const { record } = meta.buildMetaDecisionRecord(baseMeta());
    assert.deepEqual(record.budget.shares.map((s) => [s.percent, s.amount]), [[60, 60], [40, 40]]);
    assert.match(record.budget.decidedBy, /You chose/);
  });
  test('reasons are the AI\'s words; facts are not', () => {
    const { record } = meta.buildMetaDecisionRecord(baseMeta());
    assert.equal(record.objective.why, 'Traffic fits.');
    assert.deepEqual(record.audience.adSets[0].facts.slice(0, 3), ['Countries: IN', 'Ages 25-45', 'Interests: Diwali']);
  });
  test('the platform checks how many ads use the proven angle instead of trusting the AI', () => {
    const { record } = meta.buildMetaDecisionRecord(baseMeta());
    assert.deepEqual(record.creative.provenPattern, { total: 2, parts: [{ dimension: 'angle', value: 'benefit_led', count: 1 }] });
  });
  test('risks from the platform and from the AI are labelled apart', () => {
    const { record } = meta.buildMetaDecisionRecord(baseMeta({ hasPixel: false, draft: { objective: 'OUTCOME_SALES', budgetStrategy: 'ABO', budgetType: 'DAILY', budgetAmount: 100 } }));
    assert.ok(record.risks.some((r) => r.source === 'platform' && /pixel/i.test(r.text)));
    assert.ok(record.risks.some((r) => r.source === 'ai' && /Seasonal/.test(r.text)));
  });
  test('a thin, untested campaign cannot come out as high confidence even if the AI sounds sure', () => {
    const { confidence } = meta.buildMetaDecisionRecord(baseMeta({ inputs: { brain: { version: 1, characters: 100, createdAt: new Date() }, dna: null, strategy: null }, learning: { selections: [] }, interests: { count: 0, lookupFailed: true }, hasPixel: false }));
    assert.equal(confidence.level, 'low');
  });
  test('a well-evidenced campaign is high', () => {
    assert.equal(meta.buildMetaDecisionRecord(baseMeta()).confidence.level, 'high');
  });
  test('an ad set close to Meta\'s minimum is called out', () => {
    const { record } = meta.buildMetaDecisionRecord(baseMeta({ minimums: { perDay: 6000 } }));
    assert.ok(record.risks.some((r) => /close to Meta's minimum/.test(r.text) && /Cold/.test(r.text)));
  });
  test('what the person changed since is listed, and nothing when nothing changed', () => {
    const built = meta.buildMetaDecisionRecord(baseMeta()).record;
    const same = { objective: 'OUTCOME_TRAFFIC', budgetStrategy: 'ABO', adSets: baseMeta().adSets };
    assert.deepEqual(meta.changesSinceProposal(built, same), []);
    const edited = { ...same, objective: 'OUTCOME_SALES', adSets: baseMeta().adSets.map((a, i) => (i ? a : { ...a, allocationPercent: 80, ads: [{ ...a.ads[0], headline: 'New' }] })) };
    const changes = meta.changesSinceProposal(built, edited);
    assert.ok(changes.some((c) => /Objective changed/.test(c)));
    assert.ok(changes.some((c) => /share changed from 60% to 80%/.test(c)));
    assert.ok(changes.some((c) => /copy of "H1"/.test(c)));
  });
});

describe('Google decision record', () => {
  const input = (over = {}) => ({
    data: { goalDescription: 'Get leads', businessGoal: 'LEADS', budgetAmount: 50, endDate: null },
    currency: 'USD', channelType: 'SEARCH',
    bidding: { strategy: 'MAXIMIZE_CONVERSIONS', rationale: ['Account has 40 conversions in 30 days.', 'The daily budget is enough.'], warnings: ['Check tracking.'], signals: { conversionsLast30Days: 40 } },
    location: { mode: 'COUNTRIES', targets: [{ canonicalName: 'India' }], proximities: [], exclusions: [] },
    keywordGroups: [{ name: 'Yoga', intent: 'commercial', keywords: [{ text: 'yoga classes' }], landingPageReason: 'matches the theme' }],
    keywordReport: { demandChecked: true, steps: [], warnings: [], addedFromIdeas: 3, thin: false },
    negativeKeywords: ['free'],
    creative: { items: [{ adSet: 'Yoga', headline: 'H', detail: '5 headlines' }] },
    reasoning: { creativeWhy: 'Copy mirrors searches.', risks: [] },
    inputs: { brain: { version: 4, characters: 1800, createdAt: new Date() }, dna: { version: 2, adsAnalyzed: 35, winners: [{ dimension: 'headline theme', value: 'benefit' }] }, strategy: null },
    learning: { selections: [] }, plan: null, conversionBased: true,
    ...over,
  });
  test('bidding, location and keyword reasons come from the platform\'s own rules', () => {
    const { record } = google.buildGoogleDecisionRecord(input());
    assert.equal(record.objective.whySource, 'platform');
    assert.match(record.objective.why, /40 conversions/);
    assert.equal(record.audience.whySource, 'platform');
    assert.equal(record.creative.whySource, 'ai');
    assert.ok(record.dataUsed.some((d) => d.label === 'Ad DNA v2'));
  });
  test('worldwide targeting and missing conversion history are risks', () => {
    const { record } = google.buildGoogleDecisionRecord(input({ location: { mode: 'WORLDWIDE', targets: [] }, bidding: { strategy: 'MAXIMIZE_CONVERSIONS', rationale: [], warnings: [], signals: { conversionsLast30Days: 0 } } }));
    assert.ok(record.risks.some((r) => /worldwide/i.test(r.text)));
    assert.ok(record.risks.some((r) => /no recent conversions/i.test(r.text)));
  });
  test('Performance Max has no keyword evidence factor', () => {
    const { confidence } = google.buildGoogleDecisionRecord(input({ channelType: 'PERFORMANCE_MAX', keywordGroups: [], keywordReport: null, creative: { searchThemes: ['a'], audienceSignalCount: 0, items: [] } }));
    assert.ok(!confidence.factors.some((x) => x.key === 'keyword_evidence'));
  });
});
