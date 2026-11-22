import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const T = { pillars: 3, postsPerMonth: 12, roas: 3, conversionRate: 3, leadsPerMonth: 10 };
const w = await import('../src/utils/healthWhy.js');
const { NAV_SECTIONS } = await import('../src/constants/navigation.js');
const SRC = join(import.meta.dirname, '..', 'src');
const read = (p) => readFileSync(join(SRC, p), 'utf8');

const newest = {
  overallScore: 78, createdAt: '2026-10-05T10:00:00Z', contentScore: 90, adsScore: 55, conversionScore: null, retentionScore: null, brandScore: 33, customerAcquisitionScore: 20,
  supportingData: { targets: T, dimensionsIncludedInOverall: 4, content: { pillarCount: 2, publishedCount: 12 }, ads: { roas: 1.5, highAnomalies: 1, mediumAnomalies: 1, hasCreativeDna: false, hasGoogleAdDna: false }, brand: { filledFields: 3, totalFields: 9 }, customerAcquisition: { leadCount: 4, hasConversions: false } },
};
const older = { overallScore: 70, createdAt: '2026-09-28T10:00:00Z', contentScore: 80, adsScore: 55, conversionScore: null, brandScore: 40, customerAcquisitionScore: null };

describe('Marketing Health in Analytics', () => {
  test('headline reads "Marketing Health: N/100" with the stored tone', () => {
    const r = w.healthWhy([newest]); assert.equal(r.headline, 'Marketing Health: 78/100'); assert.equal(r.tone, 'good'); assert.equal(r.toneWord, 'Healthy'); assert.equal(r.basedOn, 4);
    assert.equal(w.healthWhy([{ overallScore: 30 }]).toneWord, 'Needs work'); assert.equal(w.healthWhy([{ overallScore: 0 }]).headline, 'Marketing Health: 0/100');
  });
  test('no score is no block, never a zero', () => { for (const v of [undefined, null, [], [{ overallScore: null }], [{ overallScore: '' }]]) assert.equal(w.healthWhy(v), null); });
  test('strengths are areas at 70 or more, best first; weaknesses are the rest, lowest first', () => {
    const r = w.healthWhy([newest]); assert.deepEqual(r.strengths.map((s) => s.key), ['content']);
    assert.deepEqual(r.weaknesses.map((s) => s.key).slice(0, 3), ['acquisition', 'brand', 'ads']);
    assert.match(r.weaknesses[0].text, /low at 20/); assert.match(r.weaknesses[2].text, /fair at 55/);
  });
  test('areas without data are named as lacking data, retention says why, none is shown as zero', () => {
    const r = w.healthWhy([newest]); const miss = r.weaknesses.filter((x) => x.score === null); assert.deepEqual(miss.map((m) => m.key), ['conversion', 'retention']);
    assert.match(miss[1].text, /cannot be measured yet/); assert.ok(r.weaknesses.every((x) => !/ at 0\b/.test(x.text)));
  });
  test('changes compare with the previous score, per area, biggest move first, unchanged areas left out', () => {
    const r = w.healthWhy([newest, older]); assert.deepEqual(r.changes.map((c) => c.key), ['overall', 'content', 'brand', 'acquisition'].filter((k) => k !== 'acquisition'));
    assert.match(r.changes[0].text, /rose 8 \(70 to 78\)/); assert.match(r.changes[1].text, /Content rose 10 \(80 to 90\)/); assert.match(r.changes[2].text, /Brand fell 7 \(40 to 33\)/);
    assert.ok(!r.changes.some((c) => c.key === 'ads')); assert.equal(r.change, 8);
  });
  test('with only one score there is nothing to compare, and it is not invented', () => { const r = w.healthWhy([newest]); assert.deepEqual(r.changes, []); assert.equal(r.change, null); assert.equal(r.hasPrevious, false); });
  test('an unchanged overall says so', () => { assert.match(w.healthWhy([{ overallScore: 70 }, { overallScore: 70, createdAt: '2026-09-28' }]).changes[0].text, /unchanged at 70/); });
  test('recommendations come from the real numbers, weakest area first, each with an existing page', () => {
    const r = w.healthWhy([newest]); const t = r.recommendations.map((x) => x.text).join(' | ');
    assert.equal(r.recommendations[0].area, 'Customer acquisition'); assert.match(r.recommendations[0].text, /4 leads/); assert.equal(r.recommendations[0].href, '/inbox');
    assert.match(t, /3 of 9 brand details/); assert.match(t, /1\.50x/); assert.ok(r.recommendations.length <= 5);
    assert.ok(!/content pillar/.test(t) || r.recommendations.length === 5); // content is the strongest area, so it comes last and may be cut
    for (const x of r.recommendations) assert.match(x.href, /^\//);
  });
  test('thresholds match the backend: nothing is advised when the target is already met', () => {
    const full = { overallScore: 95, contentScore: 100, adsScore: 100, conversionScore: 100, brandScore: 100, customerAcquisitionScore: 100, supportingData: { targets: T, content: { pillarCount: 3, publishedCount: 12 }, ads: { roas: 3, highAnomalies: 0, mediumAnomalies: 0, hasCreativeDna: true, hasGoogleAdDna: false }, conversion: { conversionRate: 3 }, brand: { filledFields: 9, totalFields: 9 }, customerAcquisition: { leadCount: 10, hasConversions: true } } };
    const r = w.healthWhy([full]); assert.deepEqual(r.recommendations, []); assert.deepEqual(r.weaknesses.map((x) => x.key), ['retention']);
  });
  test('Creative DNA advice only when neither platform has it', () => {
    const base = (ads) => w.healthWhy([{ overallScore: 50, adsScore: 50, supportingData: { targets: T, ads: { roas: 3, highAnomalies: 0, mediumAnomalies: 0, ...ads } } }]).recommendations.map((x) => x.href);
    assert.ok(base({ hasCreativeDna: false, hasGoogleAdDna: false }).includes('/ads/creative')); assert.ok(!base({ hasCreativeDna: false, hasGoogleAdDna: true }).includes('/ads/creative'));
  });
  test('content advice names pillars and posts from the stored counts', () => {
    const r = w.healthWhy([{ overallScore: 50, contentScore: 50, supportingData: { targets: T, content: { pillarCount: 2, publishedCount: 5 } } }]).recommendations;
    assert.deepEqual(r.map((x) => x.href), ['/content-pillars', '/content/create']); assert.match(r[0].text, /2 content pillars/); assert.match(r[1].text, /5 posts published in the last 30 days/);
    assert.equal(w.healthWhy([{ overallScore: 50, contentScore: 50, supportingData: { targets: T, content: { pillarCount: 1, publishedCount: 12 } } }]).recommendations.length, 1);
  });
  test('missing supportingData does not crash and gives no invented advice', () => { const r = w.healthWhy([{ overallScore: 60, contentScore: 60 }]); assert.deepEqual(r.recommendations, []); assert.equal(r.basedOn, 1); });
  test('a zero area is a real score: low, and advised', () => { const r = w.healthWhy([{ overallScore: 40, brandScore: 0, supportingData: { targets: T, brand: { filledFields: 0, totalFields: 9 } } }]); assert.match(r.weaknesses[0].text, /Brand is low at 0/); assert.match(r.recommendations[0].text, /0 of 9/); });
});

describe('placement', () => {
  const page = read('pages/analytics/index.js'); const block = read('components/analytics/HealthBlock.js');
  test('Overview renders the block, which owns its loading, error and empty states', () => {
    assert.match(page, /<HealthBlock organizationId=\{organizationId\}/); assert.match(block, /<Section id="health"/); assert.match(block, /useGetHealthScoresQuery/); assert.match(block, /skip: !organizationId/);
  });
  test('Why? opens strengths, weaknesses, changes and recommendations in place; recalculating reuses the existing mutation', () => {
    for (const id of ['health-strengths', 'health-weaknesses', 'health-changes', 'health-recommendations']) assert.match(block, new RegExp(id)); assert.match(block, /aria-expanded/); assert.match(block, /useCalculateHealthScoreMutation/);
    assert.ok(!/router|href="\/health-score"/.test(block));
  });
  test('Home "Why?" now opens Health in Analytics', () => { assert.match(read('components/home/Health.js'), /href="\/analytics#health"/); });
  test('no new navigation destination: the section tabs are unchanged and the old page is still reachable', () => {
    const a = NAV_SECTIONS.find((s) => s.key === 'analytics'); assert.deepEqual(a.items.filter((i) => !i.more).map((i) => i.label), ['Overview', 'Content', 'Ads', 'Audience', 'AI Insights', 'Reports', 'Experiments']);
    assert.ok(!a.items.some((i) => i.href === '/health-score')); assert.ok(!a.items.some((i) => i.href === '/analytics/health')); assert.ok(read('components/analytics/panels/HealthScorePanel.js').length > 500); assert.match(read('pages/health-score/index.js'), /<LegacyRedirect from="\/health-score"/);
    assert.equal(NAV_SECTIONS.length, 6);
  });
});

describe('no scoring rule is copied from the backend', () => {
  test('targets come from the stored score: other targets give other advice; a score without targets gets no target-based advice', () => {
    const base = (t) => w.healthWhy([{ overallScore: 50, contentScore: 50, supportingData: { ...(t ? { targets: t } : {}), content: { pillarCount: 4, publishedCount: 5 } } }]);
    assert.equal(base({ ...T, pillars: 5 }).recommendations.length, 2); assert.match(base({ ...T, pillars: 5 }).recommendations[0].text, /5 or more/);
    assert.equal(base({ ...T, postsPerMonth: 20 }).recommendations.some((r) => /20 or more/.test(r.text)), true);
    const none = base(null); assert.equal(none.recommendations.length, 0); assert.equal(none.targetsKnown, false); assert.equal(base(T).targetsKnown, true);
  });
  test('the util holds no literal target and the block explains a score saved without targets', () => {
    const u = readFileSync(join(SRC, 'utils/healthWhy.js'), 'utf8').split('\n').filter((l) => !/^\s*\/\//.test(l)).join('\n');
    assert.ok(!/(pillars|posts|roas|\br\b|leads) < \d/.test(u), 'no threshold comparison with a literal');
    assert.match(readFileSync(join(SRC, 'components/analytics/HealthBlock.js'), 'utf8'), /id="health-recalc-note"/);
  });
});
