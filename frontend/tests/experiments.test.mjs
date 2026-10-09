import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const { NAV_SECTIONS, sectionForPath, subNavFor } = await import('../src/constants/navigation.js');
const SRC = join(import.meta.dirname, '..', 'src');
const read = (p) => readFileSync(join(SRC, p), 'utf8');
const ads = NAV_SECTIONS.find((s) => s.key === 'ads');

describe('Experiments under Analytics', () => {
  test('Analytics → Experiments is a tab (the seventh); Ads has four tabs', () => { const t = subNavFor('/analytics/experiments'); assert.equal(t.current.label, 'Experiments'); assert.equal(t.tabs.length, 7); assert.equal(t.section.key, 'analytics'); assert.equal(subNavFor('/ads').tabs.length, 4); });
  test('both old addresses redirect to Analytics → Experiments and are no longer items', () => {
    assert.equal(sectionForPath('/experiments'), null); assert.ok(!ads.items.some((i) => i.href === '/experiments')); assert.match(read('pages/experiments/index.js'), /<LegacyRedirect from="\/experiments" \/>/); assert.match(read('pages/ads/experiments.js'), /<LegacyRedirect from="\/ads\/experiments" \/>/);
    assert.equal(NAV_SECTIONS.filter((s) => s.items.some((i) => i.href === '/analytics/experiments')).length, 1);
  });
  test('Experiments is not in the sidebar and not in Ads', () => {
    assert.ok(!NAV_SECTIONS.some((s) => /experiment/i.test(s.label))); assert.ok(!NAV_SECTIONS.find((s) => s.key === 'ads').items.some((i) => /experiment/i.test(i.label)));
  });
  test('there is one view, so nothing is duplicated', () => {
    const a = read('pages/analytics/experiments.js');
    assert.match(a, /<ExperimentsView/); assert.match(a, /AnalyticsPage/); assert.ok(!/useCreateExperimentMutation|fetch\(/.test(a)); assert.ok(!/ExperimentsView/.test(read('pages/experiments/index.js')));
  });
  test('the view keeps every existing action on the existing endpoints', () => {
    const v = read('components/ads/ExperimentsView.js');
    for (const h of ['useGetExperimentsQuery', 'useGetExperimentSuggestionsQuery', 'useCreateExperimentMutation', 'useStartExperimentMutation', 'useStopExperimentMutation', 'useEvaluateExperimentMutation']) assert.match(v, new RegExp(h));
    for (const t of ['Start experiment', 'Check results now', 'Stop without a result', 'New experiment', 'Worth testing next', 'Create draft']) assert.ok(v.includes(t), t);
    assert.match(v, /skip: !organizationId/); assert.match(v, /Try again/);
  });
  test('"Worth testing" ideas in AI Insights open Analytics → Experiments', () => { assert.match(read('utils/insights.js'), /href: '\/analytics\/experiments'/); });
  test('the experiments API client is untouched', () => { const api = read('store/api/experimentApi.js'); for (const u of ['/experiments`', '/experiments/suggestions', '/start', '/stop', '/evaluate']) assert.ok(api.includes(u), u); });
});
