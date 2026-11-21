const h = require('../helpers/db');
const { start } = require('../helpers/http');
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const brain = require('../../src/services/businessBrain.service');
const cmo = require('../../src/services/cmo.service');

let srv;
before(async () => { srv = await start(); });
after(async () => { await srv.close(); await h.sequelize.close(); });

const DAY = 86400000;
const iso = (offsetDays) => new Date(Date.now() + offsetDays * DAY).toISOString().slice(0, 10);
const goal = (org, vals) => h.row('marketing_goals', { organization_id: org, metric: 'revenue', target_value: 1000, ...vals });
const brainText = async (org) => brain.formatContextAsText(await brain.buildContext(org));

describe('only current goals reach the AI, the CMO, Home and the setup checklist', () => {
  test('ended, paused, completed, archived and not-yet-started goals are left out; a live one stays', async () => {
    const ws = await h.makeWorkspace({ currency: 'INR' });
    await goal(ws.org, { metric: 'leads', target_value: 50, target_date: iso(30) }); // live
    await goal(ws.org, { metric: 'customers', target_value: 7, target_date: iso(-3) }); // ended
    await goal(ws.org, { metric: 'engagement', target_value: 9, status: 'paused', target_date: iso(30) });
    await goal(ws.org, { metric: 'cac', target_value: 11, status: 'completed' });
    await goal(ws.org, { metric: 'website_traffic', target_value: 13, status: 'archived' });
    await goal(ws.org, { metric: 'social_growth', target_value: 15, start_date: iso(10), target_date: iso(60) }); // upcoming
    const text = await brainText(ws.org);
    assert.match(text, /Current marketing goals \(1,/);
    assert.match(text, /Leads: target 50 by /);
    for (const gone of ['Customers', 'Engagement', 'CAC', 'Website traffic', 'Social growth']) assert.doesNotMatch(text, new RegExp(`- ${gone}:`), `${gone} should be left out`);
    assert.doesNotMatch(text, /Active marketing goals/);
  });

  test('no current goals means no goals section at all (never an empty or stale one)', async () => {
    const ws = await h.makeWorkspace();
    await goal(ws.org, { target_date: iso(-1) });
    assert.doesNotMatch(await brainText(ws.org), /marketing goals/i);
  });

  test('at most three go in, the nearest deadline first and goals with no deadline last', async () => {
    const ws = await h.makeWorkspace();
    await goal(ws.org, { metric: 'leads', target_value: 1 });
    await goal(ws.org, { metric: 'customers', target_value: 2, target_date: iso(50) });
    await goal(ws.org, { metric: 'roas', target_value: 3, target_date: iso(5) });
    await goal(ws.org, { metric: 'cac', target_value: 4, target_date: iso(20) });
    await goal(ws.org, { metric: 'engagement', target_value: 5, target_date: iso(90) });
    const lines = (await brainText(ws.org)).split('\n').filter((l) => /^- (ROAS|CAC|Customers|Leads|Engagement):/.test(l));
    assert.deepEqual(lines.map((l) => l.split(':')[0]), ['- ROAS', '- CAC', '- Customers']);
  });

  test('a goal line carries its unit and when progress was last logged', async () => {
    const ws = await h.makeWorkspace({ currency: 'INR' });
    const id = await goal(ws.org, { metric: 'revenue', target_value: 100000, target_date: iso(40) });
    await h.row('marketing_goal_checkins', { goal_id: id, actual_value: 40000, recorded_at: iso(-2) });
    const line = (await brainText(ws.org)).split('\n').find((l) => l.startsWith('- Revenue:'));
    assert.match(line, /target INR 100000 by /);
    assert.match(line, new RegExp(`currently at INR 40000 \\(logged ${iso(-2)}\\)`));
  });

  test('the CMO plans from current goals only', async () => {
    const ws = await h.makeWorkspace();
    await goal(ws.org, { metric: 'leads', target_value: 5, target_date: iso(-10) });
    assert.deepEqual((await cmo.gatherSnapshot(ws.org)).goals, []);
    await goal(ws.org, { metric: 'roas', target_value: 4, target_date: iso(10) });
    assert.deepEqual((await cmo.gatherSnapshot(ws.org)).goals.map((g) => g.metric), ['roas']);
  });

  test('Home and the setup checklist treat an ended goal as "no goal set"', async () => {
    const ws = await h.makeWorkspace();
    const t = ws.owner.token;
    await goal(ws.org, { target_date: iso(-1) });
    const done = async () => (await srv.call('GET', `/organizations/${ws.org}/setup-checklist`, { token: t })).json.data.checklist.find((i) => i.key === 'goals').complete;
    assert.equal(await done(), false);
    await goal(ws.org, { target_date: iso(20) });
    assert.equal(await done(), true);
    const home = (await srv.call('GET', `/organizations/${ws.org}/home-summary`, { token: t })).json.data.summary;
    assert.equal(home.goals.length, 1, 'Home shows only the live goal');
  });
});

describe('the goals API', () => {
  test('a new goal is active and current by default, and every goal reports its phase', async () => {
    const ws = await h.makeWorkspace();
    const t = ws.owner.token;
    const created = await srv.call('POST', `/organizations/${ws.org}/marketing-goals`, { token: t, body: { metric: 'leads', targetValue: 10, targetDate: iso(30) } });
    assert.equal(created.status, 201);
    assert.equal(created.json.data.goal.status, 'active');
    assert.equal(created.json.data.goal.phase, 'current');
    await goal(ws.org, { target_date: iso(-4) });
    const all = (await srv.call('GET', `/organizations/${ws.org}/marketing-goals`, { token: t })).json.data.goals;
    assert.deepEqual(all.map((g) => g.phase).sort(), ['current', 'ended'], 'the goals page still lists ended goals');
  });

  test('status can be changed, and nothing else is accepted for it', async () => {
    const ws = await h.makeWorkspace();
    const t = ws.owner.token;
    const id = await goal(ws.org, { target_date: iso(30) });
    for (const status of ['paused', 'completed', 'archived', 'active']) {
      const r = await srv.call('PATCH', `/organizations/${ws.org}/marketing-goals/${id}`, { token: t, body: { status } });
      assert.equal(r.status, 200, status);
      assert.equal(r.json.data.goal.status, status);
      assert.equal(r.json.data.goal.phase, status === 'active' ? 'current' : status);
    }
    assert.equal((await srv.call('PATCH', `/organizations/${ws.org}/marketing-goals/${id}`, { token: t, body: { status: 'deleted' } })).status, 422);
  });

  test('extending the target date brings an ended goal back', async () => {
    const ws = await h.makeWorkspace();
    const t = ws.owner.token;
    const id = await goal(ws.org, { target_date: iso(-5) });
    assert.doesNotMatch(await brainText(ws.org), /marketing goals/i);
    await srv.call('PATCH', `/organizations/${ws.org}/marketing-goals/${id}`, { token: t, body: { targetDate: iso(30) } });
    assert.match(await brainText(ws.org), /Current marketing goals \(1,/);
  });

  test('a viewer cannot change a goal\'s status (403), and someone from another workspace cannot either (404)', async () => {
    const ws = await h.makeWorkspace();
    const other = await h.makeWorkspace();
    const viewer = await ws.withRole('viewer');
    const id = await goal(ws.org, {});
    const vt = viewer.token;
    assert.equal((await srv.call('PATCH', `/organizations/${ws.org}/marketing-goals/${id}`, { token: vt, body: { status: 'archived' } })).status, 403);
    assert.equal((await srv.call('PATCH', `/organizations/${ws.org}/marketing-goals/${id}`, { token: other.owner.token, body: { status: 'archived' } })).status, 404, 'a stranger is told the workspace does not exist');
  });
});
