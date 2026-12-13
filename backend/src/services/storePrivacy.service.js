// What a store platform's privacy rules ask of this app. Three requests, all arriving as signed webhooks (the signature is checked before anything here runs):
//   data request     a shopper asked the merchant for the data held about them: the app collects what it holds for that shopper's orders and keeps it for the workspace owner to download
//                    (never in the webhook's answer), and tells the owners by email that there is something to download. Done once the owner has downloaded it.
//   customer redact  a shopper asked for their data to be erased: everything personal on their orders is erased, and an order not yet reported to Meta / Google is not reported at all.
//   shop redact      the merchant removed the app and the platform says to erase the shop: the connection and every order of it are deleted.
// The same request delivered twice is the same request (its dedupe key): it is acted on once, and a second delivery changes nothing.
// What this app holds about a shopper is small: a scrambled (hashed) email, phone, name, city, state and zip, the IP address and browser of the order, an ad click id, the products
// bought, and the order's number, total and date. The name, email, phone and address are never kept readable.
const crypto = require('crypto');
const { Op } = require('sequelize');
const { StoreOrder, StoreConnection, StorePrivacyRequest, OrganizationMember, User, sequelize } = require('../models');
const { hashedUserData } = require('../utils/conversionHash.util');
const email = require('./email.service');
const orders = require('./storeOrders.service');
const env = require('../config/env');
const AppError = require('../errors/AppError');
const { assertMembership } = require('./organizationAccess.service');

const DAY_MS = 24 * 60 * 60 * 1000;
const DUE_DAYS = 30; // Shopify: complete within 30 days of receiving the request
const KEEP_RESULT_DAYS = 30; // the collected data is not kept longer than the request's own deadline
const OWNER = ['owner'];

const keyOf = (...parts) => crypto.createHash('sha256').update(parts.map(String).join('|')).digest('hex').slice(0, 64);
const idsOf = (list) => [...new Set((Array.isArray(list) ? list : []).map((x) => String(x)).filter((x) => /^\d{1,30}$/.test(x)))].sort();

// The orders of this one store that belong to the shopper: the ones the platform lists, and any other whose scrambled customer details match theirs.
const ordersOfShopper = async (connectionId, orderIds, customer = {}) => {
  const h = hashedUserData({ id: customer.id, email: customer.email, phone: customer.phone });
  const where = []; const rep = [connectionId];
  if (orderIds.length) { where.push('external_order_id IN (?)'); rep.push(orderIds); }
  for (const [field, path] of [['em', '$.userData.em'], ['ph', '$.userData.ph'], ['external_id', '$.userData.external_id']]) {
    if (h[field]) { where.push(`JSON_UNQUOTE(JSON_EXTRACT(signals, '${path}')) = ?`); rep.push(h[field]); }
  }
  if (!where.length) return [];
  const [rows] = await sequelize.query(`SELECT id FROM store_orders WHERE store_connection_id = ? AND (${where.join(' OR ')})`, { replacements: rep });
  return rows.length ? StoreOrder.findAll({ where: { id: rows.map((r) => r.id) }, order: [['placedAt', 'ASC']] }) : [];
};

const dataOf = (o) => {
  const s = o.signals || {};
  return {
    orderId: o.externalOrderId, orderNumber: o.orderNumber, placedAt: o.placedAt, total: Number(o.total), currency: o.currency,
    reportedToMeta: o.metaStatus, reportedToGoogle: o.googleStatus,
    held: {
      ipAddress: s.ip || null, browser: s.userAgent || null, shopPage: s.pageUrl || null,
      products: (s.items || []).map((i) => ({ productId: i.id, quantity: i.quantity, price: i.price })),
      metaAdClick: s.fbc || null, googleAdClick: s.googleClick || null,
      scrambledDetails: s.userData || null, scrambledDetailsForGoogle: s.googleUser || null,
    },
  };
};

const NOTE = 'The name, email address, phone number and address of the shopper are not stored readable: only scrambled (hashed) versions are kept, which cannot be turned back into the original. They exist only so a purchase can be reported to Meta and Google Ads.';

const notifyOwners = async (organizationId, shopDomain) => {
  try {
    const members = await OrganizationMember.findAll({ where: { organizationId, role: 'owner' }, attributes: ['userId'] });
    const users = members.length ? await User.findAll({ where: { id: members.map((m) => m.userId) }, attributes: ['email'] }) : [];
    for (const u of users) {
      await email.sendEmail({
        to: u.email,
        subject: 'A shopper asked for their data',
        text: `Shopify passed on a request from a shopper of ${shopDomain} to see the data held about them.\n\nWhat we hold for their orders is ready to download: ${env.clientUrl}/settings/accounts?view=stores\n\nIt must reach the shopper (through you) within 30 days. The download is removed after 30 days.`,
      }).catch(() => {});
    }
  } catch (err) { console.error('[storePrivacy] could not email the owners:', err.message); }
};

const record = (connection, shopDomain, provider, kind, dedupeKey, values) => StorePrivacyRequest.unscoped().findOrCreate({
  where: { provider, shopDomain, dedupeKey },
  defaults: { organizationId: connection.organizationId, storeConnectionId: connection.id, kind, dueAt: new Date(Date.now() + DUE_DAYS * DAY_MS), ...values },
});

const dataRequest = async (connection, event) => {
  const ids = idsOf(event.ordersRequested);
  const [req, created] = await record(connection, connection.shopDomain, connection.provider, 'data_request', keyOf('dr', event.requestId || keyOf(ids.join(','), event.customer && event.customer.id)), { status: 'open' });
  if (!created) return { handled: true, duplicate: true };
  const found = await ordersOfShopper(connection.id, ids, event.customer);
  await req.update({
    orderCount: found.length,
    summary: found.length ? `Data held for ${found.length} order${found.length === 1 ? '' : 's'}.` : 'No orders of this shopper are held.',
    result: { shop: connection.shopDomain, collectedAt: new Date(), notice: NOTE, orders: found.map(dataOf) },
  });
  await notifyOwners(connection.organizationId, connection.shopDomain);
  return { handled: true };
};

const customerRedact = async (connection, event) => {
  const ids = idsOf(event.ordersToRedact);
  const [req, created] = await record(connection, connection.shopDomain, connection.provider, 'customer_redact', keyOf('cr', ids.join(','), event.customer && event.customer.id), { status: 'open' });
  if (!created && req.status === 'done') return { handled: true, duplicate: true };
  const found = await ordersOfShopper(connection.id, ids, event.customer);
  const r = await orders.redactOrders(found.map((o) => o.id));
  await req.update({
    status: 'done', completedAt: new Date(), orderCount: r.erased,
    summary: `Erased the personal details of ${r.erased} order${r.erased === 1 ? '' : 's'}${r.held ? `; ${r.held} not yet reported will not be reported` : ''}${r.alreadySent ? `. ${r.alreadySent} had already been reported to Meta or Google, which cannot be taken back from them` : ''}.`.slice(0, 500),
  });
  // a data request for the same shopper that is still waiting for download holds data that was just erased
  await StorePrivacyRequest.unscoped().update({ result: null }, { where: { storeConnectionId: connection.id, kind: 'data_request', status: 'open' } }).catch(() => {});
  return { handled: true };
};

const shopRedact = async (connection) => {
  const [req, created] = await record(connection, connection.shopDomain, connection.provider, 'shop_redact', keyOf('sr', connection.shopDomain), { status: 'open' });
  const count = await StoreOrder.count({ where: { storeConnectionId: connection.id } });
  await StoreConnection.destroy({ where: { id: connection.id } }); // its orders go with it (cascade)
  // everything held for that shop goes: the shopper data requests collected for it too
  await StorePrivacyRequest.unscoped().update({ result: null }, { where: { provider: connection.provider, shopDomain: connection.shopDomain, kind: 'data_request' } });
  await req.update({ status: 'done', completedAt: new Date(), storeConnectionId: null, orderCount: count, summary: `Deleted the store connection and ${count} order${count === 1 ? '' : 's'}.` });
  return { handled: true, duplicate: !created };
};

// ---- what the owner sees ---------------------------------------------------------------------------------------------------------------------------
const list = async (organizationId, userId) => {
  await assertMembership(organizationId, userId, OWNER);
  const rows = await StorePrivacyRequest.findAll({ where: { organizationId }, order: [['createdAt', 'DESC']], limit: 50 });
  const withData = await StorePrivacyRequest.unscoped().findAll({ where: { organizationId, result: { [Op.ne]: null } }, attributes: ['id'] });
  const has = new Set(withData.map((r) => r.id));
  return rows.map((r) => ({ id: r.id, kind: r.kind, shopDomain: r.shopDomain, status: r.status, orderCount: r.orderCount, summary: r.summary, receivedAt: r.createdAt, dueAt: r.dueAt, completedAt: r.completedAt, hasData: has.has(r.id) }));
};

// The collected data of one request, for the owner. Downloading it is what completes the request.
const download = async (organizationId, userId, requestId) => {
  await assertMembership(organizationId, userId, OWNER);
  const r = await StorePrivacyRequest.unscoped().findOne({ where: { id: requestId, organizationId, kind: 'data_request' } });
  if (!r) throw new AppError('Request not found.', 404, 'NOT_FOUND');
  if (!r.result) throw new AppError('This data is no longer available: it is removed after 30 days, or when the shopper asked for it to be erased.', 410, 'GONE');
  if (r.status !== 'done') await r.update({ status: 'done', completedAt: new Date() });
  return r.result;
};

// Collected data does not stay longer than the request's own deadline.
const expireResults = async () => {
  const [n] = await StorePrivacyRequest.unscoped().update({ result: null }, { where: { result: { [Op.ne]: null }, createdAt: { [Op.lt]: new Date(Date.now() - KEEP_RESULT_DAYS * DAY_MS) } } });
  return n;
};

module.exports = { dataRequest, customerRedact, shopRedact, list, download, expireResults, ordersOfShopper, DUE_DAYS };
