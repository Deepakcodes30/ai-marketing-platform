// UX Step 28 (final flow testing, "Settings -> Brand & Business -> update -> AI systems automatically use the updated information").
// The browser can only show that the form saved; this proves the other half on the server: what the AI is given at generation time is read live
// from the saved brand profile, so an update reaches the very next generation with nothing to rebuild or re-publish.
const h = require('../helpers/db');
const { start } = require('../helpers/http');
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { buildContext, formatContextAsText } = require('../../src/services/businessBrain.service');
const versions = require('../../src/services/businessBrainVersion.service');
const ai = require('../../src/services/ai');
const hooks = require('../../src/services/hookGeneration.service');

let srv;
before(async () => { srv = await start(); });
after(async () => { await srv.close(); await h.sequelize.close(); });
const put = (ws, body) => srv.call('PUT', `/brand-profile/${ws.org}`, { token: ws.owner.token, body });

describe('Brand & Business update reaches the AI', () => {
  test('the saved profile is what the AI is given next time, and the Brain reports the change', async () => {
    const ws = await h.makeWorkspace();
    assert.equal((await put(ws, { name: 'Old Name Co', usp: 'Cheapest in town' })).status, 200);
    const before1 = formatContextAsText(await buildContext(ws.org));
    assert.match(before1, /Brand name: Old Name Co/);
    // a version is saved when something is built from it
    await versions.recordBrainVersion(ws.org, await buildContext(ws.org), before1);
    assert.equal((await versions.listVersions(ws.org, ws.owner.id)).hasUnsavedChanges, false);

    assert.equal((await put(ws, { name: 'New Name Co', usp: 'Handmade leather for life' })).status, 200);
    const after1 = formatContextAsText(await buildContext(ws.org));
    assert.match(after1, /Brand name: New Name Co/); assert.match(after1, /Handmade leather for life/);
    assert.doesNotMatch(after1, /Old Name Co/); assert.doesNotMatch(after1, /Cheapest in town/);
    assert.equal((await versions.listVersions(ws.org, ws.owner.id)).hasUnsavedChanges, true, 'the Business Brain page reports the change');
  });

  test('the next hook generation is actually sent the updated brand', async () => {
    const ws = await h.makeWorkspace();
    await put(ws, { name: 'Before Brand' });
    const seen = [];
    const real = ai.generateText;
    ai.generateText = async (args) => { seen.push(`${args.system || ''}\n${args.prompt || ''}`); return JSON.stringify({ hooks: [{ type: 'pain', text: 'x' }, { type: 'curiosity', text: 'y' }, { type: 'desire', text: 'z' }] }); };
    try {
      await put(ws, { name: 'After Brand' });
      await hooks.generateHooks(ws.org, ws.owner.id, { topic: 'Sale' });
    } finally { ai.generateText = real; }
    assert.ok(seen.length > 0, 'the AI was called');
    assert.ok(seen.some((s) => s.includes('Brand name: After Brand')), 'the call carried the updated brand');
    assert.ok(!seen.some((s) => s.includes('Before Brand')), 'and not the old one');
  });
});
