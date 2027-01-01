const sharp = require('sharp');
const catchAsync = require('../utils/catchAsync.util');
const { resolvePrivateAsset } = require('../services/privateAsset.service');

const serve = catchAsync(async (req, res) => {
  const result = await resolvePrivateAsset(req.params.organizationId, req.params.key, req.query.exp, req.query.sig);

  if (result.type === 'redirect') {
    return res.redirect(result.url);
  }
  const { format } = await sharp(result.buffer).metadata().catch(() => ({}));
  res.set({ 'Cross-Origin-Resource-Policy': 'cross-origin', 'Cache-Control': 'private, max-age=300', 'Content-Type': ['png', 'jpeg', 'webp'].includes(format) ? `image/${format}` : 'application/octet-stream' });
  return res.send(result.buffer);
});

module.exports = { serve };
