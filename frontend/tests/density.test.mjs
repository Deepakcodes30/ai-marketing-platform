import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const SRC = join(import.meta.dirname, '..', 'src');
const read = (p) => readFileSync(join(SRC, p), 'utf8');
// A "card" in this app's markup is a rounded element with a white background plus a shadow or a border.
const CARD = /rounded-(?:xl|2xl)[^"`]*(?:bg-white[^"`]*(?:shadow|border)|(?:shadow|border)[^"`]*bg-white)/;

describe('figures are numbers, not twelve cards', () => {
  const f = read('components/common/Figures.js');
  test('Figures puts the numbers in one group with no box per number, and says "Not yet" instead of zero', () => {
    assert.ok(!/border|shadow|bg-white|rounded/.test(f.replace(/\/\/.*$/gm, ''))); assert.match(f, /Not yet/); assert.match(f, /<dl /);
  });
  test('Analytics tiles, Ads figures and the content verdicts all use it', () => {
    assert.match(read('components/analytics/AnalyticsPage.js'), /<Figures /); assert.match(read('pages/analytics/ads.js'), /<Figures /); assert.match(read('pages/analytics/content.js'), /<Figures /);
  });
});

describe('lists are lists', () => {
  test('per-item boxes are gone from Analytics, Reports and AI Insights', () => {
    for (const p of ['pages/analytics/index.js', 'pages/analytics/content.js', 'pages/analytics/audience.js', 'pages/analytics/reports.js', 'components/analytics/WeeklyReportsBlock.js', 'pages/insights.js']) { const s = read(p); assert.ok(!CARD.test(s), `${p} still has a card`); assert.match(s, /divide-y/, p); }
  });
  test('"Go deeper" is four links, not four cards', () => { const s = read('pages/analytics/index.js'); assert.match(s, /Go deeper/); assert.ok(!/shadow-sm/.test(s)); });
  test('AI Insights has no coloured area pills and no filled button per insight', () => { const s = read('pages/insights.js'); assert.ok(!/rounded-full/.test(s)); assert.ok(!/bg-primary-500/.test(s)); });
});

describe('cards only for meaningful areas', () => {
  test('Strategy, Ads Overview, Ads Insights and Creative use no shadow cards', () => { for (const p of ['pages/content/strategy.js', 'pages/ads/index.js', 'pages/ads/insights.js', 'pages/ads/creative.js']) assert.ok(!/shadow-sm/.test(read(p)), p); });
  test('Home: the key numbers are one hairline strip; only the first next action is filled', () => {
    assert.ok(!CARD.test(read('components/home/KpiStrip.js'))); const n = read('components/home/NextActions.js'); assert.match(n, /i === 0 \? 'bg-primary-500/); assert.ok(!/border border-gray-100 bg-white/.test(n));
  });
  test('the Health "Why?" panel is open type with a rule, not a card', () => { assert.ok(!CARD.test(read('components/analytics/HealthBlock.js'))); });
});

describe('nothing was dropped', () => {
  test('every hook the browser tests and links rely on is still there', () => {
    const a = read('pages/analytics/index.js'); for (const id of ['overview-tiles', 'attention', 'data-found', 'data-deeper']) assert.ok(a.includes(id), id);
    const w = read('components/analytics/WeeklyReportsBlock.js'); for (const id of ['weekly-latest', 'weekly-earlier', 'data-weekly']) assert.ok(w.includes(id), id);
    assert.match(read('pages/insights.js'), /data-insight/); assert.match(read('pages/insights.js'), /data-idea/); assert.match(read('pages/ads/creative.js'), /data-card/);
  });
});
