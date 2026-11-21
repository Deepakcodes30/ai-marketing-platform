const h = require('../helpers/db');
const { start } = require('../helpers/http');
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const brain = require('../../src/services/businessBrain.service');

let srv;
before(async () => { srv = await start(); });
after(async () => { await srv.close(); await h.sequelize.close(); });

const persona = (org, name, extra = {}) => h.row('personas', { organization_id: org, name, ...extra });
const patch = (ws, id, body, token = ws.owner.token) => srv.call('PATCH', `/organizations/${ws.org}/personas/${id}`, { token, body });
const list = async (ws) => (await srv.call('GET', `/organizations/${ws.org}/personas`, { token: ws.owner.token })).json.data.personas;
const primaries = (rows) => rows.filter((p) => p.isPrimary).map((p) => p.name);

describe('one persona can be the main audience', () => {
  test('nobody is primary until the owner picks one, and the list is unchanged until then', async () => {
    const ws = await h.makeWorkspace();
    await persona(ws.org, 'Older', { created_at: new Date(Date.now() - 60000), updated_at: new Date() });
    await persona(ws.org, 'Newer');
    const rows = await list(ws);
    assert.deepEqual(primaries(rows), []);
    assert.deepEqual(rows.map((p) => p.name), ['Newer', 'Older']);
  });

  test('marking one makes it primary and first in the list, and clears the previous primary', async () => {
    const ws = await h.makeWorkspace();
    const a = await persona(ws.org, 'A', { created_at: new Date(Date.now() - 120000), updated_at: new Date() });
    const b = await persona(ws.org, 'B', { created_at: new Date(Date.now() - 60000), updated_at: new Date() });
    await persona(ws.org, 'C');
    assert.equal((await patch(ws, a, { isPrimary: true })).status, 200);
    let rows = await list(ws);
    assert.deepEqual(primaries(rows), ['A']);
    assert.equal(rows[0].name, 'A');
    assert.equal((await patch(ws, b, { isPrimary: true })).status, 200);
    rows = await list(ws);
    assert.deepEqual(primaries(rows), ['B'], 'only one at a time');
    assert.equal(rows[0].name, 'B');
  });

  test('it can be un-marked, and other edits leave it alone', async () => {
    const ws = await h.makeWorkspace();
    const a = await persona(ws.org, 'A');
    await patch(ws, a, { isPrimary: true });
    assert.equal((await patch(ws, a, { goals: ['Save time'] })).status, 200);
    assert.deepEqual(primaries(await list(ws)), ['A']);
    assert.equal((await patch(ws, a, { isPrimary: false })).status, 200);
    assert.deepEqual(primaries(await list(ws)), []);
  });

  test('two people marking different personas at once still leaves exactly one', async () => {
    const ws = await h.makeWorkspace();
    const ids = [await persona(ws.org, 'P1'), await persona(ws.org, 'P2'), await persona(ws.org, 'P3')];
    await Promise.all(ids.map((id) => patch(ws, id, { isPrimary: true })));
    assert.equal(primaries(await list(ws)).length, 1);
  });

  test('viewers and other businesses cannot change it', async () => {
    const ws = await h.makeWorkspace(); const other = await h.makeWorkspace();
    const a = await persona(ws.org, 'A');
    const viewer = await ws.withRole('viewer');
    assert.equal((await patch(ws, a, { isPrimary: true }, viewer.token)).status, 403);
    assert.equal((await patch(other, a, { isPrimary: true }, other.owner.token)).status, 404);
    assert.deepEqual(primaries(await list(ws)), []);
  });

  test('it is a yes/no, and creating a persona never makes it primary (it is chosen afterwards)', async () => {
    const ws = await h.makeWorkspace();
    const a = await persona(ws.org, 'A');
    assert.equal((await patch(ws, a, { isPrimary: 'maybe' })).status, 422);
    const made = await srv.call('POST', `/organizations/${ws.org}/personas`, { token: ws.owner.token, body: { name: 'New', isPrimary: true } });
    assert.equal(made.status, 201);
    assert.deepEqual(primaries(await list(ws)), [], 'the unknown field was ignored');
  });
});

describe('the AI is told who the main audience is', () => {
  test('the primary persona is listed first and named as the main customer', async () => {
    const ws = await h.makeWorkspace();
    await persona(ws.org, 'Secondary', { created_at: new Date(Date.now() - 1000), updated_at: new Date() });
    await persona(ws.org, 'Main one', { is_primary: 1, created_at: new Date(Date.now() - 600000), updated_at: new Date() });
    const text = brain.formatContextAsText(await brain.buildContext(ws.org));
    assert.match(text, /Customer personas \(2, primary first, then most recent\)/);
    assert.match(text, /- Main one \(PRIMARY audience - the main customer to write for\)/);
    assert.ok(text.indexOf('- Main one') < text.indexOf('- Secondary'));
  });

  test('an old primary persona is still included when there are more than five newer ones', async () => {
    const ws = await h.makeWorkspace();
    await persona(ws.org, 'Ancient primary', { is_primary: 1, created_at: new Date(Date.now() - 9e6), updated_at: new Date() });
    for (let i = 1; i <= 6; i += 1) await persona(ws.org, `Recent ${i}`, { created_at: new Date(Date.now() - (7 - i) * 1000), updated_at: new Date() });
    const text = brain.formatContextAsText(await brain.buildContext(ws.org));
    assert.match(text, /Customer personas \(5, primary first/);
    assert.match(text, /- Ancient primary \(PRIMARY/);
    assert.doesNotMatch(text, /- Recent 1\b/);
  });

  test('with no primary the text reads as before', async () => {
    const ws = await h.makeWorkspace();
    await persona(ws.org, 'Only');
    const text = brain.formatContextAsText(await brain.buildContext(ws.org));
    assert.match(text, /Customer personas \(1, most recent first\)/);
    assert.doesNotMatch(text, /PRIMARY/);
  });
});
