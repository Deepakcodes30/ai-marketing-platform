// Turns an order that arrived from a store (already in the common shape - see services/stores/index.js) into a stored record holding only what a purchase
// report needs. Readable personal details are hashed here and never stored.
const { StoreOrder, StoreConnection } = require('../models');
const { hashedUserData, fbcFromUrl } = require('../utils/conversionHash.util');

const eventIdFor = (externalOrderId) => `order_${externalOrderId}`;

const buildSignals = (order) => {
  const fbc = fbcFromUrl(order.landingUrl, order.placedAt.getTime());
  return {
    userData: hashedUserData(order.customer),
    ip: order.ip || null,
    userAgent: order.userAgent || null,
    fbc,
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
  const [row, created] = await StoreOrder.findOrCreate({
    where: { storeConnectionId: connection.id, externalOrderId: String(order.externalId) },
    defaults: {
      organizationId: connection.organizationId,
      orderNumber: order.orderNumber ? String(order.orderNumber).slice(0, 64) : null,
      total: order.total,
      currency: order.currency,
      placedAt: order.placedAt,
      signals: buildSignals(order),
      metaStatus: sending ? 'pending' : 'skipped',
      metaNote: sending ? null : 'Sending to Meta was switched off when this order came in.',
      metaEventId: eventIdFor(order.externalId),
    },
  });
  if (created) await StoreConnection.update({ lastOrderAt: new Date(), lastError: null }, { where: { id: connection.id } });
  return { stored: created, reason: created ? undefined : 'duplicate', order: row };
};

// the store told us the order was cancelled: if we have not reported it yet, never will
const markCancelled = async (connection, externalOrderId) => {
  const [n] = await StoreOrder.update(
    { metaStatus: 'skipped', metaNote: 'The order was cancelled in the store before it was sent.' },
    { where: { storeConnectionId: connection.id, externalOrderId: String(externalOrderId), metaStatus: ['pending', 'waiting'] } }
  );
  return n;
};

module.exports = { ingest, markCancelled, eventIdFor, buildSignals };
