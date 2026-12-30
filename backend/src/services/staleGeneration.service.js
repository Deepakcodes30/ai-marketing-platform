// Generation runs inside the request, so a restart can leave a row 'pending' for ever. Rows untouched for a long time are marked failed.
const { Op } = require('sequelize');
const { Creative, Carousel } = require('../models');

const STALE_MS = 20 * 60 * 1000;
const recoverStale = async (now = Date.now()) => {
  const where = { status: 'pending', updatedAt: { [Op.lt]: new Date(now - STALE_MS) } };
  const values = { status: 'failed', errorMessage: 'Generation was interrupted before it finished. Please try again.' };
  const [[creatives], [carousels]] = await Promise.all([Creative.update(values, { where }), Carousel.update(values, { where })]);
  return { creatives, carousels };
};
const startStaleRecovery = () => {
  const run = () => recoverStale().catch((err) => console.error('[stale-generation]', err.message));
  run();
  setInterval(run, 5 * 60 * 1000).unref();
};
module.exports = { STALE_MS, recoverStale, startStaleRecovery };
