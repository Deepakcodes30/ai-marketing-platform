// The Health Score history fills in by itself: a score is recorded about weekly for every business, one business failing does not stop the rest, and the weekly
// report finds this week's score ready. A score someone calculated by hand counts as the week's score.
const h = require('../helpers/db');
const { test, describe, after, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const models = require('../../src/models');
const svc = require('../../src/services/marketingHealthScore.service');
const weekly = require('../../src/services/weeklyReport.service');
const ai = require('../../src/services/ai');

after(() => h.sequelize.close());
const saved = [];
const stub = (obj, key, fn) => { saved.push([obj, key, obj[key]]); obj[key] = fn; };
afterEach(() => { while (saved.length) { const [o, k, v] = saved.pop(); o[k] = v; } });
const DAY = 24 * 60 * 60 * 1000;
const count = (orgId, where = {}) => models.MarketingHealthScore.count({ where: { organizationId: orgId, ...where } });
const only = (...orgIds) => stub(models.Organization, 'findAll', async () => orgIds.map((id) => ({ id })));
const backdate = (orgId, days) => models.MarketingHealthScore.update({ createdAt: new Date(Date.now() - days * DAY) }, { where: { organizationId: orgId } });

describe('when a score is due', () => {
  test('a business with none is due; one with a fresh score is not; one nearly a week old is', async () => {
    const ws = await h.makeWorkspace();
    assert.equal(await svc.snapshotDue(ws.org), true);
    await svc.calculateScore(ws.org, ws.owner.id);
    assert.equal(await svc.snapshotDue(ws.org), false);
    await backdate(ws.org, 3); assert.equal(await svc.snapshotDue(ws.org), false);
    await backdate(ws.org, 6.6); assert.equal(await svc.snapshotDue(ws.org), true);
  });
});

describe('recording a scheduled score', () => {
  test('is recorded, marked as scheduled, and not repeated the next day', async () => {
    const ws = await h.makeWorkspace();
    const first = await svc.snapshotIfDue(ws.org); assert.ok(first); assert.equal(first.supportingData.trigger, 'scheduled'); assert.equal(first.organizationId, ws.org);
    assert.equal(await svc.snapshotIfDue(ws.org), null); assert.equal(await count(ws.org), 1);
    await backdate(ws.org, 1); assert.equal(await svc.snapshotIfDue(ws.org), null);
    await backdate(ws.org, 7); assert.ok(await svc.snapshotIfDue(ws.org)); assert.equal(await count(ws.org), 2);
  });
  test('a score someone calculated by hand is marked as manual, and counts as the week\'s score', async () => {
    const ws = await h.makeWorkspace();
    const hand = await svc.calculateScore(ws.org, ws.owner.id); assert.equal(hand.supportingData.trigger, 'manual');
    assert.equal(await svc.snapshotIfDue(ws.org), null); assert.equal(await count(ws.org), 1);
  });
  test('a business with no owner is skipped, not failed', async () => {
    const ws = await h.makeWorkspace(); await models.OrganizationMember.destroy({ where: { organizationId: ws.org } });
    assert.equal(await svc.snapshotIfDue(ws.org), null); assert.equal(await count(ws.org), 0);
  });
});

describe('the job over every business', () => {
  test('each gets its own score, and one failing does not cost the others theirs', async () => {
    const a = await h.makeWorkspace(); const b = await h.makeWorkspace(); const c = await h.makeWorkspace();
    only(a.org, b.org, c.org);
    const real = models.MarketingHealthScore.findOne.bind(models.MarketingHealthScore);
    stub(models.MarketingHealthScore, 'findOne', async (o) => { if (o && o.where && o.where.organizationId === b.org) throw new Error('boom'); return real(o); });
    const origErr = console.error; console.error = () => {};
    let r; try { r = await svc.snapshotHealthScoresForAll(); } finally { console.error = origErr; }
    assert.deepEqual(r, { recorded: 2, failed: 1 });
    assert.equal(await count(a.org), 1); assert.equal(await count(b.org), 0); assert.equal(await count(c.org), 1);
  });
  test('running it twice in a row records nothing the second time', async () => {
    const a = await h.makeWorkspace(); only(a.org);
    assert.deepEqual(await svc.snapshotHealthScoresForAll(), { recorded: 1, failed: 0 });
    assert.deepEqual(await svc.snapshotHealthScoresForAll(), { recorded: 0, failed: 0 });
  });
  test('the job is started with the others', () => {
    const fs = require('fs'); const src = fs.readFileSync(require.resolve('../../src/services/schedulers.js'), 'utf8');
    assert.match(src, /startHealthScoreScheduler\(\)/);
    assert.equal(typeof require('../../src/services/healthScore.scheduler').runHealthScoreCheck, 'function');
  });
});

describe('the weekly report', () => {
  test('finds this week\'s score recorded before it is written', async () => {
    const ws = await h.makeWorkspace(); only(ws.org);
    await svc.calculateScore(ws.org, ws.owner.id); await backdate(ws.org, 8); // last week's score
    stub(ai, 'generateText', async () => JSON.stringify({ whatHappened: 'It went fine.', why: 'x', whatWeLearned: 'y', whatToDoNext: 'z' }));
    const r = await weekly.generateWeeklyReportsForAll(); assert.equal(r.generated, 1);
    const scores = await models.MarketingHealthScore.findAll({ where: { organizationId: ws.org }, order: [['createdAt', 'DESC']] });
    assert.equal(scores.length, 2); assert.equal(scores[0].supportingData.trigger, 'scheduled');
    const report = await models.WeeklyReport.findOne({ where: { organizationId: ws.org } });
    assert.notEqual(JSON.stringify(report.supportingData).indexOf('previousHealthScore'), -1);
  });
});
