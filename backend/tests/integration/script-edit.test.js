// A saved script can be edited: hook, scenes, call to action, length and topic. Only editors; only their own business; the limits of a new script apply.
const h = require('../helpers/db');
const { start } = require('../helpers/http');
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');

let srv;
before(async () => { srv = await start(); });
after(async () => { await srv.close(); await h.sequelize.close(); });

const make = (ws, o = {}) => h.models.Script.create({ organizationId: ws.org, scriptType: 'reels', topic: 'Rain test', hook: 'Old hook', scenes: [{ visual: 'a', voiceover: 'b', duration: '3s' }], cta: 'Shop now', estimatedLength: '30 seconds', source: 'ai_generated', ...o });
const patch = (ws, s, body, token = ws.owner.token) => srv.call('PATCH', `/organizations/${ws.org}/scripts/${s.id}`, { token, body });

describe('editing a saved script', () => {
  test('every part can be changed, and the change is kept', async () => {
    const ws = await h.makeWorkspace(); const s = await make(ws);
    const scenes = [{ visual: 'New visual', voiceover: 'New line', duration: '5s' }, { visual: 'Second', voiceover: '', duration: '' }];
    const r = await patch(ws, s, { hook: 'New hook', scenes, cta: 'Buy', estimatedLength: '20 seconds', topic: 'Monsoon' }); assert.equal(r.status, 200, r.text);
    const row = await h.models.Script.findByPk(s.id);
    assert.equal(row.hook, 'New hook'); assert.deepEqual(row.scenes, scenes); assert.equal(row.cta, 'Buy'); assert.equal(row.estimatedLength, '20 seconds'); assert.equal(row.topic, 'Monsoon');
    assert.equal(row.scriptType, 'reels'); assert.equal(row.source, 'ai_generated');
  });
  test('a part can be cleared, and removing every scene is allowed', async () => {
    const ws = await h.makeWorkspace(); const s = await make(ws);
    assert.equal((await patch(ws, s, { cta: '', scenes: [] })).status, 200);
    const row = await h.models.Script.findByPk(s.id); assert.equal(row.cta, ''); assert.deepEqual(row.scenes, []); assert.equal(row.hook, 'Old hook');
  });
  test('the limits hold, and unknown fields cannot change the type or the business', async () => {
    const ws = await h.makeWorkspace(); const other = await h.makeWorkspace(); const s = await make(ws);
    assert.equal((await patch(ws, s, { hook: 'x'.repeat(501) })).status, 422);
    assert.equal((await patch(ws, s, { scenes: Array.from({ length: 21 }, () => ({ visual: 'v' })) })).status, 422);
    assert.equal((await patch(ws, s, { estimatedLength: 'y'.repeat(51) })).status, 422);
    assert.equal((await patch(ws, s, {})).status, 422);
    await patch(ws, s, { hook: 'ok', organizationId: other.org, scriptType: 'tiktok' });
    const row = await h.models.Script.findByPk(s.id); assert.equal(row.organizationId, ws.org); assert.equal(row.scriptType, 'reels');
  });
  test('an editor may; a viewer may not; another business gets nothing', async () => {
    const ws = await h.makeWorkspace(); const other = await h.makeWorkspace(); const s = await make(ws);
    assert.equal((await patch(ws, s, { hook: 'by viewer' }, (await ws.withRole('viewer')).token)).status, 403);
    assert.equal((await patch(ws, s, { hook: 'by editor' }, (await ws.withRole('editor')).token)).status, 200);
    assert.equal((await patch(ws, s, { hook: 'by stranger' }, other.owner.token)).status, 404);
    assert.equal((await h.models.Script.findByPk(s.id)).hook, 'by editor');
    assert.equal((await srv.call('PATCH', `/organizations/${ws.org}/scripts/999999`, { token: ws.owner.token, body: { hook: 'x' } })).status, 404);
  });
});
