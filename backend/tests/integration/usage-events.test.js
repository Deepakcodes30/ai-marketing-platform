const h = require('../helpers/db');
const { start } = require('../helpers/http');
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const usage = require('../../src/services/usage.service');

let srv;
before(async () => { srv = await start(); });
after(async () => { await srv.close(); await h.sequelize.close(); });

const post = (ws, who, events) => srv.call('POST', `/organizations/${ws.org}/usage-events`, { token: who.token, body: { events } });
const get = (ws, who, q = '') => srv.call('GET', `/organizations/${ws.org}/usage-summary${q}`, { token: who.token });

describe('recording', () => {
  test('a member records route visits and action outcomes; a summary groups them', async () => {
    const ws = await h.makeWorkspace(); const editor = await ws.withRole('editor');
    const r = await post(ws, editor, [{ kind: 'route', name: '/campaign-planner' }, { kind: 'route', name: '/campaign-planner' }, { kind: 'action', name: 'approveCampaignDraft', status: 'ok' }, { kind: 'action', name: 'approveCampaignDraft', status: 'error' }]);
    assert.equal(r.status, 201); assert.equal(r.json.data.accepted, 4);
    await post(ws, ws.owner, [{ kind: 'route', name: '/campaign-planner' }]);
    const s = await get(ws, ws.owner); assert.equal(s.status, 200);
    const planner = s.json.data.items.find((i) => i.name === '/campaign-planner'); assert.equal(planner.total, 3); assert.equal(planner.people, 2); assert.equal(planner.errors, 0);
    const approve = s.json.data.items.find((i) => i.name === 'approveCampaignDraft'); assert.equal(approve.total, 2); assert.equal(approve.errors, 1); assert.ok(approve.lastAt);
  });
  test('malformed events are dropped, never fail the batch, and nothing with a query string or free text is stored', async () => {
    const ws = await h.makeWorkspace();
    const r = await post(ws, ws.owner, [{ kind: 'route', name: '/ads?token=abc' }, { kind: 'route', name: 'no-slash' }, { kind: 'action', name: 'has space' }, { kind: 'other', name: '/x' }, { kind: 'route', name: '/x'.padEnd(200, 'y') }, null, 5, { kind: 'route', name: '/personas/[id]', status: 'weird' }, { kind: 'route', name: '/ok' }]);
    assert.equal(r.status, 201); assert.equal(r.json.data.accepted, 2);
    const names = (await get(ws, ws.owner)).json.data.items.map((i) => i.name).sort(); assert.deepEqual(names, ['/ok', '/personas/[id]']);
  });
  test('a batch is capped, and an empty or invalid body is refused cleanly', async () => {
    const ws = await h.makeWorkspace();
    const many = Array.from({ length: 80 }, () => ({ kind: 'route', name: '/a' }));
    assert.equal((await post(ws, ws.owner, many)).json.data.accepted, usage.MAX_BATCH);
    assert.equal((await srv.call('POST', `/organizations/${ws.org}/usage-events`, { token: ws.owner.token, body: {} })).status, 422);
    assert.equal((await post(ws, ws.owner, [])).json.data.accepted, 0);
  });
});

describe('who can see and write what', () => {
  test('only owners and admins read the summary; editors get 403', async () => {
    const ws = await h.makeWorkspace(); const admin = await ws.withRole('admin'); const editor = await ws.withRole('editor');
    assert.equal((await get(ws, ws.owner)).status, 200); assert.equal((await get(ws, admin)).status, 200); assert.equal((await get(ws, editor)).status, 403);
  });
  test('workspaces are isolated: no cross-workspace reads or writes, and a signed-out caller is refused', async () => {
    const a = await h.makeWorkspace(); const b = await h.makeWorkspace();
    await post(a, a.owner, [{ kind: 'route', name: '/only-a' }]);
    assert.equal((await post(a, b.owner, [{ kind: 'route', name: '/x' }])).status, 404); assert.equal((await get(a, b.owner)).status, 404);
    assert.ok(!(await get(b, b.owner)).json.data.items.some((i) => i.name === '/only-a'));
    assert.equal((await srv.call('GET', `/organizations/${a.org}/usage-summary`)).status, 401);
  });
  test('the window is respected and bounded', async () => {
    const ws = await h.makeWorkspace();
    await h.sequelize.query('INSERT INTO usage_events (organization_id, user_id, kind, name, created_at) VALUES (?, ?, ?, ?, ?)', { replacements: [ws.org, ws.owner.id, 'route', '/old', new Date(Date.now() - 40 * 86400000)] });
    await post(ws, ws.owner, [{ kind: 'route', name: '/new' }]);
    const d30 = (await get(ws, ws.owner)).json.data; assert.deepEqual(d30.items.map((i) => i.name), ['/new']); assert.equal(d30.days, 30);
    assert.deepEqual((await get(ws, ws.owner, '?days=90')).json.data.items.map((i) => i.name).sort(), ['/new', '/old']);
    assert.equal((await get(ws, ws.owner, '?days=99999')).json.data.days, 180); assert.equal((await get(ws, ws.owner, '?days=-5')).json.data.days, 1);
  });
});

describe('observation does not depend on the plan', () => {
  test('a workspace with no plan features can still record', async () => {
    const ws = await h.makeWorkspace({ plan_id: null });
    assert.equal((await post(ws, ws.owner, [{ kind: 'route', name: '/x' }])).status, 201);
  });
});
