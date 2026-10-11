const h = require('../helpers/db');
const fake = require('../helpers/fakeMeta');
const { start } = require('../helpers/http');
const { test, describe, before, after, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const models = require('../../src/models');
const b = require('../../src/services/campaignBuilder.service');
const learning = require('../../src/services/learning.service');
const ai = require('../../src/services/ai');

let meta; let srv;
before(async () => { srv = await start(); });
after(async () => { await srv.close(); await h.sequelize.close(); });
const realGenerate = ai.generateText;
const realBulkCreate = models.LearningApplication.bulkCreate;
afterEach(() => { if (meta) meta.restore(); meta = null; ai.generateText = realGenerate; models.LearningApplication.bulkCreate = realBulkCreate; });

const q = async (s, r) => (await h.sequelize.query(s, { replacements: r }))[0];
const aiAnswer = (creativeId) => JSON.stringify({
  name: 'Sale', objective: 'OUTCOME_TRAFFIC', budgetStrategy: 'ABO', budgetType: 'DAILY',
  adSets: [{ name: 'Cold', dailyBudget: 20, allocationPercent: 100, targeting: { geo_locations: { countries: ['IN'] }, age_min: 25, age_max: 45 }, placement: 'AUTOMATIC',
    ads: [{ name: 'A1', headline: 'H', primaryText: 'P', description: 'D', ctaType: 'LEARN_MORE', creativeSourceType: 'creative', creativeSourceId: creativeId, hookType: 'question', angle: 'benefit', offer: 'none' }] }],
});

// A workspace with three learnings the builder will be given (two confirmed WORKED, one supported FAILED) and everything a draft needs.
const setup = async () => {
  const ws = await h.makeWorkspace();
  const basics = await h.makeMetaBasics(ws.org, ws.owner.id);
  const mk = (dim, val, status, kind) => h.row('marketing_learnings', { organization_id: ws.org, platform: 'meta', source: 'meta_dna', dimension: dim, value: val, status, kind, dedupe_key: `${dim}${val}${h.unique()}`.padEnd(40, 'z').slice(0, 40), claim: `${dim}=${val}`, observations: 3, replications: 2, evidence: JSON.stringify({ strength: 'strong' }), first_observed_at: new Date(), last_observed_at: new Date() });
  const ids = [await mk('hook', 'question', 'confirmed', 'WORKED'), await mk('angle', 'benefit', 'confirmed', 'WORKED'), await mk('offer', 'discount', 'supported', 'FAILED')];
  meta = fake.create({ eligiblePages: [basics.pagePlatformId] });
  ai.generateText = async ({ system }) => (/building a concrete/i.test(system || '') ? aiAnswer(basics.creative) : '[]');
  return { ws, basics, ids };
};
const generate = ({ ws, basics }) => b.generateDraft(ws.org, ws.owner.id, { adAccountId: basics.acct, pageId: basics.page, goalDescription: 'Sell more diyas', budgetType: 'DAILY', budgetAmount: 20, specialAdCategory: 'NONE', endDate: new Date(Date.now() + 10 * 86400000).toISOString(), adsPerAdSet: 1 });
const applications = (org, draftId) => q('SELECT learning_id l, mode m, status_at_time s, organization_id o FROM learning_applications WHERE target_type = ? AND target_id = ? ORDER BY learning_id', ['meta_campaign_draft', draftId]);
const provRow = async (draftId) => (await q('SELECT * FROM learning_provenance WHERE target_type = ? AND target_id = ?', ['meta_campaign_draft', draftId]))[0];
const draftCount = async (org) => Number((await q('SELECT COUNT(*) c FROM campaign_drafts WHERE organization_id = ?', [org]))[0].c);
const failWrites = (message = 'ER_LOCK_WAIT_TIMEOUT') => { models.LearningApplication.bulkCreate = async () => { throw new Error(message); }; };
const retry = (ws, draftId, { token = ws.owner.token, org = ws.org, targetType = 'meta_campaign_draft' } = {}) => srv.call('POST', `/organizations/${org}/learning/provenance/retry`, { token, body: { targetType, targetId: draftId } });

describe('recording what a campaign was given', () => {
  test('success: exact learning ids, modes and statuses are written, and the response says so', async () => {
    const s = await setup();
    const d = await generate(s);
    assert.equal(d.learningProvenance.status, 'recorded');
    assert.ok(d.learningProvenance.expected >= 1, 'the builder was given learnings');
    assert.equal(d.learningProvenance.recorded, d.learningProvenance.expected);
    const apps = await applications(s.ws.org, d.id);
    assert.equal(apps.length, d.learningProvenance.expected);
    const row = await provRow(d.id);
    assert.equal(row.status, 'recorded');
    assert.deepEqual(JSON.parse(typeof row.selections === 'string' ? row.selections : JSON.stringify(row.selections)).map((x) => x.learningId).sort((a, c) => a - c), apps.map((a) => a.l));
    for (const a of apps) { assert.equal(a.o, s.ws.org); assert.ok(['steer', 'avoid', 'test'].includes(a.m) || a.m, 'a mode is recorded'); assert.ok(['confirmed', 'supported', 'hypothesis'].includes(a.s)); }
  });

  test('the statuses recorded are the ones at the time of use, not what the learnings later become', async () => {
    const s = await setup();
    const d = await generate(s);
    const before = await applications(s.ws.org, d.id);
    await q("UPDATE marketing_learnings SET status = 'retired' WHERE organization_id = ?", [s.ws.org]);
    const after = await applications(s.ws.org, d.id);
    assert.deepEqual(after, before);
  });

  test('a failed write never loses the draft: it is returned, saved once, and the failure is explicit and retryable', async () => {
    const s = await setup();
    failWrites();
    const d = await generate(s);
    assert.ok(d.id, 'the draft came back');
    assert.equal(await draftCount(s.ws.org), 1);
    assert.equal(d.learningProvenance.status, 'failed');
    assert.equal(d.learningProvenance.retryable, true);
    assert.match(d.learningProvenance.error, /ER_LOCK_WAIT_TIMEOUT/);
    assert.equal((await applications(s.ws.org, d.id)).length, 0);
    const row = await provRow(d.id);
    assert.equal(row.status, 'failed');
    assert.ok(row.expected_count >= 1, 'what it was given is kept');
  });

  test('a partial write is rolled back: all of the learnings or none', async () => {
    const s = await setup();
    models.LearningApplication.bulkCreate = async (rows, opts) => { await realBulkCreate.call(models.LearningApplication, rows.slice(0, 1), opts); throw new Error('connection lost halfway'); };
    const d = await generate(s);
    assert.equal(d.learningProvenance.status, 'failed');
    assert.equal((await applications(s.ws.org, d.id)).length, 0, 'the first row did not stay behind');
  });

  test('INSERT IGNORE swallowing a refusal is caught: fewer rows than selected is a failure', async () => {
    const s = await setup();
    models.LearningApplication.bulkCreate = async (rows, opts) => realBulkCreate.call(models.LearningApplication, rows.slice(0, 1), opts);
    const d = await generate(s);
    if (d.learningProvenance.expected > 1) assert.equal(d.learningProvenance.status, 'failed');
    else assert.equal(d.learningProvenance.status, 'recorded');
  });

  test('the ledger cannot be read: the draft says it was built without learnings BECAUSE the ledger was unavailable, not that there were none', async () => {
    const s = await setup();
    const real = models.MarketingLearning.findAll;
    models.MarketingLearning.findAll = async () => { throw new Error('ledger down'); };
    let d;
    try { d = await generate(s); } finally { models.MarketingLearning.findAll = real; }
    assert.ok(d.id);
    assert.equal(d.learningProvenance.status, 'unavailable');
    assert.match(d.learningProvenance.error, /ledger down/);
    const r = await retry(s.ws, d.id);
    assert.equal(r.status, 409, 'nothing to record, and it says so');
  });
});

describe('"no learnings were applied" is not the same as "the record could not be saved"', () => {
  test('a campaign built when the ledger had nothing usable has a RECORDED record of zero, which is neither failed nor unavailable', async () => {
    const s = await setup();
    await q("UPDATE marketing_learnings SET status = 'hypothesis' WHERE organization_id = ?", [s.ws.org]); // seen once: not guidance
    await q("DELETE FROM marketing_learnings WHERE organization_id = ?", [s.ws.org]);
    const d = await generate(s);
    assert.equal(d.learningProvenance.status, 'recorded');
    assert.equal(d.learningProvenance.expected, 0);
    const r = await srv.call('GET', `/organizations/${s.ws.org}/learning/applications?targetType=meta_campaign_draft&targetId=${d.id}`, { token: s.ws.owner.token });
    assert.equal(r.json.data.provenance.status, 'recorded');
    assert.deepEqual(r.json.data.applications, []);
  });
  test('the three states are three different answers from the same endpoint', async () => {
    const s = await setup();
    const ok = await generate(s);
    failWrites();
    const bad = await generate(s);
    models.LearningApplication.bulkCreate = realBulkCreate;
    const real = models.MarketingLearning.findAll;
    models.MarketingLearning.findAll = async () => { throw new Error('ledger down'); };
    let none;
    try { none = await generate(s); } finally { models.MarketingLearning.findAll = real; }
    assert.deepEqual([ok, bad, none].map((x) => x.learningProvenance.status), ['recorded', 'failed', 'unavailable']);
  });
});

describe('retrying', () => {
  test('retry writes exactly what was selected when the campaign was built, even if the ledger has changed since', async () => {
    const s = await setup();
    failWrites();
    const d = await generate(s);
    const kept = await provRow(d.id);
    models.LearningApplication.bulkCreate = realBulkCreate;
    await q("UPDATE marketing_learnings SET status = 'retired' WHERE organization_id = ?", [s.ws.org]);
    await h.row('marketing_learnings', { organization_id: s.ws.org, platform: 'meta', source: 'meta_dna', dimension: 'newer', value: 'x', status: 'confirmed', kind: 'WORKED', dedupe_key: 'n'.repeat(40), claim: 'newer', first_observed_at: new Date(), last_observed_at: new Date() });
    const r = await retry(s.ws, d.id);
    assert.equal(r.status, 200, r.text);
    assert.equal(r.json.data.retried, true);
    assert.equal(r.json.data.provenance.status, 'recorded');
    const apps = await applications(s.ws.org, d.id);
    const wanted = (typeof kept.selections === 'string' ? JSON.parse(kept.selections) : kept.selections);
    assert.deepEqual(apps.map((a) => [a.l, a.m, a.s]), wanted.map((x) => [x.learningId, x.mode, x.status]).sort((a, c) => a[0] - c[0]));
  });

  test('retry does not rebuild, duplicate or touch the draft or any external campaign', async () => {
    const s = await setup();
    failWrites();
    const d = await generate(s);
    models.LearningApplication.bulkCreate = realBulkCreate;
    const calls = meta.calls ? meta.calls.length : null;
    await retry(s.ws, d.id); await retry(s.ws, d.id);
    assert.equal(await draftCount(s.ws.org), 1);
    if (calls !== null) assert.equal(meta.calls.length, calls, 'no call to Meta');
    assert.equal((await q('SELECT status FROM campaign_drafts WHERE id = ?', [d.id]))[0].status, 'draft');
  });

  test('repeated retries are idempotent: no duplicate applications, the second says nothing was done', async () => {
    const s = await setup();
    failWrites();
    const d = await generate(s);
    models.LearningApplication.bulkCreate = realBulkCreate;
    const first = await retry(s.ws, d.id);
    const second = await retry(s.ws, d.id);
    assert.equal(first.json.data.retried, true);
    assert.equal(second.status, 200);
    assert.equal(second.json.data.retried, false);
    const apps = await applications(s.ws.org, d.id);
    assert.equal(apps.length, new Set(apps.map((a) => a.l)).size);
    assert.equal(apps.length, first.json.data.provenance.expected);
  });

  test('parallel retries all succeed and leave one provenance row and one application per learning', async () => {
    const s = await setup();
    failWrites();
    const d = await generate(s);
    models.LearningApplication.bulkCreate = realBulkCreate;
    const rs = await Promise.all([retry(s.ws, d.id), retry(s.ws, d.id), retry(s.ws, d.id)]);
    assert.deepEqual(rs.map((r) => r.status), [200, 200, 200]);
    assert.equal(rs.filter((r) => r.json.data.retried).length, 1, 'only one of them did the work');
    assert.equal(Number((await q('SELECT COUNT(*) c FROM learning_provenance WHERE target_id = ? AND target_type = ?', [d.id, 'meta_campaign_draft']))[0].c), 1);
    assert.equal((await applications(s.ws.org, d.id)).length, rs[0].json.data.provenance.expected);
  });

  test('a retry that fails again is a clear 503, keeps the record failed and counts the attempt', async () => {
    const s = await setup();
    failWrites();
    const d = await generate(s);
    const before = (await provRow(d.id)).attempts;
    const r = await retry(s.ws, d.id);
    assert.equal(r.status, 503);
    assert.equal(r.json.error.code, 'PROVENANCE_RECORD_FAILED');
    assert.match(r.json.error.message, /Nothing was lost/);
    const row = await provRow(d.id);
    assert.equal(row.status, 'failed');
    assert.equal(row.attempts, before + 1);
  });

  test('repeated builds make separate drafts, each with its own record', async () => {
    const s = await setup();
    const a = await generate(s); const c = await generate(s);
    assert.notEqual(a.id, c.id);
    assert.equal((await q('SELECT COUNT(*) c FROM learning_provenance WHERE organization_id = ?', [s.ws.org]))[0].c, 2);
  });
});

describe('who can retry, and only inside their own organization', () => {
  test('another organization\'s owner gets 404 and nothing changes; so does a made-up id', async () => {
    const s = await setup();
    failWrites();
    const d = await generate(s);
    models.LearningApplication.bulkCreate = realBulkCreate;
    const other = await h.makeWorkspace();
    const r1 = await retry(other.ws || other, d.id, { token: other.owner.token, org: other.org });
    assert.equal(r1.status, 404);
    const r2 = await retry(s.ws, 999999);
    assert.equal(r2.status, 404);
    assert.equal((await provRow(d.id)).status, 'failed');
    assert.equal((await applications(s.ws.org, d.id)).length, 0);
  });

  test('a person from another organization cannot use this organization\'s id', async () => {
    const s = await setup();
    failWrites();
    const d = await generate(s);
    models.LearningApplication.bulkCreate = realBulkCreate;
    const other = await h.makeWorkspace();
    const r = await retry(s.ws, d.id, { token: other.owner.token });
    assert.ok([403, 404].includes(r.status), `got ${r.status}`);
    assert.equal((await provRow(d.id)).status, 'failed');
  });

  test('a viewer cannot retry; no token is 401; a bad body is rejected (422)', async () => {
    const s = await setup();
    failWrites();
    const d = await generate(s);
    models.LearningApplication.bulkCreate = realBulkCreate;
    const viewer = await s.ws.withRole('viewer');
    assert.equal((await retry(s.ws, d.id, { token: viewer.token })).status, 403);
    assert.equal((await retry(s.ws, d.id, { token: null })).status, 401);
    assert.equal((await retry(s.ws, d.id, { targetType: 'something_else' })).status, 422);
    assert.equal((await srv.call('POST', `/organizations/${s.ws.org}/learning/provenance/retry`, { token: s.ws.owner.token, body: { targetType: 'meta_campaign_draft', targetId: 'abc' } })).status, 422);
    assert.equal((await provRow(d.id)).status, 'failed');
  });
});

describe('what the screens read back', () => {
  test('the applications endpoint reports failed, recorded and older (legacy) campaigns differently from "none"', async () => {
    const s = await setup();
    failWrites();
    const bad = await generate(s);
    models.LearningApplication.bulkCreate = realBulkCreate;
    const good = await generate(s);
    const read = async (id) => (await srv.call('GET', `/organizations/${s.ws.org}/learning/applications?targetType=meta_campaign_draft&targetId=${id}`, { token: s.ws.owner.token })).json.data;
    const f = await read(bad.id);
    assert.equal(f.provenance.status, 'failed');
    assert.equal(f.provenance.retryable, true);
    assert.deepEqual(f.applications, [], 'empty list, but flagged: not "built without learnings"');
    const g = await read(good.id);
    assert.equal(g.provenance.status, 'recorded');
    assert.equal(g.applications.length, g.provenance.expected);
    const legacy = await h.row('campaign_drafts', { organization_id: s.ws.org, ad_account_id: s.basics.acct, status: 'created', created_by_user_id: s.ws.owner.id });
    assert.equal((await read(legacy)).provenance.status, 'legacy');
  });

  test('settleProvenance heals a failed record when it can, and says "unresolved" when it cannot', async () => {
    const s = await setup();
    failWrites();
    const d = await generate(s);
    const stillBroken = await learning.settleProvenance(s.ws.org, 'meta_campaign_draft', d.id);
    assert.deepEqual(stillBroken, { resolved: false, status: 'failed' });
    models.LearningApplication.bulkCreate = realBulkCreate;
    assert.deepEqual(await learning.settleProvenance(s.ws.org, 'meta_campaign_draft', d.id), { resolved: true, status: 'recorded' });
    assert.equal((await provRow(d.id)).status, 'recorded');
    assert.deepEqual(await learning.settleProvenance(s.ws.org, 'meta_campaign_draft', 424242), { resolved: true, status: 'legacy' });
  });

  test('the scorecard leaves out a campaign whose record is unresolved, and says so', async () => {
    const ws = await h.makeWorkspace();
    const base = 100000 + Math.floor(Math.random() * 800000) * 10;
    const mkAssess = (n, applied, unresolved, verdict) => h.row('campaign_assessments', { organization_id: ws.org, platform: 'meta', target_type: 'meta_campaign_draft', target_id: base + n, verdict, learnings_applied: applied, detail: JSON.stringify(unresolved ? { provenanceUnresolved: true } : {}), assessed_at: new Date() });
    for (let i = 0; i < 3; i++) await mkAssess(i, 2, false, 'BETTER');
    for (let i = 3; i < 6; i++) await mkAssess(i, 0, false, 'SIMILAR');
    await mkAssess(7, 0, true, 'WORSE'); // looks like "no learnings" only because its record is missing
    const sc = await learning.getScorecard(ws.org, ws.owner.id);
    assert.equal(sc.provenanceUnresolved, 1);
    assert.equal(sc.withoutLearnings.n, 3);
    assert.equal(sc.withoutLearnings.worse, 0, 'the unrecorded campaign is not counted as a "without learnings" failure');
    assert.equal(sc.campaigns.worse, 1, 'it is still counted in the overall totals');
    assert.ok(sc.statements.some((x) => /could not be saved yet/.test(x)));
    assert.deepEqual(sc.assessments.filter((x) => x.provenanceUnresolved).map((x) => x.targetId), [base + 7], 'each row says whether its record is unresolved, so the screen never calls it "built without learnings"');
  });
});

describe('Google drafts use the same record (the Google builder calls the same functions with its own target type)', () => {
  test('failure, then retry through the endpoint, then a repeat; org scoping holds', async () => {
    const ws = await h.makeWorkspace();
    const draft = await h.row('google_campaign_drafts', { organization_id: ws.org, status: 'draft', created_by_user_id: ws.owner.id });
    const mk = (dim) => h.row('marketing_learnings', { organization_id: ws.org, platform: 'google', source: 'google_dna', dimension: dim, value: 'v', status: 'confirmed', kind: 'WORKED', dedupe_key: `${dim}${h.unique()}`.padEnd(40, 'g').slice(0, 40), claim: dim, first_observed_at: new Date(), last_observed_at: new Date() });
    const selections = [{ learningId: await mk('a'), mode: 'steer', status: 'confirmed' }, { learningId: await mk('b'), mode: 'avoid', status: 'supported' }];
    const target = { organizationId: ws.org, platform: 'google', targetType: 'google_campaign_draft', targetId: draft };
    models.LearningApplication.bulkCreate = async () => { throw new Error('write failed'); };
    const failed = await learning.recordProvenance({ ...target, selections });
    assert.equal(failed.status, 'failed');
    assert.equal(failed.retryable, true);
    models.LearningApplication.bulkCreate = realBulkCreate;
    const r = await retry(ws, draft, { targetType: 'google_campaign_draft' });
    assert.equal(r.status, 200, r.text);
    assert.equal(r.json.data.provenance.status, 'recorded');
    const apps = await q('SELECT learning_id l, mode m, status_at_time s FROM learning_applications WHERE target_type = ? AND target_id = ? ORDER BY learning_id', ['google_campaign_draft', draft]);
    assert.deepEqual(apps.map((a) => [a.l, a.m, a.s]), selections.map((x) => [x.learningId, x.mode, x.status]));
    assert.equal((await retry(ws, draft, { targetType: 'google_campaign_draft' })).json.data.retried, false);
    assert.equal((await q('SELECT COUNT(*) c FROM learning_applications WHERE target_type = ? AND target_id = ?', ['google_campaign_draft', draft]))[0].c, 2);
    const other = await h.makeWorkspace();
    assert.equal((await retry(other, draft, { targetType: 'google_campaign_draft', token: other.owner.token, org: other.org })).status, 404);
  });

  test('recording the same selection twice (a repeated request) writes once', async () => {
    const ws = await h.makeWorkspace();
    const draft = await h.row('google_campaign_drafts', { organization_id: ws.org, status: 'draft', created_by_user_id: ws.owner.id });
    const l = await h.row('marketing_learnings', { organization_id: ws.org, platform: 'google', source: 'google_dna', dimension: 'x', value: 'v', status: 'confirmed', kind: 'WORKED', dedupe_key: 'q'.repeat(40), claim: 'x', first_observed_at: new Date(), last_observed_at: new Date() });
    const args = { organizationId: ws.org, platform: 'google', targetType: 'google_campaign_draft', targetId: draft, selections: [{ learningId: l, mode: 'steer', status: 'confirmed' }] };
    const [a, c] = await Promise.all([learning.recordProvenance(args), learning.recordProvenance(args)]);
    assert.equal(a.status, 'recorded'); assert.equal(c.status, 'recorded');
    assert.equal((await q('SELECT COUNT(*) c FROM learning_applications WHERE target_id = ? AND target_type = ?', [draft, 'google_campaign_draft']))[0].c, 1);
    assert.equal((await q('SELECT COUNT(*) c FROM learning_provenance WHERE target_id = ? AND target_type = ?', [draft, 'google_campaign_draft']))[0].c, 1);
  });
});
