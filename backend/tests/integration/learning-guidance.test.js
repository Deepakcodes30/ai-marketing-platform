require('../helpers/env');
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const models = require('../../src/models');
const learning = require('../../src/services/learning.service');
const dna = require('../../src/services/creativeDna.service');
const outcomes = require('../../src/services/actionOutcome.service');

// These replace data access with stubs, so they live in their own file and never touch the database.
describe('guidance text given to the generators', () => {
  test('the confirmed-learning ledger wins; an empty ledger or a failing one falls back to the older text', async () => {
    dna.getLatestDnaContext = async () => 'OLD TEXT';
    models.MarketingLearning.findAll = async () => [{ id: 1, platform: 'meta', status: 'supported', kind: 'WORKED', claim: 'Questions in hooks lift CTR', get() { return this; } }];
    assert.ok((await learning.getGuidanceText(1, 'meta')).includes('Questions in hooks'));
    models.MarketingLearning.findAll = async () => [];
    assert.equal(await learning.getGuidanceText(1, 'meta'), 'OLD TEXT');
    models.MarketingLearning.findAll = async () => { throw new Error('db down'); };
    assert.equal(await learning.getGuidanceText(1, 'meta'), 'OLD TEXT');
  });
});

describe('daily learning refresh job', () => {
  test('one organization failing does not stop the others; organizations with no owner are skipped; overlapping runs are skipped', async () => {
    const calls = [];
    models.GoogleAdAccount.unscoped = () => ({ findAll: async () => [{ organizationId: 1 }, { organizationId: 2 }, { organizationId: 3 }] });
    models.MarketingLearning.findAll = async () => [{ organizationId: 2 }];
    models.OrganizationMember.findOne = async ({ where }) => (where.organizationId === 3 ? null : { userId: 100 + where.organizationId });
    models.MetaAdAccount.unscoped = () => ({ findAll: async () => [] });
    models.SocialAccount.unscoped = () => ({ findAll: async () => [] });
    learning.refreshLedger = async (o, u) => { calls.push(['refresh', o, u]); if (o === 1) throw new Error('boom'); };
    learning.assessGoogleCampaigns = async (o, u) => { calls.push(['assess', o, u]); };
    learning.assessMetaCampaigns = async (o, u) => { calls.push(['assessMeta', o, u]); };
    outcomes.measureOutcomes = async (o, u) => { calls.push(['outcomes', o, u]); };
    require('../../src/services/brandVoice.service').ensureDraftVoice = async () => ({ created: false, reason: 'stubbed' }); // organisations 1-3 are real rows on a fresh test database; this test is about the scheduler, not the voice
    require('../../src/services/customerFeedbackLearning.service').learnOrg = async (o, u) => { calls.push(['feedback', o, u]); };
    require('../../src/services/experiment.service').evaluateRunning = async (o) => { calls.push(['experiments', o]); };
    require('../../src/services/cmo.service').generatePlan = async (o) => { calls.push(['cmo', o]); };
    const dnaMod = require('../../src/services/contentDna'); dnaMod.history.importOrg = async (o) => { calls.push(['history', o]); return {}; }; dnaMod.vision.readOrg = async (o) => { calls.push(['vision', o]); return {}; };
    const sch = require('../../src/services/learning.scheduler');
    assert.deepEqual((await sch.organizationsToRefresh()).sort(), [1, 2, 3]);
    const [a, b] = await Promise.all([sch.runLearningRefresh(), sch.runLearningRefresh()]);
    assert.ok(b.skipped, 'the overlapping run is skipped');
    assert.equal(a.organizations, 2);
    assert.equal(a.failed, 1);
    assert.ok(calls.some((c) => c[0] === 'assess' && c[1] === 1), 'assessment still runs after a refresh failure');
    assert.ok(!calls.some((c) => c[1] === 3), 'an organization with no owner is skipped');
    assert.ok(calls.some((c) => c[0] === 'experiments' && c[1] === 1) && calls.some((c) => c[0] === 'cmo' && c[1] === 1), 'experiments are evaluated and the CMO plan is refreshed even after a refresh failure');
    assert.ok(calls.findIndex((c) => c[0] === 'experiments' && c[1] === 2) < calls.findIndex((c) => c[0] === 'refresh' && c[1] === 2) && calls.findIndex((c) => c[0] === 'refresh' && c[1] === 2) < calls.findIndex((c) => c[0] === 'cmo' && c[1] === 2), 'order: experiments, then the ledger, then the CMO plan');
    assert.ok(calls.findIndex((c) => c[0] === 'history' && c[1] === 2) >= 0 && calls.findIndex((c) => c[0] === 'history' && c[1] === 2) < calls.findIndex((c) => c[0] === 'refresh' && c[1] === 2), 'existing posts are imported before the ledger learns from them');
    const at = (n, o) => calls.findIndex((c) => c[0] === n && c[1] === o);
    assert.ok(at('vision', 2) >= 0 && at('vision', 2) < at('refresh', 2), 'pictures are looked at before the ledger learns from them');
    assert.ok(at('vision', 1) >= 0, 'a picture step runs for every organisation');
    assert.ok(at('feedback', 1) >= 0 && at('feedback', 2) >= 0 && at('feedback', 2) < at('cmo', 2), 'customer feedback is learned for every organisation, before the CMO plan reads it');
    assert.ok(calls.some((c) => c[0] === 'outcomes' && c[1] === 2) && calls.some((c) => c[0] === 'assessMeta' && c[1] === 1));
  });
});
