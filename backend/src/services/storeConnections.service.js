const { Op } = require('sequelize');
const { StoreConnection, StoreOrder, MetaAdAccount, GoogleAdAccount, sequelize } = require('../models');
const googleConversions = require('./googleConversions.service');
const metaConversions = require('./metaConversions.service');
const privacy = require('./storePrivacy.service');
const { decrypt } = require('../utils/tokenEncryption.util');
const { logHttpError } = require('../utils/httpErrorLog.util');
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
  if (existing) {
    const moved = Number(existing.organizationId) !== Number(payload.organizationId);
    // a store that moves to another workspace brings nothing of the previous one: not its orders, not its choices, not its link to that workspace's Google Ads account
    if (moved) await StoreOrder.destroy({ where: { storeConnectionId: existing.id } });
    await existing.update(moved
      ? { ...values, sendToMeta: false, sendToGoogle: false, metaConsentAt: null, metaConsentByUserId: null, googleConsentAt: null, googleConsentByUserId: null, metaAdAccountId: null, metaPixelId: null, metaPixelName: null, googleAdAccountId: null, googleConversionAction: null, googleActionName: null, googleActionPrimary: null, lastOrderAt: null }
      : values);
    connection = existing;
  }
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
  id: c.id, provider: c.provider, shopDomain: c.shopDomain, shopName: c.shopName, status: c.status, sendToMeta: c.sendToMeta, sendToGoogle: c.sendToGoogle,
  consent: { meta: c.metaConsentAt ? { at: c.metaConsentAt, byUserId: c.metaConsentByUserId } : null, google: c.googleConsentAt ? { at: c.googleConsentAt, byUserId: c.googleConsentByUserId } : null },
  meta: { adAccountId: c.metaAdAccountId, pixelId: c.metaPixelId, pixelName: c.metaPixelName },
  google: { adAccountId: c.googleAdAccountId, actionName: c.googleActionName, ready: Boolean(c.googleConversionAction), primary: c.googleActionPrimary },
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
  const gCounts = ids.length
    ? await StoreOrder.findAll({ attributes: ['storeConnectionId', 'googleStatus', [sequelize.fn('COUNT', sequelize.col('id')), 'n']], where: { storeConnectionId: ids }, group: ['storeConnectionId', 'googleStatus'], raw: true })
    : [];
  const recent = ids.length
    ? await StoreOrder.findAll({ attributes: ['id', 'storeConnectionId', 'orderNumber', 'total', 'currency', 'placedAt', 'metaStatus', 'metaNote', 'metaSentAt', 'googleStatus', 'googleNote'], where: { storeConnectionId: ids }, order: [['placedAt', 'DESC'], ['id', 'DESC']], limit: 20 })
    : [];
  // Why orders were not sent, in the words stored on the orders themselves: the same reason on many orders is one line with a count
  const reasonRows = async (target) => (ids.length
    ? StoreOrder.findAll({ attributes: ['storeConnectionId', `${target}Status`, `${target}Note`, [sequelize.fn('COUNT', sequelize.col('id')), 'n']], where: { storeConnectionId: ids, [`${target}Status`]: ['waiting', 'failed', 'skipped'], [`${target}Note`]: { [Op.ne]: null } }, group: ['storeConnectionId', `${target}Status`, `${target}Note`], order: [[sequelize.literal('n'), 'DESC']], limit: 60, raw: true })
    : []);
  const reasons = [
    ...(await reasonRows('meta')).map((r) => ({ storeConnectionId: r.storeConnectionId, target: 'meta', status: r.metaStatus, note: String(r.metaNote).slice(0, 240), count: Number(r.n) })),
    ...(await reasonRows('google')).map((r) => ({ storeConnectionId: r.storeConnectionId, target: 'google', status: r.googleStatus, note: String(r.googleNote).slice(0, 240), count: Number(r.n) })),
  ].sort((a, b) => b.count - a.count);
  const accounts = await MetaAdAccount.findAll({ where: { organizationId, status: 'connected' }, attributes: ['id', 'name', 'metaAdAccountId', 'primaryPixelId'], order: [['id', 'ASC']] });
  const gAccounts = await GoogleAdAccount.findAll({ where: { organizationId, status: 'connected' }, attributes: ['id', 'googleCustomerId', 'name'], order: [['id', 'ASC']] });
  return {
    providers: listProviders(),
    connections: connections.map((c) => ({
      ...present(c),
      // ready only when the owner chose an account and Pixel for this store AND that account is still connected
      meta: { ...present(c).meta, ready: Boolean(c.metaPixelId && c.metaAdAccountId && accounts.some((a) => a.id === c.metaAdAccountId)) },
      counts: counts.filter((r) => r.storeConnectionId === c.id).reduce((a, r) => ({ ...a, [r.metaStatus]: Number(r.n) }), { pending: 0, waiting: 0, sent: 0, failed: 0, skipped: 0 }),
      reasons: reasons.filter((r) => r.storeConnectionId === c.id).slice(0, 6).map(({ storeConnectionId, ...rest }) => rest),
      googleCounts: gCounts.filter((r) => r.storeConnectionId === c.id).reduce((a, r) => ({ ...a, [r.googleStatus]: Number(r.n) }), { pending: 0, waiting: 0, sent: 0, failed: 0, skipped: 0 }),
    })),
    recentOrders: recent.map((o) => ({ id: o.id, storeConnectionId: o.storeConnectionId, orderNumber: o.orderNumber, total: Number(o.total), currency: o.currency, placedAt: o.placedAt, metaStatus: o.metaStatus, metaNote: o.metaNote, metaSentAt: o.metaSentAt, googleStatus: o.googleStatus, googleNote: o.googleNote })),
    meta: { hasAdAccount: accounts.length > 0, hasPixel: accounts.some((a) => a.primaryPixelId) },
    metaAccounts: accounts.map((a) => ({ id: a.id, name: a.name || a.metaAdAccountId, metaAdAccountId: a.metaAdAccountId })),
    googleAccounts: gAccounts.map((a) => ({ id: a.id, name: a.name || a.googleCustomerId, customerId: a.googleCustomerId })),
  };
};

const mine = async (organizationId, connectionId) => {
  const c = await StoreConnection.findOne({ where: { id: connectionId, organizationId } });
  if (!c) throw new AppError('Store not found.', 404, 'NOT_FOUND');
  return c;
};

// Reporting to a platform is the owner's explicit choice: turning it ON needs their confirmation (they read what is sent) and is recorded with who and when; turning it OFF takes
// effect at once, and orders that were still waiting to be reported are not reported (so their personal details can be erased on the normal schedule, not kept waiting).
const setSending = async (platform, organizationId, userId, connectionId, on, { confirmed } = {}) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const c = await mine(organizationId, connectionId);
  const P = platform === 'google' ? { flag: 'sendToGoogle', at: 'googleConsentAt', by: 'googleConsentByUserId', name: 'Google' } : { flag: 'sendToMeta', at: 'metaConsentAt', by: 'metaConsentByUserId', name: 'Meta' };
  if (on) {
    if (confirmed !== true) throw new AppError(`Confirm that you have read what is sent to ${P.name}, and that you may share it, to turn this on.`, 422, 'CONSENT_REQUIRED');
    await c.update({ [P.flag]: true, [P.at]: new Date(), [P.by]: userId });
  } else {
    await c.update({ [P.flag]: false });
    await orders.holdBackPlatform(c.id, platform, `Sending to ${P.name} was switched off before this order was sent.`);
    await orders.closeUnsendable({ storeConnectionId: c.id }); // with both platforms off, the details of this store's orders are erased now, as the notice says
  }
  return present(c);
};
const setSendToMeta = (organizationId, userId, connectionId, on, opts) => setSending('meta', organizationId, userId, connectionId, on, opts);
const setSendToGoogle = (organizationId, userId, connectionId, on, opts) => setSending('google', organizationId, userId, connectionId, on, opts);

// The owner's choice of where this store's purchases go on Meta: one connected ad account and one of the Pixels Meta lists for it.
const setupMeta = async (organizationId, userId, connectionId, { adAccountId, pixelId }) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const c = await mine(organizationId, connectionId);
  const account = await MetaAdAccount.unscoped().findOne({ where: { id: adAccountId, organizationId, status: 'connected' } });
  if (!account) throw new AppError('That Meta ad account is not connected to this workspace.', 404, 'NOT_FOUND');
  let pixels;
  try { pixels = await metaConversions.fetchPixels(account, decrypt(account.accessToken)); } catch (err) {
    logHttpError('[stores] could not list the Pixels', err);
    throw new AppError("Couldn't read this ad account's Pixels from Meta just now. Try again in a moment.", 502, 'META_API_ERROR');
  }
  const pixel = pixels.find((p) => p.id === String(pixelId));
  if (!pixel) throw new AppError('That Pixel does not belong to this ad account. Choose one from the list Meta gives for it.', 400, 'VALIDATION_ERROR');
  await c.update({ metaAdAccountId: account.id, metaPixelId: pixel.id, metaPixelName: pixel.name });
  // orders that have not been pinned to anything yet (they were waiting for this) follow the new choice at their next try; pinned ones stay where they were pinned
  await StoreOrder.update({ metaNextAttemptAt: null }, { where: { storeConnectionId: c.id, metaStatus: 'waiting', metaPixelId: null } });
  return present(c);
};

const setupGoogle = async (organizationId, userId, connectionId, body) => {
  const result = await googleConversions.setupForStore(organizationId, userId, connectionId, body);
  const c = await mine(organizationId, connectionId);
  return { ...result, connection: present(c) };
};

// Keeps the history of orders; the store's access is forgotten and nothing more is accepted from it.
const disconnect = async (organizationId, userId, connectionId) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  await mine(organizationId, connectionId);
  const c = await StoreConnection.unscoped().findOne({ where: { id: connectionId, organizationId } });
  await c.update({ status: 'revoked', accessToken: encrypt('revoked'), refreshToken: null, tokenExpiresAt: null });
  await orders.holdBackWaiting(c.id);
  await orders.scrubSignals({ storeConnectionId: c.id }); // nothing more will ever be reported for it, so its customers' details are not kept
  return present(c);
};

// A store calls this with a signed message. null signature = refused; everything else answers quickly so the store does not keep retrying.
const handleWebhook = async (providerName, rawBody, headers) => {
  const provider = stores.get(providerName);
  const event = provider.parseWebhook(rawBody, headers || {});
  if (!event) throw new AppError('Invalid signature.', 401, 'INVALID_SIGNATURE');
  const connection = await StoreConnection.findOne({ where: { provider: provider.name, shopDomain: event.shopDomain } });
  if (!connection) return { handled: false, reason: 'unknown_store' };
  // the privacy requests are answered whatever state the connection is in (a store that was removed still has to be erased, and a shopper's data handed over)
  if (event.kind === 'shop_erased') return privacy.shopRedact(connection);
  if (event.kind === 'customer_data_request') return privacy.dataRequest(connection, event);
  if (event.kind === 'customer_redact') return privacy.customerRedact(connection, event);
  if (connection.status !== 'connected') return { handled: false, reason: 'not_connected' };
  if (event.kind === 'order_created') { const r = await orders.ingest(connection, event.order); return { handled: true, stored: r.stored, reason: r.reason }; }
  if (event.kind === 'order_cancelled') { await orders.markCancelled(connection, event.externalOrderId); return { handled: true }; }
  if (event.kind === 'uninstalled') {
    await StoreConnection.update({ status: 'revoked', lastError: 'The app was removed from the store.' }, { where: { id: connection.id } });
    await orders.holdBackWaiting(connection.id);
    await orders.scrubSignals({ storeConnectionId: connection.id });
    return { handled: true };
  }
  return { handled: false, reason: 'ignored' };
};

module.exports = { listProviders, buildConnectUrl, handleCallback, list, setSendToMeta, setSendToGoogle, setupMeta, setupGoogle, disconnect, handleWebhook, redirectUriFor, webhookUrlFor };
