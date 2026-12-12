const { StoreConnection, StoreOrder, MetaAdAccount, sequelize } = require('../models');
const { assertMembership } = require('./organizationAccess.service');
const stores = require('./stores');
const orders = require('./storeOrders.service');
const { encrypt } = require('../utils/tokenEncryption.util');
const { signState, verifyState } = require('../utils/oauthState.util');
const env = require('../config/env');
const AppError = require('../errors/AppError');

const EDITOR_ROLES = ['owner', 'admin', 'editor'];
const redirectUriFor = (provider) => `${env.appUrl}/api/v1/stores/callback/${provider}`;
const webhookUrlFor = (provider) => `${env.appUrl}/api/v1/stores/webhooks/${provider}`;

const listProviders = () => stores.listAvailable();

const buildConnectUrl = async (organizationId, userId, providerName, shopInput) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const provider = stores.get(providerName);
  if (!provider.isConfigured()) throw new AppError('Connecting this store type is not available yet.', 503, 'STORES_NOT_CONFIGURED');
  const shop = provider.normalizeShop(shopInput);
  const state = await signState({ organizationId, userId, provider: provider.name, shop });
  return provider.buildInstallUrl({ shop, state, redirectUri: redirectUriFor(provider.name) });
};

// The store sends the person's browser here after they approve. The signed, single-use state says which workspace started it.
const handleCallback = async (providerName, query) => {
  const provider = stores.get(providerName);
  const payload = await verifyState(query.state);
  if (payload.provider !== provider.name) throw new AppError('This connection attempt does not match. Please start again.', 400, 'VALIDATION_ERROR');
  // The person may have been removed (or demoted) since they started; the link must not outlive their access.
  await assertMembership(payload.organizationId, payload.userId, EDITOR_ROLES);

  const grant = await provider.completeInstall({ query });
  // the person approved the store they typed - not a different one
  if (payload.shop && payload.shop !== grant.shopDomain) throw new AppError('That is a different store from the one you chose. Please start again.', 400, 'VALIDATION_ERROR');

  const existing = await StoreConnection.unscoped().findOne({ where: { provider: provider.name, shopDomain: grant.shopDomain } });
  // (the id in the signed state came from the address, so it is text; compare as numbers)
  if (existing && Number(existing.organizationId) !== Number(payload.organizationId) && existing.status === 'connected') {
    throw new AppError('This store is already connected to another workspace. Disconnect it there first.', 409, 'STORE_ALREADY_CONNECTED');
  }
  const values = {
    organizationId: Number(payload.organizationId),
    accessToken: encrypt(grant.accessToken),
    refreshToken: grant.refreshToken ? encrypt(grant.refreshToken) : null,
    tokenExpiresAt: grant.expiresAt || null,
    scopes: grant.scopes || null,
    status: 'connected',
    connectedByUserId: payload.userId,
    lastError: null,
  };
  let connection;
  if (existing) { await existing.update(values); connection = existing; }
  else connection = await StoreConnection.unscoped().create({ provider: provider.name, shopDomain: grant.shopDomain, shopName: grant.shopName || grant.shopDomain, ...values });

  try {
    await provider.registerWebhooks({ shopDomain: grant.shopDomain, accessToken: grant.accessToken }, webhookUrlFor(provider.name));
  } catch (err) {
    await connection.update({ lastError: String(err.message).slice(0, 500) });
    throw err;
  }
  return { connectionId: connection.id };
};

const present = (c) => ({
  id: c.id, provider: c.provider, shopDomain: c.shopDomain, shopName: c.shopName, status: c.status, sendToMeta: c.sendToMeta,
  lastOrderAt: c.lastOrderAt, lastError: c.lastError, createdAt: c.createdAt,
});

// What the screen needs: each connected store, how its orders are doing, the latest orders, and whether Meta is ready to receive them.
const list = async (organizationId, userId) => {
  await assertMembership(organizationId, userId);
  const connections = await StoreConnection.findAll({ where: { organizationId }, order: [['id', 'ASC']] });
  const ids = connections.map((c) => c.id);
  const counts = ids.length
    ? await StoreOrder.findAll({ attributes: ['storeConnectionId', 'metaStatus', [sequelize.fn('COUNT', sequelize.col('id')), 'n']], where: { storeConnectionId: ids }, group: ['storeConnectionId', 'metaStatus'], raw: true })
    : [];
  const recent = ids.length
    ? await StoreOrder.findAll({ attributes: ['id', 'storeConnectionId', 'orderNumber', 'total', 'currency', 'placedAt', 'metaStatus', 'metaNote', 'metaSentAt'], where: { storeConnectionId: ids }, order: [['placedAt', 'DESC'], ['id', 'DESC']], limit: 20 })
    : [];
  const accounts = await MetaAdAccount.findAll({ where: { organizationId, status: 'connected' }, attributes: ['id', 'primaryPixelId'] });
  return {
    providers: listProviders(),
    connections: connections.map((c) => ({
      ...present(c),
      counts: counts.filter((r) => r.storeConnectionId === c.id).reduce((a, r) => ({ ...a, [r.metaStatus]: Number(r.n) }), { pending: 0, waiting: 0, sent: 0, failed: 0, skipped: 0 }),
    })),
    recentOrders: recent.map((o) => ({ id: o.id, storeConnectionId: o.storeConnectionId, orderNumber: o.orderNumber, total: Number(o.total), currency: o.currency, placedAt: o.placedAt, metaStatus: o.metaStatus, metaNote: o.metaNote, metaSentAt: o.metaSentAt })),
    meta: { hasAdAccount: accounts.length > 0, hasPixel: accounts.some((a) => a.primaryPixelId) },
  };
};

const mine = async (organizationId, connectionId) => {
  const c = await StoreConnection.findOne({ where: { id: connectionId, organizationId } });
  if (!c) throw new AppError('Store not found.', 404, 'NOT_FOUND');
  return c;
};

const setSendToMeta = async (organizationId, userId, connectionId, sendToMeta) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const c = await mine(organizationId, connectionId);
  await c.update({ sendToMeta: Boolean(sendToMeta) });
  return present(c);
};

// Keeps the history of orders; the store's access is forgotten and nothing more is accepted from it.
const disconnect = async (organizationId, userId, connectionId) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  await mine(organizationId, connectionId);
  const c = await StoreConnection.unscoped().findOne({ where: { id: connectionId, organizationId } });
  await c.update({ status: 'revoked', accessToken: encrypt('revoked'), refreshToken: null, tokenExpiresAt: null });
  await StoreOrder.update({ metaStatus: 'skipped', metaNote: 'The store was disconnected before this order was sent.' }, { where: { storeConnectionId: c.id, metaStatus: ['pending', 'waiting'] } });
  return present(c);
};

// A store calls this with a signed message. null signature = refused; everything else answers quickly so the store does not keep retrying.
const handleWebhook = async (providerName, rawBody, headers) => {
  const provider = stores.get(providerName);
  const event = provider.parseWebhook(rawBody, headers || {});
  if (!event) throw new AppError('Invalid signature.', 401, 'INVALID_SIGNATURE');
  const connection = await StoreConnection.findOne({ where: { provider: provider.name, shopDomain: event.shopDomain } });
  if (!connection) return { handled: false, reason: 'unknown_store' };
  if (event.kind === 'shop_erased') {
    await StoreConnection.destroy({ where: { id: connection.id } });
    return { handled: true };
  }
  if (connection.status !== 'connected') return { handled: false, reason: 'not_connected' };
  if (event.kind === 'order_created') { const r = await orders.ingest(connection, event.order); return { handled: true, stored: r.stored, reason: r.reason }; }
  if (event.kind === 'order_cancelled') { await orders.markCancelled(connection, event.externalOrderId); return { handled: true }; }
  if (event.kind === 'uninstalled') {
    await StoreConnection.update({ status: 'revoked', lastError: 'The app was removed from the store.' }, { where: { id: connection.id } });
    await StoreOrder.update({ metaStatus: 'skipped', metaNote: 'The store was disconnected before this order was sent.' }, { where: { storeConnectionId: connection.id, metaStatus: ['pending', 'waiting'] } });
    return { handled: true };
  }
  return { handled: false, reason: 'ignored' };
};

module.exports = { listProviders, buildConnectUrl, handleCallback, list, setSendToMeta, disconnect, handleWebhook, redirectUriFor, webhookUrlFor };
