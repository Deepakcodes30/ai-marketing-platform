const h = require('../helpers/db');
const fs = require('fs');
const path = require('path');
const { test, describe, after } = require('node:test');
const assert = require('node:assert/strict');
const prices = require('../../src/config/creditPrices.json');
const credits = require('../../src/services/credit.service');
const env = require('../../src/config/env');

after(() => h.sequelize.close());

// Reads every route definition (method, path, and the chain of handlers) out of the route files.
const routesDir = path.join(__dirname, '..', '..', 'src', 'routes');
const definitions = [];
for (const file of fs.readdirSync(routesDir).filter((f) => f.endsWith('.routes.js'))) {
  const src = fs.readFileSync(path.join(routesDir, file), 'utf8');
  for (const m of src.matchAll(/router\.(post|put|patch|delete)\(([\s\S]*?)\);\s*(?=\n|$)/g)) {
    definitions.push({ file, method: m[1], path: (m[2].match(/'([^']+)'/) || [])[1], chain: m[2] });
  }
}

describe('credit gates cover every paid route, and only name real prices', () => {
  test('every route limited by the AI / video / batch rate limiters is behind a credit gate (a new AI route cannot forget it)', () => {
    const open = definitions.filter((d) => d.file !== 'auth.routes.js' &&
      // storyboard preview and one-slide regeneration are free while carousel pricing is undecided (rate limited; regeneration is capped per slide)
      !(d.file === 'carousel.routes.js' && /storyboard|slides\/:slideKey\/regenerate/.test(d.path)) &&
      // retrying an UNAVAILABLE quality review is free by decision: the picture was already paid for (still rate limited)
      !(d.file === 'assetReview.routes.js' && /asset-reviews\/:versionId\/retry/.test(d.path)) && /\b(aiRateLimiter|videoRateLimiter|batchGenerationRateLimiter)\b/.test(d.chain) && !/creditGate(?:\.preflight)?\(/.test(d.chain));
    assert.deepEqual(open.map((d) => `${d.file} ${d.method.toUpperCase()} ${d.path}`), []);
  });
  test('the gate is the last step before the controller (after validation and uploads), so refused requests are never priced', () => {
    const gated = definitions.filter((d) => /creditGate(?:\.preflight)?\(/.test(d.chain));
    assert.ok(gated.length >= 50, `expected 50+ gated routes, found ${gated.length}`);
    for (const d of gated) {
      const after = d.chain.split(/creditGate(?:\.preflight)?\((?:[^()]|\([^()]*(?:\([^()]*\)[^()]*)*\))*\)/)[1] || '';
      assert.ok(!/validate\(|upload|RateLimiter|requireFeature/.test(after), `${d.file} ${d.path}: gate must come after validation / limits`);
    }
  });
  test('every action key used by a route exists in the seeded price list (a typo would silently make an action free)', async () => {
    const used = new Set(definitions.flatMap((d) => [...d.chain.matchAll(/creditGate(?:\.preflight)?\('([a-z_]+)'/g)].map((m) => m[1])));
    assert.ok(used.size >= 50);
    const seeded = new Set((await h.models.CreditAction.findAll({ attributes: ['actionKey'] })).map((a) => a.actionKey));
    assert.deepEqual([...used].filter((k) => !seeded.has(k)), []);
    assert.deepEqual([...used].filter((k) => !prices.actions[k]), []);
  });
  test('no price in the list goes unused (a price nothing charges is a mistake)', () => {
    const used = new Set(definitions.flatMap((d) => [...d.chain.matchAll(/creditGate(?:\.preflight)?\('([a-z_]+)'/g)].map((m) => m[1])));
    assert.deepEqual(Object.keys(prices.actions).filter((k) => !used.has(k)), []);
  });
  test('plan seeds are sane: four tiers plus legacy Growth, all with credits, trial is one-time', () => {
    for (const slug of ['trial', 'starter', 'pro', 'agency']) assert.ok(prices.plans[slug].monthlyCredits > 0);
    assert.equal(prices.plans.trial.billingPeriod, 'one_time');
    assert.ok(prices.plans.starter.monthlyCredits < prices.plans.pro.monthlyCredits && prices.plans.pro.monthlyCredits < prices.plans.agency.monthlyCredits);
  });
});

describe('plans cannot be self-upgraded once billing is on', () => {
  test('an owner may not change their own plan when credits are measured or enforced; with billing off nothing changes', async () => {
    const planService = require('../../src/services/plan.service');
    const ws = await h.makeWorkspace();
    const agency = await h.models.Plan.findOne({ where: { slug: 'agency' } });
    env.billing.defaultMode = 'off';
    await planService.setOrganizationPlan(ws.org, ws.owner.id, agency.id); // unchanged behaviour
    await credits.setMode(ws.org, 'shadow');
    await assert.rejects(() => planService.setOrganizationPlan(ws.org, ws.owner.id, agency.id), { code: 'PLAN_MANAGED_BY_BILLING', statusCode: 403 });
    await credits.setMode(ws.org, 'enforce');
    await assert.rejects(() => planService.setOrganizationPlan(ws.org, ws.owner.id, null), { code: 'PLAN_MANAGED_BY_BILLING' });
  });
});
