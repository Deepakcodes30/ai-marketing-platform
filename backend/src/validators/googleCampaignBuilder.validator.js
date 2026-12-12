const Joi = require('joi');
const { GOALS, STRATEGIES } = require('../services/googleBidding.service');
const { GOAL_TYPES } = require('../services/googleConversionSetup.service');
const { MODES, PRESENCE } = require('../services/googleLocation.service');

const generateDraftSchema = Joi.object({
  adAccountId: Joi.number().integer().required(),
  campaignPlanId: Joi.number().integer().allow(null, ''),
  // Set when the person has seen that the saved plan is out of date and chose to use it as background only.
  reuseOutdatedPlan: Joi.boolean().default(false),
  goalDescription: Joi.string().min(5).max(1000).required(),
  budgetAmount: Joi.number().positive().required(),
  // Typed by a person, with or without https://. Cleaned and checked by the service (utils/destinationUrl.util), which says what is wrong in words.
  finalUrl: Joi.string().trim().max(2000).allow(null, ''),
  // A real, enforced stop date - without this, a campaign runs
  // indefinitely once approved and unpaused, exactly the same gap
  // already closed for Meta. At least 2 days out gives real buffer for
  // the time between generating and actually approving a draft.
  endDate: Joi.date()
    .iso()
    .required()
    .custom((value, helpers) => {
      const minDate = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000);
      if (value < minDate) return helpers.error('date.min');
      return value;
    })
    .messages({ 'date.min': 'The end date must be at least 2 days from now.' }),
  // ISO 639-1-style code (e.g. "en", "hi", "es") - resolved to a real
  // Google language constant at approval time. Defaults to English,
  // but this is a genuine, meaningful choice for multi-lingual markets,
  // not a silent, unconfigurable default.
  language: Joi.string().lowercase().min(2).max(5).default('en'),
  // SEARCH or PERFORMANCE_MAX. Optional: defaults to the chosen plan's
  // recommendation, or SEARCH when there is no plan.
  campaignType: Joi.string().valid('SEARCH', 'PERFORMANCE_MAX'),
  // The advertiser's own EU political advertising self-declaration - Google
  // requires an answer on every API-created campaign (creation fails with
  // FieldError.REQUIRED without one). Deliberately REQUIRED with no default:
  // a legal statement only the advertiser can make, never assumed.
  containsEuPoliticalAdvertising: Joi.boolean().required(),
  // Performance Max only: allow Google to send traffic to pages other than
  // the final URL. Defaults to false - spend goes to the reviewed page.
  allowUrlExpansion: Joi.boolean().default(false),
  // Retail: left out = a Merchant Center linked to the Google Ads account is used when there is one; false = never; an id = the person's own choice.
  useMerchant: Joi.boolean(),
  merchantId: Joi.string().trim().pattern(/^\d{1,20}$/).messages({ 'string.pattern.base': 'A Merchant Center id is a number.' }),
  feedLabel: Joi.string().trim().max(20).allow(''),
  // What this campaign is trying to achieve. REQUIRED with no default: the bidding strategy is chosen from it,
  // and guessing a goal means guessing what the money is for.
  businessGoal: Joi.string().valid(...Object.keys(GOALS)).required(),
  // WHERE the campaign runs: worldwide, countries, states, cities/postal areas, or a radius around an address - plus places to exclude
  // and how people are matched to them. REQUIRED: the organization's country used to be silently assumed. The server re-verifies every
  // place against Google by ID and keeps Google's own names and types, so only the ids (and, for a radius, the address) matter here.
  locationTargeting: Joi.object({
    mode: Joi.string().valid(...Object.keys(MODES)).required(),
    countryCode: Joi.string().length(2),
    targets: Joi.array().items(Joi.object({ id: Joi.alternatives().try(Joi.string().pattern(/^\d+$/), Joi.number().integer().positive()).required() }).unknown(true)).max(50),
    exclusions: Joi.array().items(Joi.object({ id: Joi.alternatives().try(Joi.string().pattern(/^\d+$/), Joi.number().integer().positive()).required() }).unknown(true)).max(50),
    proximities: Joi.array()
      .items(
        Joi.object({
          address: Joi.object({
            streetAddress: Joi.string().allow('').max(120),
            cityName: Joi.string().allow('').max(100),
            provinceCode: Joi.string().allow('').max(10),
            postalCode: Joi.string().allow('').max(20),
            countryCode: Joi.string().length(2).required(),
          }).required(),
          radius: Joi.number().positive().required(),
          radiusUnits: Joi.string().valid('KILOMETERS', 'MILES').required(),
        }).unknown(true)
      )
      .max(20),
    presence: Joi.string().valid(...Object.keys(PRESENCE)).required(),
    // Worldwide spends in every country, so it needs an explicit yes.
    acknowledgeWorldwide: Joi.boolean().when('mode', { is: 'WORLDWIDE', then: Joi.boolean().valid(true).required(), otherwise: Joi.optional() }),
  }).required(),
  // Performance Max asset-group extras. YouTube videos (links or IDs, up to 5), the account's existing audiences as signals, and the asset automations Google turns
  // ON by default for Performance Max (all OFF unless chosen). Refused for Search by the server.
  youtubeVideos: Joi.array().items(Joi.string().trim().max(300)).max(5),
  audienceSignalIds: Joi.array().items(Joi.alternatives().try(Joi.string().pattern(/^\d+$/), Joi.number().integer().positive())).max(10),
  assetAutomation: Joi.object({ textAssetAutomation: Joi.boolean(), enhancedVideoGeneration: Joi.boolean(), imageEnhancement: Joi.boolean() }),
  // AI Max for Search: an explicit choice (default OFF when omitted). Only for Search, and only where the bidding strategy is conversion-based Smart
  // Bidding - the server checks both. Final URL expansion needs text customization.
  aiMax: Joi.object({ enabled: Joi.boolean(), textCustomization: Joi.boolean(), finalUrlExpansion: Joi.boolean() }),
  // Keywords the person wants to target (Search only), one per entry. Optional. They are checked like every other keyword - never trusted -
  // and the AI still proposes a proper list around them.
  seedKeywords: Joi.array().items(Joi.string().trim().max(80)).max(30),
  // The conversion setup the person CONFIRMED: which kind of conversion, and which action(s) in the account the campaign
  // should optimize toward. Required for every goal except Traffic (which has no conversion to optimize for) - without it
  // a campaign silently optimizes toward whatever the account happens to have biddable. Validated against the account's
  // real, current conversion actions server-side.
  conversionGoalType: Joi.string().valid(...Object.keys(GOAL_TYPES)).when('businessGoal', { is: 'TRAFFIC', then: Joi.optional(), otherwise: Joi.required() }),
  conversionActionIds: Joi.array()
    .items(Joi.alternatives().try(Joi.string().pattern(/^\d+$/), Joi.number().integer().positive()))
    .min(1)
    .max(3)
    .when('businessGoal', { is: 'TRAFFIC', then: Joi.optional(), otherwise: Joi.required() }),
  // Optional explicit strategy. Left out, the platform chooses from the goal and the account's real data. Given,
  // it is validated against the same hard prerequisites - never silently replaced.
  biddingStrategy: Joi.string().valid(...Object.keys(STRATEGIES)),
  // Performance Max only. The creatives to use for the landscape (16:9, cropped to 1.91:1) and square (1:1)
  // slots. Leave out and the newest creatives are used by default - and the draft says so.
  landscapeCreativeIds: Joi.array().items(Joi.number().integer().positive()).max(5),
  squareCreativeIds: Joi.array().items(Joi.number().integer().positive()).max(5),
  // Performance Max only. Optional search themes to suggest to Google (hints about likely buyers, never
  // targeting); the AI proposes some too. Cleaned and capped server-side.
  searchThemes: Joi.array().items(Joi.string().max(160)).max(50),
});

// Editing a Performance Max asset group before approval. Everything is optional; whatever is given is
// re-validated against Google's real limits exactly as generated content is.
const updateAssetGroupSchema = Joi.object({
  landscapeCreativeIds: Joi.array().items(Joi.number().integer().positive()).min(1).max(5),
  squareCreativeIds: Joi.array().items(Joi.number().integer().positive()).min(1).max(5),
  headlines: Joi.array().items(Joi.string().max(200)).max(30),
  longHeadlines: Joi.array().items(Joi.string().max(300)).max(15),
  descriptions: Joi.array().items(Joi.string().max(300)).max(15),
  searchThemes: Joi.array().items(Joi.string().max(160)).max(50),
  // Replaces the asset group's videos / audience signals. An empty list clears them. Both are re-checked server-side.
  youtubeVideos: Joi.array().items(Joi.string().trim().max(300)).max(5),
  audienceSignalIds: Joi.array().items(Joi.alternatives().try(Joi.string().pattern(/^\d+$/), Joi.number().integer().positive())).max(10),
  // Where this asset group sends people. Blank puts it back on the business website.
  finalUrl: Joi.string().trim().max(2000).allow(null, ''),
}).min(1);

// Where one Search ad sends people. Blank puts it back on the business website.
const updateAdFinalUrlSchema = Joi.object({ finalUrl: Joi.string().trim().max(2000).allow(null, '').required() });

// Creating a conversion action changes the person's Google Ads ACCOUNT (not just a draft), so the request must carry an explicit
// confirmation. Only goal types that are a page on the website can be created here.
const createConversionActionSchema = Joi.object({
  adAccountId: Joi.number().integer().positive().required(),
  goalType: Joi.string().valid('PURCHASE', 'LEAD', 'SIGN_UP', 'ADD_TO_CART').required(),
  name: Joi.string().trim().max(100),
  // A typical value of one conversion (an average order, an estimated lead value). Optional: leave out and none is set.
  defaultValue: Joi.number().positive().max(1e9),
  // false (default): created as a SECONDARY action, so it affects only the campaign that chooses it. true: a primary action for the
  // whole account - which also steers every campaign still using account-level goals.
  makePrimary: Joi.boolean().default(false),
  confirm: Joi.boolean().valid(true).required(),
});

// A person's edits to the negative keyword plan: accept suggestions, take applied terms out, or add their own. Every term is re-judged
// server-side; a term that would block the campaign's own keywords is refused, and other risks must be acknowledged.
// A person's edits to a saved draft's keywords: add to an ad group, or take one out. Every addition is vetted server-side like a generated keyword.
const updateDraftKeywordsSchema = Joi.object({
  remove: Joi.array().items(Joi.object({ adGroupId: Joi.number().integer().positive().required(), text: Joi.string().max(80).required(), matchType: Joi.string().valid('BROAD', 'PHRASE', 'EXACT') })).max(50),
  add: Joi.array().items(Joi.object({ adGroupId: Joi.number().integer().positive().required(), text: Joi.string().max(200).required(), matchType: Joi.string().valid('BROAD', 'PHRASE', 'EXACT') })).max(20),
}).min(1);

const updateNegativeKeywordsSchema = Joi.object({
  apply: Joi.array().items(Joi.string().max(80)).max(50),
  remove: Joi.array().items(Joi.string().max(80)).max(50),
  add: Joi.array().items(Joi.object({ term: Joi.string().max(80).required(), matchType: Joi.string().valid('PHRASE', 'EXACT') })).max(20),
  acknowledgeRisks: Joi.boolean(),
}).min(1);

// A Search draft's whole sitelink list. Lengths and rules are checked by the service (services/googleSitelinks), which says what is wrong in words; this only bounds the shape.
const text = Joi.string().trim().max(500).allow('', null);
const updateSitelinksSchema = Joi.object({
  sitelinks: Joi.array().items(Joi.object({ linkText: text, description1: text, description2: text, finalUrl: Joi.string().trim().max(2100).allow('', null), kind: Joi.string().max(20).allow('', null) })).max(30).required(),
});

const updateRetailSchema = Joi.object({
  useMerchant: Joi.boolean().valid(false),
  merchantId: Joi.string().trim().pattern(/^\d{1,20}$/).messages({ 'string.pattern.base': 'A Merchant Center id is a number.' }),
  feedLabel: Joi.string().trim().max(20).allow('', null),
}).min(1);

module.exports = { updateRetailSchema, updateSitelinksSchema, updateAdFinalUrlSchema, updateDraftKeywordsSchema, updateNegativeKeywordsSchema, generateDraftSchema, updateAssetGroupSchema, createConversionActionSchema };
