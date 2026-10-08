const h = require('../helpers/db');
const { start } = require('../helpers/http');
const { test, describe, before, after, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const ai = require('../../src/services/ai');
const imageProvider = require('../../src/services/image');
const storage = require('../../src/services/storage');
const axios = require('axios');
const creativeGeneration = require('../../src/services/creativeGeneration.service');

let srv;
before(async () => { srv = await start(); });
after(async () => { await srv.close(); await h.sequelize.close(); });
const realGenerate = ai.generateText; const realImage = imageProvider.generateImage; const realSave = storage.saveFile; const realGet = axios.get;
afterEach(() => { ai.generateText = realGenerate; imageProvider.generateImage = realImage; storage.saveFile = realSave; axios.get = realGet; });
const aiSays = (obj) => { ai.generateText = async () => (typeof obj === 'string' ? obj : JSON.stringify(obj)); };

const DESC = 'Waterproof laptop backpack with padded straps and a hidden charger pocket for frequent business travelers.';
const workspace = async () => {
  const ws = await h.makeWorkspace({ description: DESC, industry: 'Bags', business_type: 'ecommerce' });
  await h.row('brand_profiles', { organization_id: ws.org, brand_colors: JSON.stringify(['#112233', '#ffffff']), visual_style: 'warm minimal' });
  return ws;
};
const idea = (over = {}) => ({
  contentType: 'problem_solution', audience: 'frequent business travelers', painPoint: 'backpacks get uncomfortable with a laptop and chargers',
  insight: 'weight distribution matters more than bag size', angle: `Most people pick a backpack by capacity ${h.unique()}`,
  desiredEmotion: 'surprise', businessObjective: 'build product authority', format: 'carousel',
  evidence: ['waterproof laptop backpack with padded straps'], ...over,
});
const briefDraft = () => ({
  concept: 'Carries like half the weight', storyArc: 'burden, relief, proof', hook: 'It is not the size, it is the balance',
  visualDirection: { style: 'premium editorial', composition: 'large product', lighting: 'soft window light', background: 'warm grey', camera: '50mm', visualMotif: 'balance line', texture: 'matte', graphicElements: ['line'] },
  typography: { headlineStyle: 'bold serif', bodyStyle: 'light sans', alignment: 'left' },
  brand: { colors: ['#FF0000'], tone: 'sarcastic', visualStyle: 'neon' }, // the model must not be able to set these
});
const gen = (ws, body = {}, token = ws.owner.token) => srv.call('POST', `/organizations/${ws.org}/content-opportunities/generate`, { token, body });
const genBrief = (ws, body, token = ws.owner.token) => srv.call('POST', `/organizations/${ws.org}/creative-briefs/generate`, { token, body });
const count = async (t, org) => (await h.sequelize.query(`SELECT COUNT(*) c FROM ${t} WHERE organization_id = ?`, { replacements: [org] }))[0][0].c;

describe('content opportunity engine', () => {
  test('stores grounded ideas, drops ungrounded ones and says so', async () => {
    const ws = await workspace();
    aiSays({ opportunities: [idea(), idea({ angle: `made-up ${h.unique()}`, evidence: ['clinically proven to cure back pain'] })] });
    const r = await gen(ws, { count: 5 });
    assert.equal(r.status, 201);
    assert.equal(r.json.data.opportunities.length, 1);
    assert.equal(r.json.data.dropped.ungrounded, 1);
    assert.equal(r.json.data.opportunities[0].status, 'suggested');
    assert.equal(await count('content_opportunities', ws.org), 1);
  });
  test('nothing usable -> 502 and nothing stored', async () => {
    const ws = await workspace();
    aiSays({ opportunities: [idea({ evidence: ['moon dust sourced fabric'] })] });
    const r = await gen(ws, {});
    assert.equal(r.status, 502); assert.equal(r.json.error.code, 'AI_PARSE_ERROR');
    assert.equal(await count('content_opportunities', ws.org), 0);
    aiSays('this is not json');
    assert.equal((await gen(ws, {})).status, 502);
    ai.generateText = async () => { throw new Error('down'); };
    assert.equal((await gen(ws, {})).json.error.code, 'AI_PROVIDER_ERROR');
  });
  test('an idea already stored is not stored again', async () => {
    const ws = await workspace();
    const same = idea();
    aiSays({ opportunities: [same] });
    assert.equal((await gen(ws, {})).json.data.opportunities.length, 1);
    const again = await gen(ws, {});
    assert.equal(again.status, 201); assert.equal(again.json.data.opportunities.length, 0);
    assert.equal(again.json.data.dropped.duplicate_of_stored, 1);
    assert.equal(await count('content_opportunities', ws.org), 1);
  });
  test('already-used angles are shown to the model so it proposes something new', async () => {
    const ws = await workspace();
    aiSays({ opportunities: [idea({ angle: 'Unique earlier angle xyz' })] });
    await gen(ws, {});
    let seen = '';
    ai.generateText = async ({ prompt }) => { seen = prompt; return JSON.stringify({ opportunities: [idea()] }); };
    await gen(ws, {});
    assert.match(seen, /ALREADY USED ANGLES/); assert.match(seen, /Unique earlier angle xyz/); assert.match(seen, /Waterproof laptop backpack/);
  });
  test('count is bounded and validated', async () => {
    const ws = await workspace();
    aiSays({ opportunities: [idea()] });
    assert.equal((await gen(ws, { count: 99 })).status, 422);
    assert.equal((await gen(ws, { format: 'hologram' })).status, 422);
  });
  test('roles, tenancy and manage actions', async () => {
    const ws = await workspace(); const other = await workspace();
    const viewer = await ws.withRole('viewer'); const editor = await ws.withRole('editor');
    aiSays({ opportunities: [idea()] });
    assert.equal((await gen(ws, {}, viewer.token)).status, 403);
    assert.equal((await gen(ws, {}, other.owner.token)).status, 404);
    const made = (await gen(ws, {}, editor.token)).json.data.opportunities[0];
    const list = await srv.call('GET', `/organizations/${ws.org}/content-opportunities`, { token: viewer.token });
    assert.equal(list.status, 200); assert.equal(list.json.data.opportunities.length, 1);
    assert.equal((await srv.call('GET', `/organizations/${other.org}/content-opportunities/${made.id}`, { token: other.owner.token })).status, 404);
    assert.equal((await srv.call('PATCH', `/organizations/${ws.org}/content-opportunities/${made.id}/status`, { token: viewer.token, body: { status: 'approved' } })).status, 403);
    const ok = await srv.call('PATCH', `/organizations/${ws.org}/content-opportunities/${made.id}/status`, { token: editor.token, body: { status: 'approved' } });
    assert.equal(ok.json.data.opportunity.status, 'approved');
    assert.equal((await srv.call('PATCH', `/organizations/${ws.org}/content-opportunities/${made.id}/status`, { token: editor.token, body: { status: 'used' } })).status, 422);
    assert.equal((await srv.call('DELETE', `/organizations/${ws.org}/content-opportunities/${made.id}`, { token: editor.token })).status, 200);
  });
  test('the plan gate applies', async () => {
    const ws = await h.makeWorkspace({ plan_id: null });
    assert.equal((await gen(ws, {})).status, 403);
  });
});

describe('creative brief', () => {
  const opportunityFor = async (ws) => { aiSays({ opportunities: [idea()] }); return (await gen(ws, {})).json.data.opportunities[0]; };

  test('builds a brief from an opportunity; the brand block is the saved brand, not what the model said', async () => {
    const ws = await workspace(); const o = await opportunityFor(ws);
    aiSays(briefDraft());
    const r = await genBrief(ws, { opportunityId: o.id, creativeType: 'social_post' });
    assert.equal(r.status, 201);
    const b = r.json.data.brief;
    assert.equal(b.concept, 'Carries like half the weight'); assert.equal(b.visualDirection.lighting, 'soft window light');
    assert.deepEqual(b.brand.colors, ['#112233', '#ffffff']); assert.equal(b.brand.visualStyle, 'warm minimal'); assert.ok(!/sarcastic/.test(JSON.stringify(b.brand)));
    assert.equal(b.aspectRatio, '1:1');
    const stored = await h.models.ContentOpportunity.findByPk(o.id);
    assert.equal(stored.status, 'used');
  });
  test('an incomplete or unparseable brief is refused and nothing is stored', async () => {
    const ws = await workspace(); const o = await opportunityFor(ws);
    const d = briefDraft(); delete d.typography;
    aiSays(d);
    assert.equal((await genBrief(ws, { opportunityId: o.id, creativeType: 'social_post' })).status, 502);
    aiSays('nope');
    assert.equal((await genBrief(ws, { opportunityId: o.id, creativeType: 'social_post' })).status, 502);
    assert.equal(await count('creative_briefs', ws.org), 0);
    assert.equal((await h.models.ContentOpportunity.findByPk(o.id)).status, 'suggested');
  });
  test('opportunity from another workspace, bad type, viewer, and plan gate', async () => {
    const ws = await workspace(); const other = await workspace(); const o = await opportunityFor(other);
    aiSays(briefDraft());
    assert.equal((await genBrief(ws, { opportunityId: o.id, creativeType: 'social_post' })).status, 404);
    assert.equal((await genBrief(ws, { opportunityId: o.id, creativeType: 'hologram' })).status, 422);
    const mine = await opportunityFor(ws); const viewer = await ws.withRole('viewer');
    assert.equal((await genBrief(ws, { opportunityId: mine.id, creativeType: 'social_post' }, viewer.token)).status, 403);
    const gated = await h.makeWorkspace({ plan_id: null });
    assert.equal((await genBrief(gated, { opportunityId: 1, creativeType: 'social_post' })).status, 403);
  });
  test('read, tenancy, and deleting a brief detaches the creatives made from it', async () => {
    const ws = await workspace(); const other = await workspace(); const o = await opportunityFor(ws);
    aiSays(briefDraft());
    const b = (await genBrief(ws, { opportunityId: o.id, creativeType: 'social_post' })).json.data.brief;
    assert.equal((await srv.call('GET', `/organizations/${ws.org}/creative-briefs?opportunityId=${o.id}`, { token: ws.owner.token })).json.data.briefs.length, 1);
    assert.equal((await srv.call('GET', `/organizations/${other.org}/creative-briefs/${b.id}`, { token: other.owner.token })).status, 404);
    const cid = await h.row('creatives', { organization_id: ws.org, creative_brief_id: b.id });
    assert.equal((await srv.call('DELETE', `/organizations/${ws.org}/creative-briefs/${b.id}`, { token: ws.owner.token })).status, 200);
    assert.equal((await h.models.Creative.findByPk(cid)).creativeBriefId, null);
  });
});

describe('creatives made from a brief', () => {
  const makeBrief = async (ws) => {
    const o = await h.models.ContentOpportunity.create({ organizationId: ws.org, contentType: 'problem_solution', audience: 'a', painPoint: 'b', insight: 'c', angle: `d${h.unique()}`, desiredEmotion: 'surprise', businessObjective: 'e', format: 'carousel', fingerprint: h.unique() + h.unique() });
    aiSays(briefDraft());
    return (await genBrief(ws, { opportunityId: o.id, creativeType: 'social_post' })).json.data.brief;
  };
  const stubImages = () => {
    const prompts = [];
    imageProvider.generateImage = async ({ prompt }) => { prompts.push(prompt); return Buffer.from('png'); };
    axios.get = async () => ({ data: Buffer.from('img') }); // the stored reference photo, fetched again on regenerate
    storage.saveFile = async () => ({ url: `https://img.example.test/${h.unique()}.png` });
    return prompts;
  };
  const file = [{ buffer: Buffer.from('img'), mimetype: 'image/png' }];

  test('the image model receives the rendered brief, and regenerate reuses it', async () => {
    const ws = await workspace(); const b = await makeBrief(ws); const prompts = stubImages();
    const made = await creativeGeneration.generateCreative(ws.org, ws.owner.id, { creativeType: 'social_post', prompt: 'make it Diwali', includeLogo: false, creativeBriefId: String(b.id) }, file);
    assert.equal(made.length, 3); assert.ok(made.every((c) => c.creativeBriefId === b.id && c.status === 'completed'));
    for (const p of prompts) { assert.match(p, /CREATIVE BRIEF/); assert.match(p, /soft window light/); assert.match(p, /#112233/); assert.match(p, /make it Diwali/); assert.ok(!/sarcastic|FF0000/i.test(p)); }
    prompts.length = 0;
    await creativeGeneration.regenerateCreative(ws.org, ws.owner.id, made[0].id);
    assert.equal(prompts.length, 1); assert.match(prompts[0], /CREATIVE BRIEF/);
  });
  test('without a brief the old prompt is unchanged', async () => {
    const ws = await workspace(); const prompts = stubImages();
    await creativeGeneration.generateCreative(ws.org, ws.owner.id, { creativeType: 'social_post', prompt: 'plain request', includeLogo: false }, file);
    assert.ok(prompts.every((p) => !/CREATIVE BRIEF/.test(p) && /plain request/.test(p) && /#112233/.test(p)));
  });
  test('a brief from another workspace is refused before anything is created', async () => {
    const ws = await workspace(); const other = await workspace(); const foreign = await makeBrief(other); stubImages();
    await assert.rejects(creativeGeneration.generateCreative(ws.org, ws.owner.id, { creativeType: 'social_post', prompt: 'steal it', includeLogo: false, creativeBriefId: foreign.id }, file), (e) => e.statusCode === 404 || e.status === 404);
    assert.equal(await count('creatives', ws.org), 0);
  });
  test('a brief of another workspace never renders, even if its id reaches the renderer', async () => {
    const ws = await workspace(); const other = await workspace(); const foreign = await makeBrief(other);
    const { loadBriefPrompt } = require('../../src/services/creativeBrief.service');
    assert.equal(await loadBriefPrompt(ws.org, foreign.id, { creativeType: 'social_post' }), null);
    assert.match(await loadBriefPrompt(other.org, foreign.id, { creativeType: 'social_post' }), /CREATIVE BRIEF/);
  });
  test('the AI endpoints are rate limited', () => {
    const { aiRateLimiter } = require('../../src/middlewares/rateLimiter.middleware');
    for (const [file, path] of [['contentOpportunity', '/:organizationId/content-opportunities/generate'], ['creativeBrief', '/:organizationId/creative-briefs/generate']]) {
      const layer = require(`../../src/routes/${file}.routes`).stack.find((l) => l.route && l.route.path === path);
      assert.ok(layer.route.stack.some((l) => l.handle === aiRateLimiter), file);
    }
  });
  test('over HTTP the brief id is accepted as a string and a foreign one is a 404', async () => {
    const ws = await workspace(); const other = await workspace(); const foreign = await makeBrief(other);
    const r = await srv.call('POST', `/organizations/${ws.org}/creatives/generate`, { token: ws.owner.token, body: { creativeType: 'social_post', prompt: 'steal it', creativeBriefId: foreign.id } });
    assert.equal(r.status, 404);
    const bad = await srv.call('POST', `/organizations/${ws.org}/creatives/generate`, { token: ws.owner.token, body: { creativeType: 'social_post', prompt: 'steal it', creativeBriefId: 'abc' } });
    assert.equal(bad.status, 422);
  });
  test('regenerating after the brief was deleted falls back to the plain prompt', async () => {
    const ws = await workspace(); const b = await makeBrief(ws); const prompts = stubImages();
    const made = await creativeGeneration.generateCreative(ws.org, ws.owner.id, { creativeType: 'social_post', prompt: 'make it Diwali', includeLogo: false, creativeBriefId: b.id }, file);
    await srv.call('DELETE', `/organizations/${ws.org}/creative-briefs/${b.id}`, { token: ws.owner.token });
    prompts.length = 0;
    const again = await creativeGeneration.regenerateCreative(ws.org, ws.owner.id, made[0].id);
    assert.equal(again.status, 'completed'); assert.ok(!/CREATIVE BRIEF/.test(prompts[0]));
  });
});
