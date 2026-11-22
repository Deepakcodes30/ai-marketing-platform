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

const getConnectUrl = catchAsync(async (req, res) => {
  const url = await socialAccountService.buildAuthUrl(req.params.organizationId, req.user.id);
  return success(res, { url });
});

// Meta calls this directly (the user's browser is redirected here after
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
    const { organizationId } = await socialAccountService.handleCallback(code, state);
    return res.redirect(`${env.clientUrl}/settings/accounts?view=social&connected=1&org=${organizationId}`);
  } catch (err) {
    logHttpError('[socialAccount] callback failed:', err);
    return res.redirect(`${env.clientUrl}/settings/accounts?view=social&error=${encodeURIComponent(err.message)}`);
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

module.exports = { list, getConnectUrl, callback, pause, resume, remove, captureSnapshots };
