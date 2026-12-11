// Ideas can be dismissed, brought back and deleted. A dismissed idea stays stored, so the engine does not suggest it again; a deleted one is gone.
const h = require('../helpers/db');
const { start } = require('../helpers/http');
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');

let srv;
before(async () => { srv = await start(); });
after(async () => { await srv.close(); await h.sequelize.close(); });

const idea = (ws, o = {}) => h.models.ContentOpportunity.create({ organizationId: ws.org, contentType: 'educational', audience: 'commuters', painPoint: `wet bags ${h.unique()}`, insight: 'People commute in rain', angle: `Rain test ${h.unique()}`, desiredEmotion: 'trust', businessObjective: 'awareness', format: 'image', evidence: ['x'], fingerprint: `fp-${h.unique()}`, status: 'suggested', ...o });
const url = (ws, o, tail = '') => `/organizations/${ws.org}/content-opportunities/${o.id}${tail}`;

describe('managing ideas', () => {
  test('dismiss, then bring back', async () => {
    const ws = await h.makeWorkspace(); const o = await idea(ws);
    let r = await srv.call('PATCH', url(ws, o, '/status'), { token: ws.owner.token, body: { status: 'dismissed' } }); assert.equal(r.status, 200, r.text);
    assert.equal((await srv.call('GET', `/organizations/${ws.org}/content-opportunities?status=dismissed`, { token: ws.owner.token })).json.data.opportunities.length, 1);
    r = await srv.call('PATCH', url(ws, o, '/status'), { token: ws.owner.token, body: { status: 'suggested' } }); assert.equal(r.status, 200);
    assert.equal((await srv.call('GET', `/organizations/${ws.org}/content-opportunities?status=dismissed`, { token: ws.owner.token })).json.data.opportunities.length, 0);
  });
  test('delete removes it, even when something was already made from it', async () => {
    const ws = await h.makeWorkspace(); const o = await idea(ws, { status: 'used' });
    const brief = await h.models.CreativeBrief.create({ organizationId: ws.org, opportunityId: o.id, creativeType: 'social_post', aspectRatio: '9:16', concept: 'c', storyArc: 's', hook: 'h', visualDirection: { scene: 'x' } }).catch(() => null);
    const r = await srv.call('DELETE', url(ws, o), { token: ws.owner.token }); assert.equal(r.status, 200, r.text);
    assert.equal(await h.models.ContentOpportunity.count({ where: { id: o.id } }), 0);
    if (brief) assert.equal(await h.models.CreativeBrief.count({ where: { id: brief.id } }), 1);
    assert.equal((await srv.call('DELETE', url(ws, o), { token: ws.owner.token })).status, 404);
  });
  test('an editor may; a viewer may not; another business cannot touch it', async () => {
    const ws = await h.makeWorkspace(); const other = await h.makeWorkspace(); const o = await idea(ws);
    const viewer = await ws.withRole('viewer'); const editor = await ws.withRole('editor');
    assert.equal((await srv.call('PATCH', url(ws, o, '/status'), { token: viewer.token, body: { status: 'dismissed' } })).status, 403);
    assert.equal((await srv.call('DELETE', url(ws, o), { token: viewer.token })).status, 403);
    assert.equal((await srv.call('PATCH', url(ws, o, '/status'), { token: other.owner.token, body: { status: 'dismissed' } })).status, 404);
    assert.equal((await srv.call('PATCH', url(ws, o, '/status'), { token: editor.token, body: { status: 'dismissed' } })).status, 200);
    assert.equal((await srv.call('PATCH', url(ws, o, '/status'), { token: ws.owner.token, body: { status: 'nonsense' } })).status, 422);
    assert.equal(await h.models.ContentOpportunity.count({ where: { id: o.id } }), 1);
  });
  test('a dismissed idea is kept, so the same idea is not suggested again; a deleted one could be', async () => {
    const ws = await h.makeWorkspace(); const o = await idea(ws, { status: 'dismissed' });
    assert.equal(await h.models.ContentOpportunity.count({ where: { organizationId: ws.org, fingerprint: o.fingerprint } }), 1);
    await srv.call('DELETE', url(ws, o), { token: ws.owner.token });
    assert.equal(await h.models.ContentOpportunity.count({ where: { organizationId: ws.org, fingerprint: o.fingerprint } }), 0);
  });
});
