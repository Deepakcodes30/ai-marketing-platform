// Prices have one home, the database, and one way to change them, the Admin panel. What used to change them from the server now only says so.
const h = require('../helpers/db');
const { test, describe, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const file = require('../../src/config/creditPrices.json');
const credits = require('../../src/services/credit.service');
const { CreditAction, CreditPack, Plan } = h.models;

const ROOT = path.join(__dirname, '..', '..');
const run = (...args) => { const r = spawnSync(process.execPath, args, { cwd: ROOT, env: process.env, encoding: 'utf8' }); return { code: r.status, text: `${r.stdout}${r.stderr}` }; };
const prices = async () => JSON.stringify([
  await CreditAction.findAll({ attributes: ['actionKey', 'credits', 'isActive'], order: [['actionKey', 'ASC']], raw: true }),
  await CreditPack.findAll({ attributes: ['slug', 'credits', 'pricePaise'], order: [['id', 'ASC']], raw: true }),
  await Plan.findAll({ attributes: ['slug', 'monthlyCredits', 'pricePaise'], order: [['id', 'ASC']], raw: true }),
]);
after(() => h.sequelize.close());

describe('one source of prices', () => {
  test('a new installation starts with the prices in the starting file', async () => {
    const actions = new Map((await CreditAction.findAll()).map((a) => [a.actionKey, a.credits]));
    assert.deepEqual(Object.fromEntries(Object.entries(file.actions).map(([k]) => [k, actions.get(k)])), Object.fromEntries(Object.entries(file.actions).map(([k, a]) => [k, a.credits])));
    assert.equal(actions.size, Object.keys(file.actions).length);
  });

  test('no part of the running app reads a price or an AI rate from a file', () => {
    const offenders = [];
    const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).forEach((f) => {
      const p = path.join(dir, f.name);
      if (f.isDirectory()) { if (f.name !== 'migrations') walk(p); } else if (f.name.endsWith('.js') && /creditPrices\.json|aiRateCard/.test(fs.readFileSync(p, 'utf8'))) offenders.push(path.relative(ROOT, p));
    });
    walk(path.join(ROOT, 'src'));
    assert.deepEqual(offenders, []);
  });

  test('the old commands change nothing and point to the panel', async () => {
    const before = await prices();
    const org = await h.makeOrg();
    const old = [['scripts/sync-prices.js'], ['scripts/sync-prices.js', '--apply'], ...[['price', 'hook_generate', '9'], ['plan-price', 'starter', '5'], ['pack-price', 'pack_100', '5'], ['comp', org, 'pro'], ['revoke-comp', org], ['grant', org, '50', '--key', 'x'], ['debit', org, '5', '--key', 'y']].map((a) => ['scripts/billing-admin.js', ...a.map(String)])];
    for (const args of old) {
      const r = run(...args);
      assert.deepEqual([r.code, /Nothing was changed/.test(r.text), /\/admin\//.test(r.text)], [1, true, true], `${args.join(' ')}: ${r.text}`);
    }
    assert.equal(await prices(), before);
    assert.equal(await h.models.CreditTransaction.count({ where: { organizationId: org } }), 0);
    assert.equal(credits.setPrice, undefined);
  });

  test('the checks and repairs that belong on the server still work there', () => {
    assert.match(run('scripts/billing-admin.js', 'prices').text, /hook_generate/);
    assert.match(run('scripts/billing-admin.js', 'rollout-status').text, /byMode/);
  });

  test('the regeneration limit sent with a carousel is the one in the credit rules', () => {
    assert.equal(h.models.Carousel.build({}).toJSON().slideRegenerationLimit, require('../../src/config/creditRules')().slideRegenerations);
  });
});
