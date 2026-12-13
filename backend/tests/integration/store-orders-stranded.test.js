// Orders left waiting for a platform that is off must not sit "waiting" for ever holding a shopper's details (migration 172 and the safety net that keeps it true).
const h = require('../helpers/db');
const { test, describe, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { encrypt } = require('../../src/utils/tokenEncryption.util');
const orders = require('../../src/services/storeOrders.service');
const metaConversions = require('../../src/services/metaConversions.service');
const conns = require('../../src/services/storeConnections.service');
const migration = require(path.join('../../src/db/migrations/20260101000172-close-orders-stranded-by-consent.js'));
const { sequelize } = h;
const { StoreOrder, StoreConnection } = h.models;
after(async () => { await sequelize.close(); });

const store = async (ws, vals = {}) => StoreConnection.findByPk(await h.row('store_connections', { organization_id: ws.org, provider: 'fake', shop_domain: `s${h.unique()}.fake-shop.test`, access_token: encrypt('t'), status: 'connected', connected_by_user_id: ws.owner.id, ...vals }));
let n = 0;
const SIGNALS = { ip: '203.0.113.9', userAgent: 'UA', userData: { em: 'abc' }, fbc: 'fb.1.1.x', googleClick: { gclid: 'g' }, items: [{ id: 'P1' }], pageUrl: 'https://s.test/p' };
const order = (c, vals = {}) => StoreOrder.create({ organizationId: c.organizationId, storeConnectionId: c.id, externalOrderId: `S${h.unique()}${++n}`, total: 100, currency: 'INR', placedAt: new Date(), signals: SIGNALS, metaEventId: `e${n}`, metaStatus: 'pending', googleStatus: 'pending', ...vals });
const fresh = (o) => StoreOrder.findByPk(o.id);
const personal = (o) => ['ip', 'userAgent', 'userData', 'fbc', 'googleClick', 'items'].filter((k) => o.signals && o.signals[k] !== undefined);
const run = () => migration.up({ sequelize });

describe('migration 172', () => {
  test('an order waiting for a platform that is off becomes skipped (with the reason), loses its next attempt and its personal details; the order itself stays', async () => {
    const ws = await h.makeWorkspace(); const c = await store(ws, { send_to_meta: 0, send_to_google: 0 });
    const a = await order(c, { metaStatus: 'pending', googleStatus: 'waiting', metaNextAttemptAt: new Date(Date.now() + 3600000), googleNextAttemptAt: new Date(Date.now() + 3600000) });
    await run(); const r = await fresh(a);
    assert.equal(r.metaStatus, 'skipped'); assert.equal(r.googleStatus, 'skipped'); assert.equal(r.metaNextAttemptAt, null); assert.equal(r.googleNextAttemptAt, null);
    assert.match(r.metaNote, /Sending to Meta was switched off before this order was sent/); assert.match(r.googleNote, /Sending to Google was switched off/);
    assert.deepEqual(personal(r), [], 'nothing personal is left'); assert.equal(r.signals.pageUrl, 'https://s.test/p'); assert.equal(Number(r.total), 100); assert.equal(r.externalOrderId, a.externalOrderId);
  });
  test('only the platform that is off is closed: an order waiting for a platform that is on is left alone, with its details', async () => {
    const ws = await h.makeWorkspace(); const c = await store(ws, { send_to_meta: 1, send_to_google: 0, meta_consent_at: new Date() });
    const a = await order(c); await run(); const r = await fresh(a);
    assert.equal(r.metaStatus, 'pending'); assert.equal(r.googleStatus, 'skipped'); assert.deepEqual(personal(r).sort(), ['fbc', 'googleClick', 'ip', 'items', 'userAgent', 'userData'].sort(), 'Meta still needs them');
  });
  test('an order already sent or failed, and one that was skipped for another reason, keeps its status and note', async () => {
    const ws = await h.makeWorkspace(); const c = await store(ws, { send_to_meta: 0, send_to_google: 0 });
    const sent = await order(c, { metaStatus: 'sent', googleStatus: 'failed', googleNote: 'Google said no' }); const skipped = await order(c, { metaStatus: 'skipped', metaNote: 'Too old to send', googleStatus: 'skipped', googleNote: 'No Google ad click came with this order.' });
    await run(); const a = await fresh(sent); const b = await fresh(skipped);
    assert.equal(a.metaStatus, 'sent'); assert.equal(a.googleStatus, 'failed'); assert.equal(a.googleNote, 'Google said no');
    assert.equal(b.metaNote, 'Too old to send'); assert.equal(b.googleNote, 'No Google ad click came with this order.');
  });
  test('a disconnected store\'s waiting orders are closed whatever its switches say', async () => {
    const ws = await h.makeWorkspace(); const c = await store(ws, { status: 'revoked', send_to_meta: 1, send_to_google: 1 });
    const a = await order(c); await run(); const r = await fresh(a);
    assert.equal(r.metaStatus, 'skipped'); assert.match(r.metaNote, /store was disconnected/); assert.deepEqual(personal(r), []);
  });
  test('running it again changes nothing, and it works on a database with nothing to fix', async () => {
    const ws = await h.makeWorkspace(); const c = await store(ws, { send_to_meta: 0, send_to_google: 0 }); const a = await order(c);
    await run(); const once = (await fresh(a)).toJSON(); await run(); await run();
    assert.deepEqual((await fresh(a)).toJSON(), once);
  });
  test('after it, the sender has nothing to send for those orders and the screen no longer counts them as waiting', async () => {
    const ws = await h.makeWorkspace(); const c = await store(ws, { send_to_meta: 0, send_to_google: 0 }); const a = await order(c); await run();
    const t = await metaConversions.processDue({ limit: 500 }); assert.equal(await StoreOrder.count({ where: { id: a.id, metaStatus: ['pending', 'waiting'] } }), 0); void t;
    const l = await conns.list(ws.org, ws.owner.id); const mine = l.connections.find((x) => x.id === c.id);
    assert.equal((mine.counts.pending || 0) + (mine.counts.waiting || 0), 0); assert.equal(mine.counts.skipped, 1);
  });
});

describe('the safety net (closeUnsendable)', () => {
  test('closes what is waiting for a platform that is off, even when nothing else did it', async () => {
    const ws = await h.makeWorkspace(); const c = await store(ws, { send_to_meta: 0, send_to_google: 0 }); const a = await order(c);
    assert.ok((await orders.closeUnsendable({ storeConnectionId: c.id })) >= 2); const r = await fresh(a);
    assert.equal(r.metaStatus, 'skipped'); assert.equal(r.googleStatus, 'skipped'); assert.deepEqual(personal(r), [], 'with both off the details are erased now, not in 30 days');
  });
  test('leaves a store that is on, and recent, alone', async () => {
    const ws = await h.makeWorkspace(); const c = await store(ws, { send_to_meta: 1, send_to_google: 1 }); const a = await order(c);
    await orders.closeUnsendable({ storeConnectionId: c.id }); const r = await fresh(a);
    assert.equal(r.metaStatus, 'pending'); assert.equal(r.googleStatus, 'pending'); assert.equal(personal(r).length, 6);
  });
  test('an order older than the platform accepts is closed even on a store that is on, so its details can be erased', async () => {
    const ws = await h.makeWorkspace(); const c = await store(ws, { send_to_meta: 1, send_to_google: 1 });
    const oldMeta = await order(c, { placedAt: new Date(Date.now() - 9 * 86400000) }); const oldBoth = await order(c, { placedAt: new Date(Date.now() - 95 * 86400000) });
    await orders.closeUnsendable({ storeConnectionId: c.id });
    const a = await fresh(oldMeta); const b = await fresh(oldBoth);
    assert.equal(a.metaStatus, 'skipped'); assert.match(a.metaNote, /Too old to send to Meta/); assert.equal(a.googleStatus, 'pending', 'Google still takes a 9-day-old order');
    assert.equal(b.metaStatus, 'skipped'); assert.equal(b.googleStatus, 'skipped'); assert.match(b.googleNote, /Too old to send to Google/);
    await b.update({ placedAt: new Date(Date.now() - 95 * 86400000) }); assert.ok((await orders.scrubSignals({ storeConnectionId: c.id })) >= 1); assert.deepEqual(personal(await fresh(oldBoth)), [], 'and the normal erase job then removes the details');
  });
  test('switching the last platform off erases the details at once', async () => {
    const ws = await h.makeWorkspace(); const c = await store(ws, { send_to_meta: 1, send_to_google: 0, meta_consent_at: new Date() }); const a = await order(c);
    await conns.setSendToMeta(ws.org, ws.owner.id, c.id, false); const r = await fresh(a);
    assert.equal(r.metaStatus, 'skipped'); assert.deepEqual(personal(r), []);
  });
  test('it never touches another workspace\'s store when scoped to one', async () => {
    const a = await h.makeWorkspace(); const b = await h.makeWorkspace(); const ca = await store(a, { send_to_meta: 0, send_to_google: 0 }); const cb = await store(b, { send_to_meta: 0, send_to_google: 0 });
    const oa = await order(ca); const ob = await order(cb); await orders.closeUnsendable({ storeConnectionId: ca.id });
    assert.equal((await fresh(oa)).metaStatus, 'skipped'); assert.equal((await fresh(ob)).metaStatus, 'pending');
  });
});
