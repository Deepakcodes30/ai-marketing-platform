// Tells Google Ads about real sales from a connected store (offline conversion import), so Google can credit the ad click that led to each sale and
// bid for more of them. Only an order that carries a Google click id (gclid / wbraid / gbraid from the page the shopper landed on) can be credited, so
// only those are sent. Each is sent with the store's order number as its transaction id: Google ignores a repeat of the same id, so a retry cannot count a sale twice.
const axios = require('axios');
const { Op } = require('sequelize');
const { StoreOrder, StoreConnection, GoogleAdAccount } = require('../models');
const { assertMembership } = require('./organizationAccess.service');
const { fetchConversionSetup, isCrossAccount, CROSS_ACCOUNT_MESSAGE, hasErrorCode, fieldMask } = require('./googleConversionSetup.service');
const { decrypt } = require('../utils/tokenEncryption.util');
const { googleAdsHeaders } = require('../utils/googleAdsHeaders.util');
const { isGoogleRevokedTokenError } = require('../utils/googleErrors.util');
const { logHttpError, redactMessage } = require('../utils/httpErrorLog.util');
const env = require('../config/env');
const AppError = require('../errors/AppError');

const ADS_BASE = `https://googleads.googleapis.com/${env.google.adsApiVersion}`;
const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_AGE_MS = 89 * DAY_MS; // Google accepts conversions for clicks up to 90 days old
const RETRY_MINUTES = [1, 5, 15, 60, 180, 360, 720];
const MAX_ATTEMPTS = RETRY_MINUTES.length + 1;
const WAIT_MINUTES = 15;
const ACTION_NAME = 'AI Marketing - Store purchases';
const OWNER_ROLE = ['owner'];

const getAccessToken = async (refreshToken) => {
  const r = await axios.post('https://oauth2.googleapis.com/token', null, {
    params: { client_id: env.google.adsClientId, client_secret: env.google.adsClientSecret, refresh_token: refreshToken, grant_type: 'refresh_token' },
  });
  return r.data.access_token;
};
const gaql = (headers, customerId) => (body) => axios.post(`${ADS_BASE}/customers/${customerId}/googleAds:search`, body, { headers }).then((r) => r.data);
const mutator = (headers, customerId) => (path, operations) => axios.post(`${ADS_BASE}/customers/${customerId}/${path}:mutate`, { operations }, { headers }).then((r) => r.data);

const when = (d) => `${new Date(d).toISOString().slice(0, 19).replace('T', ' ')}+00:00`;

// Plain words for the reasons Google refuses a sale. retry: worth trying again later.
const REASONS = {
  EXPIRED_EVENT: { text: 'The ad click was more than 90 days ago, which Google no longer accepts.' },
  EVENT_NOT_FOUND: { text: 'Google could not find the ad click for this order.' },
  CLICK_NOT_FOUND: { text: 'Google could not find the ad click for this order.' },
  CONVERSION_PRECEDES_EVENT: { text: 'The sale is dated before the ad click.' },
  TOO_RECENT_EVENT: { retry: true, text: 'The ad click is too recent for Google to match yet.' },
  TOO_RECENT_CONVERSION_ACTION: { retry: true, text: 'The conversion action was only just created; Google needs a little time before it accepts sales.' },
  INVALID_CONVERSION_ACTION_TYPE: { text: 'The chosen conversion action is not one Google accepts imported sales for. Set up Google reporting again.' },
  NO_CONVERSION_ACTION_FOUND: { text: 'The conversion action no longer exists in Google Ads. Set up Google reporting again.' },
  CONVERSION_ACTION_NOT_ENABLED: { text: 'The conversion action is turned off in Google Ads.' },
  INTERNAL_ERROR: { retry: true, text: 'Google had a temporary problem.' },
  TRANSIENT_ERROR: { retry: true, text: 'Google had a temporary problem.' },
};
const NO_ENHANCED = ['CUSTOMER_NOT_ENABLED_ENHANCED_CONVERSIONS_FOR_LEADS', 'CUSTOMER_NOT_ACCEPTED_CUSTOMER_DATA_TERMS'];

const errorCodesOf = (partial) => {
  const out = [];
  for (const d of (partial && partial.details) || []) for (const e of d.errors || []) for (const v of Object.values(e.errorCode || {})) out.push({ code: String(v), message: e.message });
  return out;
};

const buildConversion = (order, conn, { withIdentifiers }) => {
  const s = order.signals || {};
  const click = s.googleClick;
  const c = {
    [click.type]: click.value,
    conversionAction: conn.googleConversionAction,
    conversionDateTime: when(order.placedAt),
    conversionValue: Number(order.total),
    currencyCode: order.currency,
    orderId: String(order.externalOrderId),
  };
  // Google ignores (and for a bare gbraid/wbraid rejects) customer details unless a gclid is there to tie them to
  if (withIdentifiers && click.type === 'gclid') {
    const ids = [];
    if (s.googleUser && s.googleUser.hashedEmail) ids.push({ userIdentifierSource: 'FIRST_PARTY', hashedEmail: s.googleUser.hashedEmail });
    if (s.googleUser && s.googleUser.hashedPhoneNumber) ids.push({ userIdentifierSource: 'FIRST_PARTY', hashedPhoneNumber: s.googleUser.hashedPhoneNumber });
    if (ids.length) c.userIdentifiers = ids;
  }
  return c;
};

const later = (m, now) => new Date(now.getTime() + m * 60 * 1000);

// One upload. Resolves { outcome: 'sent' | 'retry' | 'failed' | 'waiting', note }.
const upload = async (order, conn, account, now) => {
  let headers;
  try { headers = googleAdsHeaders(await getAccessToken(decrypt(account.refreshToken)), account.loginCustomerId); } catch (err) {
    if (isGoogleRevokedTokenError(err)) {
      await GoogleAdAccount.update({ status: 'revoked' }, { where: { id: account.id } });
      return { outcome: 'waiting', note: 'Google connection expired - reconnect Google Ads to send this order.' };
    }
    logHttpError('[googleConversions] token failed', err, { orderId: order.id });
    return { outcome: 'retry', note: 'Could not reach Google.' };
  }
  const url = `${ADS_BASE}/customers/${account.googleCustomerId}:uploadClickConversions`;
  const send = async (withIdentifiers) => (await axios.post(url, { conversions: [buildConversion(order, conn, { withIdentifiers })], partialFailure: true }, { headers })).data;
  try {
    let data = await send(true);
    let errs = errorCodesOf(data && data.partialFailureError);
    // customer details need an account setting; the sale itself is still worth counting without them
    if (errs.some((e) => NO_ENHANCED.includes(e.code)) && buildConversion(order, conn, { withIdentifiers: true }).userIdentifiers) {
      data = await send(false);
      errs = errorCodesOf(data && data.partialFailureError);
    }
    if (!data || !data.partialFailureError) return { outcome: 'sent' };
    if (errs.some((e) => e.code === 'DUPLICATE_ORDER_ID')) return { outcome: 'sent' }; // Google already has this sale
    const known = errs.map((e) => REASONS[e.code]).find(Boolean);
    if (known && known.retry) return { outcome: 'retry', note: known.text };
    const text = known ? known.text : redactMessage((errs[0] && errs[0].message) || data.partialFailureError.message || 'Google did not accept it', 200);
    return { outcome: 'failed', note: `Google did not accept this order: ${text}` };
  } catch (err) {
    logHttpError('[googleConversions] upload failed', err, { orderId: order.id });
    if (isGoogleRevokedTokenError(err)) {
      await GoogleAdAccount.update({ status: 'revoked' }, { where: { id: account.id } });
      return { outcome: 'waiting', note: 'Google connection expired - reconnect Google Ads to send this order.' };
    }
    const status = err.response && err.response.status;
    const body = err.response && err.response.data && err.response.data.error;
    const codes = errorCodesOf(body);
    if (codes.some((e) => e.code === 'DUPLICATE_ORDER_ID')) return { outcome: 'sent' };
    const known = codes.map((e) => REASONS[e.code]).find(Boolean);
    const permanent = status && status >= 400 && status < 500 && status !== 429 && !(known && known.retry);
    const text = known ? known.text : redactMessage((body && body.message) || err.message || 'Google did not accept it', 200);
    if (permanent) return { outcome: 'failed', note: `Google did not accept this order: ${text}` };
    return { outcome: 'retry', note: text };
  }
};

const sendOne = async (order, conn, now) => {
  const age = now.getTime() - new Date(order.placedAt).getTime();
  if (age > MAX_AGE_MS) {
    await order.update({ googleStatus: 'skipped', googleNote: 'Too old to send: Google only accepts sales from clicks in the last 90 days.', googleNextAttemptAt: null });
    return 'skipped';
  }
  const account = conn.googleAdAccountId
    ? await GoogleAdAccount.unscoped().findOne({ where: { id: conn.googleAdAccountId, organizationId: conn.organizationId, status: 'connected' } })
    : await GoogleAdAccount.unscoped().findOne({ where: { organizationId: conn.organizationId, status: 'connected' }, order: [['id', 'ASC']] });
  if (!account) {
    await order.update({ googleStatus: 'waiting', googleNote: 'Waiting for a connected Google Ads account.', googleNextAttemptAt: later(WAIT_MINUTES, now) });
    return 'waiting';
  }
  if (!conn.googleConversionAction) {
    await order.update({ googleStatus: 'waiting', googleNote: 'Waiting for Google reporting to be set up for this store.', googleNextAttemptAt: later(WAIT_MINUTES, now) });
    return 'waiting';
  }
  const r = await upload(order, conn, account, now);
  const attempts = order.googleAttempts + 1;
  if (r.outcome === 'sent') { await order.update({ googleStatus: 'sent', googleSentAt: now, googleNote: null, googleNextAttemptAt: null, googleAttempts: attempts }); return 'sent'; }
  if (r.outcome === 'waiting') { await order.update({ googleStatus: 'waiting', googleAttempts: attempts, googleNote: r.note, googleNextAttemptAt: later(WAIT_MINUTES, now) }); return 'waiting'; }
  if (r.outcome === 'failed' || attempts >= MAX_ATTEMPTS) {
    await order.update({ googleStatus: 'failed', googleAttempts: attempts, googleNote: r.outcome === 'failed' ? r.note : `Google did not accept this order after several tries: ${r.note}`, googleNextAttemptAt: null });
    return 'failed';
  }
  await order.update({ googleAttempts: attempts, googleNote: `Will try again: ${r.note}`, googleNextAttemptAt: later(RETRY_MINUTES[attempts - 1], now) });
  return 'retry';
};

// One pass over every sale that is due. Safe from more than one process: a sale is claimed with a conditional update before it is sent.
const processDue = async ({ limit = 50, now = new Date() } = {}) => {
  const dueWhere = { googleStatus: ['pending', 'waiting'], [Op.or]: [{ googleNextAttemptAt: null }, { googleNextAttemptAt: { [Op.lte]: now } }] };
  const due = await StoreOrder.findAll({
    where: { ...dueWhere, ...await require('./accountStatus.service').activeOnly() },
    include: [{ model: StoreConnection.unscoped(), as: 'storeConnection', required: true, where: { status: 'connected', sendToGoogle: true } }],
    order: [['placedAt', 'ASC']], limit,
  });
  const tally = { processed: 0, sent: 0, failed: 0, waiting: 0, skipped: 0, retry: 0 };
  for (const o of due) {
    const [claimed] = await StoreOrder.update({ googleNextAttemptAt: later(10, now) }, { where: { id: o.id, ...dueWhere } });
    if (!claimed) continue;
    await o.reload();
    const result = await sendOne(o, o.storeConnection, now);
    tally.processed += 1; tally[result] += 1;
  }
  return tally;
};

// ------------------------------------------------------------------ setup

// Finds (or creates) the conversion action the store's sales are imported into, and remembers it on the store. Idempotent: running it again reuses the same
// action. It changes the person's Google Ads account, so it is owner-only like the other account-level changes.
// CREATED AS SECONDARY unless `makePrimary` is asked for: a primary action is one Google bids on everywhere, and if the shop's own Google tag already
// reports purchases the same sale would be counted twice.
const setupForStore = async (organizationId, userId, connectionId, { adAccountId, makePrimary = false } = {}) => {
  await assertMembership(organizationId, userId, OWNER_ROLE);
  const conn = await StoreConnection.findOne({ where: { id: connectionId, organizationId } });
  if (!conn) throw new AppError('Store not found.', 404, 'NOT_FOUND');
  if (conn.status !== 'connected') throw new AppError('Reconnect this store first.', 400, 'VALIDATION_ERROR');
  const account = await GoogleAdAccount.unscoped().findOne({ where: adAccountId ? { id: adAccountId, organizationId, status: 'connected' } : { organizationId, status: 'connected' }, order: [['id', 'ASC']] });
  if (!account) throw new AppError('Connect a Google Ads account first (Ads → Manage).', 400, 'VALIDATION_ERROR');
  const customerId = account.googleCustomerId;

  let headers; let setup;
  try {
    headers = googleAdsHeaders(await getAccessToken(decrypt(account.refreshToken)), account.loginCustomerId);
    setup = await fetchConversionSetup(gaql(headers, customerId));
  } catch (err) {
    logHttpError('[googleConversions] could not read conversion actions', err);
    throw new AppError("Couldn't read this Google Ads account's conversion actions just now. Try again in a moment.", 502, 'GOOGLE_API_ERROR');
  }
  if (isCrossAccount(setup, customerId)) throw new AppError(CROSS_ACCOUNT_MESSAGE, 400, 'VALIDATION_ERROR');

  const mutate = mutator(headers, customerId);
  let action = setup.actions.find((a) => a.name === ACTION_NAME && a.type === 'UPLOAD_CLICKS');
  let created = false;
  try {
    if (!action) {
      const taken = new Set(setup.actions.map((a) => a.name));
      let name = ACTION_NAME;
      for (let i = 2; taken.has(name); i++) name = `${ACTION_NAME} (${i})`;
      const make = (n) => mutate('conversionActions', [{ create: { name: n, category: 'PURCHASE', type: 'UPLOAD_CLICKS', status: 'ENABLED', countingType: 'MANY_PER_CLICK' } }]);
      let res;
      try { res = await make(name); } catch (err) {
        if (!hasErrorCode(err, 'DUPLICATE_NAME')) throw err;
        name = `${ACTION_NAME} ${Date.now().toString(36).slice(-6)}`; // used before, even by a since-removed action
        res = await make(name);
      }
      const resourceName = res.results && res.results[0] && res.results[0].resourceName;
      if (!resourceName) throw new AppError('Google did not return the conversion action it created.', 502, 'GOOGLE_API_ERROR');
      action = { resourceName, name, primary: true };
      created = true;
    }
    // A new action starts primary on Google's side; the person's choice (secondary unless they ask) is applied, and then READ BACK from Google: what is saved and shown is what Google
    // says, never what we meant to set. If Google refused the change, or says something else, nothing is saved and sending stays off until it is sorted out - otherwise imported
    // sales could silently become a bidding goal (or double-count a store tag) while the screen says the opposite.
    const wanted = !!makePrimary;
    if (created || action.primary !== wanted) {
      let changeError = null;
      if (action.primary !== wanted) {
        try {
          await mutate('conversionActions', [{ update: { resourceName: action.resourceName, primaryForGoal: wanted }, updateMask: fieldMask('primary_for_goal') }]);
        } catch (err) { changeError = err; logHttpError('[googleConversions] could not change primary_for_goal', err); }
      }
      let actual;
      try {
        const after = await fetchConversionSetup(gaql(headers, customerId));
        const found = after.actions.find((a) => a.resourceName === action.resourceName);
        actual = found ? !!found.primary : undefined;
      } catch (err) { logHttpError('[googleConversions] could not read the conversion action back', err); }
      if (actual === undefined) {
        throw new AppError("Couldn't confirm the conversion action's setting with Google. Nothing was turned on; try again in a moment.", 502, 'GOOGLE_API_ERROR');
      }
      action.primary = actual;
      if (actual !== wanted) {
        // keep what is already saved for this very action truthful
        if (conn.googleConversionAction === action.resourceName) await conn.update({ googleActionPrimary: actual });
        if (changeError && isGoogleRevokedTokenError(changeError)) throw changeError;
        throw new AppError(wanted
          ? 'Google did not make the conversion action primary, so it was not turned on for this store. Check that this login can change conversion settings, then try again.'
          : 'Google would not set the conversion action to secondary, so it was not turned on for this store (it could bid on, or double-count, these sales). Check that this login can change conversion settings, then try again.', 502, 'GOOGLE_API_ERROR');
      }
    }
  } catch (err) {
    if (err instanceof AppError) throw err;
    if (isGoogleRevokedTokenError(err)) await GoogleAdAccount.update({ status: 'revoked' }, { where: { id: account.id } });
    logHttpError('[googleConversions] could not create the conversion action', err);
    throw new AppError('Google would not create the conversion action. Check that this login can change conversion settings, then try again.', 502, 'GOOGLE_API_ERROR');
  }

  await conn.update({ googleAdAccountId: account.id, googleConversionAction: action.resourceName, googleActionName: action.name, googleActionPrimary: !!action.primary });
  // anything that was waiting on this setup can go now
  await StoreOrder.update({ googleNextAttemptAt: null }, { where: { storeConnectionId: conn.id, googleStatus: 'waiting' } });
  return { created, actionName: action.name, primary: !!action.primary, adAccountId: account.id };
};

module.exports = { processDue, setupForStore, buildConversion, ACTION_NAME, MAX_AGE_MS };
