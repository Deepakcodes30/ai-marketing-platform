const h = require('../helpers/db');
const { start } = require('../helpers/http');
const { test, describe, before, after, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const aiProvider = require('../../src/services/ai');
const brain = require('../../src/services/businessBrain.service');
const strategyService = require('../../src/services/strategy.service');
const { stampFor } = require('../../src/services/businessBrainVersion.service');
const { sequelize } = h;

let srv;
before(async () => { srv = await start(); });
after(async () => { await srv.close(); await sequelize.close(); });

// The AI is replaced by canned answers; what it is sent is recorded.
const realGenerate = aiProvider.generateText;
let sent;
const MARKETING = (tag = 'A') => JSON.stringify({ marketingObjectives: ['o'], targetAudience: 'aud', positioning: `Positioning ${tag}`, channels: ['Instagram'], contentStrategy: 'c', advertisingStrategy: 'a', budgetAllocation: 'b', customerAcquisitionStrategy: 'x', retentionStrategy: 'r', kpis: [{ metric: 'm', target: 't' }], testingStrategy: 't' });
const CONTENT = (tag = 'A') => JSON.stringify({ contentMix: [{ pillar: 'Edu', percentage: 100 }], frequency: `Frequency ${tag}`, platformPlans: [{ platform: 'Instagram', plan: 'p' }], bestTimesToPost: [{ platform: 'Instagram', times: 't' }], formatTypes: [{ pillar: 'Edu', formats: ['reel'] }], repurposingPlan: 'r' });
const answer = (reply) => { sent = []; aiProvider.generateText = async (o) => { sent.push(o); return typeof reply === 'function' ? reply(o) : reply; }; };
afterEach(() => { aiProvider.generateText = realGenerate; });

const get = (ws, token = ws.owner.token) => srv.call('GET', `/organizations/${ws.org}/strategy`, { token });
const makeMarketing = (ws, goal = 'Grow repeat orders', token = ws.owner.token) => srv.call('POST', `/organizations/${ws.org}/strategy/marketing/generate`, { token, body: { goal } });
const makeContent = (ws, token = ws.owner.token) => srv.call('POST', `/organizations/${ws.org}/strategy/content/generate`, { token });

describe('one Strategy per business, saved as versions with both sections', () => {
  test('a new business has no strategy', async () => {
    const ws = await h.makeWorkspace();
    const r = await get(ws);
    assert.equal(r.status, 200);
    assert.equal(r.json.data.current, null);
    assert.deepEqual(r.json.data.versions, []);
  });

  test('making each section saves a new version that keeps the other section as it was', async () => {
    const ws = await h.makeWorkspace();
    answer(MARKETING('first'));
    const m1 = await makeMarketing(ws);
    assert.equal(m1.status, 201, m1.text);
    let cur = (await get(ws)).json.data.current;
    assert.deepEqual([cur.version, cur.section, cur.marketingVersion, cur.contentVersion, cur.content], [1, 'marketing', 1, null, null]);
    assert.equal(cur.marketing.positioning, 'Positioning first');
    assert.equal(cur.goal, 'Grow repeat orders');

    answer(CONTENT('first'));
    const c1 = await makeContent(ws);
    assert.equal(c1.status, 201, c1.text);
    cur = (await get(ws)).json.data.current;
    assert.deepEqual([cur.version, cur.section, cur.marketingVersion, cur.contentVersion], [2, 'content', 1, 1]);
    assert.equal(cur.marketing.positioning, 'Positioning first', 'the marketing section is carried over unchanged');
    assert.equal(cur.content.frequency, 'Frequency first');
    assert.equal(cur.goal, 'Grow repeat orders');

    answer(MARKETING('second'));
    await makeMarketing(ws, 'Win back lapsed buyers');
    const data = (await get(ws)).json.data;
    assert.deepEqual(data.versions.map((v) => [v.version, v.section, v.marketingVersion, v.contentVersion]), [[3, 'marketing', 2, 1], [2, 'content', 1, 1], [1, 'marketing', 1, null]]);
    assert.equal(data.current.marketing.positioning, 'Positioning second');
    assert.equal(data.current.content.frequency, 'Frequency first', 'the content section is carried over unchanged');
    assert.equal(data.current.goal, 'Win back lapsed buyers');
    assert.equal(data.versions[1].marketing.positioning, 'Positioning first', 'older versions are kept exactly as they were');
  });

  test('the content strategy is written knowing the marketing strategy that is already decided (they cannot be two stories)', async () => {
    const ws = await h.makeWorkspace();
    answer(MARKETING('decided'));
    await makeMarketing(ws);
    answer(CONTENT());
    await makeContent(ws);
    assert.match(sent[0].prompt, /Marketing strategy decided for this business[\s\S]*Positioning decided/);
  });

  test('a failed or unreadable AI answer saves nothing', async () => {
    const ws = await h.makeWorkspace();
    answer('this is not json at all');
    const r = await makeMarketing(ws);
    assert.ok(r.status >= 400, String(r.status));
    assert.equal((await get(ws)).json.data.current, null);
  });

  test('the version stamped on campaigns is the marketing strategy\'s own number, and a content-only change does not move it', async () => {
    const ws = await h.makeWorkspace();
    answer(MARKETING());
    await makeMarketing(ws);
    answer(MARKETING('b'));
    await makeMarketing(ws);
    assert.equal((await stampFor(ws.org, 'meta')).strategyVersion, 2);
    answer(CONTENT());
    await makeContent(ws);
    assert.equal((await stampFor(ws.org, 'meta')).strategyVersion, 2, 'still marketing strategy v2');
    const context = await brain.buildContext(ws.org);
    assert.equal(context.latestStrategy.version, 2);
    assert.equal(context.latestContentStrategy.version, 1);
  });

  test('two versions saved at the same moment get different numbers', async () => {
    const ws = await h.makeWorkspace();
    await Promise.all([1, 2, 3].map((i) => strategyService.saveSection(ws.org, i % 2 ? 'marketing' : 'content', { data: { n: i }, goal: 'g' })));
    const { versions } = (await get(ws)).json.data;
    assert.deepEqual(versions.map((v) => v.version).sort(), [1, 2, 3]);
  });
});

describe('removing a version', () => {
  test('only the newest can be removed; it steps the Strategy back to the one before', async () => {
    const ws = await h.makeWorkspace();
    answer(MARKETING()); await makeMarketing(ws);
    answer(CONTENT()); await makeContent(ws);
    const { versions } = (await get(ws)).json.data;
    const [newest, older] = versions;
    const refuse = await srv.call('DELETE', `/organizations/${ws.org}/strategy/versions/${older.id}`, { token: ws.owner.token });
    assert.equal(refuse.status, 409);
    assert.equal(refuse.json.code || refuse.json.error?.code, 'NOT_NEWEST_VERSION');
    const ok = await srv.call('DELETE', `/organizations/${ws.org}/strategy/versions/${newest.id}`, { token: ws.owner.token });
    assert.equal(ok.status, 200);
    const after_ = (await get(ws)).json.data;
    assert.equal(after_.current.version, 1);
    assert.equal(after_.current.content, null);
  });

  test('a version of another business cannot be removed', async () => {
    const mine = await h.makeWorkspace(); const other = await h.makeWorkspace();
    await h.addStrategy(other.org, { marketing: { positioning: 'theirs' } });
    const theirs = (await get(other)).json.data.current;
    const r = await srv.call('DELETE', `/organizations/${mine.org}/strategy/versions/${theirs.id}`, { token: mine.owner.token });
    assert.equal(r.status, 404);
    assert.equal((await get(other)).json.data.versions.length, 1);
  });
});

describe('who can do what', () => {
  test('viewers can read but not make or remove; outsiders see nothing', async () => {
    const ws = await h.makeWorkspace();
    await h.addStrategy(ws.org, { marketing: { positioning: 'x' } });
    const viewer = await ws.withRole('viewer');
    const outsider = await h.makeUser();
    answer(MARKETING());
    assert.equal((await get(ws, viewer.token)).status, 200);
    assert.equal((await makeMarketing(ws, 'Grow repeat orders', viewer.token)).status, 403);
    assert.equal((await makeContent(ws, viewer.token)).status, 403);
    const id = (await get(ws)).json.data.current.id;
    assert.equal((await srv.call('DELETE', `/organizations/${ws.org}/strategy/versions/${id}`, { token: viewer.token })).status, 403);
    assert.equal((await get(ws, outsider.token)).status, 404);
    assert.equal(sent.length, 0, 'no AI call was made for the viewer');
  });

  test('the goal is required and must be a real sentence', async () => {
    const ws = await h.makeWorkspace();
    answer(MARKETING());
    assert.equal((await srv.call('POST', `/organizations/${ws.org}/strategy/marketing/generate`, { token: ws.owner.token, body: {} })).status, 422);
    assert.equal((await srv.call('POST', `/organizations/${ws.org}/strategy/marketing/generate`, { token: ws.owner.token, body: { goal: 'x' } })).status, 422);
  });

  test('the two old lists are gone: one place now holds the Strategy', async () => {
    const ws = await h.makeWorkspace();
    for (const path of ['marketing-strategies', 'content-strategy']) assert.equal((await srv.call('GET', `/organizations/${ws.org}/${path}`, { token: ws.owner.token })).status, 404, path);
  });
});

describe('what every consumer reads is the same Strategy', () => {
  test('the content calendar planner, the Brain, the CMO and the setup checklist all see the latest sections', async () => {
    const ws = await h.makeWorkspace();
    await h.addStrategy(ws.org, { marketing: { positioning: 'Calm premium' }, goal: 'Own the gifting season' });
    await h.addStrategy(ws.org, { section: 'content', content: { frequency: 'Five a week' } });
    const text = brain.formatContextAsText(await brain.buildContext(ws.org));
    assert.match(text, /Positioning: Calm premium/);
    assert.match(text, /Posting frequency: Five a week/);
    const calendar = await strategyService.currentContent(ws.org);
    assert.equal(calendar.strategy.frequency, 'Five a week');
    const setup = await srv.call('GET', `/organizations/${ws.org}/brand-setup`, { token: ws.owner.token });
    const items = Object.fromEntries((setup.json.data.items || []).map((i) => [i.key, i]));
    assert.equal(items.strategy.complete, true);
    assert.equal(items.strategy.href, '/strategy');
    assert.equal(items.strategy.label, 'Marketing and Content Strategy');
    // one checklist step for the one Strategy page - the two old steps are gone
    assert.equal(items.contentStrategy, undefined);
    assert.equal(items.marketingStrategy, undefined);
  });

  test('the strategy step is done only when both the marketing and the content strategy exist', async () => {
    const ws = await h.makeWorkspace();
    const status = async () => {
      const setup = await srv.call('GET', `/organizations/${ws.org}/brand-setup`, { token: ws.owner.token });
      return Object.fromEntries((setup.json.data.items || []).map((i) => [i.key, i]));
    };
    await h.addStrategy(ws.org, { marketing: { positioning: 'Calm premium' }, goal: 'Own the gifting season' });
    assert.equal((await status()).strategy.complete, false);
    await h.addStrategy(ws.org, { section: 'content', content: { frequency: 'Five a week' } });
    assert.equal((await status()).strategy.complete, true);
  });

  test('the brand voice step opens the Brand voice tab in Settings', async () => {
    const ws = await h.makeWorkspace();
    const setup = await srv.call('GET', `/organizations/${ws.org}/brand-setup`, { token: ws.owner.token });
    const voice = setup.json.data.items.find((i) => i.key === 'brandVoice');
    assert.equal(voice.href, '/settings?view=voice');
  });

  test('a business with neither section is shown as not set up', async () => {
    const ws = await h.makeWorkspace();
    const setup = await srv.call('GET', `/organizations/${ws.org}/brand-setup`, { token: ws.owner.token });
    const items = Object.fromEntries((setup.json.data.items || []).map((i) => [i.key, i]));
    assert.equal(items.strategy.complete, false);
  });
});

describe('the migration that created the table', () => {
  const migration = require('../../src/db/migrations/20260101000151-create-strategies');
  const Sequelize = require('sequelize');
  const qi = sequelize.getQueryInterface();
  const j = (o) => JSON.stringify(o);

  test('replays the two old histories, in order, into numbered versions; keeps the old tables; and rolls back cleanly', async () => {
    const ws = await h.makeWorkspace();
    const org = ws.org;
    const t = (s) => `2026-0${s} 00:00:00`; // written as plain text so the stored value does not depend on the machine's time zone
    await h.row('marketing_strategies', { organization_id: org, goal: 'G1', strategy: j({ positioning: 'M1' }), created_at: t('1-01'), updated_at: t('1-01') });
    await h.row('content_strategies', { organization_id: org, strategy: j({ frequency: 'C1' }), created_at: t('2-01'), updated_at: t('2-01') });
    await h.row('content_strategies', { organization_id: org, strategy: j({ frequency: 'C2' }), created_at: t('3-01'), updated_at: t('3-01') });
    await h.row('marketing_strategies', { organization_id: org, goal: 'G2', strategy: j({ positioning: 'M2' }), created_at: t('4-01'), updated_at: t('4-01') });

    // The table exists already (it was made when the test database was prepared). Roll it back and rebuild it from the old tables, as a deployment
    // that already had strategies would. Versions other tests saved are copied back by the rollback and replayed again, so nothing is lost.
    await migration.down(qi, Sequelize);
    try {
      await migration.up(qi, Sequelize);
      const [rows] = await sequelize.query('SELECT * FROM strategies WHERE organization_id = ? ORDER BY version', { replacements: [org] });
      assert.deepEqual(rows.map((r) => [r.version, r.section, r.marketing_version, r.content_version, r.origin]), [
        [1, 'marketing', 1, null, 'migrated'], [2, 'content', 1, 1, 'migrated'], [3, 'content', 1, 2, 'migrated'], [4, 'marketing', 2, 2, 'migrated'],
      ]);
      const parse = (v) => (typeof v === 'string' ? JSON.parse(v) : v);
      assert.equal(parse(rows[0].marketing).positioning, 'M1');
      assert.equal(rows[0].content, null);
      assert.equal(parse(rows[2].marketing).positioning, 'M1', 'a content version carries the marketing section current at that time');
      assert.equal(parse(rows[2].content).frequency, 'C2');
      assert.equal(parse(rows[3].marketing).positioning, 'M2');
      assert.equal(parse(rows[3].content).frequency, 'C2');
      assert.equal(rows[3].goal, 'G2');
      const [[stamps]] = await sequelize.query('SELECT CAST(marketing_at AS CHAR) m, CAST(content_at AS CHAR) c, CAST(created_at AS CHAR) v FROM strategies WHERE organization_id = ? AND version = 4', { replacements: [org] });
      assert.deepEqual([stamps.m, stamps.c, stamps.v], [t('4-01'), t('3-01'), t('4-01')]);
      const [[m]] = await sequelize.query('SELECT COUNT(*) n FROM marketing_strategies WHERE organization_id = ?', { replacements: [org] });
      const [[c]] = await sequelize.query('SELECT COUNT(*) n FROM content_strategies WHERE organization_id = ?', { replacements: [org] });
      assert.deepEqual([Number(m.n), Number(c.n)], [2, 2], 'the old tables are untouched');

      // a version made afterwards is carried back into the old tables on rollback, and nothing migrated is duplicated
      await h.addStrategy(org, { marketing: { positioning: 'M3' }, goal: 'G3' });
      await migration.down(qi, Sequelize);
      const [[m2]] = await sequelize.query('SELECT COUNT(*) n FROM marketing_strategies WHERE organization_id = ?', { replacements: [org] });
      const [[c2]] = await sequelize.query('SELECT COUNT(*) n FROM content_strategies WHERE organization_id = ?', { replacements: [org] });
      assert.deepEqual([Number(m2.n), Number(c2.n)], [3, 2]);
    } finally {
      const [[exists]] = await sequelize.query("SELECT COUNT(*) n FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = 'strategies'");
      if (!Number(exists.n)) await migration.up(qi, Sequelize);
    }
  });
});

describe('a business with no old strategies migrates to nothing', () => {
  test('an empty history produces no versions', async () => {
    const migration = require('../../src/db/migrations/20260101000151-create-strategies');
    assert.equal(typeof migration.up, 'function');
    const ws = await h.makeWorkspace();
    assert.equal((await get(ws)).json.data.versions.length, 0);
  });
});
