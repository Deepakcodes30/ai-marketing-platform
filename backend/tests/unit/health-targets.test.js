const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const src = fs.readFileSync(path.join(__dirname, '../../src/services/marketingHealthScore.service.js'), 'utf8');

test('the scoring targets live in one exported constant and are stored with every score', () => {
  assert.match(src, /const HEALTH_TARGETS = \{ pillars: 3, postsPerMonth: 12, roas: 3, conversionRate: 3, leadsPerMonth: 10 \}/);
  assert.match(src, /targets: HEALTH_TARGETS/);
  assert.match(src, /module\.exports = \{[^}]*HEALTH_TARGETS/);
});

test('every formula divides by the constant, not a copy of the number', () => {
  for (const k of ['pillars', 'postsPerMonth', 'roas', 'conversionRate', 'leadsPerMonth']) assert.match(src, new RegExp(`/ HEALTH_TARGETS\\.${k}`), k);
  assert.ok(!/(pillarCount|publishedCount|summary\.roas|conversionRate|leadCount) \/ \d/.test(src), 'no formula still uses a literal target');
});
