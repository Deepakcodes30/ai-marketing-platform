// One post, one picture: the post screen asks for a single candidate, so no unseen extra pictures are made (and paid for) and saved to the Images library. The Images screen still makes its 3 options.
const h = require('../helpers/db');
const { start } = require('../helpers/http');
const { test, describe, before, after, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const imageProvider = require('../../src/services/image');
const storage = require('../../src/services/storage');
const axios = require('axios');
const creativeGeneration = require('../../src/services/creativeGeneration.service');

let srv;
before(async () => { srv = await start(); });
after(async () => { await srv.close(); await h.sequelize.close(); });
const real = { image: imageProvider.generateImage, save: storage.saveFile, get: axios.get, gen: creativeGeneration.generateCreative };
afterEach(() => { imageProvider.generateImage = real.image; storage.saveFile = real.save; axios.get = real.get; creativeGeneration.generateCreative = real.gen; });
const file = [{ buffer: Buffer.from('img'), mimetype: 'image/png' }];
const count = async (org) => (await h.sequelize.query('SELECT COUNT(*) c FROM creatives WHERE organization_id = ?', { replacements: [org] }))[0][0].c;
const stub = () => { let calls = 0; imageProvider.generateImage = async () => { calls += 1; return Buffer.from('png'); }; axios.get = async () => ({ data: Buffer.from('img') }); storage.saveFile = async () => ({ url: `https://img.example.test/${h.unique()}.png` }); return () => calls; };

describe('how many pictures one request makes', () => {
  test('asking for one makes exactly one picture and one Images row; asking for nothing keeps the 3 options of the Images screen', async () => {
    const ws = await h.makeWorkspace(); const calls = stub();
    const one = await creativeGeneration.generateCreative(ws.org, ws.owner.id, { creativeType: 'social_post', prompt: 'a post about our bag', includeLogo: false }, file, { candidates: 1 });
    assert.equal(one.length, 1); assert.equal(calls(), 1, 'the image model was called once'); assert.equal(await count(ws.org), 1, 'one row in the Images library');
    const three = await creativeGeneration.generateCreative(ws.org, ws.owner.id, { creativeType: 'social_post', prompt: 'a post about our bag', includeLogo: false }, file);
    assert.equal(three.length, 3); assert.equal(await count(ws.org), 4);
  });
  test('the request field reaches the service as a number, can only lower the count, and is checked', async () => {
    const ws = await h.makeWorkspace(); const seen = [];
    creativeGeneration.generateCreative = async (org, uid, data, files, options) => { seen.push({ data, options }); return []; };
    const call = (body) => srv.call('POST', `/organizations/${ws.org}/creatives/generate`, { token: ws.owner.token, body: { creativeType: 'social_post', prompt: 'a post about our bag', ...body } });
    assert.equal((await call({ candidates: '1', useBriefPipeline: 'true', headline: 'Hi' })).status, 201);
    assert.equal(seen[0].options.candidates, 1); assert.equal(seen[0].options.composeBrief, true); assert.ok(!('candidates' in seen[0].data), 'not stored on the creative');
    assert.equal((await call({})).status, 201); assert.equal(seen[1].options.candidates, undefined, 'nothing asked: the default stands');
    for (const bad of [0, 4, 'many']) assert.equal((await call({ candidates: bad })).status, 422, String(bad));
    assert.equal(seen.length, 2, 'refused requests made nothing');
  });
});

describe('the content batch makes one picture per post too', () => {
  test('a batch post asks for one candidate, so even a picture that fails its checks leaves one row in the library, not three', async () => {
    const contentBatch = require('../../src/services/contentBatch.service');
    const ws = await h.makeWorkspace(); const name = `Pack ${h.unique()}`; stub();
    await h.row('products', { organization_id: ws.org, name, images: JSON.stringify(['https://img.example.test/p.png']) });
    const batchId = await h.row('content_batches', { organization_id: ws.org, created_by_user_id: ws.owner.id, requested_count: 1, platforms: JSON.stringify(['instagram']), start_date: '2026-11-01', status: 'ready', product_name: name });
    const entry = await h.row('calendar_entries', { organization_id: ws.org, scheduled_date: '2026-11-02', platform: 'instagram', format: 'image', topic: 'A topic worth posting', approval_status: 'pending' });
    const item = await h.row('content_batch_items', { batch_id: batchId, organization_id: ws.org, calendar_entry_id: entry, status: 'ready' });
    const realLog = console.log; const realErr = console.error; console.log = () => {}; console.error = () => {};
    try { await assert.rejects(contentBatch.regenerateCreative(ws.org, ws.owner.id, item)); } finally { console.log = realLog; console.error = realErr; } // the stub's "image" is not a real picture, so it fails its checks
    assert.equal(await count(ws.org), 1, 'one row, not three');
    const o = contentBatch.postPipeline({ topic: 'T' }, 'P'); assert.equal(o.candidates, 1); assert.equal(o.stopWhenPassed, undefined);
  });
});
