const { logHttpError } = require('../utils/httpErrorLog.util');
const catchAsync = require('../utils/catchAsync.util');
const { success } = require('../utils/apiResponse.util');
const socialAccountService = require('../services/socialAccount.service');
const { captureSnapshotsNow } = require('../services/socialGrowth.service');
const env = require('../config/env');

const list = catchAsync(async (req, res) => {
  const accounts = await socialAccountService.listAccounts(req.params.organizationId, req.user.id);
  return success(res, { accounts });
});

// The connect options (Facebook Pages, Instagram directly, later TikTok, LinkedIn ...) and whether this server has the keys for each.
const listProviders = catchAsync(async (req, res) => {
  const providers = await socialAccountService.listProviders(req.params.organizationId, req.user.id);
  return success(res, { providers });
});

// ?provider=meta (default, as before) | instagram | ...
const getConnectUrl = catchAsync(async (req, res) => {
  const provider = typeof req.query.provider === 'string' && req.query.provider ? req.query.provider : 'meta';
  const url = await socialAccountService.buildAuthUrl(req.params.organizationId, req.user.id, provider);
  return success(res, { url });
});

// What to tell the person when a connection fails. Our own errors already say it; for a failed call to Meta or Instagram,
// axios only says "Request failed with status code 400", so use the reason the provider gave (Meta: error.message,
// Instagram's token endpoint: error_message).
const reasonOf = (err) => {
  const body = err && err.response && err.response.data;
  const fromProvider = body && ((body.error && body.error.message) || body.error_message || (typeof body.error === 'string' && body.error_description) || null);
  return fromProvider || (err && err.message) || 'The connection could not be completed. Please try again.';
};

// The provider (Meta, Instagram ...) calls this directly (the user's browser is redirected here after
// consenting) - it can't carry our normal Authorization header, which is
// exactly why the signed state param exists: it's how we know which
// workspace/user initiated this.
const callback = catchAsync(async (req, res) => {
  const { code, state, error, error_description: errorDescription } = req.query;

  if (error) {
    return res.redirect(
      `${env.clientUrl}/settings/accounts?view=social&error=${encodeURIComponent(errorDescription || error)}`
    );
  }

  try {
    const { organizationId, notices } = await socialAccountService.handleCallback(req.params.provider, code, state);
    // notices: things worth telling the person after a successful connect (for example "no Instagram account is linked")
    const notice = notices && notices.length ? `&notice=${encodeURIComponent(notices.join(' '))}` : '';
    return res.redirect(`${env.clientUrl}/settings/accounts?view=social&connected=1&org=${organizationId}${notice}`);
  } catch (err) {
    logHttpError('[socialAccount] callback failed:', err);
    return res.redirect(`${env.clientUrl}/settings/accounts?view=social&error=${encodeURIComponent(reasonOf(err))}`);
  }
});

const pause = catchAsync(async (req, res) => {
  const account = await socialAccountService.pauseAccount(req.params.organizationId, req.user.id, req.params.accountId);
  return success(res, { account });
});

const resume = catchAsync(async (req, res) => {
  const account = await socialAccountService.resumeAccount(req.params.organizationId, req.user.id, req.params.accountId);
  return success(res, { account });
});

const remove = catchAsync(async (req, res) => {
  await socialAccountService.disconnectAccount(req.params.organizationId, req.user.id, req.params.accountId);
  return success(res, { message: 'Account disconnected.' });
});

const captureSnapshots = catchAsync(async (req, res) => {
  const result = await captureSnapshotsNow(req.params.organizationId, req.user.id);
  return success(res, result);
});

module.exports = { list, listProviders, getConnectUrl, callback, pause, resume, remove, captureSnapshots };
