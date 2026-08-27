// This is the one place that decides how many products a website-import
// run is allowed to attempt. Right now every organization gets the same
// default — there's no billing system yet (that's Phase 21 in the
// roadmap). When subscriptions exist, this function is the only thing that
// needs to change: look up the organization's plan and return the right
// number instead of always returning the default. Every caller
// (productWebsiteImport.service.js) already calls this function rather
// than using a hardcoded number, so the swap requires no other changes.

const DEFAULT_PRODUCT_IMPORT_LIMIT = 5;

// A ceiling that applies no matter what a future plan claims to allow —
// protects against a misconfigured plan (or a bug in the billing lookup)
// triggering an unbounded number of AI calls in one request.
const HARD_MAX_PRODUCT_IMPORT_LIMIT = 20;

// eslint-disable-next-line no-unused-vars
const getProductImportLimit = async (organizationId) => {
  const limit = DEFAULT_PRODUCT_IMPORT_LIMIT;
  return Math.min(limit, HARD_MAX_PRODUCT_IMPORT_LIMIT);
};

module.exports = { getProductImportLimit };
