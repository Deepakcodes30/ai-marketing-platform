const h = require('../helpers/db');
const { start } = require('../helpers/http');
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');

let srv;
before(async () => { srv = await start(); });
after(async () => { await srv.close(); await h.sequelize.close(); });

const patch = (ws, body, token = ws.owner.token) => srv.call('PATCH', `/organizations/${ws.org}`, { token, body });
const get = async (ws) => (await srv.call('GET', `/organizations/${ws.org}`, { token: ws.owner.token })).json.data.organization;

describe('a business can change the details it was created with', () => {
  test('the owner changes some fields and the rest stay as they were', async () => {
    const ws = await h.makeWorkspace();
    const before = await get(ws);
    const r = await patch(ws, { name: 'Renamed Co', currency: 'USD', targetMarket: 'Frequent flyers' });
    assert.equal(r.status, 200);
    const after = await get(ws);
    assert.equal(after.name, 'Renamed Co'); assert.equal(after.currency, 'USD'); assert.equal(after.targetMarket, 'Frequent flyers');
    assert.equal(after.industry, before.industry); assert.equal(after.country, before.country); assert.equal(after.description, before.description);
  });

  test('the website is stored as a full address, and can be cleared', async () => {
    const ws = await h.makeWorkspace();
    await patch(ws, { website: 'acme.com' });
    assert.equal((await get(ws)).website, 'https://acme.com');
    assert.equal((await patch(ws, { website: '' })).status, 200);
    assert.ok(!(await get(ws)).website);
  });

  test('an admin can; an editor and a viewer cannot, and nothing changes', async () => {
    const ws = await h.makeWorkspace();
    const admin = await ws.withRole('admin'); const editor = await ws.withRole('editor'); const viewer = await ws.withRole('viewer');
    const name = (await get(ws)).name;
    assert.equal((await patch(ws, { name: 'By Admin' }, admin.token)).status, 200);
    assert.equal((await patch(ws, { name: 'By Editor' }, editor.token)).status, 403);
    assert.equal((await patch(ws, { name: 'By Viewer' }, viewer.token)).status, 403);
    assert.equal((await get(ws)).name, 'By Admin'); assert.notEqual(name, 'By Admin');
  });

  test('a value that is not allowed is refused and nothing is saved', async () => {
    const ws = await h.makeWorkspace();
    const name = (await get(ws)).name;
    for (const body of [{ name: 'A' }, { currency: 'ZZZ' }, { industry: 'Not an industry' }, { description: 'short' }, { name: 'Fine Name', country: 'Nowhere' }, {}]) {
      assert.equal((await patch(ws, body)).status, 422, JSON.stringify(body));
    }
    assert.equal((await get(ws)).name, name);
  });

  test('another business cannot be changed', async () => {
    const a = await h.makeWorkspace(); const b = await h.makeWorkspace();
    const r = await srv.call('PATCH', `/organizations/${b.org}`, { token: a.owner.token, body: { name: 'Hijacked' } });
    assert.ok([403, 404].includes(r.status), String(r.status));
    assert.notEqual((await get(b)).name, 'Hijacked');
  });
});
