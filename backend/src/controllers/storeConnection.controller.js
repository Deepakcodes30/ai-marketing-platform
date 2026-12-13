const catchAsync = require('../utils/catchAsync.util');
const { success } = require('../utils/apiResponse.util');
const svc = require('../services/storeConnections.service');
const privacy = require('../services/storePrivacy.service');
const env = require('../config/env');

const list = catchAsync(async (req, res) => success(res, await svc.list(req.params.organizationId, req.user.id)));

const connectUrl = catchAsync(async (req, res) => {
  const url = await svc.buildConnectUrl(req.params.organizationId, req.user.id, req.query.provider, req.query.shop);
  return success(res, { url });
});

// Public - the store sends the person's browser here, so there is no login header to check; the signed one-use state is the credential.
const callback = catchAsync(async (req, res) => {
  const back = `${env.clientUrl}/settings/accounts?view=stores`;
  if (req.query.error) return res.redirect(`${back}&error=${encodeURIComponent('The store did not approve the connection.')}`);
  try {
    await svc.handleCallback(req.params.provider, req.query);
    return res.redirect(`${back}&connected=1`);
  } catch (err) {
    // only a message we wrote is shown; an unexpected failure (a database or network error) must not put its internals in a web address
    const shown = err && err.statusCode && err.statusCode < 500 ? err.message : (err && err.code === 'STORE_PROVIDER_ERROR' ? err.message : 'Something went wrong connecting the store. Please try again.');
    return res.redirect(`${back}&error=${encodeURIComponent(shown)}`);
  }
});

const setSending = catchAsync(async (req, res) => success(res, { connection: await svc.setSendToMeta(req.params.organizationId, req.user.id, req.params.connectionId, req.body.sendToMeta, { confirmed: req.body.confirmed }) }));
const setGoogleSending = catchAsync(async (req, res) => success(res, { connection: await svc.setSendToGoogle(req.params.organizationId, req.user.id, req.params.connectionId, req.body.sendToGoogle, { confirmed: req.body.confirmed }) }));
const setupMeta = catchAsync(async (req, res) => success(res, { connection: await svc.setupMeta(req.params.organizationId, req.user.id, req.params.connectionId, req.body) }));
const setupGoogle = catchAsync(async (req, res) => success(res, await svc.setupGoogle(req.params.organizationId, req.user.id, req.params.connectionId, req.body)));
const disconnect = catchAsync(async (req, res) => success(res, { connection: await svc.disconnect(req.params.organizationId, req.user.id, req.params.connectionId) }));

// Not authenticated by a user: the store's signature on the exact bytes it sent is the credential. Answers 200 fast; 401 only for a bad signature.
const webhook = catchAsync(async (req, res) => {
  await svc.handleWebhook(req.params.provider, req.body, req.headers);
  return res.status(200).json({ success: true });
});

const privacyList = catchAsync(async (req, res) => success(res, { requests: await privacy.list(req.params.organizationId, req.user.id) }));
// The shopper's data, as a file the owner saves (it is never in the webhook's answer, and never in a list).
const privacyDownload = catchAsync(async (req, res) => {
  const data = await privacy.download(req.params.organizationId, req.user.id, req.params.requestId);
  res.setHeader('Content-Disposition', `attachment; filename="shopper-data-${Number(req.params.requestId)}.json"`);
  res.setHeader('Cache-Control', 'no-store');
  return success(res, { data });
});

module.exports = { privacyList, privacyDownload, setupMeta, list, connectUrl, callback, setSending, setGoogleSending, setupGoogle, disconnect, webhook };
