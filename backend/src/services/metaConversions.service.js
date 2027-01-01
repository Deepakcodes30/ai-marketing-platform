// Tells Meta about real purchases from a connected store (the Conversions API), so ads are optimised on actual sales and not only on what a browser Pixel
// manages to see. Each order is sent once with a fixed event id built from the order, so a retry - or the store's own Pixel reporting the same purchase - is
// recognised by Meta as the same event instead of being counted twice.
const axios = require('axios');
const { Op } = require('sequelize');
const { StoreOrder, StoreConnection, MetaAdAccount } = require('../models');
const { decrypt } = require('../utils/tokenEncryption.util');
const { isMetaRevokedTokenError } = require('../utils/metaErrors.util');
const { logHttpError, redactMessage } = require('../utils/httpErrorLog.util');
const env = require('../config/env');

const MARKETING_BASE = `https://graph.facebook.com/${env.meta.marketingApiVersion}`;
const DAY_MS = 24 * 60 * 60 * 1000;
// Meta refuses events older than 7 days; stop a little before so a send never fails the whole request on age
const MAX_AGE_MS = 6.5 * DAY_MS;
const RETRY_MINUTES = [1, 5, 15, 60, 180, 360, 720];
const MAX_ATTEMPTS = RETRY_MINUTES.length + 1;
const WAIT_MINUTES = 15; // while Meta is not set up for this business yet

const buildEvent = (order) => {
  const s = order.signals || {};
  const ud = s.userData || {};
  const user_data = {};
  for (const [k, v] of Object.entries(ud)) user_data[k] = [v];
  if (s.ip) user_data.client_ip_address = s.ip;
  if (s.userAgent) user_data.client_user_agent = s.userAgent;
  if (s.fbc) user_data.fbc = s.fbc;
  const items = s.items || [];
  const custom_data = {
    currency: order.currency,
    value: Number(order.total),
    order_id: order.externalOrderId,
  };
  if (items.length) {
    custom_data.content_type = 'product';
    custom_data.content_ids = items.map((i) => i.id);
    custom_data.contents = items.map((i) => ({ id: i.id, quantity: i.quantity, item_price: i.price }));
    custom_data.num_items = items.reduce((n, i) => n + (i.quantity || 1), 0);
  }
  const event = {
    event_name: 'Purchase',
    event_time: Math.floor(new Date(order.placedAt).getTime() / 1000),
    event_id: order.metaEventId,
    action_source: 'website',
    user_data,
    custom_data,
  };
  if (s.pageUrl) event.event_source_url = s.pageUrl;
  return event;
};

// The Pixels Meta lists for an ad account, as { id, name }. Throws when Meta cannot be reached.
const fetchPixels = async (account, token) => {
  const res = await axios.get(`${MARKETING_BASE}/${account.metaAdAccountId}/adspixels`, { params: { fields: 'id,name', access_token: token }, timeout: 15000 });
  return ((res.data && res.data.data) || []).map((p) => ({ id: String(p.id), name: p.name || null }));
};

// Is this Pixel still one of the ad account's Pixels (and the connection still able to see it)? Asked just before sending, not trusted from the day it was chosen. Remembered for a few
// minutes so a burst of orders asks Meta once. Returns 'ok', 'missing' (Meta answered and it is not there) or 'unknown' (Meta could not be asked: try again later).
const VERIFY_TTL_MS = 5 * 60 * 1000;
const verified = new Map();
const verifyPixel = async (account, token, pixelId, now) => {
  const key = `${account.id}:${pixelId}`;
  const hit = verified.get(key);
  if (hit && now.getTime() - hit.at < VERIFY_TTL_MS) return hit.result;
  let result;
  try { result = (await fetchPixels(account, token)).some((p) => p.id === String(pixelId)) ? 'ok' : 'missing'; } catch (err) { logHttpError('[metaConversions] could not check the Pixel', err); return 'unknown'; }
  if (verified.size > 200) verified.clear();
  verified.set(key, { at: now.getTime(), result });
  return result;
};
const clearVerified = () => verified.clear();

const waiting = async (order, note, now) => {
  await order.update({ metaStatus: 'waiting', metaNote: note, metaNextAttemptAt: later(WAIT_MINUTES, now) });
  return 'waiting';
};

const later = (minutes, now) => new Date(now.getTime() + minutes * 60 * 1000);

const sendOne = async (order, now) => {
  if (now.getTime() - new Date(order.placedAt).getTime() > MAX_AGE_MS) {
    await order.update({ metaStatus: 'skipped', metaNote: 'Too old to send: Meta only accepts purchases from the last 7 days.', metaNextAttemptAt: null });
    return 'skipped';
  }
  // Where this purchase goes: the account and Pixel it was pinned to, or - for an order that arrived before the store was set up - the store's choice, pinned now. Never a guess.
  let accountId = order.metaAdAccountId;
  let pixelId = order.metaPixelId;
  if (!accountId || !pixelId) {
    const conn = await StoreConnection.findByPk(order.storeConnectionId);
    if (!conn || !conn.metaAdAccountId || !conn.metaPixelId) return waiting(order, 'Choose which Meta ad account and Pixel receive this store\'s purchases (Settings > Online store).', now);
    accountId = conn.metaAdAccountId; pixelId = conn.metaPixelId;
    await order.update({ metaAdAccountId: accountId, metaPixelId: pixelId });
  }
  const account = await MetaAdAccount.unscoped().findOne({ where: { id: accountId, organizationId: order.organizationId, status: 'connected' } });
  if (!account) return waiting(order, 'The Meta ad account chosen for this store is not connected. Reconnect it to send this order.', now);
  let token;
  try { token = decrypt(account.accessToken); } catch { token = null; }
  if (!token) return waiting(order, 'Meta connection needs to be reconnected.', now);
  const check = await verifyPixel(account, token, pixelId, now);
  if (check === 'missing') return waiting(order, 'The Pixel chosen for this store is no longer available on its Meta ad account. Choose it again in Settings > Online store.', now);
  if (check === 'unknown') return waiting(order, 'Could not reach Meta to check the Pixel. Will try again.', now);
  const body = { data: [buildEvent(order)], access_token: token };
  if (env.meta.conversionsTestEventCode) body.test_event_code = env.meta.conversionsTestEventCode;
  try {
    const res = await axios.post(`${MARKETING_BASE}/${pixelId}/events`, body, { timeout: 20000 });
    const received = Number(res.data && res.data.events_received);
    if (Number.isFinite(received) && received < 1) throw Object.assign(new Error('Meta did not accept the event'), { response: { status: 200, data: { error: { message: 'Meta did not accept the event' } } } });
    await order.update({ metaStatus: 'sent', metaSentAt: now, metaNote: null, metaNextAttemptAt: null, metaAttempts: order.metaAttempts + 1 });
    return 'sent';
  } catch (err) {
    logHttpError('[metaConversions] send failed', err, { orderId: order.id });
    const attempts = order.metaAttempts + 1;
    if (isMetaRevokedTokenError(err)) {
      await order.update({ metaStatus: 'waiting', metaAttempts: attempts, metaNote: 'Meta connection expired - reconnect Meta to send this order.', metaNextAttemptAt: later(WAIT_MINUTES, now) });
      return 'waiting';
    }
    const status = err.response && err.response.status;
    const permanent = status && status >= 400 && status < 500 && status !== 429;
    const metaSays = err.response && err.response.data && err.response.data.error && (err.response.data.error.error_user_msg || err.response.data.error.message);
    const why = redactMessage(metaSays || err.message || 'Meta did not accept it', 200);
    if (permanent || attempts >= MAX_ATTEMPTS) {
      await order.update({ metaStatus: 'failed', metaAttempts: attempts, metaNote: `Meta did not accept this order: ${why}`, metaNextAttemptAt: null });
      return 'failed';
    }
    await order.update({ metaAttempts: attempts, metaNote: `Will try again: ${why}`, metaNextAttemptAt: later(RETRY_MINUTES[attempts - 1], now) });
    return 'retry';
  }
};

// One pass: sends every order that is due. Safe to call from more than one process - an order is claimed with a conditional update before it is sent.
const processDue = async ({ limit = 50, now = new Date() } = {}) => {
  const due = await StoreOrder.findAll({
    where: { metaStatus: ['pending', 'waiting'], [Op.or]: [{ metaNextAttemptAt: null }, { metaNextAttemptAt: { [Op.lte]: now } }], ...await require('./accountStatus.service').activeOnly() },
    include: [{ model: StoreConnection, as: 'storeConnection', required: true, where: { status: 'connected', sendToMeta: true }, attributes: ['id'] }],
    order: [['placedAt', 'ASC']],
    limit,
  });
  const tally = { processed: 0, sent: 0, failed: 0, waiting: 0, skipped: 0, retry: 0 };
  for (const o of due) {
    // claim: pushes the next attempt out ten minutes; only the process whose update lands sends it. A crash mid-send simply retries after that.
    const [claimed] = await StoreOrder.update({ metaNextAttemptAt: later(10, now) }, {
      where: { id: o.id, metaStatus: ['pending', 'waiting'], [Op.or]: [{ metaNextAttemptAt: null }, { metaNextAttemptAt: { [Op.lte]: now } }] },
    });
    if (!claimed) continue;
    await o.reload();
    const result = await sendOne(o, now);
    tally.processed += 1;
    tally[result] += 1;
  }
  return tally;
};

module.exports = { processDue, buildEvent, fetchPixels, clearVerified, MAX_AGE_MS };
