const { logHttpError } = require('../utils/httpErrorLog.util');
const aiLog = require('../utils/aiLog.util');
const axios = require('axios');
const {
  CampaignDraft,
  CampaignDraftAdSet,
  CampaignDraftAd,
  MetaAdAccount,
  CampaignPlan,
  Creative,
  Carousel,
  Video,
  SocialAccount,
  Organization,
  Product,
} = require('../models');
const { assertMembership } = require('./organizationAccess.service');
const { runIdempotent } = require('./idempotency.service');
const { ensureCreated } = require('./metaResumableCreate.service');
const { countryNameToIsoCode } = require('../utils/countryIsoCode.util');
const { cleanDestinationUrl } = require('../utils/destinationUrl.util');
const { hasEventFiredOnPixel } = require('./metaAds.service');
const { chooseOptimization } = require('./metaStrategy');
const { resolveConversionEvent } = require('./conversionEvent');
const { HOOK_TYPES } = require('../validators/adCopy.validator');
const { decrypt } = require('../utils/tokenEncryption.util');
const { buildContext, formatContextAsText } = require('./businessBrain.service');
const { getLatestDnaContext } = require('./creativeDna.service');
const brainVersions = require('./businessBrainVersion.service');
const decisionRecords = require('./aiDecisionRecord.service');
const businessWebsite = require('./businessWebsite.service');
const metaBidding = require('./metaBidding');
const metaBiddingSignals = require('./metaBiddingSignals.service');
const metaLanguages = require('./metaLanguages.service');
const metaCatalog = require('./metaCatalog.service');
const cardLinks = require('./carouselCardLinks.service');
const audienceEvidence = require('./audienceEvidence.service');
const recEvidence = require('./recommendationEvidence.service');
const { buildMetaDecisionRecord, changesSinceProposal, REASONING_KEYS: DECISION_REASONING_KEYS } = require('./decisionRecord/meta');
const { sanitizeReasoning } = require('./decisionRecord/shared');
const learningLoop = require('./learning.service');
const { generateCreative } = require('./creativeGeneration.service');
const { parseAiJson } = require('../utils/parseAiJson.util');
const aiProvider = require('./ai');
const adAssets = require('./adAssetSelection.service');
const creativeProfiles = require('./creativeAssetProfile.service');
const planFreshness = require('./planFreshness.service');
// how many assets of each type the AI is shown (best fit first)
const ASSETS_OFFERED_PER_TYPE = 12;
const { allocateBudget, rebalance } = require('../utils/budgetAllocation.util');
const env = require('../config/env');
const AppError = require('../errors/AppError');
const assetGate = require('./assetGate.service');

const EDITOR_ROLES = ['owner', 'admin', 'editor'];
const MARKETING_BASE = `https://graph.facebook.com/${env.meta.marketingApiVersion}`;

// OUTCOME_APP_PROMOTION deliberately excluded: it needs an app ID, an app
// store URL, and SDK-reported install/in-app events, none of which this
// platform collects anywhere. Rather than let the AI pick it and send
// Meta a promoted_object built from data that doesn't exist, it's simply
// not offered - a real scope boundary, not an oversight.
const VALID_OBJECTIVES = ['OUTCOME_AWARENESS', 'OUTCOME_TRAFFIC', 'OUTCOME_ENGAGEMENT', 'OUTCOME_LEADS', 'OUTCOME_SALES'];
const VALID_CTA_TYPES = ['SHOP_NOW', 'LEARN_MORE', 'SIGN_UP', 'DOWNLOAD', 'BOOK_NOW', 'CONTACT_US', 'SUBSCRIBE', 'GET_OFFER'];

// The deterministic mapping engine. Every technical field Meta actually
// requires - optimization_goal, billing_event, and the shape of
// promoted_object - is fully determined by the objective alone, verified
// against Meta's own current documentation (the ODAX destination-type and
// dynamic-creative reference pages) rather than left for the AI to invent
// per ad set. The AI decides WHICH of these five business goals fits the
// business; this function decides the Meta-specific syntax that goal
// requires. There is exactly one entry per objective, and every ad set in
// a campaign shares it - real advertisers don't mix optimization
// strategies within one campaign, and this app doesn't either.
//
//   OUTCOME_AWARENESS  -> REACH: put the ad in front of as many people as
//     possible. No pixel needed - it uses the connected Page.
//   OUTCOME_TRAFFIC    -> LINK_CLICKS: drive clicks to the website. No
//     pixel needed.
//   OUTCOME_ENGAGEMENT -> POST_ENGAGEMENT: likes, comments, shares and
//     saves on the ad itself. No pixel needed.
//   OUTCOME_LEADS      -> OFFSITE_CONVERSIONS against a LEAD pixel event:
//     a real website form submission Meta can actually optimize toward,
//     not a vague "get inquiries" goal with nothing to measure it by.
//   OUTCOME_SALES      -> OFFSITE_CONVERSIONS against a PURCHASE pixel
//     event - the one combination the previous code already got right,
//     now made explicit and applied consistently rather than being one
//     AI-guessable case among many.
//
// billing_event is IMPRESSIONS for all five - the modern, Meta-recommended
// oCPM approach (bid toward an action, pay per impression) rather than the
// legacy pattern of billing on the action itself.
// For OUTCOME_LEADS only - a small, pre-approved menu of real Meta
// standard events (verified against Meta's own Pixel API reference,
// every value here a genuine, accepted custom_event_type), not an open
// choice. OUTCOME_SALES stays unambiguous at PURCHASE; for Leads,
// different businesses genuinely mean different things by "a lead" - a
// booking, a contact form, a signup - and the AI (given the real
// business context already in this prompt) recommends which ONE of
// these fits, with the backend then validating that recommendation
// against this specific ad account's real pixel history before trusting
// it (see assertLeadEventType below).
const LEAD_EVENT_OPTIONS = {
  LEAD: 'A generic lead form or inquiry submission - the safe default when nothing more specific fits',
  CONTACT: 'The visitor contacts the business directly - phone, SMS, email, or chat',
  SCHEDULE: 'The visitor books an appointment or reservation to visit a location',
  SUBMIT_APPLICATION: 'The visitor applies for something - a job, a loan, a program, membership',
  COMPLETE_REGISTRATION: 'The visitor completes a registration or signup form',
};

const META_CONFIG_BY_OBJECTIVE = {
  OUTCOME_AWARENESS: { optimizationGoal: 'REACH', billingEvent: 'IMPRESSIONS', needsPixel: false, pixelEventType: null },
  OUTCOME_TRAFFIC: { optimizationGoal: 'LINK_CLICKS', billingEvent: 'IMPRESSIONS', needsPixel: false, pixelEventType: null },
  OUTCOME_ENGAGEMENT: { optimizationGoal: 'POST_ENGAGEMENT', billingEvent: 'IMPRESSIONS', needsPixel: false, pixelEventType: null },
  OUTCOME_LEADS: { optimizationGoal: 'OFFSITE_CONVERSIONS', billingEvent: 'IMPRESSIONS', needsPixel: true, pixelEventType: 'LEAD' },
  OUTCOME_SALES: { optimizationGoal: 'OFFSITE_CONVERSIONS', billingEvent: 'IMPRESSIONS', needsPixel: true, pixelEventType: 'PURCHASE' },
};

const getMetaConfigForObjective = (objective) => {
  const config = META_CONFIG_BY_OBJECTIVE[objective];
  if (!config) {
    // Defensive only - VALID_OBJECTIVES is checked before this is ever
    // called, so reaching here means the two lists have drifted apart.
    throw new AppError(`No deterministic Meta configuration exists for objective "${objective}".`, 500, 'INTERNAL_ERROR');
  }
  return config;
};

// A second, independent layer of defense on top of the deterministic
// picker above: the full allowlist of every optimization_goal Meta itself
// documents as compatible with each objective, taken row-by-row from
// Meta's own ODAX objective-mapping reference
// (developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-campaign-group#odax-mapping),
// not just the single default getMetaConfigForObjective picks. Rows tied
// to destinations this app never builds - Messenger, WhatsApp, phone
// call, native app installs - are deliberately left out; every ad this
// platform creates points at a website or the ad itself, never those
// destinations, so an optimization_goal that only makes sense for one of
// them isn't a real possibility here to begin with, not an oversight.
//
// getMetaConfigForObjective decides the ONE combination this app actually
// sends; this matrix is what validateMetaCampaignConfig below checks that
// choice against, right before the real Meta API call, so a bug in the
// picker - not just a bad AI response - is also caught before it reaches
// Meta. requiredPromotedObjectFields is keyed by optimization_goal, not
// objective, because the real requirement follows the goal: OFFSITE_
// CONVERSIONS always needs a pixel, wherever it's used, and PAGE-based
// goals always need page_id, wherever they're used.
const META_CAMPAIGN_RULES = {
  OUTCOME_AWARENESS: {
    allowedOptimizationGoals: ['REACH', 'IMPRESSIONS', 'AD_RECALL_LIFT', 'THRUPLAY', 'TWO_SECOND_CONTINUOUS_VIDEO_VIEWS'],
    allowedBillingEvents: ['IMPRESSIONS'],
  },
  OUTCOME_TRAFFIC: {
    allowedOptimizationGoals: ['LINK_CLICKS', 'LANDING_PAGE_VIEWS', 'REACH', 'IMPRESSIONS'],
    allowedBillingEvents: ['IMPRESSIONS'],
  },
  OUTCOME_ENGAGEMENT: {
    // Two real, Meta-documented tracks under this one objective: plain
    // on-post/on-video engagement (no pixel), or pixel-tracked engagement
    // toward an actual conversion event. Both are genuinely valid: this
    // app's deterministic default uses the first.
    allowedOptimizationGoals: [
      'POST_ENGAGEMENT', 'REACH', 'IMPRESSIONS', 'THRUPLAY', 'TWO_SECOND_CONTINUOUS_VIDEO_VIEWS',
      'OFFSITE_CONVERSIONS', 'LINK_CLICKS', 'LANDING_PAGE_VIEWS',
    ],
    allowedBillingEvents: ['IMPRESSIONS'],
  },
  OUTCOME_LEADS: {
    // Two real, Meta-documented tracks: native on-Meta Lead Ads forms
    // (LEAD_GENERATION/QUALITY_LEAD, page-based, no pixel), or a real
    // website lead form tracked by a pixel LEAD event. This app builds
    // the second - it has no Lead Ads form-creation flow - but the first
    // is a genuine Meta-valid combination the matrix still recognizes.
    allowedOptimizationGoals: ['OFFSITE_CONVERSIONS', 'LINK_CLICKS', 'REACH', 'LANDING_PAGE_VIEWS', 'IMPRESSIONS', 'LEAD_GENERATION', 'QUALITY_LEAD'],
    allowedBillingEvents: ['IMPRESSIONS'],
  },
  OUTCOME_SALES: {
    // Meta's documented OUTCOME_SALES rows outside this one are all tied
    // to Messenger or phone-call destinations this app doesn't build;
    // OFFSITE_CONVERSIONS against a website pixel is the only genuine
    // website-sales combination, not an artificially narrowed list.
    // VALUE is the same pixel purchase event optimised for what the purchases are worth, which is what a return target (minimum ROAS) bids on.
    allowedOptimizationGoals: ['OFFSITE_CONVERSIONS', 'VALUE'],
    allowedBillingEvents: ['IMPRESSIONS'],
  },
};

// requiredPromotedObjectFields, keyed by optimization_goal: the real
// Meta requirement follows the goal itself, not which objective it's
// nested under.
const PROMOTED_OBJECT_FIELDS_BY_OPTIMIZATION_GOAL = {
  OFFSITE_CONVERSIONS: ['pixel_id', 'custom_event_type'],
  VALUE: ['pixel_id', 'custom_event_type'],
  LEAD_GENERATION: ['page_id'],
  QUALITY_LEAD: ['page_id'],
  PAGE_LIKES: ['page_id'],
};
// Every optimization_goal not listed above (REACH, IMPRESSIONS,
// LINK_CLICKS, LANDING_PAGE_VIEWS, POST_ENGAGEMENT, AD_RECALL_LIFT,
// THRUPLAY, TWO_SECOND_CONTINUOUS_VIDEO_VIEWS) is Meta-documented with no
// strictly required promoted_object field; this app still sends page_id
// for these as a matter of its own consistency, not because Meta demands
// it, so the validator below doesn't fail a real, correct request over
// that field being merely present but not required.

// The hard backstop: given the exact objective, optimization_goal,
// billing_event and promoted_object this app is about to send Meta,
// reject the whole thing outright if any piece falls outside what
// META_CAMPAIGN_RULES documents as genuinely valid - regardless of
// whether that combination came from getMetaConfigForObjective, a future
// code path, or anywhere else. This is deliberately called right before
// the real campaign/ad set API calls in approveDraftInternal, as close to
// the actual network request as the code gets, so nothing sent to Meta
// can bypass it.
const validateMetaCampaignConfig = (objective, optimizationGoal, billingEvent, promotedObject) => {
  const rules = META_CAMPAIGN_RULES[objective];
  if (!rules) {
    throw new AppError(`"${objective}" has no entry in META_CAMPAIGN_RULES - refusing to send an unvalidated configuration to Meta.`, 500, 'INTERNAL_ERROR');
  }
  if (!rules.allowedOptimizationGoals.includes(optimizationGoal)) {
    throw new AppError(
      `optimization_goal "${optimizationGoal}" is not valid for objective "${objective}". Allowed: ${rules.allowedOptimizationGoals.join(', ')}.`,
      500,
      'INTERNAL_ERROR'
    );
  }
  if (!rules.allowedBillingEvents.includes(billingEvent)) {
    throw new AppError(
      `billing_event "${billingEvent}" is not valid for objective "${objective}". Allowed: ${rules.allowedBillingEvents.join(', ')}.`,
      500,
      'INTERNAL_ERROR'
    );
  }
  const requiredFields = PROMOTED_OBJECT_FIELDS_BY_OPTIMIZATION_GOAL[optimizationGoal] || [];
  const missingFields = requiredFields.filter((field) => !promotedObject || promotedObject[field] === undefined || promotedObject[field] === null);
  if (missingFields.length > 0) {
    throw new AppError(
      `optimization_goal "${optimizationGoal}" requires promoted_object field(s) ${missingFields.join(', ')}, which ${missingFields.length > 1 ? 'are' : 'is'} missing.`,
      500,
      'INTERNAL_ERROR'
    );
  }
};

// Meta's real, current special_ad_categories enum - verified against
// Meta's own campaign reference. Two real, pre-existing bugs fixed here:
// "SOCIAL_ISSUES_ELECTIONS_POLITICS" was never a real Meta value (the
// real one has no "SOCIAL_" prefix, and sending it would be rejected
// outright by Meta as an invalid enum), and CREDIT and
// ONLINE_GAMBLING_AND_GAMING were missing entirely, leaving a lending or
// gambling business with no way to correctly declare their category at all.
const VALID_SPECIAL_AD_CATEGORIES = [
  'NONE',
  'HOUSING',
  'EMPLOYMENT',
  'CREDIT',
  'FINANCIAL_PRODUCTS_SERVICES',
  'ISSUES_ELECTIONS_POLITICS',
  'ONLINE_GAMBLING_AND_GAMING',
];

// This is the deterministic enforcement layer the AI's prompt alone can
// never be trusted to guarantee. These restrictions exist because of real
// anti-discrimination law (the Fair Housing Act, the Equal Credit
// Opportunity Act, and the 2019 Meta settlement that created this whole
// mechanism) and a real minimum-age law for gambling advertising - not
// house style, so they're enforced in code, applied unconditionally to
// whatever targeting object reaches them, regardless of whether it came
// from the AI, a manual edit, or anywhere else.
//
// Verified against Meta's own current documentation, and NOT a single
// uniform rule despite how similar these look at a glance - Meta's own
// docs are explicit that they are not:
//
//   HOUSING, EMPLOYMENT, CREDIT, FINANCIAL_PRODUCTS_SERVICES: the real
//   demographic-targeting ban from the settlement - age is fixed to a
//   broad, Meta-applied 18-65+ range (never a custom range), gender must
//   include everyone, and neither detailed-interest targeting nor any
//   custom or lookalike audience is usable. Genuinely the same profile
//   across all four - confirmed directly ("You'll find that the
//   requirements are mostly the same for Credit, Employment, and
//   Housing"), not assumed.
//
//   ISSUES_ELECTIONS_POLITICS: Meta's own reference states this
//   explicitly and repeatedly - "Targeting for ads about social issues,
//   elections or politics are not affected by the special_ad_categories
//   label." Its real compliance mechanism is ad disclosure and advertiser
//   identity verification, not a targeting restriction, so applying the
//   housing/employment restriction here - which the prompt-only version
//   of this feature used to do - was itself incorrect, not just
//   unenforced. Advertiser verification is a manual process on Meta's
//   side this platform has no way to complete, so campaigns under this
//   category still require that to be done directly in Meta Business
//   Suite before they can run.
//
//   ONLINE_GAMBLING_AND_GAMING: a completely different mechanism again -
//   a real minimum age of 18 (a floor, not a fixed range - a campaign can
//   still target narrower within 18+), with no restriction at all on
//   gender, interests, or audiences. Also requires Meta's own prior
//   written authorization for the ad account, which - like advertiser
//   verification above - is a manual approval this platform cannot check
//   or complete on the advertiser's behalf.
const SPECIAL_AD_CATEGORY_RULES = {
  NONE: { restrictsDemographics: false, minAge: null, requiresManualMetaApproval: false },
  HOUSING: { restrictsDemographics: true, minAge: null, requiresManualMetaApproval: false },
  EMPLOYMENT: { restrictsDemographics: true, minAge: null, requiresManualMetaApproval: false },
  CREDIT: { restrictsDemographics: true, minAge: null, requiresManualMetaApproval: false },
  FINANCIAL_PRODUCTS_SERVICES: { restrictsDemographics: true, minAge: null, requiresManualMetaApproval: false },
  ISSUES_ELECTIONS_POLITICS: { restrictsDemographics: false, minAge: null, requiresManualMetaApproval: true },
  ONLINE_GAMBLING_AND_GAMING: { restrictsDemographics: false, minAge: 18, requiresManualMetaApproval: true },
};

// The actual enforcement: given a category and a targeting object from
// ANY source - the AI, a manual edit via updateAdSet, or anywhere else -
// returns a new, corrected targeting object that can never violate that
// category's real rules, regardless of what was passed in. Never trusts
// the caller to have already gotten it right; this is the one place that
// makes it true.
// Real validation against Meta's own documented reference
// (developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-account/promote_pages),
// not an invented check: GET /act_<AD_ACCOUNT_ID>/promote_pages returns
// the actual, current set of Pages this SPECIFIC ad account is genuinely
// permitted to advertise as. A Page being connected to this app at all is
// not enough - an organization can have several Pages and several Ad
// Accounts, and nothing about "this org has a connected Page" guarantees
// any given Page/Ad-Account pair is actually compatible on Meta's side
// (different Business Manager, no cross-business permission granted,
// etc). This is the real, Meta-side source of truth for that pairing.
const getEligiblePageIdsForAdAccount = async (metaAdAccountId, accessToken) => {
  const response = await axios.get(`${MARKETING_BASE}/${metaAdAccountId}/promote_pages`, {
    params: { fields: 'id', access_token: accessToken },
  });
  return new Set((response.data.data || []).map((p) => p.id));
};

// The hard gate used both when a page is first selected and, as
// defense-in-depth, again immediately before it's actually used to
// create real ads - the same pairing could become invalid between
// generation and approval (the Page's access revoked from the Business
// Manager, the ad account's permissions changed, etc), so this is
// re-checked at the point it matters, not trusted from earlier.
const assertPageEligibleForAdAccount = async (metaAdAccountId, accessToken, platformAccountId) => {
  const eligiblePageIds = await getEligiblePageIdsForAdAccount(metaAdAccountId, accessToken);
  if (!eligiblePageIds.has(platformAccountId)) {
    throw new AppError(
      "This Page is not available for this ad account - Meta only allows a Page to be used for ads from an ad account it's actually connected to (usually via a shared Business Manager). Select a different Page that's genuinely connected to this ad account, or choose a different ad account.",
      400,
      'VALIDATION_ERROR'
    );
  }
};

// The real list a person should be choosing from when generating a
// draft: Pages this app has connected AND that Meta itself confirms are
// genuinely usable for the specific ad account selected - never "every
// Page this organization happens to have connected," which is exactly
// the gap that let the wrong Page get used for the wrong ad account.
const listEligiblePages = async (organizationId, userId, adAccountId) => {
  await assertMembership(organizationId, userId);
  const account = await MetaAdAccount.unscoped().findOne({ where: { id: adAccountId, organizationId, status: 'connected' } });
  if (!account) throw new AppError('Ad account not found or not connected.', 404, 'NOT_FOUND');
  const accessToken = decrypt(account.accessToken);

  const eligiblePageIds = await getEligiblePageIdsForAdAccount(account.metaAdAccountId, accessToken);
  const connectedPages = await SocialAccount.findAll({ where: { organizationId, platform: 'facebook', status: 'connected' } });
  return connectedPages.filter((page) => eligiblePageIds.has(page.platformAccountId));
};

const sanitizeTargetingForSpecialAdCategory = (targeting, specialAdCategory) => {
  const rules = SPECIAL_AD_CATEGORY_RULES[specialAdCategory];
  if (!rules) {
    // Defensive only - every real caller validates specialAdCategory
    // against VALID_SPECIAL_AD_CATEGORIES first, so reaching here means
    // that check was skipped somewhere. Fail safe, not open: treat an
    // unrecognized category as maximally restrictive rather than passing
    // whatever targeting was given straight through.
    return { geo_locations: targeting?.geo_locations };
  }

  const sanitized = { ...targeting };

  if (rules.restrictsDemographics) {
    delete sanitized.age_min;
    delete sanitized.age_max;
    delete sanitized.age_range;
    delete sanitized.genders;
    delete sanitized.interests;
    delete sanitized.behaviors;
    delete sanitized.custom_audiences;
    delete sanitized.excluded_custom_audiences;
    delete sanitized.use_lookalike; // this app's own internal marker, resolved to a real lookalike audience later - never valid under these categories
    delete sanitized.flexible_spec;
    delete sanitized.exclusions;
    // Meta requires at least a 15-mile radius and forbids postal/zip-code
    // targeting under these categories; this app's own targeting shape
    // never included postal-code-level fields to begin with, so there is
    // nothing further to strip here, but a radius smaller than the real
    // minimum on a custom location is corrected outright rather than left
    // for Meta to reject.
    if (Array.isArray(sanitized.geo_locations?.custom_locations)) {
      sanitized.geo_locations = {
        ...sanitized.geo_locations,
        custom_locations: sanitized.geo_locations.custom_locations.map((loc) => ({
          ...loc,
          distance_unit: loc.distance_unit || 'mile',
          radius: loc.distance_unit === 'kilometer' ? Math.max(Number(loc.radius) || 0, 24) : Math.max(Number(loc.radius) || 0, 15),
        })),
      };
    }
  }

  if (rules.minAge != null) {
    // A floor, not a fixed value - raises a too-low or missing minimum up
    // to the real legal floor, but never overrides a business's own
    // choice to target an older audience than the minimum requires.
    sanitized.age_min = Math.max(Number(sanitized.age_min) || 0, rules.minAge);
  }

  return sanitized;
};

// ---------------------------------------------------------------------
// Creative formats and placements.
//
// IMAGE, CAROUSEL and VIDEO are real creative STRUCTURES on Meta, each its
// own shape inside object_story_spec: a single image is `link_data` with a
// `picture`, a carousel is `link_data` with `child_attachments`, and a
// video is `video_data` with a `video_id` and a thumbnail (Meta rejects a
// video_id placed inside link_data outright, error subcode 1443050).
//
// REELS and STORY are NOT creative structures. They're PLACEMENTS - a
// property of the ad set (targeting.facebook_positions /
// instagram_positions), layered on top of a vertical video or image
// creative. Verified against Meta's placement-targeting reference:
//   facebook_positions: ... story, facebook_reels, ...
//   instagram_positions: ... story, reels, ...
// with one hard, documented rule: Facebook `story` can't be selected on its
// own - it requires Facebook feed or Instagram story alongside it. STORY
// below includes Instagram story, which satisfies that.
// ---------------------------------------------------------------------
const AD_PLACEMENTS = ['AUTOMATIC', 'REELS', 'STORY'];

const PLACEMENT_TARGETING = {
  AUTOMATIC: {}, // no restriction - Meta's Advantage+ placements choose where the ad fits
  REELS: {
    publisher_platforms: ['facebook', 'instagram'],
    facebook_positions: ['facebook_reels'],
    instagram_positions: ['reels'],
  },
  STORY: {
    publisher_platforms: ['facebook', 'instagram'],
    facebook_positions: ['story'],
    instagram_positions: ['story'],
  },
};

// Placement is owned by the ad set's `placement` field, never by whatever
// raw targeting object the AI or a manual edit supplies - same principle as
// every other Meta-syntax decision in this file: the AI picks the strategy,
// code writes the Meta fields. Any of these arriving inside `targeting` is
// discarded, then the real ones are applied from `placement`.
const PLACEMENT_TARGETING_KEYS = [
  'publisher_platforms',
  'facebook_positions',
  'instagram_positions',
  'audience_network_positions',
  'messenger_positions',
  'threads_positions',
  'device_platforms',
];
const stripPlacementKeys = (targeting) => {
  const cleaned = { ...(targeting || {}) };
  for (const key of PLACEMENT_TARGETING_KEYS) delete cleaned[key];
  return cleaned;
};
const applyPlacementTargeting = (targeting, placement) => ({
  ...stripPlacementKeys(targeting),
  ...(PLACEMENT_TARGETING[placement] || {}), // an unrecognized placement fails safe to no restriction, never to something arbitrary
});

// What orientation an asset genuinely is. Videos: the slideshow pipeline
// renders square (1080x1080) and the AI reel pipeline renders vertical
// (1080x1920) - both confirmed against the real pipeline output. Images
// carry their own stored aspectRatio. Carousels are square cards and are
// never a vertical-placement creative.
const getAssetAspect = async (organizationId, sourceType, sourceId) => {
  if (sourceType === 'video') {
    const video = await Video.findOne({ where: { id: sourceId, organizationId } });
    if (!video) return null;
    return video.generationMethod === 'ai_reel' ? '9:16' : '1:1';
  }
  if (sourceType === 'creative') {
    const creative = await Creative.findOne({ where: { id: sourceId, organizationId } });
    return creative?.aspectRatio || null;
  }
  if (sourceType === 'carousel') return 'carousel';
  return null;
};

const resolveAdAssets = async (organizationId, ads) =>
  Promise.all(
    (ads || []).map(async (ad) => ({
      adName: ad.name,
      // an existing Facebook/Instagram post is its own kind of ad: it runs as it is, on automatic placements
      sourceType: ad.existingPost ? 'post' : ad.creativeSourceType,
      aspect: ad.existingPost ? null : await getAssetAspect(organizationId, ad.creativeSourceType, ad.creativeSourceId),
    }))
  );

// The compatibility matrix. Returns a list of plain-language problems;
// empty means the placement is valid for every ad in the ad set.
//   AUTOMATIC: anything works.
//   REELS: vertical (9:16) video only.
//   STORY: vertical (9:16) video or image - never a carousel.
const checkPlacementCompatibility = (placement, assets) => {
  if (!placement || placement === 'AUTOMATIC') return [];
  const problems = [];
  for (const asset of assets) {
    if (asset.sourceType === 'post') {
      problems.push(`Ad "${asset.adName}" uses an existing post, which can only run on automatic placements.`);
      continue;
    }
    const isVertical = asset.aspect === '9:16';
    if (placement === 'REELS' && !(asset.sourceType === 'video' && isVertical)) {
      problems.push(`Ad "${asset.adName}" isn't a vertical (9:16) video, which Reels requires.`);
    }
    if (placement === 'STORY' && !((asset.sourceType === 'video' || asset.sourceType === 'creative') && isVertical)) {
      problems.push(`Ad "${asset.adName}" isn't a vertical (9:16) video or image, which Stories requires (carousels aren't supported there).`);
    }
  }
  return problems;
};

// ---------------------------------------------------------------------
// Getting a video into Meta. A hosted URL isn't enough: Meta has to ingest
// it into the ad account's library (POST /act_X/advideos with file_url -
// Meta fetches the file itself), then transcode it asynchronously, and
// rejects a creative that references a video still in progress (the only
// thumbnail available mid-processing is a generic placeholder that would be
// stored permanently on the creative). So: upload, poll status until
// `ready`, then take Meta's own preferred thumbnail.
//
// Runs as a PRE-FLIGHT, before the campaign exists on Meta - processing can
// take minutes, and a timeout halfway through approval would strand a
// paused campaign. The Meta video id is cached on the Video row the moment
// the upload succeeds, so a retry resumes polling rather than re-uploading.
// ---------------------------------------------------------------------
const videoPollConfig = () => ({
  intervalMs: Number(process.env.META_VIDEO_POLL_INTERVAL_MS) || 3000,
  maxAttempts: Number(process.env.META_VIDEO_POLL_MAX_ATTEMPTS) || 15, // ~45s at the default interval
});

// Tolerant of the shapes Meta documents for this field: a nested
// { video_status } object, or a bare string. Anything unrecognized reads as
// "not ready" - never as ready.
const readVideoStatus = (data) => {
  const status = data?.status;
  if (typeof status === 'string') return status;
  return status?.video_status || null;
};

const ensureVideoReadyOnMeta = async ({ video, account, accessToken }) => {
  const actKey = account.metaAdAccountId;
  const cache = video.metaVideos || {};
  const cached = cache[actKey] || {};
  if (cached.ready && cached.videoId && cached.thumbnailUrl) {
    return { videoId: cached.videoId, thumbnailUrl: cached.thumbnailUrl };
  }

  let videoId = cached.videoId;
  if (!videoId) {
    if (!video.videoUrl) {
      throw new AppError(`Video "${video.topic || video.id}" has no hosted file to upload.`, 400, 'VALIDATION_ERROR');
    }
    const upload = await axios.post(`${MARKETING_BASE}/${actKey}/advideos`, null, {
      params: { file_url: video.videoUrl, name: `${video.topic || 'Video'} #${video.id}`.slice(0, 100), access_token: accessToken },
    });
    videoId = upload.data.id;
    // Persisted immediately: if processing outlasts this request, the retry
    // picks up from here instead of uploading the same file again.
    await video.update({ metaVideos: { ...cache, [actKey]: { videoId } } });
  }

  const { intervalMs, maxAttempts } = videoPollConfig();
  let ready = false;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    const statusResponse = await axios.get(`${MARKETING_BASE}/${videoId}`, { params: { fields: 'status', access_token: accessToken } });
    const status = readVideoStatus(statusResponse.data);
    if (status === 'ready') {
      ready = true;
      break;
    }
    if (status === 'error' || status === 'expired') {
      // Unrecoverable for this upload - forget it so a retry uploads fresh.
      await video.update({ metaVideos: { ...cache, [actKey]: {} } });
      throw new AppError(
        `Meta could not process the video "${video.topic || video.id}" (status: ${status}). Re-generate the video or pick a different one.`,
        400,
        'VALIDATION_ERROR'
      );
    }
    if (attempt < maxAttempts) await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
  if (!ready) {
    throw new AppError(
      `Meta is still processing the video "${video.topic || video.id}" - nothing has been created on Meta yet. Wait a minute and approve again; the upload is saved, so it won't start over.`,
      409,
      'VIDEO_STILL_PROCESSING'
    );
  }

  const thumbResponse = await axios.get(`${MARKETING_BASE}/${videoId}/thumbnails`, { params: { access_token: accessToken } });
  const thumbs = thumbResponse.data?.data || [];
  const thumbnailUrl = (thumbs.find((t) => t.is_preferred) || thumbs[0])?.uri;
  if (!thumbnailUrl) {
    throw new AppError(`Meta has no thumbnail for the video "${video.topic || video.id}" yet. Try approving again shortly.`, 409, 'VIDEO_STILL_PROCESSING');
  }
  await video.update({ metaVideos: { ...cache, [actKey]: { videoId, ready: true, thumbnailUrl } } });
  return { videoId, thumbnailUrl };
};

// Several ads per ad set - the structure Meta itself optimizes best (it
// shifts delivery toward whichever ad is working), and the one Creative
// DNA can actually learn from: with one ad per ad set there is nothing to
// compare. Each ad carries strategy-declared tags drawn from CONTROLLED
// vocabularies - free text would never group, and Creative DNA only
// reports a pattern when at least two ads share a value. (This is
// separate ads, not Meta's asset_feed_spec/Dynamic Creative, which is one
// ad Meta recombines and reports only through asset-level breakdowns.)
const MAX_ADS_PER_AD_SET = 4;
const MAX_AD_SETS = 4;
const AD_HOOK_TYPES = HOOK_TYPES;
const AD_ANGLES = {
  problem_solution: 'names a problem the customer has, then shows the product solving it',
  social_proof: 'leads with reviews, popularity, or other customers',
  benefit_led: 'leads with the single clearest benefit',
  urgency_scarcity: 'leads with a real time or stock constraint',
  price_value: 'leads with price or value for money',
  authority_trust: 'leads with expertise, credentials, or reliability',
  lifestyle_aspiration: 'leads with who the customer becomes or the life it enables',
  education_howto: 'teaches something useful, with the product as the answer',
};
const AD_OFFERS = {
  none: 'no specific offer - the ad sells the product itself',
  discount: 'a percentage or amount off',
  free_shipping: 'free shipping or delivery',
  bundle: 'a bundle or multi-buy deal',
  limited_time: 'a time-limited promotion',
  free_trial: 'a free trial or free sample',
  guarantee: 'a money-back or satisfaction guarantee',
};
const cleanTag = (value, allowed) => (typeof value === 'string' && allowed.includes(value) ? value : null);

// Accepts the new `ads` array, or the single `ad` shape older responses
// (and older prompts) used. Exact duplicates - same creative AND same
// copy - are dropped, since two identical ads teach nothing and split the
// budget; the same creative with different copy (a copy test), or
// different creative with the same copy (a visual test), are both kept.
const normalizeAdVariants = (adSetData, maxAds) => {
  const raw = Array.isArray(adSetData?.ads) && adSetData.ads.length ? adSetData.ads : adSetData?.ad ? [adSetData.ad] : [];
  const seen = new Set();
  const variants = [];
  for (const ad of raw) {
    if (!ad || typeof ad !== 'object') continue;
    const key = [ad.creativeSourceType, ad.creativeSourceId, String(ad.headline || '').trim().toLowerCase(), String(ad.primaryText || '').trim().toLowerCase()].join('|');
    if (seen.has(key)) continue;
    seen.add(key);
    variants.push(ad);
    if (variants.length >= maxAds) break;
  }
  return variants;
};

const SYSTEM_PROMPT = `You are building a concrete, launch-ready Meta Ads campaign structure. You will be given the business's real context, a budget, a goal, and a list of REAL, ALREADY-EXISTING creative assets (images/carousels/videos this business has already generated) with their IDs.

Rules:
- "objective" MUST be exactly one of: ${VALID_OBJECTIVES.join(', ')}
- "budgetStrategy" MUST be exactly one of: ABO, CBO. ABO (Ad Set Budget Optimization - a fixed budget per ad set, guaranteed spend on each) fits best when the ad sets test genuinely distinct, hard-to-compare audiences and each deserves a fair, guaranteed shot. CBO (Campaign Budget Optimization / Advantage Campaign Budget - one pooled budget Meta shifts toward whichever ad set is winning) fits best when the ad sets are more like variations Meta can fairly compare against each other and you want the algorithm to find and scale the best one automatically. Default to ABO when genuinely unsure.
- You do NOT choose the budget type or any money amount. The person already chose both (given below as "Budget"): a DAILY budget is an amount spent per day across all ad sets, a LIFETIME budget is one total for the whole run. Your only budget job is to decide how that budget is SHARED between the ad sets, as percentages.
- YOU decide how many ad sets this campaign needs, within the limit given below under "Structure". Use as few as will achieve the goal: one ad set when the audience is one clear group or the budget is small; more only when the audiences are genuinely different AND the budget can fund each one. Never near-duplicates.
- Each ad set's targeting must be a real, valid Meta targeting object shape, e.g. {"geo_locations":{"countries":["IN"]},"age_min":25,"age_max":45,"interests":[{"id":"...", "name":"..."}],"custom_audiences":[{"id":"...", "name":"..."}]} - if a list of real interest options is provided below, use the exact id/name pairs from that list where relevant to broaden and sharpen targeting; if a real retargeting audience is provided below, use its exact id/name pair in custom_audiences for at most one ad set where it genuinely fits the goal; a lookalike option, when available, is set with targeting.use_lookalike: true instead (an internal marker, not a real Meta field) since its real audience id depends on that ad set's own geo_locations and is resolved later; if none are provided or none genuinely fit, omit that field and rely on geo/age/gender only - never invent an interest id or custom audience id that wasn't given to you
- YOU decide how many ads each ad set has, within the limit given below under "Structure": one ad when there is one strong creative or the budget is small; more only when there are genuinely different creatives or messages worth testing against each other.
- Each ad MUST reference one of the provided existing creative asset IDs by sourceType and sourceId - never invent a creative
- "ctaType" MUST be exactly one of: ${VALID_CTA_TYPES.join(', ')}
- Every ad set has an "allocationPercent": its share of the budget as a percentage (e.g. 60 and 40). The percentages should add up to 100. Never write a currency amount anywhere - the platform converts your percentages into exact money itself. Under CBO the percentages are an informational guide; under ABO they decide each ad set's guaranteed spend. Give an ad set a meaningful share (not a token few percent) because Meta enforces a minimum spend per ad set.
- Do NOT decide optimization_goal, billing_event, or promoted_object - those are Meta-specific technical syntax fully determined by the objective you choose, and are filled in deterministically after this response, not by you
- ONLY if you choose "OUTCOME_LEADS" as the objective, also set "leadEventType" to EXACTLY ONE of these real Meta conversion events - pick whichever genuinely matches what this business means by "a lead" from its real context, not a default guess:
${Object.entries(LEAD_EVENT_OPTIONS).map(([key, desc]) => `  - "${key}": ${desc}`).join('\n')}
  For every other objective, omit "leadEventType" entirely (it means nothing outside OUTCOME_LEADS). This recommendation is validated against the ad account's real pixel history before being used - an unrecognized value, or one that's never actually fired on the pixel, falls back to "LEAD".

- BIDDING, all optional. "bidding": {"goal": "HIGHEST_VOLUME" | "COST_TARGET" | "RETURN_TARGET", "why": "one plain sentence"} says what the campaign should AIM for: HIGHEST_VOLUME (the most results the budget can buy - the right choice when the business is new, the budget is small, or you are not sure), COST_TARGET (keep the average cost of a result under control - fits a business that knows what a result is worth and has been advertising for a while), RETURN_TARGET (keep the return on ad spend above a floor - sales campaigns of a shop that already sells steadily online). You NEVER write an amount or a number for it: the platform works it out from this ad account's own past results, and falls back to HIGHEST_VOLUME when there is too little history. If unsure, choose HIGHEST_VOLUME.
- "attributionWindow" (optional, ONLY for OUTCOME_SALES or OUTCOME_LEADS): how long after an ad is seen or clicked a purchase or sign-up still counts for it - one of ${metaBidding.ATTRIBUTION_KEYS.filter((k) => k !== 'DEFAULT').join(', ')}. Short windows fit cheap, quick purchases; 7 days fits considered purchases. Omit it to keep Meta's usual window.
- "languages" (optional): language names to show the ads to, from ${metaLanguages.LANGUAGE_NAMES.join(', ')} - ONLY when the business context clearly says it serves people in particular languages (for example it sells to Hindi speakers, or its website is in Spanish). Never guess from the country alone; omit it otherwise.
- Each ad set has a "placement": "AUTOMATIC" (default - Meta chooses where the ad fits; works for any creative), "REELS" (Facebook + Instagram Reels only), or "STORY" (Facebook + Instagram Stories only). Reels and Stories are full-screen VERTICAL surfaces: choose "REELS" only when that ad set's creative is a vertical (9:16) video, and "STORY" only when it is a vertical (9:16) video or image. Each asset above is labelled with its real orientation. Never choose REELS or STORY for a square or carousel creative - use "AUTOMATIC" there. A vertical video is a good reason to consider REELS or STORY for one ad set, not a requirement.
- Each ad set has an "ads" array. When an ad set has more than one ad, make them genuinely different from each other so the results teach something: vary the message angle, the hook type, and/or the creative - never the same creative with near-identical copy. If only one creative asset exists, vary the copy's angle and hook instead. Never repeat the exact same creative AND copy twice in one ad set.
- Tag every ad with "hookType" (one of: ${AD_HOOK_TYPES.join(', ')}), "angle" (one of: ${Object.keys(AD_ANGLES).join(', ')}) and "offer" (one of: ${Object.keys(AD_OFFERS).join(', ')}). The tags must truthfully describe that ad's actual copy. Angles: ${Object.entries(AD_ANGLES).map(([k, v]) => `${k} = ${v}`).join('; ')}.
- "offer" must be "none" unless the business context above actually states that exact offer. NEVER invent a discount, free shipping, guarantee, trial, or deadline the business has not stated - a made-up offer is a false claim in a real ad.

- Also explain your decisions in "decisionReasoning": one or two plain sentences each for the objective, the audience, the creative and the budget split, and up to 3 real risks. Base every reason ONLY on facts present in the context you were given (the business context, the Creative DNA / lessons, the real audience options, the person's goal and budget). Never cite a number, result or fact that was not given to you, and say plainly when something was a judgement call with little evidence behind it.

Respond with ONLY a JSON object matching exactly this shape:
{
  "name": "string - campaign name",
  "objective": "<one of the objectives above>",
  "leadEventType": "<ONLY if objective is OUTCOME_LEADS - one of the real events listed above; omit this field entirely for every other objective>",
  "budgetStrategy": "ABO or CBO",
  "bidding": { "goal": "HIGHEST_VOLUME, COST_TARGET or RETURN_TARGET", "why": "string" },
  "attributionWindow": "<optional, see above>",
  "languages": ["<optional, see above>"],
  "decisionReasoning": {
    "objectiveWhy": "string - why this objective fits the goal",
    "audienceWhy": "string - why these audiences",
    "creativeWhy": "string - why these creatives, hooks and angles",
    "budgetWhy": "string - why the budget is split this way, and why ABO or CBO",
    "risks": ["string - a real risk of this campaign", "..."]
  },
  "adSets": [
    {
      "name": "string",
      "allocationPercent": number,
      "why": "string - one or two sentences on why THIS audience for this goal, using only facts you were given",
      "targeting": { ...real targeting object... },
      "placement": "AUTOMATIC or REELS or STORY",
      "ads": [
        {
          "name": "string",
          "headline": "string",
          "primaryText": "string",
          "description": "string",
          "ctaType": "<one of the CTA types above>",
          "creativeSourceType": "creative|carousel|video",
          "creativeSourceId": <number, one of the provided existing asset IDs>,
          "hookType": "<one hook type above>",
          "angle": "<one angle above>",
          "offer": "<one offer above>"
        }
      ]
    }
  ]
}`;

// Draft generation only - zero Meta API calls happen here. Everything is
// persisted to our own database and reviewed before any real object is
// created on Meta.

// Genuinely generates NEW creative assets for this campaign, rather than
// requiring the person to have pre-made something in Creative Studio
// first - the actual gap this closes. Reuses the exact same generation
// service Creative Studio and the Content Batch Generator both call, so
// a real product photo is still required (the same deliberate rule that
// keeps generated creative grounded in the real business, not a
// hallucination) - this function just makes fresh generation part of the
// one-click campaign flow instead of a separate manual step.
//
// Calls generateCreative exactly once - it already produces several
// independent candidates per call internally, so looping this would
// multiply real AI image generation calls unnecessarily (confirmed
// directly: a naive 3-call loop against a 3-candidates-per-call service
// produced 9 images, not the intended 3).
// Same real pattern already proven in Content Batch Generator, adapted
// for a campaign's shape (one goal description, not a day-by-day topic).
// An explicit product still wins outright; this only runs when the
// caller genuinely didn't pick one.
// Same modest, deterministic fallback as Content Batch Generator's
// identical mechanism - only used if the real AI decision genuinely
// fails twice in a row, so a campaign creative generation never ends up
// with no product purely because of a transient AI issue.
const keywordFallbackProductMatchForCampaign = (goalDescription, products) => {
  if (!products.length) return null;
  const haystack = goalDescription.toLowerCase();
  const scored = products.map((p) => {
    const words = `${p.name} ${p.category || ''} ${p.usp || ''} ${p.targetAudience || ''}`
      .toLowerCase()
      .split(/\W+/)
      .filter((w) => w.length > 3);
    const score = words.filter((w) => haystack.includes(w)).length;
    return { product: p, score };
  });
  scored.sort((a, b) => b.score - a.score);
  return scored[0].product.name;
};

const requestCampaignProductMatch = async (goalDescription, products, maxTokens) => {
  const raw = await aiProvider.generateText({
    json: true,
    jsonRetry: false, // resolveBestProductForCampaign asks again, with more room
    system:
      'You are deciding which ONE real product from a catalogue is the genuine best fit for an ad campaign\'s goal. Base this on the actual goal description, not just the first or most popular product. Prefer picking the most reasonably-relevant product over declining - a real product photo makes a campaign more effective than a generic one even when the connection isn\'t hyper-literal. Only decline with null when the goal is genuinely unrelated to everything in the catalogue. Respond with ONLY a JSON object: {"bestProductName": "string" | null}',
    prompt: `Campaign goal: ${goalDescription}\n\nReal available products:\n${products
      .map((p) => `- ${p.name}${p.category ? ` (${p.category})` : ''}${p.usp ? `: ${p.usp}` : ''}${p.targetAudience ? ` - for ${p.targetAudience}` : ''}`)
      .join('\n')}`,
    maxTokens,
  });
  const parsed = parseAiJson(raw) || {};
  if (!Object.keys(parsed).length) {
    throw new Error(`Response could not be parsed as JSON (${raw.length} characters).`);
  }
  const normalize = (s) => (typeof s === 'string' ? s.trim().toLowerCase() : '');
  const matchedProduct = products.find((p) => normalize(p.name) === normalize(parsed.bestProductName));
  if (parsed.bestProductName != null && !matchedProduct) {
    throw new Error(`AI named a product that doesn't match any real product in the catalogue: "${parsed.bestProductName}"`);
  }
  return matchedProduct?.name || null;
};

const resolveBestProductForCampaign = async (organizationId, goalDescription) => {
  const products = await Product.findAll({
    where: { organizationId },
    attributes: ['name', 'category', 'usp', 'targetAudience', 'images'],
  }).then((rows) => rows.filter((p) => p.images?.length > 0));
  if (!products.length) return null;
  // Same reasoning as Content Batch Generator's identical fix - with
  // exactly one real candidate there's no genuine decision to make, and
  // asking anyway only risks the AI declining with "none genuinely
  // relate" even when a single-product business would reasonably want
  // that product featured regardless of how directly the campaign goal
  // happens to mention it.
  if (products.length === 1) return products[0].name;

  const baseMaxTokens = 300 + products.length * 100;
  try {
    return await requestCampaignProductMatch(goalDescription, products, baseMaxTokens);
  } catch (firstErr) {
    console.error('[campaignBuilder] product auto-select failed on first attempt, retrying with a larger token budget:', firstErr.message);
    try {
      return await requestCampaignProductMatch(goalDescription, products, baseMaxTokens * 2);
    } catch (secondErr) {
      console.error('[campaignBuilder] product auto-select failed again on retry - falling back to keyword matching:', secondErr.message);
      return keywordFallbackProductMatchForCampaign(goalDescription, products);
    }
  }
};

// Two real steps, not one AI call inventing IDs: first a short, cheap AI
// call suggests plain-language search terms (not campaign copy - things
// like "yoga" or "home cooking"), then each term is looked up against
// Meta's own Targeting Search API to get genuine, currently-valid
// interest IDs with real audience sizes. The campaign-generation AI
// later chooses only from this real, verified list - it never invents
// an interest ID itself.
const generateInterestKeywords = async (goalDescription, businessContext) => {
  const raw = await aiProvider.generateText({
    json: true,
    system:
      'Suggest 5-8 short, broad keyword phrases (2-4 words each) describing interests, hobbies, or categories that a Facebook/Instagram advertiser would search for to find this campaign\'s ideal audience. These are plain search terms for a targeting lookup tool, not ad copy or slogans. Respond with ONLY a JSON object: {"keywords": ["string", ...]}',
    prompt: `Campaign goal: ${goalDescription}\n\nBusiness context:\n${formatContextAsText(businessContext)}`,
    maxTokens: 300,
  });
  const parsed = parseAiJson(raw) || {};
  return Array.isArray(parsed.keywords) ? parsed.keywords.filter((k) => typeof k === 'string' && k.trim()).slice(0, 8) : [];
};

// A single failed keyword lookup (rate limit, transient network issue)
// must never block the whole campaign draft - detailed interest
// targeting is a real enhancement over geo/age/gender alone, not a hard
// requirement, so this degrades gracefully to whatever keywords did
// resolve rather than throwing.
const searchMetaInterests = async (metaAdAccountId, accessToken, keywords) => {
  const seen = new Map();
  for (const keyword of keywords) {
    try {
      const response = await axios.get(`${MARKETING_BASE}/search`, {
        params: { type: 'adinterest', q: keyword, limit: 10, access_token: accessToken },
      });
      for (const item of response.data.data || []) {
        if (!seen.has(item.id)) {
          seen.set(item.id, { id: item.id, name: item.name, audienceSize: item.audience_size_upper_bound || 0 });
        }
      }
    } catch (err) {
      logHttpError(`[campaignBuilder] interest search failed for "${keyword}":`, err);
    }
  }
  return Array.from(seen.values())
    .sort((a, b) => b.audienceSize - a.audienceSize)
    .slice(0, 25);
};


// Real pixel-based retargeting - closes the gap where every campaign
// only ever targeted cold audiences with no way to re-engage people who
// already visited the site. Cached on the ad account and reused across
// every future campaign rather than recreated each time: Meta caps how
// many custom audiences an account can create, and a fresh "all
// visitors" audience per campaign would just be a wasteful duplicate of
// one that already exists and keeps updating its own membership.
// Six real signals this app can build a Custom Audience from, verified
// against Meta's own Audience Rules reference
// (developers.facebook.com/documentation/ads-commerce/marketing-api/audiences/guides/audience-rules):
// a plain event filter for the first four, plus a real `aggregation`
// clause for the value- and frequency-based ones - `{type: "sum", field:
// "value", operator: ">=", value}` for a spend threshold, and `{type:
// "count", operator: ">=", value: "2"}` for "fired more than once" (the
// docs state `field` is required unless the type is "count", exactly the
// shape used here). For ecommerce specifically, a real purchaser or
// high-value-purchaser signal is a far stronger lookalike seed than
// generic visitors - this is the menu the AI chooses from, not a decision
// this app makes for every business the same way.
const LOOKALIKE_SOURCE_TYPES = {
  WEBSITE_VISITORS: { label: 'Website visitors', event: 'PageView' },
  ADD_TO_CART: { label: 'Added to cart', event: 'AddToCart' },
  INITIATED_CHECKOUT: { label: 'Started checkout', event: 'InitiateCheckout' },
  PURCHASERS: { label: 'Purchasers', event: 'Purchase' },
  HIGH_VALUE_PURCHASERS: {
    label: 'High-value purchasers',
    event: 'Purchase',
    // A threshold is inherently business-specific ($50 is high-value for
    // one business, trivial for another) - the AI's recommended
    // threshold (grounded in this business's own real product pricing,
    // already part of its context) is used verbatim here; only its
    // shape (a positive number) is validated, not its judgment.
    buildAggregation: (threshold) => ({ type: 'sum', field: 'value', operator: '>=', value: String(threshold) }),
  },
  REPEAT_PURCHASERS: {
    label: 'Repeat purchasers',
    event: 'Purchase',
    buildAggregation: () => ({ type: 'count', operator: '>=', value: '2' }),
  },
};

// Shared by generation time and approval time (the same defense-in-depth
// principle used throughout this file): an AI response is validated once
// when first stored, but a draft can also be edited after generation via
// updateAdSet, so the stored value is never trusted blindly at the one
// point it's actually used to create a real Meta asset either. An
// unrecognized source type, an out-of-range ratio, or a missing/invalid
// threshold for HIGH_VALUE_PURCHASERS all fall back to the same safe
// default (broad website visitors at the tightest 1% match) rather than
// risking something that could fail - or silently misbehave - on Meta's
// side. `true` (the shape used before this feature existed) is also
// normalized here, so an older draft still resolves to a real choice.
const validateLookalikeSpec = (useLookalike) => {
  const requested = useLookalike === true ? {} : useLookalike || {};
  const sourceType = Object.keys(LOOKALIKE_SOURCE_TYPES).includes(requested.sourceType) ? requested.sourceType : 'WEBSITE_VISITORS';
  const ratio = Number.isInteger(requested.ratio) && requested.ratio >= 1 && requested.ratio <= 10 ? requested.ratio : 1;
  const validated = { sourceType, ratio };
  if (sourceType === 'HIGH_VALUE_PURCHASERS') {
    validated.highValueThreshold = Number(requested.highValueThreshold) > 0 ? Number(requested.highValueThreshold) : 50;
  }
  return validated;
};

const buildAudienceRule = (pixelId, sourceType, highValueThreshold) => {
  const config = LOOKALIKE_SOURCE_TYPES[sourceType];
  const filter = { operator: 'and', filters: [{ field: 'event', operator: 'eq', value: config.event }] };
  const rule = {
    event_sources: [{ id: pixelId, type: 'pixel' }],
    retention_seconds: 180 * 24 * 60 * 60, // Meta's own maximum for pixel-based audiences
    filter,
  };
  if (config.buildAggregation) {
    rule.aggregation = config.buildAggregation(highValueThreshold);
  }
  return { inclusions: { operator: 'or', rules: [rule] } };
};

// Generalizes the single, hardcoded "website visitors" audience into any
// of the six real source types above - built once per source type per ad
// account and cached (sourceAudienceIds), the same reasoning as before:
// Meta caps how many custom audiences an account can create, and
// recreating an identical one per campaign would be wasteful. The
// pre-existing websiteVisitorsAudienceId is checked first for the
// WEBSITE_VISITORS case specifically, so an audience created before this
// richer caching existed is reused rather than orphaned and duplicated.
const getOrCreateSourceAudience = async (account, accessToken, sourceType, highValueThreshold) => {
  const config = LOOKALIKE_SOURCE_TYPES[sourceType];
  if (!config) return null; // defensive only - callers validate sourceType first

  if (sourceType === 'WEBSITE_VISITORS' && account.websiteVisitorsAudienceId) {
    return { id: account.websiteVisitorsAudienceId, name: config.label };
  }
  const cached = account.sourceAudienceIds || {};
  if (cached[sourceType]) {
    return { id: cached[sourceType], name: config.label };
  }

  // The explicitly chosen primaryPixelId, never "whichever pixel this ad
  // account's /adspixels happens to list first" - a serious advertiser
  // can have several (an old website's pixel still installed, the
  // current website's real pixel, even another brand's pixel sharing the
  // same ad account), and building any of these audiences from the wrong
  // one would target entirely the wrong people.
  if (!account.primaryPixelId) return null; // no primary Pixel chosen yet - not an error, just not available

  const audienceResponse = await axios.post(`${MARKETING_BASE}/${account.metaAdAccountId}/customaudiences`, null, {
    params: {
      name: `${config.label} (last 180 days) - auto-managed`,
      subtype: 'WEBSITE',
      rule: JSON.stringify(buildAudienceRule(account.primaryPixelId, sourceType, highValueThreshold)),
      prefill: '1', // backfill from existing pixel history immediately, not just visits going forward
      access_token: accessToken,
    },
  });

  await account.update({ sourceAudienceIds: { ...cached, [sourceType]: audienceResponse.data.id } });
  return { id: audienceResponse.data.id, name: config.label };
};

// Lookalike audiences are country-specific, and Meta requires a source
// audience of at least 100 people to build one from at all - narrower
// signals (high-value or repeat purchasers especially) are naturally
// smaller than broad website visitors, so this real, live check matters
// more here than it did for the single-source version, not less. Checks
// the real, current size first and returns null rather than erroring
// when there simply isn't enough signal yet (expected for a new or
// low-volume business, not a bug). Cached per source type, ratio, and
// country - the "quality" (ratio) is now a real, AI-recommended choice,
// not a hardcoded 1%, so two different ratios from the same source are
// genuinely different Meta audiences, not interchangeable.
const getOrCreateLookalikeAudience = async (account, accessToken, country, sourceType, ratio, highValueThreshold) => {
  const cacheKey = `${sourceType}:${ratio}:${country}`;
  const cached = account.lookalikeAudienceIds || {};
  const label = `${LOOKALIKE_SOURCE_TYPES[sourceType].label} lookalike (${ratio}%) - ${country}`;
  if (cached[cacheKey]) {
    return { id: cached[cacheKey], name: label };
  }

  const sourceAudience = await getOrCreateSourceAudience(account, accessToken, sourceType, highValueThreshold);
  if (!sourceAudience) return null; // no pixel connected at all

  const sizeResponse = await axios.get(`${MARKETING_BASE}/${sourceAudience.id}`, {
    params: { fields: 'approximate_count_lower_bound', access_token: accessToken },
  });
  if ((sizeResponse.data.approximate_count_lower_bound || 0) < 100) {
    // Meta's own hard floor for building a lookalike at all - not enough
    // real history for this specific signal yet, expected for a new
    // business or a narrow signal like high-value purchasers.
    return null;
  }

  const lookalikeResponse = await axios.post(`${MARKETING_BASE}/${account.metaAdAccountId}/customaudiences`, null, {
    params: {
      name: `${label} - auto-managed`,
      subtype: 'LOOKALIKE',
      origin_audience_id: sourceAudience.id,
      lookalike_spec: JSON.stringify({ type: 'similarity', country, ratio: ratio / 100 }),
      access_token: accessToken,
    },
  });

  await account.update({ lookalikeAudienceIds: { ...cached, [cacheKey]: lookalikeResponse.data.id } });
  return { id: lookalikeResponse.data.id, name: label };
};

// Real, currency-specific minimum daily budgets for this exact ad
// account, queried from Meta directly rather than hardcoding a table
// that could be incomplete or wrong for some currencies. Falls back to
// the highest of the four minimums for any billing event this app
// doesn't have an explicit mapping for, to stay conservative/safe rather
// than risk under-validating an event type we don't recognize.
const fetchMinimumDailyBudgets = async (account, accessToken) => {
  const response = await axios.get(`${MARKETING_BASE}/${account.metaAdAccountId}/minimum_budgets`, {
    params: { access_token: accessToken },
  });
  return response.data.data?.[0] || null;
};

const minimumForBillingEvent = (minimums, billingEvent) => {
  if (!minimums) return null;
  const byEvent = {
    IMPRESSIONS: minimums.min_daily_budget_imp,
    LINK_CLICKS: minimums.min_daily_budget_high_freq,
    POST_ENGAGEMENT: minimums.min_daily_budget_high_freq,
    APP_INSTALLS: minimums.min_daily_budget_low_freq,
    OFFER_CLAIMS: minimums.min_daily_budget_low_freq,
    THRUPLAY: minimums.min_daily_budget_video_views,
    VIDEO_VIEWS: minimums.min_daily_budget_video_views,
  };
  const mapped = byEvent[billingEvent];
  if (mapped !== undefined) return mapped;
  return Math.max(
    minimums.min_daily_budget_imp || 0,
    minimums.min_daily_budget_high_freq || 0,
    minimums.min_daily_budget_low_freq || 0,
    minimums.min_daily_budget_video_views || 0
  );
};

// The same minimum-budget rules the draft generator applies, as one pure function so approval can re-apply them: a person can edit an ad set's budget after generation, and a budget
// below Meta's minimum would otherwise only be discovered AFTER the campaign had been created on Meta, leaving it half built. Returns a message, or null if the budgets are fine.
// `minimums` is Meta's minimum_budgets row (smallest currency unit); null means "couldn't be read" and the check is skipped, exactly as at generation time.
const findBudgetProblem = ({ minimums, adSets, budgetStrategy, budgetType, budgetAmount, endDate, currency, now = Date.now() }) => {
  if (!minimums || !adSets.length) return null;
  const scheduledDays = Math.max(1, Math.ceil((new Date(endDate) - now) / (24 * 60 * 60 * 1000)));
  if (budgetStrategy === 'CBO') {
    const minDaily = minimumForBillingEvent(minimums, adSets[0].billingEvent);
    if (!minDaily) return null;
    const required = budgetType === 'LIFETIME' ? minDaily * scheduledDays : minDaily;
    const total = Math.round(Number(budgetAmount ?? adSets.reduce((sum, a) => sum + Number(a.budgetAmount), 0)) * 100);
    return total < required ? `This campaign's total budget of ${(total / 100).toFixed(2)} ${currency} is below Meta's minimum of ${(required / 100).toFixed(2)} ${currency}. Raise the budget, then approve again. Nothing was created on Meta.` : null;
  }
  for (const adSet of adSets) {
    const minDaily = minimumForBillingEvent(minimums, adSet.billingEvent);
    if (!minDaily) continue;
    const required = budgetType === 'LIFETIME' ? minDaily * scheduledDays : minDaily;
    const actual = Math.round(Number(adSet.budgetAmount) * 100);
    if (!(actual >= required)) return `Ad set "${adSet.name}" has a budget of ${Number(adSet.budgetAmount).toFixed(2)} ${currency}, below Meta's minimum of ${(required / 100).toFixed(2)} ${currency}. Raise it, then approve again. Nothing was created on Meta.`;
  }
  return null;
};

// The ad sets' money must never add up to more than the budget the person set (per day for DAILY, in total for LIFETIME). Under CBO the pool is the
// campaign budget itself and the ad-set amounts are only a guide, so nothing is spent from them. Returns a message, or null.
const findAllocationProblem = ({ budgetStrategy, budgetAmount, adSets, currency }) => {
  if (budgetStrategy === 'CBO' || budgetAmount == null) return null;
  const total = Math.round(Number(budgetAmount) * 100);
  const allocated = Math.round(adSets.reduce((sum, a) => sum + Number(a.budgetAmount), 0) * 100);
  return allocated > total
    ? `The ad sets add up to ${(allocated / 100).toFixed(2)} ${currency}, more than the campaign budget of ${(total / 100).toFixed(2)} ${currency}. Nothing was created on Meta. Re-save the budget to recalculate the shares.`
    : null;
};

const generateCreativesForCampaign = async (organizationId, userId, { goalDescription, productName }) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const resolvedProductName = productName || (await resolveBestProductForCampaign(organizationId, goalDescription));
  if (!resolvedProductName) {
    throw new AppError(
      'Generating fresh creatives needs a real product with photos - select one, add photos to a product, or use an existing creative from Creative Studio instead.',
      400,
      'VALIDATION_ERROR'
    );
  }

  const candidates = await generateCreative(organizationId, userId, {
    creativeType: 'ad_creative',
    prompt: `An ad creative for the campaign goal: ${goalDescription}.`,
    productName: resolvedProductName,
  });
  const completed = candidates.filter((c) => c.status === 'completed');
  if (completed.length === 0) {
    throw new AppError('Could not generate any fresh creatives right now. Please try again, or use an existing one from Creative Studio.', 502, 'AI_PROVIDER_ERROR');
  }
  return completed;
};
// The account's own currency is saved when it is connected, together with its name. If it is missing, it is read from Meta now and saved - a budget is in the ACCOUNT's currency,
// so a draft must never show one that was assumed. A currency that still cannot be found refuses the draft (retryable) rather than guessing.
const ensureMetaAccountCurrency = async (adAccount) => {
  if (adAccount.currency) return;
  try {
    const res = await axios.get(`${MARKETING_BASE}/${adAccount.metaAdAccountId}`, { params: { fields: 'currency,name,timezone_name', access_token: decrypt(adAccount.accessToken) }, timeout: 15000 });
    const c = res.data || {};
    if (/^[A-Z]{3}$/.test(String(c.currency || ''))) {
      const fill = { currency: c.currency };
      if (!adAccount.name && c.name) fill.name = c.name;
      if (!adAccount.timezoneName && c.timezone_name) fill.timezoneName = c.timezone_name;
      await adAccount.update(fill);
    }
  } catch (err) {
    logHttpError("[campaignBuilder] could not read the ad account's currency:", err);
  }
  if (!adAccount.currency) {
    throw new AppError("Couldn't read this Meta ad account's currency just now, so the budget can't be shown in the right currency. Try again in a moment.", 502, 'META_API_ERROR');
  }
};

const generateDraftCore = async (organizationId, userId, data, learning = null) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);

  // Defense-in-depth beyond the route's own Joi validation - the same
  // principle as the Meta objective/optimization matrix: a value this
  // consequential is checked again at the point it's actually used, not
  // trusted to have been correctly checked somewhere upstream.
  if (!VALID_SPECIAL_AD_CATEGORIES.includes(data.specialAdCategory)) {
    throw new AppError(`specialAdCategory must be one of: ${VALID_SPECIAL_AD_CATEGORIES.join(', ')}.`, 400, 'VALIDATION_ERROR');
  }

  // The link every ad in this campaign starts with (blank = the business website). Checked now, so a typo is caught before any AI work is paid for.
  const campaignDestination = cleanLinkOrThrow(data.destinationUrl);

  // The most ads one ad set may hold. The AI decides how many it needs; a caller that still sends adsPerAdSet lowers the limit.
  const maxAdsPerAdSet = Math.min(MAX_ADS_PER_AD_SET, Math.max(1, Number.isInteger(data.adsPerAdSet) ? data.adsPerAdSet : MAX_ADS_PER_AD_SET));

  const adAccount = await MetaAdAccount.unscoped().findOne({ where: { id: data.adAccountId, organizationId, status: 'connected' } });
  if (!adAccount) throw new AppError('Ad account not found or not connected.', 404, 'NOT_FOUND');
  await ensureMetaAccountCurrency(adAccount);

  // Closes the real bug this used to have: the Page used to create ads
  // was always whichever connected Facebook Page happened to be found
  // first for the organization, with no relationship at all to the
  // specific ad account actually selected. A business with Pages A, B, C
  // and Ad Accounts X, Y had no guarantee Ad Account X's campaign would
  // use Page A rather than B or C. The Page is now required, explicitly
  // selected, and checked against Meta's own real record of which Pages
  // this specific ad account can actually use.
  const selectedPage = await SocialAccount.unscoped().findOne({
    where: { id: data.pageId, organizationId, platform: 'facebook', status: 'connected' },
  });
  if (!selectedPage) {
    throw new AppError('Selected Facebook Page not found or not connected.', 404, 'NOT_FOUND');
  }
  await assertPageEligibleForAdAccount(adAccount.metaAdAccountId, decrypt(adAccount.accessToken), selectedPage.platformAccountId);

  let plan = null;
  if (data.campaignPlanId) {
    plan = await CampaignPlan.findOne({ where: { id: data.campaignPlanId, organizationId } });
    if (!plan) throw new AppError('That campaign plan was not found in this workspace.', 404, 'NOT_FOUND');
  }
  // A saved plan is only used if it is still true for THIS campaign: same account, currency, budget, goal and the same Business Brain and strategy it was written
  // against. If something material changed the build stops (before any generation is paid for) and the person chooses: make a new plan, or reuse the old one as
  // background only. Reused that way it is shown to the AI as history and is not enforced.
  let planFreshnessRecord = null;
  let planIsHistory = false;
  if (plan) {
    const stamp = await brainVersions.stampFor(organizationId, 'meta');
    planFreshnessRecord = planFreshness.check({
      plan,
      request: { adAccountId: adAccount.id, currency: adAccount.currency, budgetAmount: data.budgetAmount, budgetType: data.budgetType, goalDescription: data.goalDescription },
      versions: { businessBrain: stamp.businessBrainVersion, strategy: stamp.strategyVersion },
    });
    if (planFreshnessRecord.status === 'changed') {
      if (!data.reuseOutdatedPlan) throw new AppError(planFreshness.outOfDateMessage(planFreshnessRecord), 409, 'PLAN_OUT_OF_DATE', planFreshness.outOfDateDetails(planFreshnessRecord));
      planFreshnessRecord.reusedAsHistory = true;
      planIsHistory = true;
    }
  }

  // Real, currency-specific minimums, queried once for this whole draft (before the AI is asked, so how many ad sets the budget can fund is known).
  // Non-critical by design: if this lookup fails, validation is simply skipped here rather than blocking the draft - Meta's own approval-time
  // validation remains the ultimate safety net either way.
  let minimumBudgets = null;
  try {
    minimumBudgets = await fetchMinimumDailyBudgets(adAccount, decrypt(adAccount.accessToken));
  } catch (err) {
    console.error('[campaignBuilder] minimum budget lookup failed, skipping early validation:', err.message);
  }
  // For a lifetime budget, Meta's own real requirement is (daily minimum x number of scheduled days): the campaign-level endDate is shared by every ad set.
  const scheduledDays = Math.max(1, Math.ceil((new Date(data.endDate) - Date.now()) / (24 * 60 * 60 * 1000)));
  // The structure is the AI's decision (how many ad sets, how many ads in each), inside limits the platform enforces: no more ad sets than the budget can fund at Meta's
  // minimum, never more than MAX_AD_SETS, and never more ads per ad set than MAX_ADS_PER_AD_SET (or than a caller that still sends adsPerAdSet asked for).
  const totalDailyMinor = Math.round((data.budgetType === 'LIFETIME' ? Number(data.budgetAmount) / scheduledDays : Number(data.budgetAmount)) * 100);
  const minDailyMinor = minimumBudgets ? minimumForBillingEvent(minimumBudgets, 'IMPRESSIONS') : null;
  const maxAdSets = Math.max(1, Math.min(MAX_AD_SETS, minDailyMinor ? Math.floor(totalDailyMinor / minDailyMinor) : 3));

  // The actual one-click improvement: when requested, generate real,
  // fresh creatives for this specific campaign goal BEFORE gathering the
  // asset pool, so a person with nothing pre-made in Creative Studio
  // still gets a complete campaign in one action, not an error telling
  // them to go make something first.
  let freshCreatives = [];
  if (data.generateFreshCreatives) {
    freshCreatives = await generateCreativesForCampaign(organizationId, userId, {
      goalDescription: data.goalDescription,
      productName: data.productName,
    });
    // the new pictures are described to the ranking right away (it would otherwise learn of them on its next scan)
    for (const c of freshCreatives) await creativeProfiles.refresh('creative', c);
  }

  // Which assets may be used at all, and how well each fits this campaign, is decided by plain rules before the AI sees anything (adAssetSelection): failed or rejected
  // assets, and ones nobody has approved that did not pass their checks, never reach it. It is shown the best-fitting ones, described by what they say and show.
  const [assetSelection, businessContext, dnaContext] = await Promise.all([
    adAssets.assess(organizationId, { productName: data.productName, goalText: data.goalDescription }),
    buildContext(organizationId),
    // the ledger's guidance already includes what the Creative DNA report found; the report on its own is only the fallback
    learning?.text ? Promise.resolve(learning.text) : getLatestDnaContext(organizationId).catch(() => null),
  ]);

  // The exact Business Brain text the AI is about to read is saved as a version (a new one only if it changed), together with the Creative DNA report and strategy in play.
  // This is what lets "why did the AI do this?" be answered later, so a failure here stops the draft rather than leaving a campaign with no provenance.
  const decisionInputs = await brainVersions.snapshotInputs({ organizationId, platform: 'meta', context: businessContext, text: formatContextAsText(businessContext) });

  // Real, valid Meta interest options for this specific campaign goal -
  // genuinely non-critical, so any failure here (a transient AI or
  // network issue) degrades to an empty list rather than blocking the
  // whole draft. A campaign without detailed interests still works
  // (geo/age/gender), just less precisely targeted.
  let realInterests = [];
  let retargetingAudience = null;
  let interestLookupFailed = false;
  try {
    const accessToken = decrypt(adAccount.accessToken);
    const keywords = await generateInterestKeywords(data.goalDescription, businessContext);
    if (keywords.length) {
      realInterests = await searchMetaInterests(adAccount.metaAdAccountId, accessToken, keywords);
    }
    // Only called when the user explicitly asked for retargeting -
    // generating a draft is meant to be a cheap, local preview, and must
    // never have the side effect of creating a real external Meta asset
    // on its own. Without this gate, someone could generate ten drafts
    // and end up with real custom audiences on Meta they never asked for
    // and may never approve a campaign for.
    if (data.includeRetargeting) {
      retargetingAudience = await getOrCreateSourceAudience(adAccount, accessToken, 'WEBSITE_VISITORS');
    }
  } catch (err) {
    interestLookupFailed = true;
    console.error('[campaignBuilder] interest/audience lookup failed, continuing without detailed targeting:', err.message);
  }

  // Per type, so a business with many images still has its videos and carousels considered; best fit first within each.
  // When the person asked for new creatives, the new ones ARE this campaign's creatives: the ads are built from them, not from older pictures that happen to rank higher.
  const freshIds = new Set(freshCreatives.map((c) => c.id));
  const freshEligible = freshIds.size ? assetSelection.eligible.filter((e) => e.assetType === 'creative' && freshIds.has(e.assetId)) : [];
  const offered = freshEligible.length ? freshEligible : assetSelection.eligible;
  const pool = ['creative', 'carousel', 'video'].flatMap((type) => offered.filter((e) => e.assetType === type).slice(0, ASSETS_OFFERED_PER_TYPE));
  pool.sort((a, b) => b.score - a.score);
  const poolByKey = new Map(pool.map((e) => [`${e.assetType}:${e.assetId}`, e]));
  const assetList = pool.map(adAssets.describeForAi);
  if (assetList.length === 0) {
    throw new AppError(adAssets.nothingEligibleMessage(assetSelection.excluded), 400, 'NO_ELIGIBLE_ASSETS');
  }

  const promptParts = [
    `Business context:\n${formatContextAsText(businessContext)}\n`,
    `Budget (set by the person - do not change it): ${data.budgetAmount} ${adAccount.currency} ${data.budgetType === 'LIFETIME' ? `TOTAL over the whole run until ${data.endDate}` : 'PER DAY, shared across all ad sets'}`,
    `Goal: "${data.goalDescription}"`,
    `\nExisting, real, already-generated creative assets you MUST choose from. They are listed best fit first. Choose by what each one says and shows and which product it is about - match it to the goal and the audience - not by its position in the list:\n${assetList.join('\n')}`,
  ];
  promptParts.push(
    `\nStructure (you decide, inside these limits): between 1 and ${maxAdSets} ad set${maxAdSets === 1 ? '' : 's'}, and between 1 and ${maxAdsPerAdSet} ad${maxAdsPerAdSet === 1 ? '' : 's'} in each. This business has ${pool.length} creative${pool.length === 1 ? '' : 's'} to choose from. ` +
    `Pick the structure that best achieves the goal with this budget: every ad set needs a budget big enough to learn from, so a small budget means fewer ad sets; more than one ad in an ad set is only worth it when the creatives or messages genuinely differ, since the ads share the ad set's budget and Meta shifts delivery toward whichever performs best. ` +
    `If this business's Creative DNA above names a proven winning hook, angle, or format, make at least one ad lean into it and use any others to test something different.`
  );
  // Informational only, so the AI doesn't waste effort designing ad sets
  // around targeting that will be stripped - the backend enforces the
  // real rule regardless of what's returned here (sanitizeTargetingForSpecialAdCategory),
  // for every one of these categories, so this text is never the only
  // thing standing between a non-compliant response and a real campaign.
  const categoryRules = SPECIAL_AD_CATEGORY_RULES[data.specialAdCategory];
  if (categoryRules?.restrictsDemographics) {
    promptParts.push(
      `\nThis campaign is declared under Meta's "${data.specialAdCategory}" Special Ad Category. Meta enforces real targeting restrictions for this - every ad set's targeting should: omit age_min/age_max entirely (a fixed, broad range applies automatically), omit gender entirely, and omit interests, custom_audiences, and use_lookalike completely (none of these are usable under this category). Only geo_locations (country/region level, not postal/zip code) is meaningful here.`
    );
  } else if (categoryRules?.minAge) {
    promptParts.push(
      `\nThis campaign is declared under Meta's "${data.specialAdCategory}" Special Ad Category. Meta requires a real minimum age of ${categoryRules.minAge} for this category specifically - every ad set's age_min should be at least ${categoryRules.minAge} (gender and interest targeting are unaffected and can be used normally).`
    );
  } else if (data.specialAdCategory === 'ISSUES_ELECTIONS_POLITICS') {
    promptParts.push(
      `\nThis campaign is declared under Meta's "ISSUES_ELECTIONS_POLITICS" Special Ad Category. Unlike Housing, Employment, Credit, or Financial Products/Services, this category does NOT restrict targeting at all - normal age, gender, interest, and audience targeting can be used. (Meta separately requires the advertiser to complete identity verification for this category directly in Meta Business Suite before the campaign can run - this platform cannot complete that step.)`
    );
  }
  if (realInterests.length) {
    promptParts.push(
      `\nReal, currently-valid Meta interest targeting options for this goal (id, name, approx. audience size) - use these exact id/name pairs in an ad set's targeting.interests when relevant, never invent your own:\n${realInterests
        .map((i) => `- id: ${i.id}, name: "${i.name}", audience: ~${i.audienceSize.toLocaleString()}`)
        .join('\n')}`
    );
  }
  // Each told to the AI only when the user explicitly opted in - not
  // whenever a pixel happens to exist. Independent flags: a user can
  // want direct retargeting without a lookalike, or vice versa (the
  // lookalike still technically depends on the same underlying visitor
  // data as its source, resolved lazily at approval time if needed, but
  // that's an implementation detail the AI doesn't need to know - it's
  // never told about an option the user didn't actually ask for).
  if (data.includeRetargeting && retargetingAudience) {
    promptParts.push(
      `\nA real, auto-managed retargeting audience is available: id: ${retargetingAudience.id}, name: "${retargetingAudience.name}" (everyone who visited the website in the last 180 days). If the campaign goal would genuinely benefit from re-engaging warm visitors alongside reaching new people (e.g. conversions, sales, sign-ups - not pure brand awareness), consider giving ONE ad set this exact id/name pair in targeting.custom_audiences, framed as a distinct warm-audience angle from the other ad sets. Never invent a custom audience id yourself.`
    );
  }
  if (data.includeLookalike) {
    promptParts.push(
      `\nA lookalike-audience option is available, for prospecting cold customers who resemble a real signal from this business's own website. It's country-specific and resolved automatically at approval time from whichever country you set in that ad set's own geo_locations - so for at most one ad set (a genuinely cold-prospecting angle, distinct from any retargeting ad set), you may set targeting.use_lookalike to an object (not just true) alongside its normal geo_locations/age/gender:\n{"sourceType": "<one of the 6 values below>", "ratio": <integer 1-10>, "highValueThreshold": <number, ONLY for HIGH_VALUE_PURCHASERS>}\n\nChoose sourceType based on what this business actually has and what the goal needs - a stronger, narrower signal beats a generic one when the data supports it:\n  - "WEBSITE_VISITORS": anyone who visited (broadest reach, works for any business, use when nothing more specific fits or ecommerce signals aren't realistic for this business)\n  - "ADD_TO_CART": added a product to cart (ecommerce only - real purchase intent, not just browsing)\n  - "INITIATED_CHECKOUT": started checkout (ecommerce only - stronger intent than cart alone)\n  - "PURCHASERS": completed a purchase (ecommerce only - the strongest standard signal for finding more real buyers)\n  - "HIGH_VALUE_PURCHASERS": purchased above a real threshold you set in highValueThreshold, grounded in this business's own actual price points from its context above (ecommerce only - best for maximizing revenue per customer, not just purchase count)\n  - "REPEAT_PURCHASERS": purchased more than once (ecommerce only - best for finding loyal, high-LTV-type customers)\n\nratio is the precision/reach tradeoff (Meta's real, standard 1-10% range): lower (1-2) for a tighter, more similar match - better for a narrower or more valuable source like HIGH_VALUE_PURCHASERS; higher (5-10) for broader reach when the source is already broad, like WEBSITE_VISITORS, or when the goal genuinely needs scale over precision. This may end up unavailable if the chosen signal has too little real history yet (common for a new business, or a narrow signal like high-value purchasers) - the campaign will still work fine without it, so don't treat it as required.`
    );
  }
  if (plan) {
    if (planIsHistory) promptParts.push(`\n${planFreshness.historyNote(planFreshnessRecord)}`);
    promptParts.push(
      `\n${planIsHistory ? 'An OUTDATED' : 'The agreed'} strategic plan recommended:\nObjective: ${plan.recommendedObjective}\nStructure: ${plan.campaignStructure}\nAudiences: ${JSON.stringify(plan.audienceRecommendations)}\nCreative strategy: ${plan.creativeStrategy}`
    );
    // An agreed plan is a decision, not a suggestion: the build continues it. The AI may only depart from the objective if the account cannot support it, and must say so.
    if (!planIsHistory) {
      promptParts.push(`\nThe objective is already decided: "objective" MUST be ${plan.recommendedObjective}, and the audiences and creative strategy above are the ones to build. Depart from the objective ONLY if this ad account cannot support it, and then begin decisionReasoning.objectiveWhy with "Deviation:" and say exactly why.`);
    }
  }
  if (dnaContext) {
    promptParts.push(`\n${dnaContext}`);
  }

  let raw;
  try {
    raw = await aiProvider.generateText({ json: true, system: SYSTEM_PROMPT, prompt: promptParts.join('\n'), maxTokens: 3600 });
  } catch (err) {
    console.error('[campaignBuilder] AI call failed:', err.message);
    throw new AppError('Could not generate a campaign draft right now. Please try again.', 502, 'AI_PROVIDER_ERROR');
  }

  const parsed = parseAiJson(raw);
  if (!parsed?.objective || !VALID_OBJECTIVES.includes(parsed.objective) || !Array.isArray(parsed.adSets) || parsed.adSets.length === 0) {
    aiLog.failure({ operation: 'campaignBuilder', kind: 'invalid_shape', raw, detail: 'invalid response shape' });
    throw new AppError('Could not generate a valid campaign draft. Please try again.', 502, 'AI_PARSE_ERROR');
  }

  // The AI may ask for more ad sets than the budget can fund: the extras are dropped (its first choices are kept).
  if (parsed.adSets.length > maxAdSets) parsed.adSets = parsed.adSets.slice(0, maxAdSets);
  // Validate every referenced creative asset ID is real and actually
  // belongs to this org, before persisting anything.
  // Only assets that were OFFERED (eligible, and in the list the AI read) are valid: a failed or rejected asset cannot be picked even if the AI names it.
  const validAssetIds = {
    creative: new Set(pool.filter((e) => e.assetType === 'creative').map((e) => e.assetId)),
    carousel: new Set(pool.filter((e) => e.assetType === 'carousel').map((e) => e.assetId)),
    video: new Set(pool.filter((e) => e.assetType === 'video').map((e) => e.assetId)),
  };
  // The agreed plan's objective is kept unless the account really cannot run it AND the AI said so. Anything else the AI proposed is replaced, and what happened is recorded.
  let planAdherence = null;
  if (plan && !planIsHistory && VALID_OBJECTIVES.includes(plan.recommendedObjective)) {
    const planned = plan.recommendedObjective;
    const proposed = parsed.objective;
    const plannedNeedsPixel = getMetaConfigForObjective(planned).needsPixel;
    const accountCannot = plannedNeedsPixel && !adAccount.primaryPixelId;
    const explained = /^\s*deviation:/i.test(String(parsed.decisionReasoning?.objectiveWhy || ''));
    const departs = proposed !== planned && accountCannot && explained;
    if (proposed !== planned && !departs) parsed.objective = planned;
    planAdherence = {
      planId: plan.id,
      objective: { planned, proposedByAi: proposed, final: parsed.objective, kept: parsed.objective === planned, ...(departs ? { reason: 'This ad account has no Pixel chosen, so a website-conversion objective cannot run.' } : {}) },
    };
  } else if (plan) {
    planAdherence = { planId: plan.id, asHistory: true };
  }
  const validInterestIds = new Set(realInterests.map((i) => i.id));
  const budgetStrategy = ['ABO', 'CBO'].includes(parsed.budgetStrategy) ? parsed.budgetStrategy : 'ABO';
  // The person's choice, validated at the API. Whatever the AI wrote for budgetType (it is no longer asked) is ignored.
  const budgetType = data.budgetType;
  // The AI proposes only relative shares; the backend turns them into exact money. Percentages add to exactly 100.00 and the amounts add to
  // exactly the person's budget, so the AI can neither exceed the budget nor reinterpret it.
  const allocation = allocateBudget({ total: data.budgetAmount, percents: parsed.adSets.map((a) => a?.allocationPercent) });
  if (allocation.usedEqualSplit) console.error('[campaignBuilder] AI gave no usable allocation percentages; split the budget equally instead.');
  // The one and only source of optimization_goal/billing_event for this
  // entire campaign - computed from the AI's chosen objective, not from
  // anything else the AI returned. Every ad set below uses this same
  // config; real Meta advertisers don't mix optimization strategies
  // within one campaign, and this app doesn't ask the AI to either.
  const baseConfig = getMetaConfigForObjective(parsed.objective);

  // Checked against the pre-approved menu only here (cheap, no real API
  // call yet) - genuinely confirming this event has fired on the chosen
  // pixel is a live Meta check, done once, right before it's used, in
  // approveDraftInternal below. An unrecognized value, or this field
  // present for any objective other than OUTCOME_LEADS (where it means
  // nothing), is simply discarded rather than stored.
  const leadEventType =
    baseConfig.pixelEventType === 'LEAD' && Object.keys(LEAD_EVENT_OPTIONS).includes(parsed.leadEventType)
      ? parsed.leadEventType
      : null;


  // The strategy engine: the AI chose the business intent (the objective); this picks the strongest VALID optimization goal from facts that can be
  // checked. Read-only Meta lookups only, so generating a draft still has no external side effects. Any lookup that fails leaves the safe default.
  const strategyOrg = await businessWebsite.fillBlank(await Organization.findByPk(organizationId, { attributes: ['id', 'website'] }));
  let pageViewStatus = 'unknown';
  if (parsed.objective === 'OUTCOME_TRAFFIC' && adAccount.primaryPixelId && strategyOrg?.website) {
    try {
      pageViewStatus = (await hasEventFiredOnPixel(adAccount.primaryPixelId, decrypt(adAccount.accessToken), 'PageView')) ? 'recording' : 'not_recording';
    } catch (err) {
      console.error('[campaignBuilder] could not check the Pixel for page views, keeping link clicks:', err.message);
    }
  }
  const dailyPerAdSet = Math.min(...allocation.amounts.map((a) => (data.budgetType === 'LIFETIME' ? Number(a) / scheduledDays : Number(a))));
  const optimization = chooseOptimization({
    objective: parsed.objective,
    hasPixel: Boolean(adAccount.primaryPixelId),
    website: strategyOrg?.website || null,
    pageViewStatus,
    goalText: data.goalDescription,
    dailyBudgetPerAdSetMinor: Number.isFinite(dailyPerAdSet) ? Math.round(dailyPerAdSet * 100) : null,
    minDailyBudgetMinor: minimumBudgets ? minimumForBillingEvent(minimumBudgets, 'IMPRESSIONS') : null,
  });
  // How the campaign bids, from what the AI asked for and what this ad account's own results can support (see metaBidding.js). Never fails the draft.
  let bidding;
  try {
    bidding = metaBidding.choose({
      objective: parsed.objective,
      optimizationGoal: optimization.optimizationGoal,
      requested: { goal: parsed.bidding && parsed.bidding.goal },
      attributionWindow: parsed.attributionWindow,
      currency: adAccount.currency,
      dailyBudgetPerAdSet: Number.isFinite(dailyPerAdSet) ? Math.round(dailyPerAdSet * 100) / 100 : null,
      runDays: scheduledDays,
    }, await metaBiddingSignals.forAccount(organizationId, adAccount.id, parsed.objective));
  } catch (err) {
    console.error('[campaignBuilder] could not work out bidding, using highest volume:', err.message);
    bidding = metaBidding.choose({ objective: parsed.objective, optimizationGoal: optimization.optimizationGoal, requested: {} }, null);
  }
  // Languages the ads are for: only names on the list, found on Meta. Any problem leaves the ads unrestricted (and says so) rather than failing the draft.
  let languages = [];
  const languageLines = [];
  const askedLanguages = metaLanguages.cleanNames(parsed.languages);
  if (askedLanguages.length && data.specialAdCategory !== 'NONE') languageLines.push('Language targeting is not used for ads in a Special Ad Category.');
  else if (askedLanguages.length) {
    try {
      languages = await metaLanguages.resolve(askedLanguages, decrypt(adAccount.accessToken));
      languageLines.push(`The ads are for people who speak ${languages.map((l) => l.name).join(', ')}.`);
    } catch (err) {
      console.error('[campaignBuilder] could not look up languages, leaving them out:', err.message);
      languageLines.push('The AI suggested limiting the ads by language, but Meta could not confirm the language just now, so there is no language limit. You can add one on the draft.');
    }
  }
  const biddingReason = { source: bidding.source, lines: [...bidding.lines, ...languageLines], aiWhy: typeof (parsed.bidding && parsed.bidding.why) === 'string' ? parsed.bidding.why.trim().slice(0, 300) : null };
  // Catalog sales: a sales campaign promotes the products of a catalog the business already has in Meta, unless the person turned that off. Chosen from what Meta
  // itself lists for this ad account; the AI only picks between real product sets. Asked for outright (useCatalog / a catalog id) and not possible, it says so;
  // left to the platform and not possible, it is an ordinary sales campaign.
  let catalogChoice = null;
  const askedForCatalog = data.useCatalog === true || Boolean(data.catalogId);
  if (parsed.objective === 'OUTCOME_SALES' && data.useCatalog !== false) {
    if (data.specialAdCategory !== 'NONE') {
      if (askedForCatalog) throw new AppError('Catalog ads cannot be used for ads in a Special Ad Category.', 400, 'VALIDATION_ERROR');
    } else {
      try {
        catalogChoice = await metaCatalog.choose(await metaCatalog.list(adAccount, decrypt(adAccount.accessToken)), data.goalDescription, { catalogId: data.catalogId, productSetId: data.productSetId });
      } catch (err) {
        if (askedForCatalog) throw err;
        console.error('[campaignBuilder] catalogs unavailable, building an ordinary sales campaign:', err.message);
      }
      if (!catalogChoice && askedForCatalog) throw new AppError('No product catalog with products in it was found for this ad account. Connect your store to Meta (for Shopify: the Facebook & Instagram app) or turn catalog ads off.', 400, 'VALIDATION_ERROR');
    }
  }
  const metaConfig = { ...baseConfig, optimizationGoal: bidding.optimizationGoal, billingEvent: optimization.billingEvent };

  for (const [adSetIndex, adSet] of parsed.adSets.entries()) {
    const adSetAmount = allocation.amounts[adSetIndex];
    // Every ad variant is validated, not just the first - each one
    // becomes a real ad on Meta, so each must reference a real asset and
    // a real CTA type. (Zero usable ads fails with the same message the
    // single-ad shape always used.)
    const variants = normalizeAdVariants(adSet, maxAdsPerAdSet);
    if (variants.length === 0) {
      throw new AppError('The AI referenced a creative asset that does not exist. Please try again.', 502, 'AI_PARSE_ERROR');
    }
    for (const variant of variants) {
      if (!variant.creativeSourceType || !validAssetIds[variant.creativeSourceType]?.has(variant.creativeSourceId)) {
        throw new AppError('The AI referenced a creative asset that does not exist. Please try again.', 502, 'AI_PARSE_ERROR');
      }
      if (!VALID_CTA_TYPES.includes(variant.ctaType)) {
        throw new AppError('The AI returned an invalid call-to-action type. Please try again.', 502, 'AI_PARSE_ERROR');
      }
    }
    const usedInterests = adSet.targeting?.interests;
    if (Array.isArray(usedInterests) && usedInterests.some((i) => !validInterestIds.has(String(i.id)))) {
      throw new AppError('The AI referenced an interest targeting option that does not exist. Please try again.', 502, 'AI_PARSE_ERROR');
    }
    const usedAudiences = adSet.targeting?.custom_audiences;
    if (Array.isArray(usedAudiences) && usedAudiences.some((a) => !retargetingAudience || String(a.id) !== String(retargetingAudience.id))) {
      throw new AppError('The AI referenced a retargeting audience that does not exist. Please try again.', 502, 'AI_PARSE_ERROR');
    }
    // Only checked per ad set under ABO - under CBO, an ad set's
    // budgetAmount here is just its intended share of one pooled
    // campaign-level budget, not a real, separately-enforced Meta field,
    // so checking each share against the per-ad-set minimum would
    // incorrectly reject a perfectly valid CBO campaign split across
    // several ad sets. The pooled total is checked once, after this loop.
    if (budgetStrategy === 'ABO') {
      const minDaily = minimumForBillingEvent(minimumBudgets, metaConfig.billingEvent);
      if (minDaily) {
        const requiredMinimum = budgetType === 'LIFETIME' ? minDaily * scheduledDays : minDaily;
        const actual = Math.round(adSetAmount * 100);
        if (actual < requiredMinimum) {
          throw new AppError(
            `Ad set "${adSet.name}" gets ${allocation.percents[adSetIndex]}% = ${adSetAmount} ${adAccount.currency}, below Meta's real minimum of ${(requiredMinimum / 100).toFixed(2)} ${adAccount.currency} for this billing event${budgetType === 'LIFETIME' ? ` over ${scheduledDays} days` : ''}. Increase this ad set's budget or the total campaign budget.`,
            400,
            'VALIDATION_ERROR'
          );
        }
      }
    }
  }
  if (budgetStrategy === 'CBO' && minimumBudgets) {
    // The pooled total (what actually becomes the campaign's real
    // daily_budget/lifetime_budget under CBO) checked once against the
    // real minimum for this campaign's one, deterministic billing event -
    // every ad set shares it, so there's no longer a "highest among them"
    // to compute.
    const minDaily = minimumForBillingEvent(minimumBudgets, metaConfig.billingEvent);
    if (minDaily) {
      const requiredMinimum = budgetType === 'LIFETIME' ? minDaily * scheduledDays : minDaily;
      const totalBudget = Math.round(Number(data.budgetAmount) * 100);
      if (totalBudget < requiredMinimum) {
        throw new AppError(
          `This campaign's total budget of ${(totalBudget / 100).toFixed(2)} ${adAccount.currency} is below Meta's real minimum of ${(requiredMinimum / 100).toFixed(2)} ${adAccount.currency} for a pooled CBO budget${budgetType === 'LIFETIME' ? ` over ${scheduledDays} days` : ''}. Increase the total campaign budget.`,
          400,
          'VALIDATION_ERROR'
        );
      }
    }
  }

  const draft = await CampaignDraft.create({
    organizationId,
    adAccountId: adAccount.id,
    pageId: selectedPage.id,
    campaignPlanId: plan?.id || null,
    createdByUserId: userId,
    name: parsed.name,
    objective: parsed.objective,
    currency: adAccount.currency,
    endDate: data.endDate,
    specialAdCategory: data.specialAdCategory,
    leadEventType,
    budgetStrategy,
    budgetType,
    budgetAmount: data.budgetAmount,
    bidStrategy: bidding.strategy,
    bidAmount: bidding.bidAmount,
    roasFloor: bidding.roasFloor,
    attributionWindow: bidding.attributionWindow,
    languages: languages.length ? languages : null,
    biddingReason,
    catalogId: catalogChoice ? catalogChoice.catalog.id : null,
    catalogName: catalogChoice ? catalogChoice.catalog.name : null,
    productSetId: catalogChoice ? catalogChoice.productSet.id : null,
    productSetName: catalogChoice ? catalogChoice.productSet.name : null,
    catalogReason: catalogChoice ? catalogChoice.reason : null,
    businessBrainVersion: decisionInputs.brain.version,
    creativeDnaVersion: decisionInputs.dna?.version ?? null,
    strategyVersion: decisionInputs.strategy?.version ?? null,
    goalDescription: data.goalDescription,
    planFreshness: planFreshnessRecord,
    planAdherence,
    status: 'draft',
  });
  const createdAdSets = [];

  for (const [adSetDataIndex, adSetData] of parsed.adSets.entries()) {
    // Enforced here, not just left to the prompt above: an LLM can
    // include a field it was never told about (a learned pattern from
    // what Meta targeting objects generally look like, not something
    // this specific response was prompted for), so the user's actual
    // opt-in choice is the deterministic gate, not a request made of the
    // AI. If retargeting wasn't requested, the one real retargeting
    // audience id this app ever offers is stripped outright if somehow
    // present; if a lookalike wasn't requested, use_lookalike never
    // survives into the stored draft regardless of what was returned.
    let targeting = stripPlacementKeys(adSetData.targeting); // placement is set from the ad set's own field below, never from raw targeting
    if (!data.includeRetargeting && retargetingAudience && Array.isArray(targeting.custom_audiences)) {
      targeting.custom_audiences = targeting.custom_audiences.filter((a) => String(a?.id) !== String(retargetingAudience.id));
      if (targeting.custom_audiences.length === 0) delete targeting.custom_audiences;
    }
    if (!data.includeLookalike) {
      delete targeting.use_lookalike;
    } else if (targeting.use_lookalike) {
      targeting.use_lookalike = validateLookalikeSpec(targeting.use_lookalike);
    }

    // Enforced here, not just requested of the AI above: the stored draft
    // itself can never contain non-compliant targeting for this category,
    // regardless of what the AI actually returned.
    const sanitizedTargeting = sanitizeTargetingForSpecialAdCategory(targeting, data.specialAdCategory);
    if (languages.length) sanitizedTargeting.locales = metaLanguages.localeIds(languages);
    else delete sanitizedTargeting.locales; // never one the AI made up: only a language found on Meta is used

    // The AI's chosen placement, checked against what its chosen creative
    // really is. An unrecognized value, or a REELS/STORY pick the creative
    // can't satisfy (a square slideshow, a carousel), falls back to
    // AUTOMATIC rather than storing a combination that would fail - or
    // look broken - on Meta. (Edits and approval re-check this strictly.)
    let placement = AD_PLACEMENTS.includes(adSetData.placement) ? adSetData.placement : 'AUTOMATIC';
    if (placement !== 'AUTOMATIC') {
      // Checked against EVERY ad in the ad set - one square video among
      // four ads makes REELS unusable for the whole ad set.
      const assets = await resolveAdAssets(
        organizationId,
        normalizeAdVariants(adSetData, maxAdsPerAdSet).map((v) => ({ name: v.name, creativeSourceType: v.creativeSourceType, creativeSourceId: v.creativeSourceId }))
      );
      const problems = checkPlacementCompatibility(placement, assets);
      if (problems.length) {
        console.error(`[campaignBuilder] AI chose ${placement} placement its creative can't satisfy, using AUTOMATIC instead: ${problems.join(' ')}`);
        placement = 'AUTOMATIC';
      }
    }
    const adSet = await CampaignDraftAdSet.create({
      campaignDraftId: draft.id,
      name: adSetData.name,
      budgetAmount: allocation.amounts[adSetDataIndex],
      allocationPercent: allocation.percents[adSetDataIndex],
      targeting: sanitizedTargeting,
      placement,
      optimizationGoal: metaConfig.optimizationGoal,
      billingEvent: metaConfig.billingEvent,
    });
    const createdAds = [];
    for (const variant of normalizeAdVariants(adSetData, maxAdsPerAdSet)) {
      createdAds.push(await CampaignDraftAd.create({
        campaignDraftAdSetId: adSet.id,
        name: variant.name,
        headline: variant.headline,
        primaryText: variant.primaryText,
        description: variant.description,
        ctaType: variant.ctaType,
        destinationUrl: campaignDestination,
        creativeSourceType: variant.creativeSourceType,
        creativeSourceId: variant.creativeSourceId,
        creativeSelection: adAssets.selectionRecord(poolByKey.get(`${variant.creativeSourceType}:${variant.creativeSourceId}`), 'ai', { aiReason: parsed.decisionReasoning && parsed.decisionReasoning.creativeWhy }),
        // Controlled vocabularies only - anything else is stored as null
        // rather than as free text that would never group in Creative DNA.
        hookType: cleanTag(variant.hookType, AD_HOOK_TYPES),
        angle: cleanTag(variant.angle, Object.keys(AD_ANGLES)),
        offer: cleanTag(variant.offer, Object.keys(AD_OFFERS)),
      }));
    }
    for (const createdAd of createdAds) await proposeCardLinksFor(organizationId, createdAd);
    createdAdSets.push({ row: adSet, ads: createdAds });
  }

  // The AI Decision Record: facts written by the platform from what was actually built, plus the AI's own stated reasons. Best-effort - a campaign the person is
  // about to review is never lost because its explanation could not be saved.
  try {
    // Every audience is a full recommendation: what, how confident, the evidence from THIS account, the risk, and the AI's reason. Numbers come from the account's own
    // synced data; if there is none the evidence says so and confidence drops.
    const history = await audienceEvidence.getAudienceHistory(organizationId, adAccount.id).catch(() => ({ byKind: {}, subtypeById: {}, sizeById: {} }));
    const interestSizes = Object.fromEntries(realInterests.map((i) => [String(i.id), i.audienceSize]));
    const audienceRecommendations = createdAdSets.map(({ row }, i) => {
      const targeting = row.targeting || {};
      const kind = recEvidence.classifyAudience(targeting, history.subtypeById);
      const size = kind === 'retargeting' ? (targeting.custom_audiences || []).map((a) => history.sizeById[String(a.id)]).find((n) => n != null) ?? null : null;
      const interestLines = kind === 'interest' ? [`Real Meta interest sizes: ${(targeting.interests || []).map((it) => `${it.name} (~${recEvidence.fmt(interestSizes[String(it.id)] || 0)})`).join(', ')}.`] : [];
      return recEvidence.buildAudienceRecommendation({ targeting, kind, size, history: history.byKind[kind] || null, currency: adAccount.currency, why: parsed.adSets[i]?.why, extraEvidence: interestLines });
    });
    const built = buildMetaDecisionRecord({
      audienceRecommendations,
      data,
      currency: adAccount.currency,
      draft,
      adSets: createdAdSets.map(({ row, ads }) => ({ ...row.toJSON(), ads: ads.map((a) => a.toJSON()) })),
      reasoning: sanitizeReasoning(parsed.decisionReasoning, DECISION_REASONING_KEYS),
      allocation,
      inputs: decisionInputs,
      learning: learning || { selections: [] },
      interests: { count: realInterests.length, lookupFailed: interestLookupFailed },
      retargeting: retargetingAudience && createdAdSets.some(({ row }) => (row.targeting?.custom_audiences || []).length) ? retargetingAudience : null,
      plan,
      assetCounts: { creatives: pool.filter((e) => e.assetType === 'creative').length, carousels: pool.filter((e) => e.assetType === 'carousel').length, videos: pool.filter((e) => e.assetType === 'video').length },
      hasPixel: Boolean(adAccount.primaryPixelId),
      optimization,
      minimums: minimumBudgets ? { perDay: minimumForBillingEvent(minimumBudgets, metaConfig.billingEvent) } : null,
      scheduledDays,
      categoryRules,
    });
    await decisionRecords.saveRecord({ organizationId, platform: 'meta', subjectId: draft.id, userId, inputs: decisionInputs, confidence: built.confidence, record: built.record });
  } catch (err) {
    console.error('[campaignBuilder] could not save the AI Decision Record:', err.message);
  }

  return getDraft(organizationId, userId, draft.id);
};

const withFullDraft = {
  include: [
    { model: MetaAdAccount, as: 'adAccount' },
    // No .unscoped() here, deliberately - SocialAccount's own defaultScope
    // already excludes its accessToken, the same protection MetaAdAccount
    // above relies on. This response goes straight to the client for
    // display; unscoping it would leak the encrypted token blob for no
    // reason.
    { model: SocialAccount, as: 'page' },
    { model: CampaignDraftAdSet, as: 'adSets', include: [{ model: CampaignDraftAd, as: 'ads' }] },
  ],
};

// Attaches each ad's real, resolved creative image URL to the response -
// reuses the same lookup approval-time creation uses, so the review UI
// can show what will actually be used, not just an opaque ID.
const withResolvedCreativeImages = async (draft) => {
  const plain = draft.toJSON();
  for (const adSet of plain.adSets) {
    for (const ad of adSet.ads) {
      ad.creativeImageUrl = ad.existingPost ? (ad.existingPost.imageUrl || null) : await getSourceImageUrl(draft.organizationId, ad.creativeSourceType, ad.creativeSourceId);
      ad.creativeAspect = ad.existingPost ? null : await getAssetAspect(draft.organizationId, ad.creativeSourceType, ad.creativeSourceId);
      if (ad.creativeSourceType === 'carousel') {
        const carousel = await Carousel.findOne({ where: { id: ad.creativeSourceId, organizationId: draft.organizationId } });
        // one entry per card, so the screen can show each card beside the page it leads to ('' = the ad's own link)
        ad.cards = (carousel?.slides || []).map((slide, i) => ({ heading: slide.heading || null, body: slide.body || null, imageUrl: slide.imageUrl || null, link: (ad.cardLinks && ad.cardLinks[i] && ad.cardLinks[i].url) || null, source: (ad.cardLinks && ad.cardLinks[i] && ad.cardLinks[i].source) || null }));
      }
      if (ad.creativeSourceType === 'video') {
        const video = await Video.findOne({ where: { id: ad.creativeSourceId, organizationId: draft.organizationId } });
        ad.creativeVideoUrl = video?.videoUrl || null;
      }
    }
  }
  return plain;
};

const listDrafts = async (organizationId, userId) => {
  await assertMembership(organizationId, userId);
  const drafts = await CampaignDraft.findAll({ where: { organizationId }, order: [['createdAt', 'DESC']], ...withFullDraft });
  return Promise.all(drafts.map(withResolvedCreativeImages));
};

const getDraft = async (organizationId, userId, draftId) => {
  await assertMembership(organizationId, userId);
  const draft = await CampaignDraft.findOne({ where: { id: draftId, organizationId }, ...withFullDraft });
  if (!draft) throw new AppError('Campaign draft not found.', 404, 'NOT_FOUND');
  return withResolvedCreativeImages(draft);
};

// The AI Decision Record of a Meta draft, plus what the person has changed since the AI proposed it.
const getDecisionRecord = async (organizationId, userId, draftId) => {
  const row = await decisionRecords.requireRecord(organizationId, userId, 'meta', draftId);
  const draft = await CampaignDraft.findOne({ where: { id: draftId, organizationId }, include: [{ model: CampaignDraftAdSet, as: 'adSets', include: [{ model: CampaignDraftAd, as: 'ads' }] }] });
  if (!draft) throw new AppError('Campaign draft not found.', 404, 'NOT_FOUND');
  const plain = draft.toJSON();
  return decisionRecords.presentRecord(row, { editedSinceProposal: changesSinceProposal(row.record, plain) });
};

// The campaign's budget as the person set it. Drafts from before the explicit budget model fall back to what their ad sets add up to.
const campaignBudgetAmount = (draft, adSets) =>
  draft.budgetAmount != null ? Number(draft.budgetAmount) : Math.round((adSets || draft.adSets || []).reduce((sum, a) => sum + Number(a.budgetAmount), 0) * 100) / 100;

// Changes the campaign's budget type and/or amount (the person's decision) and re-splits it across the ad sets using the shares they already have.
const updateBudget = async (organizationId, userId, draftId, data) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const draft = await CampaignDraft.findOne({ where: { id: draftId, organizationId }, include: [{ model: CampaignDraftAdSet, as: 'adSets' }] });
  if (!draft) throw new AppError('Campaign draft not found.', 404, 'NOT_FOUND');
  if (draft.status !== 'draft') throw new AppError('This campaign has already been approved and can no longer be edited.', 400, 'VALIDATION_ERROR');
  const adSets = [...draft.adSets].sort((a, b) => a.id - b.id);
  if (!adSets.length) throw new AppError('This campaign has no ad sets.', 400, 'VALIDATION_ERROR');
  const budgetType = data.budgetType || draft.budgetType;
  const budgetAmount = data.budgetAmount != null ? Number(data.budgetAmount) : campaignBudgetAmount(draft, adSets);
  const result = allocateBudget({ total: budgetAmount, percents: adSets.map((a) => Number(a.allocationPercent ?? 0) || 1) });

  let minimums = null;
  try { const account = await MetaAdAccount.unscoped().findByPk(draft.adAccountId); minimums = await fetchMinimumDailyBudgets(account, decrypt(account.accessToken)); } catch (err) { console.error('[campaignBuilder] minimum budget lookup failed while editing the budget, skipping early check:', err.message); }
  const problem = findBudgetProblem({
    minimums,
    adSets: adSets.map((a, i) => ({ name: a.name, billingEvent: a.billingEvent, budgetAmount: result.amounts[i] })),
    budgetStrategy: draft.budgetStrategy, budgetType, budgetAmount, endDate: draft.endDate, currency: draft.currency,
  });
  if (problem) throw new AppError(problem.replace(' Nothing was created on Meta.', '').replace('then approve again.', 'then save again.'), 400, 'VALIDATION_ERROR');

  await draft.update({ budgetType, budgetAmount });
  for (const [i, adSet] of adSets.entries()) await adSet.update({ allocationPercent: result.percents[i], budgetAmount: result.amounts[i] });
  return getDraft(organizationId, userId, draftId);
};

// Editing is deliberately scoped to budget + targeting only, and only
// while the draft hasn't been approved yet - once approval starts real
// Meta object creation, the draft is locked.
const updateAdSet = async (organizationId, userId, adSetId, data) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const adSet = await CampaignDraftAdSet.findOne({
    where: { id: adSetId },
    include: [
      { model: CampaignDraft, as: 'campaignDraft', where: { organizationId } },
      { model: CampaignDraftAd, as: 'ads' },
    ],
  });
  if (!adSet) throw new AppError('Ad set not found.', 404, 'NOT_FOUND');
  if (adSet.campaignDraft.status !== 'draft') {
    throw new AppError('This campaign has already been approved and can no longer be edited.', 400, 'VALIDATION_ERROR');
  }
  const updates = {};
  // The person edits an ad set's SHARE (a percentage). The other ad sets give up or take in proportion so the shares still add up to 100,
  // and every money amount is recalculated from the campaign's budget - the budget itself (type and amount) is never changed by this.
  if (data.allocationPercent != null) {
    const draft = adSet.campaignDraft;
    const siblings = await CampaignDraftAdSet.findAll({ where: { campaignDraftId: draft.id }, order: [['id', 'ASC']] });
    const index = siblings.findIndex((x) => x.id === adSet.id);
    const current = siblings.map((x) => Number(x.allocationPercent ?? 0) || 1);
    const next = rebalance({ percents: current, index, newPercent: data.allocationPercent });
    const result = allocateBudget({ total: campaignBudgetAmount(draft, siblings), percents: next });
    for (const [i, sibling] of siblings.entries()) {
      if (sibling.id === adSet.id) continue;
      await sibling.update({ allocationPercent: result.percents[i], budgetAmount: result.amounts[i] });
    }
    updates.allocationPercent = result.percents[index];
    updates.budgetAmount = result.amounts[index];
  }
  // A real, separate write path this app has for editing an ad set's
  // targeting after generation - closing the same real gap a manual edit
  // could otherwise use to reintroduce demographic targeting a Special Ad
  // Category forbids, or an under-18 minimum a gambling campaign forbids,
  // regardless of what generation-time sanitization already did.
  if (data.targeting != null) {
    // Raw placement keys are discarded here too - placement is edited via
    // the `placement` field, which is validated against the ad creatives.
    updates.targeting = sanitizeTargetingForSpecialAdCategory(stripPlacementKeys(data.targeting), adSet.campaignDraft.specialAdCategory);
  }
  if (data.placement != null) {
    if (!AD_PLACEMENTS.includes(data.placement)) {
      throw new AppError(`placement must be one of: ${AD_PLACEMENTS.join(', ')}.`, 400, 'VALIDATION_ERROR');
    }
    const problems = checkPlacementCompatibility(data.placement, await resolveAdAssets(organizationId, adSet.ads));
    if (problems.length) {
      throw new AppError(`This ad set can't use ${data.placement} placement: ${problems.join(' ')}`, 400, 'VALIDATION_ERROR');
    }
    updates.placement = data.placement;
  }
  await adSet.update(updates);
  return adSet;
};

// Lets a person pick a different real creative for a draft ad before
// approval - the actual "select which creative to use" capability. Only
// allowed while the draft is unapproved, matching updateAdSet's own
// locking rule, and only ever pointing at a real, validated asset the
// organization actually owns - never trusting a client-supplied ID blindly.
const VALID_SOURCE_TYPES = ['creative', 'carousel', 'video'];
// Changes where one ad of a draft sends people. Blank puts it back on the business website. Only a draft that has not been approved can change.
const updateDraftAdDestination = async (organizationId, userId, adId, { destinationUrl }) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const ad = await CampaignDraftAd.findOne({
    where: { id: adId },
    include: [{ model: CampaignDraftAdSet, as: 'adSet', required: true, include: [{ model: CampaignDraft, as: 'campaignDraft', required: true, where: { organizationId } }] }],
  });
  if (!ad) throw new AppError('Ad not found.', 404, 'NOT_FOUND');
  if (ad.adSet.campaignDraft.status !== 'draft') throw new AppError('This campaign has already been approved and can no longer be edited.', 400, 'VALIDATION_ERROR');
  await ad.update({ destinationUrl: cleanLinkOrThrow(destinationUrl) });
  return ad.toJSON();
};

// Proposes a page for each card of a carousel ad from the business's own products (see carouselCardLinks), and saves it on the ad. Best-effort: never blocks the caller.
const proposeCardLinksFor = async (organizationId, ad) => {
  try {
    if (ad.creativeSourceType !== 'carousel') { if (ad.cardLinks) await ad.update({ cardLinks: null }); return null; }
    const carousel = await Carousel.findOne({ where: { id: ad.creativeSourceId, organizationId } });
    const slides = carousel?.slides || [];
    const products = await Product.findAll({ where: { organizationId }, attributes: ['name', 'url'] });
    const organization = await businessWebsite.fillBlank(await Organization.findByPk(organizationId, { attributes: ['id', 'website'] }));
    const proposed = cardLinks.propose(slides, products, destinationFor(ad, organization));
    // A product page comes from imported website data, so it passes the same link rules as one a person types: anything that would not make a working ad link is left blank.
    const safe = proposed.map((p) => {
      if (!p) return null;
      try { const url = cleanDestinationUrl(p.url); return url ? { url, source: p.source } : null; } catch { return null; }
    });
    const value = safe.some(Boolean) ? safe : null;
    await ad.update({ cardLinks: value });
    return value;
  } catch (err) {
    console.error('[campaignBuilder] could not propose card links:', err.message);
    return null;
  }
};

// The person sets where each card of a carousel ad leads. `links` has one entry per card: a link, or blank for "the ad's own link". Only a draft that is not approved.
const updateDraftAdCardLinks = async (organizationId, userId, adId, { links }) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const ad = await CampaignDraftAd.findOne({
    where: { id: adId },
    include: [{ model: CampaignDraftAdSet, as: 'adSet', required: true, include: [{ model: CampaignDraft, as: 'campaignDraft', required: true, where: { organizationId } }] }],
  });
  if (!ad) throw new AppError('Ad not found.', 404, 'NOT_FOUND');
  if (ad.adSet.campaignDraft.status !== 'draft') throw new AppError('This campaign has already been approved and can no longer be edited.', 400, 'VALIDATION_ERROR');
  if (ad.creativeSourceType !== 'carousel') throw new AppError('Only a carousel ad has cards with their own links.', 400, 'VALIDATION_ERROR');
  const carousel = await Carousel.findOne({ where: { id: ad.creativeSourceId, organizationId } });
  const count = (carousel?.slides || []).length;
  if (!Array.isArray(links) || links.length !== count) throw new AppError(`Give one link for each of the ${count} cards (leave a card blank to use the ad's own link).`, 400, 'VALIDATION_ERROR');
  const previous = Array.isArray(ad.cardLinks) ? ad.cardLinks : [];
  const cleaned = links.map((raw, i) => {
    let url;
    try { url = cleanDestinationUrl(raw); } catch (err) { throw new AppError(`Card ${i + 1}: ${err.message}`, 400, 'VALIDATION_ERROR'); }
    if (!url) return null;
    // one a person did not touch keeps saying where it came from
    return { url, source: previous[i] && previous[i].url === url ? previous[i].source : 'person' };
  });
  await ad.update({ cardLinks: cleaned.some(Boolean) ? cleaned : null });
  return (await withResolvedCreativeImages(await CampaignDraft.findOne({ where: { id: ad.adSet.campaignDraftId, organizationId }, ...withFullDraft })));
};

const updateDraftAdCreative = async (organizationId, userId, adId, { creativeSourceType, creativeSourceId }) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  if (!VALID_SOURCE_TYPES.includes(creativeSourceType)) {
    throw new AppError('Invalid creative source type.', 400, 'VALIDATION_ERROR');
  }

  const ad = await CampaignDraftAd.findOne({
    where: { id: adId },
    include: [{ model: CampaignDraftAdSet, as: 'adSet', required: true, include: [{ model: CampaignDraft, as: 'campaignDraft', required: true, where: { organizationId } }] }],
  });
  if (!ad) throw new AppError('Ad not found.', 404, 'NOT_FOUND');
  if (ad.adSet.campaignDraft.status !== 'draft') {
    throw new AppError('This campaign has already been approved and can no longer be edited.', 400, 'VALIDATION_ERROR');
  }

  const Model = { creative: Creative, carousel: Carousel, video: Video }[creativeSourceType];
  const asset = await Model.findOne({ where: { id: creativeSourceId, organizationId, status: 'completed' } });
  if (!asset) throw new AppError('That creative asset was not found.', 404, 'NOT_FOUND');

  // The ad set may be restricted to Reels or Stories - swapping in a
  // square video or a carousel would silently break that.
  const swapProblems = checkPlacementCompatibility(
    ad.adSet.placement,
    await resolveAdAssets(organizationId, [{ name: ad.name, creativeSourceType, creativeSourceId }])
  );
  if (swapProblems.length) {
    throw new AppError(`That creative doesn't fit this ad set's ${ad.adSet.placement} placement: ${swapProblems.join(' ')} Change the ad set's placement first, or pick a vertical creative.`, 400, 'VALIDATION_ERROR');
  }

  // A person picking an asset by hand is a decision; only an asset that was never finished is refused.
  const standing = await adAssets.assessOne(organizationId, creativeSourceType, asset.id, { placement: ad.adSet.placement });
  if (standing && standing.blocked) throw new AppError(`That creative can't be used: ${standing.blocked}`, 400, 'ASSET_NOT_ELIGIBLE');
  await ad.update({ creativeSourceType, creativeSourceId, existingPost: null, creativeSelection: adAssets.selectionRecord(standing && standing.entry, 'person') });
  await proposeCardLinksFor(organizationId, ad); // the cards changed, so the old card links no longer apply
  const plainAd = ad.toJSON();
  return plainAd;
};

// "I don't like this picture": make ONE new picture for this ad, from the campaign's goal and what the ad says, and put it in the ad. The product is the one the current picture
// was made for (or the best fit for the goal). The old picture stays in the library. A picture that does not come out changes nothing (and the credits go back).
const regenerateDraftAdCreative = async (organizationId, userId, adId) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const ad = await CampaignDraftAd.findOne({
    where: { id: adId },
    include: [{ model: CampaignDraftAdSet, as: 'adSet', required: true, include: [{ model: CampaignDraft, as: 'campaignDraft', required: true, where: { organizationId } }] }],
  });
  if (!ad) throw new AppError('Ad not found.', 404, 'NOT_FOUND');
  const draft = ad.adSet.campaignDraft;
  if (draft.status !== 'draft') throw new AppError('This campaign has already been approved and can no longer be edited.', 400, 'VALIDATION_ERROR');
  if (draft.catalogId) throw new AppError('A catalog ad shows the product from your catalog, so there is no picture to make again.', 400, 'VALIDATION_ERROR');

  let productName = null;
  if (ad.creativeSourceType === 'creative') {
    const current = await Creative.findOne({ where: { id: ad.creativeSourceId, organizationId }, attributes: ['id', 'productName'] });
    productName = current && current.productName ? current.productName : null;
  }
  productName = productName || (await resolveBestProductForCampaign(organizationId, draft.goalDescription || ''));
  if (!productName) {
    throw new AppError('Making a new picture needs a real product with photos. Add one to your products first, or pick a different creative.', 400, 'VALIDATION_ERROR');
  }
  const says = [ad.headline, ad.primaryText].filter(Boolean).join(' - ');
  const [creative] = await generateCreative(organizationId, userId, {
    creativeType: 'ad_creative',
    prompt: `An ad creative for the campaign goal: ${draft.goalDescription || draft.name}.${says ? ` The ad says: ${says}.` : ''} Make it look different from the previous version.`,
    productName,
  }, undefined, { candidates: 1 });
  if (!creative || creative.status !== 'completed') {
    throw new AppError((creative && creative.errorMessage) || 'The picture could not be made this time. Nothing was charged; try again.', 502, 'AI_PROVIDER_ERROR');
  }
  return updateDraftAdCreative(organizationId, userId, adId, { creativeSourceType: 'creative', creativeSourceId: creative.id });
};

// The person changes how the campaign bids, its conversion window and the languages it is for. One campaign, one choice for every ad set. Only a draft that is not approved.
// The catalogs (and their product sets) this ad account can promote - what the draft's catalog choice is picked from.
const listCatalogs = async (organizationId, userId, adAccountId) => {
  await assertMembership(organizationId, userId);
  const account = await MetaAdAccount.unscoped().findOne({ where: { id: adAccountId, organizationId, status: 'connected' } });
  if (!account) throw new AppError('Ad account not found or not connected.', 404, 'NOT_FOUND');
  return metaCatalog.list(account, decrypt(account.accessToken), { fresh: true });
};

// A person's catalog choice on a draft: turn catalog ads off, or pick a catalog / product set. Only a sales campaign, and only while it is still a draft.
const updateDraftCatalog = async (organizationId, userId, draftId, body) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const draft = await CampaignDraft.findOne({ where: { id: draftId, organizationId } });
  if (!draft) throw new AppError('Campaign draft not found.', 404, 'NOT_FOUND');
  if (draft.status !== 'draft') throw new AppError('This campaign has already been approved and can no longer be edited.', 400, 'VALIDATION_ERROR');
  if (body.useCatalog === false) {
    await draft.update({ catalogId: null, catalogName: null, productSetId: null, productSetName: null, catalogReason: null });
    return getDraft(organizationId, userId, draftId);
  }
  if (draft.objective !== 'OUTCOME_SALES') throw new AppError('Catalog ads are for sales campaigns.', 400, 'VALIDATION_ERROR');
  if (draft.specialAdCategory !== 'NONE') throw new AppError('Catalog ads cannot be used for ads in a Special Ad Category.', 400, 'VALIDATION_ERROR');
  const account = await MetaAdAccount.unscoped().findOne({ where: { id: draft.adAccountId, organizationId, status: 'connected' } });
  if (!account) throw new AppError('Ad account not found or not connected.', 404, 'NOT_FOUND');
  const catalogs = await metaCatalog.list(account, decrypt(account.accessToken), { fresh: true });
  const keepCatalog = body.catalogId === undefined && draft.catalogId && catalogs.some((c) => c.id === draft.catalogId);
  const choice = await metaCatalog.choose(catalogs, draft.goalDescription || draft.name, { catalogId: body.catalogId || (keepCatalog ? draft.catalogId : undefined), productSetId: body.productSetId });
  if (!choice) throw new AppError('No product catalog with products in it was found for this ad account. Connect your store to Meta (for Shopify: the Facebook & Instagram app) first.', 400, 'VALIDATION_ERROR');
  // whatever the person chose is theirs: the reason says so even when they only picked the catalog and the platform filled in the set
  const reason = body.productSetId || body.catalogId ? { ...choice.reason, source: 'person', lines: [...choice.reason.lines] } : choice.reason;
  await draft.update({ catalogId: choice.catalog.id, catalogName: choice.catalog.name, productSetId: choice.productSet.id, productSetName: choice.productSet.name, catalogReason: reason });
  return getDraft(organizationId, userId, draftId);
};

const updateDraftBidding = async (organizationId, userId, draftId, body) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const draft = await CampaignDraft.findOne({ where: { id: draftId, organizationId }, include: [{ model: CampaignDraftAdSet, as: 'adSets' }] });
  if (!draft) throw new AppError('Campaign draft not found.', 404, 'NOT_FOUND');
  if (draft.status !== 'draft') throw new AppError('This campaign has already been approved and can no longer be edited.', 400, 'VALIDATION_ERROR');
  if (!draft.adSets.length) throw new AppError('This campaign has no ad sets.', 400, 'VALIDATION_ERROR');

  const baseGoal = getMetaConfigForObjective(draft.objective).optimizationGoal;
  // the goal the ad sets had before any return target (a traffic campaign may be on landing page views, not the objective's default)
  const currentGoal = draft.adSets[0].optimizationGoal;
  const plainGoal = currentGoal === 'VALUE' ? baseGoal : currentGoal;
  const updates = {};
  let goal = currentGoal;

  if (body.bidStrategy !== undefined) {
    const adSetsDaily = draft.adSets.map((a) => (draft.budgetType === 'LIFETIME' ? Number(a.budgetAmount) / Math.max(1, Math.ceil((new Date(draft.endDate) - Date.now()) / 86400000)) : Number(a.budgetAmount)));
    const checked = metaBidding.checkPersonChoice({
      strategy: body.bidStrategy, bidAmount: body.bidAmount, roasFloor: body.roasFloor, objective: draft.objective,
      optimizationGoal: body.bidStrategy === 'RETURN_TARGET' ? 'VALUE' : plainGoal, dailyBudgetPerAdSet: draft.budgetStrategy === 'CBO' ? null : Math.min(...adSetsDaily), currency: draft.currency,
    });
    if (checked.problem) throw new AppError(checked.problem, 400, 'VALIDATION_ERROR');
    Object.assign(updates, { bidStrategy: checked.ok.strategy, bidAmount: checked.ok.bidAmount, roasFloor: checked.ok.roasFloor });
    goal = checked.ok.strategy === 'RETURN_TARGET' ? 'VALUE' : plainGoal;
  }
  if (body.attributionWindow !== undefined) {
    const key = body.attributionWindow || 'DEFAULT';
    if (!metaBidding.ATTRIBUTION_KEYS.includes(key)) throw new AppError('Choose one of the conversion windows offered.', 400, 'VALIDATION_ERROR');
    if (key !== 'DEFAULT' && !metaBidding.CONVERSION_GOALS.includes(goal)) throw new AppError('A conversion window only applies to a campaign optimised for purchases or sign-ups.', 400, 'VALIDATION_ERROR');
    updates.attributionWindow = key === 'DEFAULT' ? null : key;
  } else if (updates.bidStrategy && updates.attributionWindow === undefined && !metaBidding.CONVERSION_GOALS.includes(goal)) {
    updates.attributionWindow = null;
  }
  let languages;
  if (body.languages !== undefined) {
    if (Array.isArray(body.languages) && body.languages.length && draft.specialAdCategory !== 'NONE') throw new AppError('Language targeting cannot be used for ads in a Special Ad Category.', 400, 'VALIDATION_ERROR');
    const names = metaLanguages.cleanNames(body.languages);
    if (Array.isArray(body.languages) && body.languages.length && names.length < new Set(body.languages.map((n) => String(n).trim().toLowerCase())).size) throw new AppError(`Choose from the languages offered (at most ${metaLanguages.MAX_LANGUAGES}).`, 400, 'VALIDATION_ERROR');
    languages = names.length ? await metaLanguages.resolve(names, decrypt((await MetaAdAccount.unscoped().findByPk(draft.adAccountId)).accessToken)) : [];
    updates.languages = languages.length ? languages : null;
  }
  updates.biddingReason = { source: 'person', lines: ['You set this yourself.'], aiWhy: null };

  await draft.update(updates);
  for (const adSet of draft.adSets) {
    const patch = {};
    if (goal !== adSet.optimizationGoal) patch.optimizationGoal = goal;
    if (languages !== undefined) {
      const targeting = { ...(adSet.targeting || {}) };
      if (languages.length) targeting.locales = metaLanguages.localeIds(languages); else delete targeting.locales;
      patch.targeting = targeting;
    }
    if (Object.keys(patch).length) await adSet.update(patch);
  }
  return getDraft(organizationId, userId, draftId);
};

const rejectDraft = async (organizationId, userId, draftId) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const draft = await CampaignDraft.findOne({ where: { id: draftId, organizationId } });
  if (!draft) throw new AppError('Campaign draft not found.', 404, 'NOT_FOUND');
  if (draft.status !== 'draft') throw new AppError('Only a draft awaiting approval can be rejected.', 400, 'VALIDATION_ERROR');
  await draft.update({ status: 'rejected' });
  return draft;
};

// The Meta creative of an ad that IS an existing post: Meta is given the post, not a picture and text.
//   Facebook post  -> object_story_id "<PAGE_ID>_<POST_ID>" (the Instagram identity is added when the Page has one, so the same post can show on Instagram as the business)
//   Instagram post -> object_id (the Page) + instagram_user_id + source_instagram_media_id; the link and button are optional and are added when the ad has a destination
const existingPostCreativeParams = ({ ad, page, instagramUserId, includeInstagramIdentity, link, accessToken }) => {
  const post = ad.existingPost;
  const tags = 'utm_source={{site_source_name}}&utm_medium=paid_social&utm_campaign={{campaign.name}}&utm_content={{adset.name}}&utm_term={{ad.name}}&utm_id={{campaign.id}}';
  if (post.platform === 'instagram') {
    const igId = post.instagramUserId || instagramUserId;
    if (!igId) throw new AppError(`Ad "${ad.name}" uses an Instagram post, but no Instagram account is linked to this Page any more. Choose a different creative.`, 400, 'VALIDATION_ERROR');
    return {
      name: `${ad.name} - creative`,
      object_id: page.platformAccountId,
      instagram_user_id: igId,
      source_instagram_media_id: post.id,
      ...(link ? { call_to_action: JSON.stringify({ type: ad.ctaType || 'LEARN_MORE', value: { link } }) } : {}),
      url_tags: tags,
      access_token: accessToken,
    };
  }
  return {
    name: `${ad.name} - creative`,
    object_story_id: post.id,
    ...(includeInstagramIdentity && instagramUserId ? { instagram_user_id: instagramUserId } : {}),
    url_tags: tags,
    access_token: accessToken,
  };
};

const getSourceImageUrl = async (organizationId, sourceType, sourceId) => {
  if (sourceType === 'creative') {
    const c = await Creative.findOne({ where: { id: sourceId, organizationId } });
    return c?.imageUrl;
  }
  if (sourceType === 'carousel') {
    const c = await Carousel.findOne({ where: { id: sourceId, organizationId } });
    return c?.coverImageUrl;
  }
  if (sourceType === 'video') {
    // Ads require an image or video asset Meta can ingest directly - a
    // generated video's hosted URL isn't guaranteed to be ingestible as
    // an image-based creative the same way, so video-sourced ads are not
    // yet supported for real creation (still selectable at draft time,
    // but approval will fail clearly rather than silently create a
    // broken ad).
    return null;
  }
  return null;
};

// The link an ad is sent to Meta with: the ad's own destination if the person gave one, otherwise the business website. The one place this is decided, so the check
// before anything is created and the real call can never disagree.
const destinationFor = (ad, organization) => (ad && ad.destinationUrl) || (organization && organization.website) || null;

// A destination link typed by a person, cleaned and checked, or a clear 400 saying what is wrong with it. Blank = null = use the business website.
const cleanLinkOrThrow = (input) => {
  try { return cleanDestinationUrl(input); } catch (err) { throw new AppError(err.message, 400, 'VALIDATION_ERROR'); }
};

// Builds the real object_story_spec payload for an ad, branching on what
// kind of asset it's actually built from - each is its own genuine Meta
// structure, not a flattened approximation:
//   image    -> link_data with a picture
//   carousel -> link_data with child_attachments (one real card per slide)
//   video    -> video_data with a video_id and thumbnail. Meta rejects a
//               video_id inside link_data outright (error subcode 1443050),
//               so video can't be a variant of the image path. video_data
//               requires a call_to_action, and unlike link_data the
//               destination link lives inside the CTA's value.
// Returns the field(s) to spread into object_story_spec, or null when the
// asset can't be turned into a valid ad (a carousel with under 2 cards, a
// missing image, a video that wasn't prepared).
const buildCreativeStoryFields = async (organizationId, sourceType, sourceId, { website, headline, description, primaryText, ctaType, metaVideo, cardLinks: perCard }) => {
  if (sourceType === 'video') {
    if (!metaVideo?.videoId || !metaVideo?.thumbnailUrl) return null;
    return {
      video_data: {
        video_id: metaVideo.videoId,
        image_url: metaVideo.thumbnailUrl,
        message: primaryText,
        title: headline,
        call_to_action: { type: ctaType, value: { link: website } },
      },
    };
  }

  if (sourceType === 'carousel') {
    const carousel = await Carousel.findOne({ where: { id: sourceId, organizationId } });
    const slides = carousel?.slides || [];
    if (slides.length < 2) return null; // Meta requires at least 2 cards for a real carousel ad
    return {
      link_data: {
        message: primaryText,
        link: website,
        // caption must be a real URL, not marketing copy - omitted here so
        // Meta applies its own documented default (falls back to the link
        // URL above) rather than risk sending non-URL text like a headline.
        child_attachments: slides.map((slide, slideIndex) => ({
          // a card's own page when it has one (proposed from the products, or set by the person), otherwise the ad's link
          link: (perCard && perCard[slideIndex] && perCard[slideIndex].url) || website,
          picture: slide.imageUrl,
          name: slide.heading || headline,
          description: slide.body || '',
        })),
        call_to_action: { type: ctaType },
      },
    };
  }

  // creative (single image) - the original, still-correct path
  const imageUrl = await getSourceImageUrl(organizationId, sourceType, sourceId);
  if (!imageUrl) return null;
  return {
    link_data: {
      message: primaryText,
      link: website,
      picture: imageUrl,
      // The headline and description shown in review were never sent for an image ad, so the ad went out without them. `name` is the headline, `description` the line under it.
      ...(headline ? { name: headline } : {}),
      ...(description ? { description } : {}),
      call_to_action: { type: ctaType },
    },
  };
};

// THE critical safety gate. Requires owner-level access given the real
// financial stakes. Every object created here is explicitly forced to
// PAUSED status - approval creates real objects on Meta, but a separate,
// distinct action is still required to actually start spending money.
const approveDraftInternal = async (organizationId, userId, draftId) => {
  await assertMembership(organizationId, userId, ['owner']);
  // Deliberately NOT using getDraft() here - it exists to shape data for
  // display (resolving each ad's creative into a plain, toJSON'd object
  // with a computed image URL), which strips away everything that makes
  // this a live, writable Sequelize instance. Every .update() call below
  // - on the draft itself, each ad set, and each ad - needs a real
  // instance to write through.
  const draft = await CampaignDraft.findOne({ where: { id: draftId, organizationId }, ...withFullDraft });
  if (!draft) throw new AppError('Campaign draft not found.', 404, 'NOT_FOUND');
  // A draft that failed partway can be approved again: it resumes from the next missing Meta object instead of starting over (see metaResumableCreate).
  if (draft.status !== 'draft' && draft.status !== 'failed') {
    throw new AppError('This campaign has already been processed.', 400, 'VALIDATION_ERROR');
  }
  // The ad account must still be connected: it can be disconnected between planning and approval, and then the campaign would be refused by Meta partway through. Checked first,
  // before anything is written, and says what to do (the Page below is treated the same way).
  const account = await MetaAdAccount.unscoped().findOne({ where: { id: draft.adAccountId, organizationId, status: 'connected' } });
  if (!account) {
    throw new AppError(
      'The Meta ad account for this campaign is no longer connected. Reconnect it under Meta Ads settings, then approve again, or reject this draft and generate a new one with another ad account. Nothing was created on Meta.',
      400,
      'AD_ACCOUNT_DISCONNECTED'
    );
  }
  // Image quality gate: every picture in every ad is checked before anything is created on Meta. A Meta carousel ad uses the slides, not the cover.
  await assetGate.assertEligible(organizationId, (draft.adSets || []).flatMap((set) => set.ads || [])
    .filter((ad) => ['creative', 'carousel'].includes(ad.creativeSourceType) && ad.creativeSourceId)
    .map((ad) => ({ sourceType: ad.creativeSourceType, sourceId: ad.creativeSourceId, skipCover: true })), { suffix: ' Nothing was created on Meta.' });
  const accessToken = decrypt(account.accessToken);

  // Looks an object up on Meta by exact name under its parent - used only to adopt something an earlier, interrupted attempt already created.
  const listOnMeta = async (path, name, { filterByName = true } = {}) => {
    const out = [];
    let res = await axios.get(`${MARKETING_BASE}/${path}`, {
      params: { fields: 'id,name,created_time', limit: 100, access_token: accessToken, ...(filterByName ? { filtering: JSON.stringify([{ field: 'name', operator: 'EQUAL', value: name }]) } : {}) },
    });
    for (let page = 1; ; page += 1) {
      out.push(...(res.data.data || []));
      const next = res.data.paging?.next;
      if (!next || page >= 10) break;
      res = await axios.get(next);
    }
    return out.filter((o) => o.name === name);
  };

  // The explicitly selected, already-validated Page from generation time -
  // never "whichever connected Page happens to be found first," which was
  // the real bug: a business with multiple Pages and multiple Ad Accounts
  // had no guarantee this draft's Page actually matched its Ad Account.
  if (!draft.pageId) {
    // Only reachable for a draft generated before this field existed.
    throw new AppError(
      'This draft was created before Page selection existed and has no Page on record. Reject it and generate a new draft, which will ask you to select a Page.',
      400,
      'VALIDATION_ERROR'
    );
  }
  const page = await SocialAccount.unscoped().findOne({
    where: { id: draft.pageId, organizationId, platform: 'facebook', status: 'connected' },
  });
  if (!page) {
    throw new AppError(
      "The Page selected for this campaign is no longer connected. Reconnect it under Social Accounts, or reject this draft and generate a new one with a different Page.",
      400,
      'VALIDATION_ERROR'
    );
  }
  // Re-validated here, not just trusted from generation time - the same
  // real pairing (this exact Page, this exact ad account) could have
  // become invalid since then (the Page's access revoked from the
  // Business Manager, permissions changed, etc), and this is the last
  // point before it's actually used to create real ads.
  await assertPageEligibleForAdAccount(account.metaAdAccountId, accessToken, page.platformAccountId);
  // Genuinely optional - a business may not have linked Instagram to
  // their Page at all. When present, ads on Instagram placements
  // correctly attribute to the business's own Instagram identity
  // instead of a generic representation of the Page. Only the ID is
  // needed here, not the access token.
  // Queried live against this specific page, not a separately-stored
  // SocialAccount record - an organization can have multiple connected
  // Pages, and an independent lookup had no guarantee of returning the
  // Instagram account actually linked to THIS page. Meta validates that
  // the Instagram identity must be linked to the page_id in the same
  // request, so this must reflect the real, current linkage for this
  // exact page, not just any connected Instagram account for the org.
  // Sent as instagram_user_id: from Marketing API v22.0, Meta rejects the
  // old instagram_actor_id inside object_story_spec outright (error
  // subcode 2238281), and this app runs v25.0. Under the old field name
  // the retry below would have silently stripped the identity from every
  // ad, so Instagram placements - Reels and Stories included - would
  // have been attributed to the Page instead of the business's own
  // Instagram account, with no error to notice.
  let instagramUserId;
  try {
    const pageDetailResponse = await axios.get(`${MARKETING_BASE}/${page.platformAccountId}`, {
      params: { fields: 'instagram_business_account', access_token: decrypt(page.accessToken) },
    });
    instagramUserId = pageDetailResponse.data.instagram_business_account?.id;
  } catch (err) {
    console.error('[campaignBuilder] live Instagram linkage check failed, continuing without Instagram identity:', err.message);
  }
  const organization = await businessWebsite.fillBlank(await Organization.findByPk(organizationId));
  // Every ad needs somewhere to send people: its own link, or else the business website. Only an ad with neither stops approval, and the message names it.
  for (const adSet of draft.adSets) {
    for (const ad of adSet.ads) {
      // an existing post carries its own link (a Facebook post) or opens on Instagram, so it needs none from here
      if (!ad.existingPost && !destinationFor(ad, organization)) {
        throw new AppError(
          `Ad "${ad.name}" has no destination link, and this business has no website to fall back on - approving would create a real ad with nowhere to send people. Enter a link for the ad, or add a website under Brand Setup first. Nothing was created on Meta.`,
          400,
          'VALIDATION_ERROR'
        );
      }
    }
  }

  // Re-validated here, not just at draft generation time - a draft can
  // sit unapproved for days or weeks, so the endDate that was genuinely
  // 2+ days out when generated could now be in the past, or too close
  // to satisfy Meta's own 24-hour-minimum ad set duration requirement.
  const startTime = new Date(Date.now() + 5 * 60 * 1000); // 5-minute buffer so Meta never sees a start_time that's already passed by the time the request lands
  const endTime = new Date(draft.endDate);
  endTime.setUTCHours(23, 59, 59, 0); // run through the end of the chosen day, not from its midnight start
  if (endTime - startTime < 24 * 60 * 60 * 1000) {
    throw new AppError(
      'This draft\'s end date is no longer far enough in the future to approve (Meta requires a campaign to run for at least 24 hours). Reject this draft and generate a new one with a later end date.',
      400,
      'VALIDATION_ERROR'
    );
  }

  // Meta requires special_ad_category_country whenever any real category
  // is set - a real, previously-missing required field that would have
  // made every non-NONE special-category campaign fail outright at
  // Meta's API, unrelated to targeting compliance at all. Resolved from
  // this organization's own real country, the same one already used for
  // Google Ads geo-targeting, so it isn't guessed or defaulted separately.
  // Pre-flight: everything that can be known WITHOUT calling Meta is checked before the first write, so a campaign that can't succeed never leaves a half-built campaign behind.
  // (Before this, the pixel and objective/optimization checks ran inside the ad set loop - after the campaign already existed on Meta.)
  let conversionEvent = null;
  {
    const preConfig = getMetaConfigForObjective(draft.objective);
    if (preConfig.needsPixel && !account.primaryPixelId) {
      throw new AppError(
        'This campaign is set to optimize for website conversions, but this ad account has no primary Pixel chosen. Select one under Meta Ads settings, then approve again. Nothing was created on Meta.',
        400,
        'VALIDATION_ERROR'
      );
    }
    // Conversion tracking is a hard prerequisite for Leads and Sales. The event must be PROVEN to fire on this Pixel; if Meta cannot be asked, approval
    // is blocked (fail closed), before anything is written to Meta.
    if (preConfig.needsPixel) {
      conversionEvent = await resolveConversionEvent({
        objective: draft.objective,
        defaultEvent: preConfig.pixelEventType,
        recommended: draft.leadEventType,
        pixelId: account.primaryPixelId,
        accessToken,
        check: hasEventFiredOnPixel,
      });
      if (conversionEvent.fellBack) console.error(`[campaignBuilder] recommended lead event "${conversionEvent.requested}" has never fired on pixel ${account.primaryPixelId}; using ${conversionEvent.eventType}`);
    }
    for (const adSet of draft.adSets) {
      validateMetaCampaignConfig(
        draft.objective,
        adSet.optimizationGoal,
        adSet.billingEvent,
        preConfig.needsPixel ? { pixel_id: account.primaryPixelId, custom_event_type: conversionEvent.eventType } : { page_id: page.platformAccountId }
      );
    }
  }

  // Re-checked here because the budget may have been edited since generation (see findBudgetProblem). A failed lookup skips the check - Meta's own validation remains the last line.
  if (!draft.metaCampaignId) {
    let minimums = null;
    try { minimums = await fetchMinimumDailyBudgets(account, accessToken); } catch (err) { console.error('[campaignBuilder] minimum budget lookup failed at approval, skipping early check:', err.message); }
    const budgetProblem = findBudgetProblem({ minimums, adSets: draft.adSets, budgetStrategy: draft.budgetStrategy, budgetType: draft.budgetType, budgetAmount: draft.budgetAmount, endDate: draft.endDate, currency: draft.currency });
    if (budgetProblem) throw new AppError(budgetProblem, 400, 'VALIDATION_ERROR');
    const allocationProblem = findAllocationProblem({ budgetStrategy: draft.budgetStrategy, budgetAmount: draft.budgetAmount, adSets: draft.adSets, currency: draft.currency });
    if (allocationProblem) throw new AppError(allocationProblem, 400, 'VALIDATION_ERROR');
  }

  let specialAdCategoryCountryCode = null;
  if (draft.specialAdCategory !== 'NONE') {
    const organization = await businessWebsite.fillBlank(await Organization.findByPk(organizationId));
    specialAdCategoryCountryCode = countryNameToIsoCode(organization?.country);
    if (!specialAdCategoryCountryCode) {
      throw new AppError(
        `This campaign is declared under Meta's "${draft.specialAdCategory}" Special Ad Category, which requires a real country - but this organization's country ("${organization?.country || 'not set'}") could not be resolved to one. Set a specific country under Brand Setup first.`,
        400,
        'VALIDATION_ERROR'
      );
    }
  }

  // -------------------------------------------------------------------
  // PRE-FLIGHT. Everything above and in this block only reads and prepares;
  // nothing exists on Meta until the try block below. That ordering is the
  // point: a video can take minutes to process on Meta's side, and a
  // failure after the campaign is created would strand a paused campaign.
  // Anything that can fail for a slow-or-fixable reason fails HERE, with
  // the draft untouched and safe to approve again.
  // -------------------------------------------------------------------
  // Placement vs. creative, strictly - the draft may have been edited since
  // generation, and Reels/Stories need genuinely vertical creative.
  for (const adSet of draft.adSets) {
    const problems = checkPlacementCompatibility(adSet.placement, await resolveAdAssets(organizationId, adSet.ads));
    if (problems.length) {
      throw new AppError(`Ad set "${adSet.name}" is set to ${adSet.placement} placement, but: ${problems.join(' ')} Nothing was created on Meta. Change the placement or the creative and approve again.`, 400, 'VALIDATION_ERROR');
    }
  }
  // Each asset is checked again now: it must still be a finished picture or video.
  for (const adSet of draft.adSets) {
    for (const ad of adSet.ads) {
      if (draft.catalogId || ad.existingPost) continue; // the picture of a catalog ad is the product's, and an existing post is checked by Meta itself
      const standing = await adAssets.assessOne(organizationId, ad.creativeSourceType, ad.creativeSourceId, {});
      if (standing && standing.blocked) {
        throw new AppError(`Ad "${ad.name}" uses a creative that can't be used: ${standing.blocked} Nothing was created on Meta. Pick a different creative for this ad and approve again.`, 400, 'ASSET_NOT_ELIGIBLE');
      }
    }
  }
  // The campaign review: anything it marks as a blocker stops a first approval, before anything is sent to Meta. It runs after the checks above so their specific
  // messages come first; it adds what they do not cover (no creative, no location, empty copy). A draft resuming after a failure is not re-reviewed.
  if (draft.status === 'draft') await require('./campaignScorecard.service').gateApproval('meta', organizationId, userId, draftId);
  // Videos: uploaded into this ad account's library, processed, and given a
  // thumbnail, one at a time, before any Meta object is created.
  // With several ads per ad set, a draft can reference several distinct
  // videos - and each may need up to ~45s of Meta processing. Prepared one
  // after another that could stretch a single approval request to minutes,
  // so distinct videos are prepared concurrently, once each (the same video
  // used by several ads is uploaded and polled a single time).
  const videoAds = [];
  for (const adSet of draft.adSets) {
    for (const ad of adSet.ads) {
      if (ad.creativeSourceType === 'video' && !draft.catalogId) videoAds.push(ad); // a catalog ad shows the product, so no video is uploaded for it
    }
  }
  const uniqueVideoIds = [...new Set(videoAds.map((ad) => ad.creativeSourceId))];
  const preparedByVideoId = {};
  await Promise.all(
    uniqueVideoIds.map(async (videoId) => {
      const video = await Video.findOne({ where: { id: videoId, organizationId, status: 'completed' } });
      if (!video) {
        const firstAd = videoAds.find((ad) => ad.creativeSourceId === videoId);
        throw new AppError(`Ad "${firstAd.name}" uses a video that no longer exists or isn't finished. Pick a different creative.`, 400, 'VALIDATION_ERROR');
      }
      preparedByVideoId[videoId] = await ensureVideoReadyOnMeta({ video, account, accessToken });
    })
  );
  const preparedVideos = {};
  for (const ad of videoAds) preparedVideos[ad.id] = preparedByVideoId[ad.creativeSourceId];
  // Dry-run every ad's creative now. A carousel with under 2 usable cards or
  // an image that's gone missing used to be discovered only inside the
  // creation loop below - after the campaign and ad set already existed on
  // Meta, stranding them. Building the same payload here, before anything is
  // created, turns that into a clean failure with nothing to clean up.
  for (const adSet of draft.adSets) {
    for (const ad of adSet.ads) {
      if (draft.catalogId || ad.existingPost) continue; // a catalog ad's picture comes from the product, and an existing post has no creative to prepare
      const dryRun = await buildCreativeStoryFields(organizationId, ad.creativeSourceType, ad.creativeSourceId, {
        website: destinationFor(ad, organization),
        headline: ad.headline,
        description: ad.description,
        primaryText: ad.primaryText,
        ctaType: ad.ctaType,
        metaVideo: preparedVideos[ad.id],
      });
      if (!dryRun) {
        throw new AppError(
          `Ad "${ad.name}" can't be turned into a real ad - its image is missing, or it's a carousel with fewer than 2 usable slides. Nothing was created on Meta. Pick a different creative and approve again.`,
          400,
          'VALIDATION_ERROR'
        );
      }
    }
  }

  // The bidding choice is checked before anything exists on Meta, for the same reason.
  for (const adSet of draft.adSets) {
    const biddingProblem = metaBidding.findConfigProblem(draft, { optimizationGoal: adSet.optimizationGoal });
    if (biddingProblem) throw new AppError(`${biddingProblem} Nothing was created on Meta. Change the bidding on the draft and approve again.`, 400, 'VALIDATION_ERROR');
  }

  // A catalog campaign promotes a product set that must still exist and still hold products - checked now, before anything is created.
  if (draft.catalogId) {
    const usable = await metaCatalog.stillUsable(account, accessToken, draft.productSetId);
    if (!usable.ok) {
      throw new AppError(usable.reason === 'empty'
        ? `The product set "${draft.productSetName}" has no products in it now. Nothing was created on Meta. Pick another product set or turn catalog ads off on the draft, then approve again.`
        : `The product set "${draft.productSetName}" could not be found on Meta. Nothing was created on Meta. Pick another product set or turn catalog ads off on the draft, then approve again.`, 400, 'VALIDATION_ERROR');
    }
  }

  try {
    // 1. Campaign - PAUSED
    const isCbo = draft.budgetStrategy === 'CBO';
    const isLifetime = draft.budgetType === 'LIFETIME';
    const { id: metaCampaignId } = await ensureCreated({
      row: draft,
      idField: 'metaCampaignId',
      startedField: 'metaCreateStartedAt',
      label: `the campaign "${draft.name}"`,
      lookup: () => listOnMeta(`${account.metaAdAccountId}/campaigns`, draft.name),
      create: async () => {
    const campaignResponse = await axios.post(`${MARKETING_BASE}/${account.metaAdAccountId}/campaigns`, null, {
      params: {
        name: draft.name,
        objective: draft.objective,
        status: 'PAUSED',
        special_ad_categories: JSON.stringify(draft.specialAdCategory === 'NONE' ? [] : [draft.specialAdCategory]),
        // Advantage+ catalog ads: the campaign names the catalog (Meta's documented place for it); the ad set names the product set.
        ...(draft.catalogId ? { promoted_object: JSON.stringify({ product_catalog_id: draft.catalogId }) } : {}),
        ...(specialAdCategoryCountryCode ? { special_ad_category_country: JSON.stringify([specialAdCategoryCountryCode]) } : {}),
        ...(isCbo
          ? {
              // CBO: one pooled budget at the campaign level, which Meta
              // shifts across ad sets toward whichever is winning - the
              // sum of every ad set's intended share (set below purely
              // as an informational reference, not an enforced spend).
              // daily_budget and lifetime_budget are mutually exclusive
              // on Meta's side - only ever one is sent, never both.
              [isLifetime ? 'lifetime_budget' : 'daily_budget']: Math.round(Number(draft.budgetAmount) * 100),
            }
          : {
              // ABO: no campaign-level budget - each ad set enforces its
              // own independent daily_budget (set below), not a shared
              // pool, so budget sharing between ad sets is correctly off.
              is_adset_budget_sharing_enabled: false,
            }),
        // Under one pooled budget Meta wants a cost target or minimum return on the campaign itself; highest volume is left as it always was.
        ...metaBidding.campaignParams(draft),
        access_token: accessToken,
      },
    });
    return campaignResponse.data.id;
      },
    });

    // Computed once for the whole campaign, not per ad set - one
    // objective, one deterministic Meta configuration, shared by every
    // ad set below exactly as Meta itself expects.
    const metaConfig = getMetaConfigForObjective(draft.objective);

    for (const adSet of draft.adSets) {
      if (adSet.targeting?.use_lookalike) {
        const country = adSet.targeting.geo_locations?.countries?.[0];
        // Re-validated here, not just trusted from generation time - the
        // same defense-in-depth principle as everywhere else in this
        // file: a draft can be edited after generation via updateAdSet,
        // so this is the one point right before a real Meta asset is
        // actually created, not a value carried forward on faith.
        const { sourceType, ratio, highValueThreshold } = validateLookalikeSpec(adSet.targeting.use_lookalike);
        let lookalike = null;
        if (country) {
          try {
            lookalike = await getOrCreateLookalikeAudience(account, accessToken, country, sourceType, ratio, highValueThreshold);
          } catch (err) {
            console.error('[campaignBuilder] lookalike audience resolution failed, continuing without it:', err.message);
          }
        }
        const { use_lookalike, ...restTargeting } = adSet.targeting;
        adSet.targeting = lookalike
          ? { ...restTargeting, custom_audiences: [...(restTargeting.custom_audiences || []), { id: lookalike.id, name: lookalike.name }] }
          : restTargeting;
      }
      // Required as of Meta Marketing API v23.0 whenever targeting uses
      // non-default, constrained settings (real interests, custom
      // audiences, or a specific age range - all common here) - without
      // an explicit value, ad set creation is rejected outright with
      // "Advantage Audience Flag Required". But opting in unconditionally
      // is wrong too: Advantage+ Audience fixes age_max at 65 and only
      // allows age_min between 18-25, so a genuine, intentional age range
      // (e.g. 25-45 for an age-relevant product) would either be silently
      // overridden or rejected outright, as it was here. Only opt in when
      // the ad set's age targeting is already compatible with that
      // constraint - otherwise opt out, correctly respecting the
      // business's real, deliberate age choice over maximizing reach.
      //
      // Demographic-restricted Special Ad Categories are a deliberate
      // exception to that compatibility check, forced to stay off instead
      // of computed: current, recent guidance on whether Advantage+
      // Audience is genuinely safe alongside these categories is directly
      // conflicting even across sources from the same few months, with at
      // least one specific, recent source stating manual targeting with
      // Advantage+ Audience off is still the required setup here. Given
      // real legal exposure and no genuine benefit - this app already
      // applies Meta's maximally broad, compliant age/gender defaults for
      // these categories regardless of this flag - staying off is the
      // only defensible choice while the real rule is this unsettled, not
      // a value to compute from age data sanitizeTargetingForSpecialAdCategory
      // is about to strip anyway.
      const categoryRestrictsDemographics = SPECIAL_AD_CATEGORY_RULES[draft.specialAdCategory]?.restrictsDemographics;
      const isAdvantageAudienceCompatible =
        !categoryRestrictsDemographics &&
        (adSet.targeting.age_max === undefined || adSet.targeting.age_max >= 65) &&
        (adSet.targeting.age_min === undefined || (adSet.targeting.age_min >= 18 && adSet.targeting.age_min <= 25));
      adSet.targeting = {
        ...adSet.targeting,
        targeting_automation: { advantage_audience: isAdvantageAudienceCompatible ? 1 : 0 },
      };

      // 2. Ad set - PAUSED
      // promoted_object is decided by the SAME deterministic mapping used
      // at generation time (getMetaConfigForObjective), not by reading
      // back whatever optimization_goal ended up stored - one campaign,
      // one objective, one real source of truth for what Meta needs here.
      // OUTCOME_AWARENESS/TRAFFIC/ENGAGEMENT resolve against the connected
      // Page; OUTCOME_LEADS/SALES genuinely need a Meta Pixel - the
      // explicitly chosen primaryPixelId, never "whichever pixel this ad
      // account's /adspixels happens to list first". A serious advertiser
      // can have several (an old website's pixel, the current real one,
      // even another brand's pixel sharing the same ad account), and
      // picking blindly could optimize - and report conversions - against
      // entirely the wrong website.
      let promotedObject = { page_id: page.platformAccountId };
      if (metaConfig.needsPixel) {
        if (!account.primaryPixelId) {
          throw new AppError(
            'This campaign is set to optimize for website conversions, but this ad account has no primary Pixel chosen. Select one under Meta Ads settings first, or regenerate this draft with a different goal (e.g. link clicks).',
            400,
            'VALIDATION_ERROR'
          );
        }

        // The event was resolved and proven to fire during the pre-flight checks above (fail closed), before anything was written to Meta.
        promotedObject = { pixel_id: account.primaryPixelId, custom_event_type: conversionEvent.eventType };
      }

      // The hard backstop, immediately before the real network call: even
      // though metaConfig came from the deterministic picker above, not
      // from anything the AI controls, this confirms the exact values
      // about to be sent are genuinely within Meta's documented rules -
      // catching a bug in that picker here, not as a Meta API error after
      // the fact.
      if (draft.catalogId) promotedObject = { ...promotedObject, product_set_id: draft.productSetId };
      validateMetaCampaignConfig(draft.objective, adSet.optimizationGoal, adSet.billingEvent, promotedObject);

      // The same backstop for Special Ad Category targeting: generateDraft
      // and updateAdSet both already sanitize, but re-sanitizing here,
      // immediately before the one real network call that actually sends
      // targeting to Meta, means no path to this line - present, future,
      // or one this review missed - can ever put a non-compliant field on
      // the wire. Applying it twice to already-clean targeting is a no-op;
      // the only cost of being wrong here is the one that matters.
      const finalTargeting = applyPlacementTargeting(sanitizeTargetingForSpecialAdCategory(adSet.targeting, draft.specialAdCategory), adSet.placement);

      const { id: metaAdSetId } = await ensureCreated({
        row: adSet,
        idField: 'metaAdSetId',
        startedField: 'metaCreateStartedAt',
        label: `the ad set "${adSet.name}"`,
        lookup: () => listOnMeta(`${metaCampaignId}/adsets`, adSet.name),
        create: async () => {
      const adSetResponse = await axios.post(`${MARKETING_BASE}/${account.metaAdAccountId}/adsets`, null, {
        params: {
          name: adSet.name,
          campaign_id: metaCampaignId,
          // Only set under ABO - under CBO the campaign already holds
          // the pooled budget (set above), and an ad set here doesn't
          // need or want its own independent budget. daily_budget and
          // lifetime_budget are mutually exclusive on Meta's side.
          ...(isCbo ? {} : { [isLifetime ? 'lifetime_budget' : 'daily_budget']: Math.round(Number(adSet.budgetAmount) * 100) }), // real currency -> smallest unit
          targeting: JSON.stringify(finalTargeting),
          optimization_goal: adSet.optimizationGoal,
          billing_event: adSet.billingEvent,
          // Required whenever no bid amount or bid constraints are
          // supplied - LOWEST_COST_WITHOUT_CAP ("Highest Volume" in Ads
          // Manager) lets Meta auto-optimize bidding within the budget
          // above, with no manual bid cap or ROAS floor needed.
          ...metaBidding.adSetParams(draft, { optimizationGoal: adSet.optimizationGoal }),
          promoted_object: JSON.stringify(promotedObject),
          // Meaningful specifically for REACH: without a real frequency
          // cap, Meta's delivery system chases the cheapest repeat
          // impressions on the same responsive people rather than
          // actually spreading reach across more unique people - which
          // defeats the entire point of optimizing for REACH. 2
          // impressions per 7 days matches general best practice for
          // top-of-funnel reach campaigns specifically.
          ...(adSet.optimizationGoal === 'REACH'
            ? { frequency_control_specs: JSON.stringify([{ event: 'IMPRESSIONS', interval_days: 7, max_frequency: 2 }]) }
            : {}),
          // A real, enforced stop date - without this, Meta defaults an
          // ad set with a daily_budget to run indefinitely until someone
          // manually pauses it (the actual gap this closes).
          start_time: Math.floor(startTime.getTime() / 1000),
          end_time: Math.floor(endTime.getTime() / 1000),
          status: 'PAUSED',
          access_token: accessToken,
        },
      });
      return adSetResponse.data.id;
        },
      });
      await adSet.update({ targeting: adSet.targeting });

      for (const ad of adSet.ads) {
        if (ad.metaAdId) continue; // already fully created by an earlier attempt
        const storyFields = ad.existingPost
          ? {}
          : draft.catalogId
          ? { template_data: metaCatalog.templateData({ message: ad.primaryText, link: destinationFor(ad, organization), ctaType: ad.ctaType }) }
          : await buildCreativeStoryFields(organizationId, ad.creativeSourceType, ad.creativeSourceId, {
            website: destinationFor(ad, organization),
            headline: ad.headline,
            description: ad.description,
            primaryText: ad.primaryText,
            ctaType: ad.ctaType,
            metaVideo: preparedVideos[ad.id],
            cardLinks: ad.cardLinks,
          });
        if (!storyFields) {
          throw new AppError(
            `Ad "${ad.name}" can't be turned into a real ad - its image is missing, or it's a carousel with fewer than 2 usable slides. Pick a different creative.`,
            400,
            'VALIDATION_ERROR'
          );
        }

        // 3. Ad creative - references the existing, already-hosted image(s)
        const buildCreativeParams = (includeInstagramIdentity) => (ad.existingPost ? existingPostCreativeParams({ ad, page, instagramUserId, includeInstagramIdentity, link: destinationFor(ad, organization), accessToken }) : {
          name: `${ad.name} - creative`,
          ...(draft.catalogId ? { product_set_id: draft.productSetId } : {}),
          object_story_spec: JSON.stringify({
            page_id: page.platformAccountId,
            ...(includeInstagramIdentity && instagramUserId ? { instagram_user_id: instagramUserId } : {}),
            ...storyFields,
          }),
          // Real UTM tracking so this campaign's traffic and conversions
          // can actually be attributed in Google Analytics or any other
          // tool - kept as a separate field rather than hand-building
          // query params into the link itself, per Meta's own guidance.
          // Meta resolves these dynamic macros itself at the moment
          // someone actually clicks, using the real campaign/ad set/ad,
          // rather than a name or ID this app would have to guess or
          // keep in sync by hand.
          url_tags:
            'utm_source={{site_source_name}}&utm_medium=paid_social&utm_campaign={{campaign.name}}&utm_content={{adset.name}}&utm_term={{ad.name}}&utm_id={{campaign.id}}',
          access_token: accessToken,
        });

        const { id: metaCreativeId } = await ensureCreated({
          row: ad,
          idField: 'metaCreativeId',
          startedField: 'metaCreativeStartedAt',
          label: `the creative for ad "${ad.name}"`,
          lookup: () => listOnMeta(`${account.metaAdAccountId}/adcreatives`, `${ad.name} - creative`, { filterByName: false }),
          create: async () => {
        let creativeResponse;
        try {
          creativeResponse = await axios.post(`${MARKETING_BASE}/${account.metaAdAccountId}/adcreatives`, null, {
            params: buildCreativeParams(true),
          });
        } catch (err) {
          // Instagram identity is an enhancement, not a requirement - an
          // ad works perfectly well attributed to the Page alone. Whatever
          // the underlying reason Meta rejected this specific
          // instagram_user_id (permissions, business-manager linkage, or
          // something else), that should never block the whole campaign
          // approval when a plain, Page-only creative would succeed.
          const rejectionMessage = err.response?.data?.error?.message || '';
          const rejectedInstagramIdentity =
            instagramUserId && ad.existingPost?.platform !== 'instagram' && (rejectionMessage.includes('instagram_user_id') || rejectionMessage.includes('instagram_actor_id'));
          if (!rejectedInstagramIdentity) throw err;
          logHttpError('[campaignBuilder] Meta rejected this Instagram identity, retrying with the Page alone', err);
          creativeResponse = await axios.post(`${MARKETING_BASE}/${account.metaAdAccountId}/adcreatives`, null, {
            params: buildCreativeParams(false),
          });
        }

        return creativeResponse.data.id;
          },
        });

        // 4. Ad - PAUSED
        await ensureCreated({
          row: ad,
          idField: 'metaAdId',
          startedField: 'metaAdStartedAt',
          label: `the ad "${ad.name}"`,
          lookup: () => listOnMeta(`${metaAdSetId}/ads`, ad.name),
          create: async () => {
        const adResponse = await axios.post(`${MARKETING_BASE}/${account.metaAdAccountId}/ads`, null, {
          params: {
            name: ad.name,
            adset_id: metaAdSetId,
            creative: JSON.stringify({ creative_id: metaCreativeId }),
            status: 'PAUSED',
            access_token: accessToken,
          },
        });
        return adResponse.data.id;
          },
        });
      }
    }

    await draft.update({ status: 'created', approvedByUserId: userId, approvedAt: new Date() });
    return getDraft(organizationId, userId, draftId);
  } catch (err) {
    const message = err.response?.data?.error?.message || err.message || 'Unknown error';
    logHttpError('[campaignBuilder] approval/creation failed:', err);
    // Whatever WAS successfully created (e.g. the campaign, before an ad
    // set failed) keeps its real Meta ID on the relevant row - nothing is
    // silently lost, so the person can see exactly how far it got and
    // fix it manually in Meta Ads Manager if needed.
    // These two are the resume guard speaking, not a failure: another attempt may still be running, or Meta needs a person to look. Say so as it is, and leave the draft's state alone.
    if (err.code === 'OPERATION_IN_PROGRESS' || err.code === 'AMBIGUOUS_EXISTING_OBJECT') throw err;
    await draft.update({ status: 'failed', errorMessage: message });
    throw new AppError(`Campaign creation failed partway through: ${message}. What was already created on Meta is kept and will not be created again - approve this draft again to continue from where it stopped.`, 502, 'CAMPAIGN_CREATE_ERROR');
  }
};

// For the review UI's "pick a different creative" control - every real,
// completed asset the organization has, across all three types.
const listAvailableCreatives = async (organizationId, userId) => {
  await assertMembership(organizationId, userId);
  const [creatives, carousels, videos] = await Promise.all([
    Creative.findAll({ where: { organizationId, status: 'completed' }, order: [['createdAt', 'DESC']] }),
    Carousel.findAll({ where: { organizationId, status: 'completed' }, order: [['createdAt', 'DESC']] }),
    Video.findAll({ where: { organizationId, status: 'completed' }, order: [['createdAt', 'DESC']] }),
  ]);
  return {
    creatives: creatives.map((c) => ({ id: c.id, sourceType: 'creative', imageUrl: c.imageUrl, aspect: c.aspectRatio, label: c.prompt?.slice(0, 60) })),
    carousels: carousels.map((c) => ({ id: c.id, sourceType: 'carousel', imageUrl: c.coverImageUrl, label: c.topic || c.coverHeadline })),
    videos: videos.map((v) => ({ id: v.id, sourceType: 'video', videoUrl: v.videoUrl, aspect: v.generationMethod === 'ai_reel' ? '9:16' : '1:1', label: v.topic || 'Untitled video' })),
  };
};

// Authorization runs BEFORE the idempotency claim, with the same bar the
// inner function enforces: a replayed result is served straight from the
// cache without the inner function ever running, so if the check lived
// only inside it, any user could be handed another organization's cached
// approval result. The key is also scoped to the organization, so a
// replay can never cross tenants.
const approveDraft = async (organizationId, userId, draftId) => {
  await assertMembership(organizationId, userId, ['owner']);
  return runIdempotent(`meta-campaign-approve-${organizationId}-${draftId}`, () => approveDraftInternal(organizationId, userId, draftId));
};

// The campaign is built with what this business's OWN past campaigns have shown - what worked AND what failed - and it records exactly which learnings it was given, so its
// result can later be measured against them. A learning that is unproven is only ever offered as "worth testing", and nothing here is ever described to the AI as proven.
const generateDraft = async (organizationId, userId, data) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  // If the ledger cannot be read the campaign really is built without learnings - and the record says that is why, rather than leaving it to look as if there were none to give.
  const learning = await learningLoop.getLearningContext(organizationId, 'meta').catch((err) => {
    console.error('[metaBuilder] could not read the learning ledger:', err.message);
    return { text: null, selections: [], ledgerError: err };
  });
  const draft = await generateDraftCore(organizationId, userId, data, learning);
  // The draft is saved and is returned whatever happens next. A failure to record what it was given is reported on the draft (learningProvenance) and can be retried
  // (POST .../learning/provenance/retry); it is never swallowed and never causes the draft to be generated or saved a second time.
  const target = { organizationId, platform: 'meta', targetType: 'meta_campaign_draft', targetId: draft.id };
  const learningProvenance = learning.ledgerError
    ? await learningLoop.recordLedgerUnavailable({ ...target, error: learning.ledgerError })
    : await learningLoop.recordProvenance({ ...target, selections: learning.selections });
  return { ...(typeof draft.toJSON === 'function' ? draft.toJSON() : draft), learningProvenance };
};

module.exports = {
  ensureMetaAccountCurrency,
  generateDraft,
  getDecisionRecord,
  generateCreativesForCampaign,
  listDrafts,
  getDraft,
  updateAdSet,
  updateBudget,
  campaignBudgetAmount,
  updateDraftAdCreative,
  regenerateDraftAdCreative,
  updateDraftAdDestination,
  updateDraftAdCardLinks,
  updateDraftBidding,
  updateDraftCatalog,
  listCatalogs,
  destinationFor,
  listAvailableCreatives,
  listEligiblePages,
  rejectDraft,
  approveDraft,
  VALID_OBJECTIVES,
  VALID_CTA_TYPES,
  META_CAMPAIGN_RULES,
  validateMetaCampaignConfig,
  getMetaConfigForObjective,
  VALID_SPECIAL_AD_CATEGORIES,
  SPECIAL_AD_CATEGORY_RULES,
  sanitizeTargetingForSpecialAdCategory,
  LEAD_EVENT_OPTIONS,
  AD_ANGLES,
  AD_OFFERS,
  AD_HOOK_TYPES,
  MAX_ADS_PER_AD_SET,
  normalizeAdVariants,
  LOOKALIKE_SOURCE_TYPES,
  validateLookalikeSpec,
  AD_PLACEMENTS,
  PLACEMENT_TARGETING,
  checkPlacementCompatibility,
  resolveAdAssets,
  applyPlacementTargeting,
  findBudgetProblem,
  findAllocationProblem,
  minimumForBillingEvent,
};
