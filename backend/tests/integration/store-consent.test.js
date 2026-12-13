// Reporting a store's purchases to Meta and Google is the owner's explicit, recorded choice, platform by platform. Nothing about a shopper is kept for a platform that is off.
const h = require('../helpers/db');
const http = require('../helpers/http');
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { encrypt } = require('../../src/utils/tokenEncryption.util');
const orders = require('../../src/services/storeOrders.service');
const { StoreConnection, StoreOrder } = h.models;

let srv;
before(async () => { srv = await http.start(); });
after(async () => { await srv.close(); await h.sequelize.close(); });

const store = async (ws, vals = {}) => StoreConnection.findByPk(await h.row('store_connections', { organization_id: ws.org, provider: 'fake', shop_domain: `s${h.unique()}.fake-shop.test`, access_token: encrypt('t'), status: 'connected', connected_by_user_id: ws.owner.id, ...vals }));
let n = 0;
const anOrder = (over = {}) => ({ externalId: `C${h.unique()}${++n}`, orderNumber: '#1', placedAt: new Date(), total: 500, currency: 'INR', customer: { email: 'a@example.com', firstName: 'Asha' }, ip: '203.0.113.9', userAgent: 'UA', landingUrl: '/?utm_source=google&gclid=Cj0KCQiAabcdefghijklmnop', items: [{ id: 'P1', quantity: 1, price: 500 }], isTest: false, cancelled: false, ...over });
const arrive = async (conn, over) => (await orders.ingest(await StoreConnection.findByPk(conn.id), anOrder(over))).order;
const call = (ws, method, path, body, token = ws.owner.token) => srv.call(method, `/organizations/${ws.org}${path}`, { token, body });

describe('what is kept depends on what is switched on', () => {
  test('a new connection reports nothing: both platforms off, no confirmation on record', async () => {
    const ws = await h.makeWorkspace(); const c = await store(ws);
    assert.equal(c.sendToMeta, false); assert.equal(c.sendToGoogle, false); assert.equal(c.metaConsentAt, null); assert.equal(c.googleConsentAt, null);
  });
  test('with both off, an order keeps nothing about the shopper, and says why it is not sent', async () => {
    const ws = await h.makeWorkspace(); const c = await store(ws); const o = await arrive(c);
    assert.deepEqual((await StoreOrder.findByPk(o.id)).signals, {});
    const r = await StoreOrder.findByPk(o.id); assert.equal(r.metaStatus, 'skipped'); assert.equal(r.googleStatus, 'skipped'); assert.match(r.googleNote, /switched off when this order came in/); assert.equal(Number(r.total), 500);
  });
  test('with only Meta on, the details Meta needs are kept and Google is not sent, with the reason', async () => {
    const ws = await h.makeWorkspace(); const c = await store(ws, { send_to_meta: 1 }); const o = await StoreOrder.findByPk((await arrive(c)).id);
    assert.ok(o.signals.userData && o.signals.userData.em); assert.equal(o.metaStatus, 'pending'); assert.equal(o.googleStatus, 'skipped'); assert.match(o.googleNote, /Google was switched off/);
  });
  test('with Google on, an order without a click is still not sent, with that reason (not the "switched off" one)', async () => {
    const ws = await h.makeWorkspace(); const c = await store(ws, { send_to_google: 1 }); const o = await StoreOrder.findByPk((await arrive(c, { landingUrl: 'https://s.test/' })).id);
    assert.equal(o.googleStatus, 'skipped'); assert.match(o.googleNote, /No Google ad click/);
    const withClick = await StoreOrder.findByPk((await arrive(c)).id); assert.equal(withClick.googleStatus, 'pending');
  });
});

describe('turning reporting on', () => {
  for (const [name, path, flag, consent] of [['Meta', '/sending', 'sendToMeta', 'meta'], ['Google', '/google-sending', 'sendToGoogle', 'google']]) {
    test(`${name}: needs the confirmation (missing or false is refused), records who and when, and a viewer cannot`, async () => {
      const ws = await h.makeWorkspace(); const c = await store(ws); const url = `/stores/${c.id}${path}`; const viewer = await ws.withRole('viewer');
      for (const body of [{ [flag]: true }, { [flag]: true, confirmed: false }, { [flag]: true, confirmed: 'yes please' }]) {
        const r = await call(ws, 'PATCH', url, body); assert.equal(r.status, 422, JSON.stringify(body)); assert.match(r.json.error.message, /Confirm that you have read what is sent/);
      }
      assert.equal((await StoreConnection.findByPk(c.id))[flag], false);
      assert.equal((await call(ws, 'PATCH', url, { [flag]: true, confirmed: true }, viewer.token)).status, 403);
      const before = Date.now();
      const r = await call(ws, 'PATCH', url, { [flag]: true, confirmed: true }); assert.equal(r.status, 200);
      const conn = r.json.data.connection; assert.equal(conn[flag], true); assert.equal(conn.consent[consent].byUserId, ws.owner.id); assert.ok(new Date(conn.consent[consent].at).getTime() >= before - 2000);
      assert.equal(conn.consent[consent === 'meta' ? 'google' : 'meta'], null, 'the other platform is untouched');
    });
    test(`${name}: turning it off needs no confirmation, takes effect at once, and keeps the record of when it was turned on`, async () => {
      const ws = await h.makeWorkspace(); const c = await store(ws); const url = `/stores/${c.id}${path}`;
      await call(ws, 'PATCH', url, { [flag]: true, confirmed: true });
      const off = await call(ws, 'PATCH', url, { [flag]: false }); assert.equal(off.status, 200); assert.equal(off.json.data.connection[flag], false);
      assert.ok(off.json.data.connection.consent[consent], 'when it was turned on stays on record');
    });
  }
});

describe('turning it off', () => {
  test('orders still waiting for that platform are not reported, and their personal details can then be erased on the normal schedule', async () => {
    const ws = await h.makeWorkspace(); const c = await store(ws, { send_to_meta: 1, send_to_google: 1 });
    const o = await arrive(c); assert.equal((await StoreOrder.findByPk(o.id)).metaStatus, 'pending');
    await call(ws, 'PATCH', `/stores/${c.id}/sending`, { sendToMeta: false });
    const r = await StoreOrder.findByPk(o.id); assert.equal(r.metaStatus, 'skipped'); assert.match(r.metaNote, /switched off before this order was sent/); assert.equal(r.googleStatus, 'pending', 'Google is untouched');
    await call(ws, 'PATCH', `/stores/${c.id}/google-sending`, { sendToGoogle: false });
    await r.update({ placedAt: new Date(Date.now() - 40 * 86400000) });
    assert.ok((await orders.scrubSignals()) >= 1);
    assert.equal((await StoreOrder.findByPk(o.id)).signals.userData, undefined, 'nothing personal is left once nothing is waiting');
  });
});
