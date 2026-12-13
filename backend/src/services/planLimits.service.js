// This is the one place that decides how many products a website-import run is allowed to attempt. A business whose plan states a limit (and whose billing is enforced) gets
// that; anyone else gets the default. Every caller asks here rather than using a number of its own.
const entitlements = require('./entitlements.service');

const DEFAULT_PRODUCT_IMPORT_LIMIT = 5;

// A ceiling that applies no matter what a future plan claims to allow —
// protects against a misconfigured plan (or a bug in the billing lookup)
// triggering an unbounded number of AI calls in one request.
const HARD_MAX_PRODUCT_IMPORT_LIMIT = 20;

const getProductImportLimit = async (organizationId) => {
  const limit = await entitlements.productImportLimit(organizationId, DEFAULT_PRODUCT_IMPORT_LIMIT);
  return Math.min(limit, HARD_MAX_PRODUCT_IMPORT_LIMIT);
};

module.exports = { getProductImportLimit };
