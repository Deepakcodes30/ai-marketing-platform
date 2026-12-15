const Joi = require('joi');

// Meta's real, current special_ad_categories enum - verified against
// Meta's own campaign reference, and kept in sync with the identical,
// independently-defined VALID_SPECIAL_AD_CATEGORIES in
// campaignBuilder.service.js (the actual enforcement lives there; this is
// the first, route-level check). Two real, pre-existing bugs fixed here:
// "SOCIAL_ISSUES_ELECTIONS_POLITICS" was never a real Meta value (no
// "SOCIAL_" prefix on the real one - Meta would have rejected it
// outright as an invalid enum), and CREDIT and ONLINE_GAMBLING_AND_GAMING
// were missing entirely.
const SPECIAL_AD_CATEGORIES = [
  'NONE',
  'HOUSING',
  'EMPLOYMENT',
  'CREDIT',
  'FINANCIAL_PRODUCTS_SERVICES',
  'ISSUES_ELECTIONS_POLITICS',
  'ONLINE_GAMBLING_AND_GAMING',
];

const generateDraftSchema = Joi.object({
  adAccountId: Joi.number().integer().required(),
  // Required, not inferred - closes the "first connected Page" bug: a
  // business with several Pages and several Ad Accounts had no guarantee
  // the right pairing was used. The service layer validates this Page is
  // genuinely usable for the specific ad account, against Meta's own
  // record of that pairing, not just that it's connected to this app.
  pageId: Joi.number().integer().required(),
  campaignPlanId: Joi.number().integer().allow(null, ''),
  // Set when the person has seen that the saved plan is out of date and chose to use it as background only.
  reuseOutdatedPlan: Joi.boolean().default(false),
  goalDescription: Joi.string().min(5).max(1000).required(),
  // The person's budget decision. Both are required and neither is ever changed by the AI.
  // DAILY: budgetAmount is spent per day, shared across all ad sets. LIFETIME: budgetAmount is the total for the whole run.
  budgetType: Joi.string().valid('DAILY', 'LIFETIME').required()
    .messages({ 'any.only': 'Choose a budget type: DAILY or LIFETIME.', 'any.required': 'Choose a budget type: DAILY or LIFETIME.' }),
  budgetAmount: Joi.number().positive().precision(2).required(),
  // A legal/compliance declaration, not a creative choice - Meta requires
  // every campaign to declare this, and under-declaring (e.g. a housing
  // or credit ad marked NONE) is a real policy violation risk. Requiring
  // an explicit answer here means this never gets left to the AI to
  // guess at.
  specialAdCategory: Joi.string()
    .valid(...SPECIAL_AD_CATEGORIES)
    .required()
    .messages({ 'any.only': `specialAdCategory must be one of: ${SPECIAL_AD_CATEGORIES.join(', ')}` }),
  // Meta requires an ad set with a daily_budget and an end_time to run
  // for more than 24 hours - requiring at least 2 days out here gives a
  // real buffer for the time between generating and actually approving
  // a draft, rather than a campaign silently running forever with no
  // stop date at all (the actual gap this closes). A custom validator
  // (not .min() with a precomputed Date) is used deliberately - .min()
  // with a static value would freeze "now" at the moment this module
  // first loads, silently going stale for the entire lifetime of the
  // running server.
  endDate: Joi.date()
    .iso()
    .required()
    .custom((value, helpers) => {
      const minDate = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000);
      if (value < minDate) return helpers.error('date.min');
      return value;
    })
    .messages({ 'date.min': 'The end date must be at least 2 days from now.' }),
  generateFreshCreatives: Joi.boolean(),
  // Catalog sales: left out = the platform uses a catalog when the business has one; false = never; a catalog / product set = the person's own choice.
  useCatalog: Joi.boolean(),
  catalogId: Joi.string().trim().max(64),
  productSetId: Joi.string().trim().max(64),
  // Explicit opt-in, defaulting to false: generating a draft is a cheap,
  // local preview and must never have the side effect of creating a real
  // external Meta asset on its own. Without these, someone could
  // generate ten drafts and end up with real custom audiences on Meta
  // they never asked for and may never approve a campaign for.
  includeRetargeting: Joi.boolean().default(false),
  includeLookalike: Joi.boolean().default(false),
  // How many ads to build in each ad set (1-4). Defaults to 1 so a caller that
  // predates this field gets exactly the structure it always did.
  adsPerAdSet: Joi.number().integer().min(1).max(4), // optional: the AI decides how many ads each ad set has; a value only lowers the limit
  productName: Joi.string().allow(null, ''),
  // Where this campaign's ads send people, for every ad in it. Blank = the business website. Each ad can be given its own link afterwards.
  destinationUrl: Joi.string().trim().max(2000).allow(null, ''),
});

const updateAdSetSchema = Joi.object({
  // This ad set's share of the campaign budget, as a percentage. Money is recalculated from it; the other ad sets adjust to keep the total at 100%.
  allocationPercent: Joi.number().greater(0).max(100).precision(2),
  targeting: Joi.object(),
  // Where this ad set may be shown. Validated against the ad's actual
  // creative in the service - Reels and Stories need vertical creative.
  placement: Joi.string().valid('AUTOMATIC', 'REELS', 'STORY'),
}).min(1);

const updateAdCreativeSchema = Joi.object({
  creativeSourceType: Joi.string().valid('creative', 'carousel', 'video').required(),
  creativeSourceId: Joi.number().integer().required(),
});

const setAdPostSchema = Joi.object({
  platform: Joi.string().valid('facebook', 'instagram').required(),
  postId: Joi.string().trim().max(64).required(),
});

const updateBudgetSchema = Joi.object({
  budgetType: Joi.string().valid('DAILY', 'LIFETIME'),
  budgetAmount: Joi.number().positive().precision(2),
}).min(1);

const updateAdDestinationSchema = Joi.object({ destinationUrl: Joi.string().trim().max(2000).allow(null, '').required() });

const updateAdCardLinksSchema = Joi.object({ links: Joi.array().items(Joi.string().trim().max(2000).allow(null, '')).max(10).required() });
const updateBiddingSchema = Joi.object({
  bidStrategy: Joi.string().valid('HIGHEST_VOLUME', 'COST_TARGET', 'BID_CAP', 'RETURN_TARGET'),
  bidAmount: Joi.number().positive().max(1000000).precision(2).allow(null),
  roasFloor: Joi.number().min(0.1).max(100).precision(2).allow(null),
  attributionWindow: Joi.string().valid('DEFAULT', 'ONE_DAY_CLICK', 'SEVEN_DAY_CLICK', 'SEVEN_DAY_CLICK_ONE_DAY_VIEW').allow(null, ''),
  languages: Joi.array().items(Joi.string().trim().max(40)).max(10),
}).min(1);

const updateCatalogSchema = Joi.object({
  useCatalog: Joi.boolean().valid(false),
  catalogId: Joi.string().trim().max(64),
  productSetId: Joi.string().trim().max(64),
}).min(1);

module.exports = { updateCatalogSchema, updateAdCardLinksSchema, updateBiddingSchema, updateAdDestinationSchema, generateDraftSchema, updateAdSetSchema, updateBudgetSchema, updateAdCreativeSchema, setAdPostSchema, SPECIAL_AD_CATEGORIES };
