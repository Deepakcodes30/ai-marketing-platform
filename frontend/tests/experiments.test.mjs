import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const { NAV_SECTIONS, sectionForPath, subNavFor } = await import('../src/constants/navigation.js');
const SRC = join(import.meta.dirname, '..', 'src');
const read = (p) => readFileSync(join(SRC, p), 'utf8');
const ads = NAV_SECTIONS.find((s) => s.key === 'ads');

describe('Experiments under Ads', () => {
  test('Ads → Experiments is a tab; Ads has five tabs and no more than six', () => { const t = subNavFor('/ads/experiments'); assert.equal(t.current.label, 'Experiments'); assert.equal(t.tabs.length, 5); assert.ok(t.tabs.length <= 6); assert.equal(t.section.key, 'ads'); });
  test('the old address still belongs to Ads, in More, and is not a second tab', () => {
    assert.equal(sectionForPath('/experiments').key, 'ads'); const old = ads.items.find((i) => i.href === '/experiments'); assert.ok(old && old.more);
    assert.equal(NAV_SECTIONS.filter((s) => s.items.some((i) => i.href === '/experiments' || i.href === '/ads/experiments')).length, 1);
  });
  test('Experiments is not in the sidebar and not in Analytics', () => {
    assert.ok(!NAV_SECTIONS.some((s) => /experiment/i.test(s.label))); assert.ok(!NAV_SECTIONS.find((s) => s.key === 'analytics').items.some((i) => /experiment/i.test(i.label)));
  });
  test('both addresses show one shared view, so nothing is duplicated', () => {
    const a = read('pages/ads/experiments.js'); const o = read('pages/experiments/index.js');
    for (const f of [a, o]) { assert.match(f, /<ExperimentsView/); assert.match(f, /AdsPage/); assert.ok(!/useCreateExperimentMutation|fetch\(/.test(f)); }
  });
  test('the view keeps every existing action on the existing endpoints', () => {
    const v = read('components/ads/ExperimentsView.js');
    for (const h of ['useGetExperimentsQuery', 'useGetExperimentSuggestionsQuery', 'useCreateExperimentMutation', 'useStartExperimentMutation', 'useStopExperimentMutation', 'useEvaluateExperimentMutation']) assert.match(v, new RegExp(h));
    for (const t of ['Start experiment', 'Check results now', 'Stop without a result', 'New experiment', 'Worth testing next', 'Create draft']) assert.ok(v.includes(t), t);
    assert.match(v, /skip: !organizationId/); assert.match(v, /Try again/);
  });
  test('"Worth testing" ideas in AI Insights open Ads → Experiments', () => { assert.match(read('utils/insights.js'), /href: '\/ads\/experiments'/); });
  test('the experiments API client is untouched', () => { const api = read('store/api/experimentApi.js'); for (const u of ['/experiments`', '/experiments/suggestions', '/start', '/stop', '/evaluate']) assert.ok(api.includes(u), u); });
});
