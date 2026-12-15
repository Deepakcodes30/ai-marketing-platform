// A carousel or picture that comes back "failed" (the request itself succeeded, the work did not) must give the credits back, as a failed video already does.
const h = require('../helpers/db');
const { start } = require('../helpers/http');
const { test, describe, before, after, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const env = require('../../src/config/env');
const credits = require('../../src/services/credit.service');
const carouselService = require('../../src/services/carouselGeneration.service');
const creativeService = require('../../src/services/creativeGeneration.service');

let api; const realMode = env.billing.defaultMode;
before(async () => { env.billing.defaultMode = 'enforce'; api = await start(); });
after(async () => { env.billing.defaultMode = realMode; await api.close(); await h.sequelize.close(); });
const real = { car: carouselService.generateCarousel, gen: creativeService.generateCreative, regen: creativeService.regenerateCreative, rev: creativeService.reviseCreative };
afterEach(() => { Object.assign(carouselService, { generateCarousel: real.car }); Object.assign(creativeService, { generateCreative: real.gen, regenerateCreative: real.regen, reviseCreative: real.rev }); });

const world = async () => {
  const ws = await h.makeWorkspace(); await credits.setMode(ws.org, 'enforce');
  await credits.grant({ organizationId: ws.org, source: 'adjustment', amount: 500, idempotencyKey: `fgc:${ws.org}:${h.unique()}` });
  const bal = async () => (await credits.balance(ws.org)).balance;
  return { ws, bal, call: (path, body, method = 'POST') => api.call(method, `/organizations/${ws.org}/${path}`, { token: ws.owner.token, body }) };
};

describe('credits for work that failed', () => {
  test('a carousel that failed is not charged; one that was made is', async () => {
    const w = await world(); const before = await w.bal();
    carouselService.generateCarousel = async () => ({ id: 1, status: 'failed', errorMessage: 'The picture could not be made' });
    let r = await w.call('carousels/generate', { topic: 'five tips for a better bag' }); assert.equal(r.status, 201, r.text);
    assert.equal(await w.bal(), before, 'nothing was taken for a failed carousel');
    carouselService.generateCarousel = async () => ({ id: 2, status: 'completed' });
    r = await w.call('carousels/generate', { topic: 'five tips for a better bag' }); assert.equal(r.status, 201);
    assert.equal(await w.bal(), before - await credits.priceOf('carousel_generate'), 'a finished carousel is charged');
  });
  test('pictures: all candidates failed is free; one good one is charged once; regenerate and revise that failed are free', async () => {
    const w = await world(); const before = await w.bal(); const body = { creativeType: 'social_post', prompt: 'a post about our bag' };
    creativeService.generateCreative = async () => [{ id: 1, status: 'failed' }, { id: 2, status: 'failed' }];
    assert.equal((await w.call('creatives/generate', body)).status, 201); assert.equal(await w.bal(), before, 'every candidate failed: nothing taken');
    creativeService.generateCreative = async () => [{ id: 3, status: 'completed' }, { id: 4, status: 'failed' }];
    assert.equal((await w.call('creatives/generate', body)).status, 201); const price = await credits.priceOf('creative_generate'); assert.equal(await w.bal(), before - price, 'one good picture: charged once');
    const b2 = await w.bal();
    creativeService.regenerateCreative = async () => ({ id: 3, status: 'failed' }); creativeService.reviseCreative = async () => ({ id: 3, status: 'failed' });
    assert.equal((await w.call('creatives/3/regenerate')).status, 200); assert.equal((await w.call('creatives/3/revise', { instruction: 'make it bluer' })).status, 200);
    assert.equal(await w.bal(), b2, 'regenerate and revise that failed took nothing');
  });
});

describe('a content-batch picture that cannot be made', () => {
  test('regenerating it says so and takes nothing; before, it answered "done" and kept the charge', async () => {
    const imageProvider = require('../../src/services/image'); const axios = require('axios'); const storage = require('../../src/services/storage');
    const w = await world(); const name = `Pack ${h.unique()}`;
    await h.row('products', { organization_id: w.ws.org, name, images: JSON.stringify(['https://img.example.test/p.png']) });
    const batchId = await h.row('content_batches', { organization_id: w.ws.org, created_by_user_id: w.ws.owner.id, requested_count: 1, platforms: JSON.stringify(['instagram']), start_date: '2026-11-01', status: 'ready', product_name: name });
    const entry = await h.row('calendar_entries', { organization_id: w.ws.org, scheduled_date: '2026-11-02', platform: 'instagram', format: 'image', topic: 'A topic worth posting', approval_status: 'pending' });
    const item = await h.row('content_batch_items', { batch_id: batchId, organization_id: w.ws.org, calendar_entry_id: entry, status: 'ready' });
    const keep = { gen: imageProvider.generateImage, get: axios.get, save: storage.saveFile };
    imageProvider.generateImage = async () => { throw new Error('provider down'); }; axios.get = async () => ({ data: Buffer.from('img') }); storage.saveFile = async () => ({ url: 'https://img.example.test/x.png' });
    const before = await w.bal(); let r;
    const realLog = console.error; console.error = () => {};
    try { r = await w.call(`content-batch-items/${item}/regenerate-creative`); } finally { Object.assign(imageProvider, { generateImage: keep.gen }); axios.get = keep.get; storage.saveFile = keep.save; console.error = realLog; }
    assert.ok(r.status >= 400, `it says it failed (${r.status}) ${r.text.slice(0, 120)}`); assert.equal(await w.bal(), before, 'nothing was taken');
  });
});
