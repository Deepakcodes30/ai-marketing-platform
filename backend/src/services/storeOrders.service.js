// Turns an order that arrived from a store (already in the common shape - see services/stores/index.js) into a stored record holding only what a purchase
// report needs. Readable personal details are hashed here and never stored.
const { Op } = require('sequelize');
const { StoreOrder, StoreConnection, sequelize } = require('../models');
const { hashedUserData, fbcFromUrl, googleUserData, googleClickFromUrl } = require('../utils/conversionHash.util');

const eventIdFor = (externalOrderId) => `order_${externalOrderId}`;

const buildSignals = (order) => {
  const fbc = fbcFromUrl(order.landingUrl, order.placedAt.getTime());
  return {
    userData: hashedUserData(order.customer),
    ip: order.ip || null,
    userAgent: order.userAgent || null,
    fbc,
    // Google: the ad click this sale came from (if any) and the customer's details tidied and hashed Google's way
    googleClick: googleClickFromUrl(order.landingUrl),
    googleUser: googleUserData(order.customer),
    pageUrl: order.pageUrl || null,
    items: order.items || [],
  };
};

// returns { stored: bool, reason? }. The same order arriving twice (the store retries) is stored once.
const ingest = async (connection, order) => {
  if (order.isTest) return { stored: false, reason: 'test_order' };
  if (order.cancelled) return { stored: false, reason: 'cancelled' };
  if (!order.externalId || !Number.isFinite(order.total) || order.total < 0 || !/^[A-Z]{3}$/.test(order.currency) || Number.isNaN(order.placedAt.getTime())) {
    return { stored: false, reason: 'unusable' };
  }
  const sending = connection.sendToMeta;
  // Reporting is the owner's choice, platform by platform. With both off nothing about the shopper is kept; with one on, what that one needs is kept until it is reported.
  const signals = sending || connection.sendToGoogle ? buildSignals(order) : {};
  // Google can only credit an ad when the order carries that ad's click id
  let google = { googleStatus: 'pending', googleNote: null };
  if (!connection.sendToGoogle) google = { googleStatus: 'skipped', googleNote: 'Sending to Google was switched off when this order came in.' };
  else if (!signals.googleClick) google = { googleStatus: 'skipped', googleNote: 'No Google ad click came with this order, so Google cannot credit an ad for it.' };
  const [row, created] = await StoreOrder.findOrCreate({
    where: { storeConnectionId: connection.id, externalOrderId: String(order.externalId) },
    defaults: {
      organizationId: connection.organizationId,
      orderNumber: order.orderNumber ? String(order.orderNumber).slice(0, 64) : null,
      total: order.total,
      currency: order.currency,
      placedAt: order.placedAt,
      signals,
      ...google,
      metaStatus: sending ? 'pending' : 'skipped',
      metaNote: sending ? null : 'Sending to Meta was switched off when this order came in.',
      metaEventId: eventIdFor(order.externalId),
      // pinned to where the store sends purchases right now (none yet = it waits for the owner to choose)
      metaAdAccountId: connection.metaPixelId ? connection.metaAdAccountId : null,
      metaPixelId: connection.metaPixelId && connection.metaAdAccountId ? connection.metaPixelId : null,
    },
  });
  if (created) await StoreConnection.update({ lastOrderAt: new Date(), lastError: null }, { where: { id: connection.id } });
  return { stored: created, reason: created ? undefined : 'duplicate', order: row };
};

// the store told us the order was cancelled: if we have not reported it yet, never will
const markCancelled = async (connection, externalOrderId) => {
  const where = { storeConnectionId: connection.id, externalOrderId: String(externalOrderId) };
  const note = 'The order was cancelled in the store before it was sent.';
  const [n] = await StoreOrder.update({ metaStatus: 'skipped', metaNote: note }, { where: { ...where, metaStatus: ['pending', 'waiting'] } });
  const [g] = await StoreOrder.update({ googleStatus: 'skipped', googleNote: note }, { where: { ...where, googleStatus: ['pending', 'waiting'] } });
  return n + g;
};

// what is still waiting for ONE platform is held back (the owner switched reporting to it off)
const holdBackPlatform = async (storeConnectionId, platform, why) => {
  const [status, note] = platform === 'google' ? ['googleStatus', 'googleNote'] : ['metaStatus', 'metaNote'];
  await StoreOrder.update({ [status]: 'skipped', [note]: why }, { where: { storeConnectionId, [status]: ['pending', 'waiting'] } });
};

// everything still waiting to be reported for a store is held back (the store was disconnected or removed the app)
const holdBackWaiting = async (storeConnectionId, why = 'The store was disconnected before this order was sent.') => {
  await StoreOrder.update({ metaStatus: 'skipped', metaNote: why }, { where: { storeConnectionId, metaStatus: ['pending', 'waiting'] } });
  await StoreOrder.update({ googleStatus: 'skipped', googleNote: why }, { where: { storeConnectionId, googleStatus: ['pending', 'waiting'] } });
};

// The personal details an order carried (IP address, browser, the hashed customer details, ad-click ids, the products) exist only so the purchase can be reported. Once an order is no
// longer waiting to be reported to either platform, and has aged (or its store was disconnected), they are erased. The order itself (number, total, date, report status) stays for the
// history, and so does the shop address it came from (not personal; the campaign review uses it to see where tracking runs).
const SCRUB_AFTER_DAYS = 30;
const PERSONAL = ['$.ip', '$.userAgent', '$.userData', '$.fbc', '$.googleClick', '$.googleUser', '$.items'];
const scrubSignals = async ({ olderThanDays = SCRUB_AFTER_DAYS, storeConnectionId = null } = {}) => {
  const where = ["meta_status NOT IN ('pending', 'waiting')", "google_status NOT IN ('pending', 'waiting')", `JSON_CONTAINS_PATH(signals, 'one', ${PERSONAL.map(() => '?').join(', ')})`];
  const rep = [...PERSONAL];
  if (storeConnectionId) { where.push('store_connection_id = ?'); rep.push(storeConnectionId); } else { where.push('placed_at < ?'); rep.push(new Date(Date.now() - olderThanDays * 86400000)); }
  const [result] = await sequelize.query(
    `UPDATE store_orders SET signals = IF(JSON_CONTAINS_PATH(signals, 'one', '$.pageUrl'), JSON_OBJECT('pageUrl', JSON_UNQUOTE(JSON_EXTRACT(signals, '$.pageUrl'))), JSON_OBJECT()) WHERE ${where.join(' AND ')}`,
    { replacements: rep }
  );
  return (result && (result.affectedRows ?? result.changedRows)) || 0;
};

// A safety net under everything above: an order can only be waiting for a platform that is ON, on a store that is still connected, and not for longer than that platform accepts it.
// Anything else (reporting switched off some other way, a store that was removed or deleted, a sender that has been down for longer than the platform's window) would otherwise sit
// "waiting" for ever, and, because the erase job leaves waiting orders alone, keep the shopper's details for ever too. Closing them here lets the erase job do its work.
// The ages are a day past what the senders themselves use (6.5 days for Meta, 89 for Google), so the senders' own, more exact reasons are written first when they run.
const CLOSE_AFTER = { meta: 8 * 86400000, google: 91 * 86400000 };
const closeUnsendable = async ({ now = new Date(), storeConnectionId = null } = {}) => {
  let closed = 0;
  for (const p of [{ s: 'meta_status', n: 'meta_note', t: 'meta_next_attempt_at', f: 'send_to_meta', name: 'Meta', age: CLOSE_AFTER.meta }, { s: 'google_status', n: 'google_note', t: 'google_next_attempt_at', f: 'send_to_google', name: 'Google', age: CLOSE_AFTER.google }]) {
    const scope = storeConnectionId ? ' AND o.store_connection_id = ?' : '';
    const rep = (extra) => [...extra, ...(storeConnectionId ? [storeConnectionId] : [])];
    const [gone] = await sequelize.query(
      `UPDATE store_orders o LEFT JOIN store_connections c ON c.id = o.store_connection_id SET o.${p.s} = 'skipped', o.${p.t} = NULL,
         o.${p.n} = IF(c.id IS NULL OR c.status <> 'connected', ?, ?)
       WHERE o.${p.s} IN ('pending','waiting') AND (c.id IS NULL OR c.status <> 'connected' OR c.${p.f} = 0)${scope}`,
      { replacements: rep(['The store was disconnected before this order was sent, so it was not reported.', `Sending to ${p.name} was switched off before this order was sent, so it was not reported.`]) });
    const [old] = await sequelize.query(
      `UPDATE store_orders o SET o.${p.s} = 'skipped', o.${p.t} = NULL, o.${p.n} = ? WHERE o.${p.s} IN ('pending','waiting') AND o.placed_at < ?${scope}`,
      { replacements: rep([`Too old to send to ${p.name}, so it was not reported.`, new Date(now.getTime() - p.age)]) });
    closed += ((gone && gone.affectedRows) || 0) + ((old && old.affectedRows) || 0);
  }
  // a store that is gone, or has reporting off for BOTH platforms, has no use for the details of any of its orders: erase them now rather than after the usual 30 days
  const scope = storeConnectionId ? ' AND o.store_connection_id = ?' : '';
  await sequelize.query(
    `UPDATE store_orders o LEFT JOIN store_connections c ON c.id = o.store_connection_id
     SET o.signals = IF(JSON_CONTAINS_PATH(o.signals, 'one', '$.pageUrl'), JSON_OBJECT('pageUrl', JSON_UNQUOTE(JSON_EXTRACT(o.signals, '$.pageUrl'))), JSON_OBJECT())
     WHERE o.meta_status NOT IN ('pending','waiting') AND o.google_status NOT IN ('pending','waiting')
       AND JSON_CONTAINS_PATH(o.signals, 'one', ${PERSONAL.map(() => '?').join(', ')})
       AND (c.id IS NULL OR c.status <> 'connected' OR (c.send_to_meta = 0 AND c.send_to_google = 0))${scope}`,
    { replacements: [...PERSONAL, ...(storeConnectionId ? [storeConnectionId] : [])] });
  return closed;
};

// A shopper asked for their data to be erased: every personal detail on these orders goes (the order's number, total, date and report status stay), and an order that has not been
// reported to Meta or Google yet is not reported at all (without the shopper's details it would be a report that credits nobody). Repeating it changes nothing.
const redactOrders = async (ids) => {
  if (!ids.length) return { erased: 0, held: 0, alreadySent: 0 };
  const note = "The shopper asked for their data to be erased, so this order was not reported.";
  const [held1] = await StoreOrder.update({ metaStatus: 'skipped', metaNote: note, metaNextAttemptAt: null }, { where: { id: ids, metaStatus: ['pending', 'waiting'] } });
  const [held2] = await StoreOrder.update({ googleStatus: 'skipped', googleNote: note, googleNextAttemptAt: null }, { where: { id: ids, googleStatus: ['pending', 'waiting'] } });
  const alreadySent = await StoreOrder.count({ where: { id: ids, [Op.or]: [{ metaStatus: 'sent' }, { googleStatus: 'sent' }] } });
  await StoreOrder.update({ signals: {} }, { where: { id: ids } });
  return { erased: ids.length, held: Math.max(held1, held2), alreadySent };
};

module.exports = {
  redactOrders, ingest, markCancelled, holdBackWaiting, holdBackPlatform, closeUnsendable, scrubSignals, eventIdFor, buildSignals };
