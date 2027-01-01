const catchAsync = require('../utils/catchAsync.util');
const { resolvePrivateAsset } = require('../services/privateAsset.service');

const serve = catchAsync(async (req, res) => {
  const result = await resolvePrivateAsset(req.params.organizationId, req.params.key, req.query.exp, req.query.sig);

  if (result.type === 'redirect') {
    return res.redirect(result.url);
  }
  return res.send(result.buffer);
});

module.exports = { serve };
