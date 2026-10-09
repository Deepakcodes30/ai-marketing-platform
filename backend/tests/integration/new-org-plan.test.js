// Found by the final frontend<->backend sync check: a business created through the app got NO plan, and access to plan-gated features fails closed,
// so a brand-new business was refused social accounts, ads, inbox, health score... with "isn't included in your current plan".
const h = require('../helpers/db');
const { start } = require('../helpers/http');
const { test, describe, before, after, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const env = require('../../src/config/env');

let srv;
before(async () => { srv = await start(); });
after(async () => { await srv.close(); await h.sequelize.close(); });
const realName = env.defaultPlanName;
afterEach(() => { env.defaultPlanName = realName; });

const create = async (who) => srv.call('POST', '/organizations', { token: who.token, body: { name: 'Plan Test Co', industry: 'Retail', businessType: 'B2C', country: 'India', currency: 'INR', businessStage: 'Startup', description: 'Leather backpacks built to last', targetMarket: 'Daily commuters in cities' } });
const opts = async (who) => (await srv.call('GET', '/organizations/options', { token: who.token })).json.data;

describe('a new business starts on the configured default plan', () => {
  test('with DEFAULT_PLAN_NAME set, the new business has that plan and can use plan-gated features right away', async () => {
    const who = await h.makeUser(); const o = await opts(who); env.defaultPlanName = 'Pro';
    const r = await srv.call('POST', '/organizations', { token: who.token, body: { name: 'Plan Test Co', industry: o.industries[0], businessType: o.businessTypes[0], country: o.countries[0], currency: o.currencies[0], businessStage: o.businessStages[0], description: 'Leather backpacks built to last', targetMarket: 'Daily commuters in cities' } });
    assert.equal(r.status, 201, JSON.stringify(r.json));
    const id = r.json.data.organization.id;
    const [[row]] = await h.sequelize.query('SELECT o.plan_id, p.name FROM organizations o LEFT JOIN plans p ON p.id = o.plan_id WHERE o.id = :id', { replacements: { id } });
    assert.equal(row.name, 'Pro');
    for (const path of ['inbox', 'social-accounts', 'health-scores']) assert.equal((await srv.call('GET', `/organizations/${id}/${path}`, { token: who.token })).status, 200, path);
  });
  test('without it, behaviour is unchanged: no plan, and gated features are refused (fails closed)', async () => {
    const who = await h.makeUser(); const o = await opts(who); env.defaultPlanName = '';
    const r = await srv.call('POST', '/organizations', { token: who.token, body: { name: 'No Plan Co', industry: o.industries[0], businessType: o.businessTypes[0], country: o.countries[0], currency: o.currencies[0], businessStage: o.businessStages[0], description: 'Leather backpacks built to last', targetMarket: 'Daily commuters in cities' } });
    const id = r.json.data.organization.id;
    const g = await srv.call('GET', `/organizations/${id}/inbox`, { token: who.token });
    assert.equal(g.status, 403); assert.equal(g.json.error.code, 'FEATURE_NOT_INCLUDED');
  });
  test('an unknown plan name is ignored rather than breaking sign-up', async () => {
    const who = await h.makeUser(); const o = await opts(who); env.defaultPlanName = 'Nonexistent';
    const r = await srv.call('POST', '/organizations', { token: who.token, body: { name: 'Odd Co', industry: o.industries[0], businessType: o.businessTypes[0], country: o.countries[0], currency: o.currencies[0], businessStage: o.businessStages[0], description: 'Leather backpacks built to last', targetMarket: 'Daily commuters in cities' } });
    assert.equal(r.status, 201);
  });
  test("one business's plan never leaks to another person's business", async () => {
    const a = await h.makeUser(); const b = await h.makeUser(); const o = await opts(a); env.defaultPlanName = 'Pro';
    const body = { name: 'A Co', industry: o.industries[0], businessType: o.businessTypes[0], country: o.countries[0], currency: o.currencies[0], businessStage: o.businessStages[0], description: 'Leather backpacks built to last', targetMarket: 'Daily commuters in cities' };
    const id = (await srv.call('POST', '/organizations', { token: a.token, body })).json.data.organization.id;
    assert.equal((await srv.call('GET', `/organizations/${id}/inbox`, { token: b.token })).status, 404);
  });
});
