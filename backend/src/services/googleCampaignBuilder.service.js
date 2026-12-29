const aiLog = require('../utils/aiLog.util');
const { endDateTime, startNowInTimeZone, isValidTimeZone } = require('../utils/googleDates.util');
const axios = require('axios');
const {
  GoogleCampaignDraft,
  GoogleCampaignDraftAdGroup,
  GoogleCampaignDraftAd,
  GoogleCampaignDraftAssetGroup,
  GoogleCampaignPlan,
  GoogleAdAccount,
  BrandProfile,
  Organization,
  Creative,
  sequelize,
} = require('../models');
const { Op } = require('sequelize');
const { assertMembership } = require('./organizationAccess.service');
const { runIdempotent } = require('./idempotency.service');
const draftStatus = require('./googleDraftStatus');
const { isGoogleRevokedTokenError } = require('../utils/googleErrors.util');
const { buildContext, formatContextAsText } = require('./businessBrain.service');
const brainVersions = require('./businessBrainVersion.service');
const decisionRecords = require('./aiDecisionRecord.service');
const { buildGoogleDecisionRecord, REASONING_KEYS: DECISION_REASONING_KEYS } = require('./decisionRecord/google');
const { sanitizeReasoning } = require('./decisionRecord/shared');
const { getLatestDnaContext } = require('./googleCreativeIntelligence.service');
const adAssets = require('./adAssetSelection.service');
const planFreshness = require('./planFreshness.service');
const { decrypt } = require('../utils/tokenEncryption.util');
const { buildDisplayUrl } = require('./privateAsset.service');
const { googleAdsHeaders } = require('../utils/googleAdsHeaders.util');
const { STRATEGIES, fetchBiddingSignals, signalsFromSelection, fetchScopedCost, decideBiddingStrategy, toCampaignBidding } = require('./googleBidding.service');
const {
  GOAL_TYPES,
  fetchConversionSetup,
  buildSetupView,
  validateSelection,
  buildConversionSetupRecord,
  configureCampaignConversionGoal,
  createConversionAction,
  fetchTagSnippets,
  CREATABLE,
} = require('./googleConversionSetup.service');
const { microsToUnits } = require('./googleAds.service');
const { countryNameToIsoCode } = require('../utils/countryIsoCode.util');
const { BASELINE_NEGATIVE_ENGINE, businessSelfText, urlText, fetchSearchTerms } = require('./googleNegativeKeywords.service');
const { resolveKeywordGroups, isSmartBidding, applyKeywordEdits, fetchKeywordMetrics, LIMITS: KEYWORD_LIMITS } = require('./googleKeywords.service');
const { buildIntentContext, buildLandingPageCandidates, chooseLandingPage, intentGuidance, stripCompetitorMentions } = require('./googleIntent.service');
const googleSitelinks = require('./googleSitelinks.service');
const googleMerchant = require('./googleMerchant.service');
const businessWebsite = require('./businessWebsite.service');
const { pageKey: sitelinkPageKey } = googleSitelinks;
const aiMaxArch = require('./googleAiMax.service');
const pmaxExtras = require('./googlePmaxExtras.service');
const learningLoop = require('./learning.service');
const { searchLocations, validateLocationTargeting, buildLocationCriteria, geoTargetTypeSetting, positiveGeoResourceNames } = require('./googleLocation.service');
const { VALID_MATCH_TYPES } = require('./googleCampaignPlanner.service');
const { parseAiJson } = require('../utils/parseAiJson.util');
const aiProvider = require('./ai');
const schemas = require('./ai/schemas');
const env = require('../config/env');
const AppError = require('../errors/AppError');
const assetGate = require('./assetGate.service');
const {
  PMAX,
  pmaxBudgetName,
  cleanAndValidateTextAssets,
  resolveBusinessName,
  prepareAllImages,
  buildPerformanceMaxOperations,
  parseMutateResults,
  cleanSearchThemes,
  applySearchThemes,
  computeBudgetAdvisory,
} = require('./googlePerformanceMax.service');

const EDITOR_ROLES = ['owner', 'admin', 'editor'];
const { cleanDestinationUrl } = require('../utils/destinationUrl.util');
// A link a person typed, cleaned and checked - or a 400 saying what is wrong with it. Blank = null.
const cleanLinkOrThrow = (input) => {
  try { return cleanDestinationUrl(input); } catch (err) { throw new AppError(err.message, 400, 'VALIDATION_ERROR'); }
};
const OWNER_ROLE = ['owner']; // approving real spend requires the highest role, same bar as Meta's Step 33
const GOOGLE_ADS_BASE = `https://googleads.googleapis.com/${env.google.adsApiVersion}`;
const MICROS_PER_UNIT = 1_000_000;

// Google's specific, actionable reasons are GoogleAdsFailure objects in a
// "details" array, and response.message itself is only ever a generic summary
// like "Request contains an invalid argument." - reading just that summary (or
// falling through to axios's own "Request failed with status code 400") would
// leave every real failure reason invisible.
//
// Where that "details" array sits is NOT consistent across what is documented:
// this code was originally written for the bare shape ({code, message,
// details}) - the shape real responses had when it was built - while Google's
// own forum threads show the same failure both bare and wrapped in the
// standard Google envelope ({"error": {code, message, status, details}}).
// Both are accepted, so a response in either shape yields the real reason.
const extractGoogleAdsErrorMessage = (err) => {
  const body = err.response?.data;
  const envelope = body?.error && typeof body.error === 'object' ? body.error : body;
  const failureDetail = envelope?.details?.find((d) => d['@type']?.includes('GoogleAdsFailure'));
  const specificErrors = failureDetail?.errors;
  if (specificErrors?.length) {
    const message = specificErrors
      .map((e) => {
        const field = e.location?.fieldPathElements?.map((p) => p.fieldName).join('.');
        return field ? `${e.message} (field: ${field})` : e.message;
      })
      .join('; ');
    // v25 refuses real accounts from a Google Cloud project that only has TEST
    // access. Google's own message is terse; this says what to actually do.
    const needsAccessLevel = specificErrors.some((e) => e.errorCode?.authorizationError === 'CLOUD_PROJECT_NOT_APPROVED_FOR_PRODUCTION');
    // A custom conversion goal must live in the account that owns conversion tracking. If detection missed that this account's
    // tracking is managed elsewhere, Google says so with this code - turn it into the actual explanation.
    const wrongConversionOwner = specificErrors.some((e) => Object.values(e.errorCode || {}).includes('CUSTOM_GOAL_DOES_NOT_BELONG_TO_GOOGLE_ADS_CONVERSION_CUSTOMER'));
    if (needsAccessLevel) {
      return `${message} This Google Cloud project only has Test access, which Google Ads API v25 does not allow on real accounts. Open the Google Ads API Overview page for the Cloud project that owns this app's OAuth client and apply for Explorer or Basic access.`;
    }
    if (wrongConversionOwner) {
      return `${message} This Google Ads account's conversion tracking is managed in another (manager) account, so its conversion goals have to be set there - set this campaign's goals in Google Ads.`;
    }
    return message;
  }
  return envelope?.message || body?.message || err.message;
};

// There is deliberately NO fixed list of negative keywords here. A list of "universal" negatives (jobs, careers, course, diy, how to...) was
// appended to every Search campaign, and it is not universal: it blocks "course" for a course company, "jobs" and "hiring" for a recruiter,
// "diy" and "how to" for a DIY brand - the searches they exist for. Negatives now come from BASELINE_NEGATIVE_ENGINE (googleNegativeKeywords
// .service): the AI PROPOSES candidates with reasons, and deterministic checks against the business, the campaign's own keywords and ad copy,
// and the account's real search terms decide. A keyword is never blocked solely because it appears in a generic list.

const SYSTEM_PROMPT = `You are writing a real, launch-ready Google Search Ads campaign structure. Given a business's real context, a budget, ad groups with real keywords, and a goal, write the actual ad group names, and for EACH ad group, real Responsive Search Ad content.

Every ad group needs 3-15 headlines (each 30 characters or fewer - Google's real limit) and 2-4 descriptions (each 90 characters or fewer - Google's real limit). Ground every headline/description in the real business context and keyword themes given - reference actual products/value propositions, don't write generic ad copy. If real proven ad copy patterns are given, follow them.

Also propose negative keyword CANDIDATES - searches likely to waste THIS business's budget. Each needs an "intent" (one of JOB_SEEKER, LEARNER, INFORMATIONAL, FREE_SEEKER, USED_OR_REPAIR, COMPETITOR, OTHER) and a one-sentence "reason" that points at a specific fact about this business. Think through those intents one at a time and propose a term ONLY if this business clearly does not serve that intent, saying why. NEVER propose a word just because it is commonly blocked: a course company must never get "course", a recruiter must never get "jobs" or "hiring", a DIY brand must never get "diy" or "how to" - if the business itself sells, offers, advertises or targets it, it is NOT a negative. Never propose a word that appears in the keywords or the ad copy you are writing. Your candidates are checked afterwards against the business, its keywords, its ad copy and its real search history, and anything that fails is discarded - so only propose what you can justify. Use 1-6 words each. An empty list is the right answer if nothing genuinely applies.

Also write 4-8 real callouts (each 25 characters or fewer - Google's real limit) - short, specific selling points grounded in the real business context (e.g. "Same-Day Response", "Licensed & Insured"), not generic filler. And, only if it genuinely fits this business, one structured snippet: pick EXACTLY ONE header from "Service Catalog" or "Types" (whichever fits better - these are the only two safe, universally-applicable headers; every other real Google Ads header like "Amenities" or "Featured Hotels" only fits specific verticals and must not be used here) with 3-10 real values (each 25 characters or fewer). Omit structuredSnippet entirely if neither header genuinely fits.

Also write a real display path for EACH ad group: 15 characters or fewer, lowercase, no spaces, a real word or short phrase from that specific ad group's own keyword theme (not the campaign as a whole) - shown appended to the domain in the ad's displayed URL to reinforce relevance to whoever sees it (e.g. "yoga-classes" for a Yoga Classes ad group, not a generic word that could apply to any ad group).

Also suggest 1-3 real audience interest keywords for EACH ad group - genuine in-market or affinity interests someone likely to want this specific ad group's offering would have (e.g. "yoga" and "fitness" for a Yoga Classes ad group, not generic terms). These only ever ADD signal for Smart Bidding to use - they never narrow who the ad can reach, so it's fine to suggest a real, honest interest even if not every person with that interest would convert.


- Also explain your creative choices in "decisionReasoning": one or two plain sentences on why this copy suits this business and these searchers, and up to 3 real risks of the campaign. Base it ONLY on facts present in the context you were given; never cite a number or result that was not given to you.

Respond with ONLY a JSON object matching exactly this shape:
{
  "campaignName": "string",
  "decisionReasoning": {"creativeWhy": "string", "risks": ["string"]},
  "negativeKeywordCandidates": [{"term": "string", "intent": "JOB_SEEKER|LEARNER|INFORMATIONAL|FREE_SEEKER|USED_OR_REPAIR|COMPETITOR|OTHER", "reason": "string"}],
  "callouts": ["string", ...],
  "structuredSnippet": {"header": "Service Catalog" or "Types", "values": ["string", ...]},
  "adGroups": [
    {"name": "string - matching one of the given ad group themes", "headlines": ["string", ...], "descriptions": ["string", ...], "path1": "string, 15 characters or fewer, lowercase, no spaces - a real word from this ad group's own theme (e.g. \\"yoga-classes\\" for a Yoga Classes ad group), shown in the ad's URL to reinforce relevance", "audienceKeywords": ["string", ...]}
  ]
}`;

// Draft generation only - zero real Google API calls happen here.
// Everything is persisted to our own database and reviewed before any
// real object is created on Google, mirroring Meta's exact safety
// pattern in campaignBuilder.service.js.
// Google's real Responsive Search Ad limits, enforced in code rather than trusted from the prompt:
// headlines 30 characters (max 15), descriptions 90 characters (max 4). Anything that isn't a string is dropped.
const RSA_LIMITS = { HEADLINE_CHARS: 30, MAX_HEADLINES: 15, DESCRIPTION_CHARS: 90, MAX_DESCRIPTIONS: 4, MIN_HEADLINES: 3, MIN_DESCRIPTIONS: 2 };
const cleanRsaText = ({ headlines, descriptions }) => {
  const ok = (t, max) => typeof t === 'string' && t.trim().length > 0 && t.length <= max;
  const dedupe = (list) => { const seen = new Set(); return list.filter((t) => { const k = t.trim().toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; }); };
  return {
    headlines: dedupe((Array.isArray(headlines) ? headlines : []).filter((h) => ok(h, RSA_LIMITS.HEADLINE_CHARS))).slice(0, RSA_LIMITS.MAX_HEADLINES),
    descriptions: dedupe((Array.isArray(descriptions) ? descriptions : []).filter((d) => ok(d, RSA_LIMITS.DESCRIPTION_CHARS))).slice(0, RSA_LIMITS.MAX_DESCRIPTIONS),
  };
};

// Callouts and structured snippet values: 25 characters or fewer; the snippet header is only ever "Service Catalog" or "Types".
const cleanSearchExtensions = (parsed) => {
  const callouts = (Array.isArray(parsed?.callouts) ? parsed.callouts : [])
    .filter((c) => typeof c === 'string' && c.trim().length > 0 && c.length <= 25)
    .map((c) => c.trim());
  const SAFE_SNIPPET_HEADERS = ['Service Catalog', 'Types'];
  let structuredSnippet = null;
  if (parsed?.structuredSnippet && SAFE_SNIPPET_HEADERS.includes(parsed.structuredSnippet.header)) {
    const values = (Array.isArray(parsed.structuredSnippet.values) ? parsed.structuredSnippet.values : [])
      .filter((v) => typeof v === 'string' && v.trim().length > 0 && v.length <= 25)
      .map((v) => v.trim());
    if (values.length >= 3) structuredSnippet = { header: parsed.structuredSnippet.header, values: values.slice(0, 10) };
  }
  return { callouts, structuredSnippet };
};

// The AI Decision Record for a Google draft. Best-effort: a campaign the person is about to review is never lost because its explanation could not be saved.
const saveGoogleDecisionRecord = async ({ organizationId, userId, draft, data, adAccount, plan, decisionInputs, learning, parsed, bidding, location, keywordReport, negativeKeywords, channelType, keywordGroups, creative }) => {
  try {
    const built = buildGoogleDecisionRecord({
      data, currency: adAccount.currencyCode || 'USD', channelType, bidding, location, keywordGroups, keywordReport, negativeKeywords, creative,
      reasoning: sanitizeReasoning(parsed.decisionReasoning, DECISION_REASONING_KEYS),
      inputs: decisionInputs, learning: learning || { selections: [] }, plan, conversionBased: isSmartBidding(bidding?.strategy),
    });
    await decisionRecords.saveRecord({ organizationId, platform: 'google', subjectId: draft.id, userId, inputs: decisionInputs, confidence: built.confidence, record: built.record });
  } catch (err) {
    console.error('[googleCampaignBuilder] could not save the AI Decision Record:', err.message);
  }
};

const getDecisionRecord = async (organizationId, userId, draftId) => decisionRecords.presentRecord(await decisionRecords.requireRecord(organizationId, userId, 'google', draftId), {});

// The account's own currency, time zone and name, which are saved when it is connected. That read can fail (a Test-access Cloud project, for one) and leave them empty -
// and a draft used to call an unknown currency "USD". The budget a campaign is created with is in the ACCOUNT's currency, so the draft must show that one: when any is missing
// it is read from Google now and saved. A currency that still cannot be found refuses the draft (retryable) rather than guessing.
const ensureAccountDetails = async (adAccount) => {
  if (adAccount.currencyCode && adAccount.timeZone && adAccount.name) return;
  try {
    const full = await GoogleAdAccount.unscoped().findByPk(adAccount.id);
    const headers = googleHeaders(await getAccessToken(decrypt(full.refreshToken)), full.loginCustomerId);
    const res = await gaqlPost(headers, full.googleCustomerId)({ query: 'SELECT customer.time_zone, customer.descriptive_name, customer.currency_code FROM customer' });
    const c = res.results?.[0]?.customer || {};
    const fill = {};
    if (!adAccount.currencyCode && /^[A-Z]{3}$/.test(String(c.currencyCode || ''))) fill.currencyCode = c.currencyCode;
    if (!adAccount.timeZone && isValidTimeZone(c.timeZone)) fill.timeZone = c.timeZone;
    if (!adAccount.name && c.descriptiveName) fill.name = c.descriptiveName;
    if (Object.keys(fill).length) await adAccount.update(fill);
  } catch (err) {
    console.error("[googleCampaignBuilder] could not read the account's details (currency, time zone, name):", extractGoogleAdsErrorMessage(err));
  }
  if (!adAccount.currencyCode) {
    throw new AppError("Couldn't read this Google Ads account's currency just now, so the budget can't be shown in the right currency. Try again in a moment.", 502, 'GOOGLE_API_ERROR');
  }
};

const generateDraftCore = async (organizationId, userId, data, learning = null) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);

  const adAccount = await GoogleAdAccount.findOne({ where: { id: data.adAccountId, organizationId, status: 'connected' } });
  if (!adAccount) throw new AppError('Ad account not found or not connected.', 404, 'NOT_FOUND');
  await ensureAccountDetails(adAccount);

  let plan = null;
  if (data.campaignPlanId) {
    plan = await GoogleCampaignPlan.findOne({ where: { id: data.campaignPlanId, organizationId } });
    if (!plan) throw new AppError('That campaign plan was not found in this workspace.', 404, 'NOT_FOUND');
  }
  // A saved plan is only used if it is still true for THIS campaign (account, currency, budget, goal, Business Brain and strategy as they were when it was written).
  // If something material changed the build stops before any work is paid for; the person chooses a new plan or to use the old one as background only.
  let planFreshnessRecord = null;
  let planIsHistory = false;
  if (plan) {
    const stamp = await brainVersions.stampFor(organizationId, 'google');
    planFreshnessRecord = planFreshness.check({
      plan,
      request: { adAccountId: adAccount.id, currency: adAccount.currencyCode, budgetAmount: data.budgetAmount, goalDescription: data.goalDescription },
      versions: { businessBrain: stamp.businessBrainVersion, strategy: stamp.strategyVersion },
    });
    if (planFreshnessRecord.status === 'changed') {
      if (!data.reuseOutdatedPlan) throw new AppError(planFreshness.outOfDateMessage(planFreshnessRecord), 409, 'PLAN_OUT_OF_DATE', planFreshness.outOfDateDetails(planFreshnessRecord));
      planFreshnessRecord.reusedAsHistory = true;
      planIsHistory = true;
    }
  }
  // The plan's recommendation is the default, an explicit choice wins. (A plan reused only as background does not decide anything.)
  // Both Search and Performance Max are built end to end now - the planner
  // can recommend either and the builder will build it.
  const channelType = data.campaignType || (planIsHistory ? null : plan?.recommendedChannelType) || 'SEARCH';
  const planBinding = {
    freshness: planFreshnessRecord,
    adherence: !plan ? null : planIsHistory ? { planId: plan.id, asHistory: true } : { planId: plan.id, channelType: { planned: plan.recommendedChannelType, final: channelType, kept: channelType === plan.recommendedChannelType, ...(channelType !== plan.recommendedChannelType ? { reason: 'You chose a different campaign type than the plan recommended.' } : {}) } },
  };
  if (!['SEARCH', 'PERFORMANCE_MAX'].includes(channelType)) {
    throw new AppError('campaignType must be SEARCH or PERFORMANCE_MAX.', 400, 'VALIDATION_ERROR');
  }

  // Google requires every API-created campaign to carry the advertiser's
  // own EU political advertising self-declaration (creation fails with
  // FieldError.REQUIRED without it). It's a legal statement only the
  // advertiser can make, so it's never defaulted - checked again here, not
  // just by the route's validator.
  if (typeof data.containsEuPoliticalAdvertising !== 'boolean') {
    throw new AppError('Declare whether this campaign contains political advertising targeted at the European Union - Google requires an answer for every campaign.', 400, 'VALIDATION_ERROR');
  }

  // A link the person typed is their decision and is used as it is for every ad. Left blank, the business website is the starting point and each ad group may be sent
  // to a better-matching page of that site.
  const chosenUrl = cleanLinkOrThrow(data.finalUrl);
  const finalUrl = chosenUrl || (await businessWebsite.forOrganization(organizationId));
  if (!finalUrl) {
    throw new AppError('A landing page URL is required for a real Google ad - provide one, or add a website to your Brand Profile first.', 400, 'VALIDATION_ERROR');
  }

  // Where it runs - checked against Google first (cheap, and a bad place is the quickest thing to refuse).
  // AI Max is a Search feature. Refused up front for anything else - before any Google call or AI spend.
  if (channelType !== 'SEARCH' && data.aiMax && (data.aiMax.enabled || data.aiMax.textCustomization || data.aiMax.finalUrlExpansion)) {
    throw new AppError('AI Max is an option for Search campaigns only.', 400, 'VALIDATION_ERROR');
  }
  // Video, audience signals and asset automation are Performance Max asset-group features. Refused up front for Search.
  if (channelType === 'SEARCH' && ((data.youtubeVideos || []).length || (data.audienceSignalIds || []).length || (data.assetAutomation && Object.values(data.assetAutomation).some(Boolean)))) {
    throw new AppError('Videos, audience signals and asset automation are options for Performance Max campaigns only.', 400, 'VALIDATION_ERROR');
  }
  const locationRecord = await decideLocation({ adAccount, input: data.locationTargeting });

  // Chosen before the AI call so a goal that can't be pursued is refused without spending a generation on it.
  const { bidding, conversionSetup: conversionSetupRecord } = await decideBidding({
    adAccount,
    goal: data.businessGoal,
    campaignType: channelType,
    dailyBudget: data.budgetAmount,
    currency: adAccount.currencyCode || 'USD',
    override: data.biddingStrategy,
    conversionGoalType: data.conversionGoalType,
    conversionActionIds: data.conversionActionIds,
  });

  const [businessContext, dnaContext] = await Promise.all([
    buildContext(organizationId),
    // the ledger's guidance already includes what the Ad DNA report found; the report on its own is only the fallback
    learning?.text ? Promise.resolve(learning.text) : getLatestDnaContext(organizationId).catch(() => null),
  ]);

  // The exact Business Brain text the AI reads is saved as a version (new only if it changed) along with the Ad DNA report and strategy in play.
  const decisionInputs = await brainVersions.snapshotInputs({ organizationId, platform: 'google', context: businessContext, text: formatContextAsText(businessContext) });

  if (channelType === 'PERFORMANCE_MAX') {
    return generatePerformanceMaxDraft({ organizationId, userId, data, adAccount, plan, planBinding, planIsHistory, finalUrl, businessContext, dnaContext, decisionInputs, learning, bidding, conversionSetup: conversionSetupRecord, locationTargeting: locationRecord });
  }

  // The keyword list. There is NO fallback that invents one: this used to become a single BROAD keyword made of the first three words of the
  // goal sentence - "I want to" - on the default path (a plan is optional). Every keyword, from the plan, the AI, the person or Google's Keyword
  // Planner, is checked; with nothing valid this throws NO_VALID_KEYWORDS and nothing is created or paid for (the ad copy is never requested).
  // AI Max: an EXPLICIT choice, default OFF (Google's own UI defaults new campaigns to on). It is assessed against the bidding strategy just decided - Google
  // says AI Max needs conversion-based Smart Bidding - and refused here, before any AI spend, if it can't work. Applied and read back at approval.
  const aiMaxAssessment = aiMaxArch.assessAiMax({ strategy: bidding.strategy, conversionsLast30Days: bidding.signals?.conversionsLast30Days });
  const aiMaxRecord = aiMaxArch.buildRecord({ choice: aiMaxArch.validateChoice({ choice: data.aiMax, assessment: aiMaxAssessment }), assessment: aiMaxAssessment });

  const intentCtx = buildIntentContext(businessContext);
  const { groups: keywordGroups, report: keywordReport } = await resolveKeywordGroups({
    plan: planIsHistory ? null : plan, // a plan reused only as background does not supply keywords
    userKeywords: data.seedKeywords || [],
    goalDescription: data.goalDescription,
    businessText: businessSelfText(businessContext),
    businessContextText: formatContextAsText(businessContext),
    finalUrl,
    geoTargetConstants: positiveGeoResourceNames(locationRecord),
    smartBidding: isSmartBidding(bidding.strategy),
    intentCtx,
    goal: data.businessGoal,
    io: { generateText: aiProvider.generateText, ...(await googleKeywordIo(adAccount.id)) },
  });

  const promptParts = [
    `Business context:\n${formatContextAsText(businessContext)}\n`,
    `Budget: ${data.budgetAmount} ${adAccount.currencyCode || 'USD'}`,
    `Goal: "${data.goalDescription}"`,
    `Real ad group themes and keywords to write ads for:\n${keywordGroups.map((g) => `- ${g.adGroupName}: ${g.keywords.map((k) => k.text).join(', ')}`).join('\n')}\n\nSEARCH INTENT - each ad group has ONE intent; write its ads for ITS searchers, not generic copy:\n${keywordGroups.map(intentGuidance).join('\n')}\n\nWrite exactly one ad group in your response for EACH theme above, and use each theme's name EXACTLY as written above for that ad group's "name".`,
  ];
  if (plan?.adCopyStrategy) promptParts.push(`\n${planIsHistory ? `${planFreshness.historyNote(planBinding.freshness)}\nOutdated ad copy strategy` : 'Ad copy strategy'}: ${plan.adCopyStrategy}`);
  if (dnaContext) promptParts.push(`\n${dnaContext}`);

  let raw;
  try {
    raw = await aiProvider.generateText({ json: true, schema: schemas.googleSearchCampaign, system: SYSTEM_PROMPT, prompt: promptParts.join('\n'), maxTokens: 3000 });
  } catch (err) {
    console.error('[googleCampaignBuilder] AI call failed:', err.message);
    throw new AppError('Could not generate a campaign draft right now. Please try again.', 502, 'AI_PROVIDER_ERROR');
  }

  const parsed = parseAiJson(raw);
  if (!parsed?.campaignName || !Array.isArray(parsed.adGroups) || parsed.adGroups.length === 0) {
    aiLog.failure({ operation: 'googleCampaignBuilder', kind: 'invalid_shape', raw, detail: 'invalid search draft structure' });
    throw new AppError('Could not generate a valid campaign draft. Please try again.', 502, 'AI_PARSE_ERROR');
  }

  // The AI only PROPOSES negatives. Whether each one is added is decided by deterministic checks it cannot talk its way past (see
  // googleNegativeKeywords.service): would it block this campaign's own keywords? does the business itself use the word? did searches
  // containing it already convert in this account? Evidence-backed terms are applied, the rest are suggestions for a person, and vetoed
  // ones are shown with the reason. Nothing is added merely because it is on a generic list.
  const negativePlan = BASELINE_NEGATIVE_ENGINE.buildPlan({
    aiCandidates: aiNegativeCandidates(parsed),
    positiveKeywords: keywordGroups.flatMap((g) => g.keywords.map((k) => k.text)),
    businessText: businessSelfText(businessContext),
    campaignText: campaignTextOf({
      headlines: parsed.adGroups.flatMap((g) => (Array.isArray(g.headlines) ? g.headlines : [])),
      descriptions: parsed.adGroups.flatMap((g) => (Array.isArray(g.descriptions) ? g.descriptions : [])),
      callouts: Array.isArray(parsed.callouts) ? parsed.callouts : [],
      snippetValues: Array.isArray(parsed.structuredSnippet?.values) ? parsed.structuredSnippet.values : [],
      finalUrl,
      goal: data.goalDescription,
    }),
    searchTerms: await loadSearchTerms(adAccount.id),
  });
  const negativeKeywords = BASELINE_NEGATIVE_ENGINE.appliedTerms(negativePlan);

  // Real limits, enforced here rather than trusted from the prompt
  // alone: callouts and structured snippet values must each be 25
  // characters or fewer (Google's real limit), and the structured
  // snippet header is only ever "Service Catalog" or "Types" - the
  // allowlist from the prompt, enforced again in code so a header
  // Google would flag as a mismatch can never reach the API.
  const { callouts, structuredSnippet } = cleanSearchExtensions(parsed);
  const assets = { callouts, structuredSnippet };

  // Every ad group is validated BEFORE the draft exists. An ad group must (a) have enough valid headlines and descriptions and (b) match a vetted keyword
  // group BY NAME. The old code gave an ad group whose name didn't match the FIRST group's keywords (two renamed groups got identical keywords), and
  // saved the draft even if every ad group was skipped - leaving a draft with no ad groups at all.
  const landingCandidates = buildLandingPageCandidates({ context: businessContext, defaultUrl: finalUrl });
  const adGroupSpecs = [];
  const usedKeywordGroups = new Set();
  const skippedAdGroups = [];
  for (const aiAdGroup of parsed.adGroups) {
    // Ads never name a competitor (Google restricts another brand's name in ad text) - any headline or description that does is dropped here.
    const stripped = stripCompetitorMentions({
      ...cleanRsaText(aiAdGroup),
      competitorNames: intentCtx.competitorNames,
    });
    const { headlines, descriptions } = stripped;
    if (stripped.removed > 0) keywordReport.warnings.push(`${stripped.removed} headline/description line${stripped.removed === 1 ? '' : 's'} in "${aiAdGroup.name}" named a competitor and ${stripped.removed === 1 ? 'was' : 'were'} removed.`);
    if (headlines.length < 3 || descriptions.length < 2) {
      skippedAdGroups.push(`"${aiAdGroup.name}" had too few valid headlines or descriptions`);
      continue;
    }
    const wanted = String(aiAdGroup.name ?? '').trim().toLowerCase();
    const matchingKeywordGroup = keywordGroups.find((g) => g.adGroupName.toLowerCase() === wanted && !usedKeywordGroups.has(g.adGroupName));
    if (!matchingKeywordGroup) {
      skippedAdGroups.push(`"${aiAdGroup.name}" did not match any keyword group by name`);
      continue;
    }
    usedKeywordGroups.add(matchingKeywordGroup.adGroupName);
    const rawPath1 = typeof aiAdGroup.path1 === 'string' ? aiAdGroup.path1.trim().toLowerCase() : '';
    const path1 = rawPath1.length > 0 && rawPath1.length <= 15 && !rawPath1.includes(' ') ? rawPath1 : null;
    const audienceKeywords = [...new Set(
      (Array.isArray(aiAdGroup.audienceKeywords) ? aiAdGroup.audienceKeywords : [])
        .filter((k) => typeof k === 'string' && k.trim().length > 0 && k.length <= 80)
        .map((k) => k.trim())
    )].slice(0, 3);
    // Ad group -> intent -> keywords -> LANDING PAGE: chosen from pages that really exist on the business's site (never a URL the AI wrote).
    const landing = chosenUrl
      ? { url: chosenUrl, reason: 'You chose this link for the campaign.', matched: false }
      : chooseLandingPage({ group: matchingKeywordGroup, candidates: landingCandidates, defaultUrl: finalUrl });
    adGroupSpecs.push({ name: matchingKeywordGroup.adGroupName, intent: matchingKeywordGroup.intent, keywords: matchingKeywordGroup.keywords, headlines, descriptions, path1, audienceKeywords, finalUrl: landing.url, landingPageReason: landing.reason });
  }
  const leftOut = keywordGroups.filter((g) => !usedKeywordGroups.has(g.adGroupName)).map((g) => g.adGroupName);
  if (adGroupSpecs.length === 0) {
    console.error('[googleCampaignBuilder] no usable ad group:', skippedAdGroups.join('; '));
    throw new AppError("The AI's ad copy didn't line up with your keyword groups, so nothing was created. Please generate again.", 502, 'AI_PARSE_ERROR');
  }
  if (leftOut.length) keywordReport.warnings.push(`These keyword groups were left out because no ad copy was written for them: ${leftOut.join(', ')}.`);
  keywordReport.leftOutGroups = leftOut;

  // Sitelinks: proposed from pages and products the business really has (no AI, no invented address). A failure here only means none are proposed.
  try {
    assets.sitelinks = googleSitelinks.propose({ context: businessContext, siteUrl: finalUrl, exclude: adGroupSpecs.map((g) => g.finalUrl), goal: data.goalDescription });
  } catch (err) {
    console.error('[googleCampaignBuilder] proposing sitelinks failed, continuing without them:', err.message);
    assets.sitelinks = [];
  }

  const draft = await GoogleCampaignDraft.create({
    organizationId,
    adAccountId: adAccount.id,
    googleCampaignPlanId: plan?.id || null,
    goalDescription: data.goalDescription,
    planFreshness: planBinding.freshness,
    planAdherence: planBinding.adherence,
    createdByUserId: userId,
    name: parsed.campaignName,
    advertisingChannelType: 'SEARCH',
    containsEuPoliticalAdvertising: data.containsEuPoliticalAdvertising,
    dailyBudget: data.budgetAmount,
    currency: adAccount.currencyCode || 'USD',
    endDate: data.endDate,
    keywordReport,
    aiMax: aiMaxRecord,
    negativeKeywords,
    negativeKeywordPlan: negativePlan,
    assets,
    businessGoal: data.businessGoal,
    bidding,
    conversionSetup: conversionSetupRecord,
    locationTargeting: locationRecord,
    // Search: not stored. Google no longer supports language targeting there (Sept 2026), so a stored
    // value would show on the draft as a setting that is never applied.
    language: null,
    businessBrainVersion: decisionInputs.brain.version,
    creativeDnaVersion: decisionInputs.dna?.version ?? null,
    strategyVersion: decisionInputs.strategy?.version ?? null,
    status: 'draft',
  });

  for (const spec of adGroupSpecs) {
    const adGroup = await GoogleCampaignDraftAdGroup.create({
      campaignDraftId: draft.id,
      name: spec.name,
      keywords: spec.keywords,
      intent: spec.intent || null,
      landingPageReason: spec.landingPageReason || null,
      audienceKeywords: spec.audienceKeywords,
    });
    await GoogleCampaignDraftAd.create({
      campaignDraftAdGroupId: adGroup.id,
      headlines: spec.headlines,
      descriptions: spec.descriptions,
      finalUrl: spec.finalUrl,
      path1: spec.path1,
    });
  }

  await saveGoogleDecisionRecord({
    organizationId, userId, draft, data, adAccount, plan, decisionInputs, learning, parsed, bidding, location: locationRecord, keywordReport, negativeKeywords, channelType: 'SEARCH',
    keywordGroups: adGroupSpecs,
    creative: { items: adGroupSpecs.map((g) => ({ adSet: g.name, headline: g.headlines[0], detail: `${g.headlines.length} headlines, ${g.descriptions.length} descriptions, sends people to ${g.finalUrl}` })) },
  });

  return getDraft(organizationId, userId, draft.id);
};

const PMAX_SYSTEM_PROMPT = `You are writing the creative copy for a Google Ads Performance Max asset group. Performance Max has no keywords: Google's AI combines your text with the business's images into ads across Search, YouTube, Display, Discover, Gmail and Maps, in many different combinations. Your job is to give it varied, genuinely different, truthful copy to combine.

Rules:
- Ground everything in the REAL business context given (real products, real customer language, real positioning). NEVER invent a discount, price, guarantee, award, statistic, shipping promise, or deadline the business context does not state - a made-up claim is a false claim in a real ad.
- "headlines": 8 to 15, each 30 characters or fewer (Google's hard limit), at least one of them 15 characters or fewer, no exclamation marks. They are shown in random combinations, so each must stand on its own and read well next to any other - never number them or make one depend on another.
- "longHeadlines": 3 to 5, each 90 characters or fewer, no exclamation marks.
- "descriptions": 4 or 5, each 90 characters or fewer, at least one of them 60 characters or fewer.
- Cover different angles across the set (a clear benefit, proof, a problem and its solution, who it's for) rather than rewording one idea.
- "searchThemes": 5 to 15 short phrases, each 5 words or fewer, plain words only (no punctuation, no URLs), describing what real customers would type when they want what this business sells. They are hints to Google about likely buyers, not targeting - ground them in the real business, never in a competitor's brand name.
- Do NOT write a business name, keywords, URLs, or image instructions - those are supplied separately.

- Also explain your creative choices in "decisionReasoning": one or two plain sentences on why this copy suits this business, and up to 3 real risks. Base it ONLY on facts present in the context you were given; never cite a number or result that was not given to you.

Respond with ONLY a JSON object:
{
  "campaignName": "string - short, specific campaign name",
  "decisionReasoning": {"creativeWhy": "string", "risks": ["string"]},
  "headlines": ["string"],
  "longHeadlines": ["string"],
  "descriptions": ["string"],
  "searchThemes": ["string"]
}`;

// Draft generation only - zero Google API calls happen here, same as the
// Search flow. Performance Max has more preconditions than Search, so the
// ones checkable from our own database are checked up front, ALL at once,
// so the person fixes everything in one pass instead of discovering them
// one failed attempt at a time.
// Google's Keyword Planner, for the keyword steps (real search volume, real keyword ideas). Empty when the account can't be reached - those steps
// are then skipped, never faked.
const googleKeywordIo = async (adAccountId) => {
  try {
    const account = await GoogleAdAccount.unscoped().findByPk(adAccountId);
    const headers = googleHeaders(await getAccessToken(decrypt(account.refreshToken)), account.loginCustomerId);
    const call = (path) => (body) => axios.post(`${GOOGLE_ADS_BASE}/customers/${account.googleCustomerId}:${path}`, body, { headers }).then((r) => r.data);
    return { metricsPost: call('generateKeywordHistoricalMetrics'), ideasPost: call('generateKeywordIdeas') };
  } catch (err) {
    console.error('[googleCampaignBuilder] Keyword Planner unavailable, keywords checked without search data:', extractGoogleAdsErrorMessage(err));
    return {};
  }
};

// The account's real search terms (last 90 days), or null. Never fatal: with no history the engine simply has no evidence, so it applies less.
const loadSearchTerms = async (adAccountId) => {
  try {
    const account = await GoogleAdAccount.unscoped().findByPk(adAccountId);
    const headers = googleHeaders(await getAccessToken(decrypt(account.refreshToken)), account.loginCustomerId);
    return await fetchSearchTerms(gaqlPost(headers, account.googleCustomerId));
  } catch (err) {
    console.error('[googleCampaignBuilder] search terms unavailable, judging negatives without account evidence:', extractGoogleAdsErrorMessage(err));
    return null;
  }
};

// What the AI proposed, as candidates. The older bare-string shape is still read - but as candidates to be judged, never trusted.
const aiNegativeCandidates = (parsed) => [
  ...(Array.isArray(parsed?.negativeKeywordCandidates) ? parsed.negativeKeywordCandidates : [])
    .filter((c) => c && typeof c.term === 'string')
    .map((c) => ({ term: c.term, intent: c.intent, reason: c.reason })),
  ...(Array.isArray(parsed?.negativeKeywords) ? parsed.negativeKeywords : [])
    .filter((k) => typeof k === 'string')
    .map((term) => ({ term, intent: 'OTHER', reason: 'Suggested by the AI.' })),
];

// The words the campaign itself uses - the keywords, the ads, the callouts, the landing page and the goal - everything a negative must not contradict.
const campaignTextOf = ({ headlines = [], descriptions = [], callouts = [], snippetValues = [], sitelinkTexts = [], finalUrl, goal }) =>
  [...headlines, ...descriptions, ...callouts, ...snippetValues, ...sitelinkTexts, urlText(finalUrl), goal || ''].filter(Boolean).join(' . ');

// Where a draft already holds its keywords and copy (a saved draft, not the raw AI output).
const draftCampaignInputs = (draft) => {
  const groups = draft.adGroups || [];
  const keywordText = (k) => (typeof k === 'string' ? k : k?.text);
  return {
    positiveKeywords: groups.flatMap((g) => (g.keywords || []).map(keywordText)).filter(Boolean),
    campaignText: campaignTextOf({
      headlines: groups.flatMap((g) => (g.ads || []).flatMap((a) => a.headlines || [])),
      descriptions: groups.flatMap((g) => (g.ads || []).flatMap((a) => a.descriptions || [])),
      callouts: draft.assets?.callouts || [],
      sitelinkTexts: (draft.assets?.sitelinks || []).map((x) => x.linkText),
      snippetValues: draft.assets?.structuredSnippet?.values || [],
      finalUrl: groups.map((g) => g.ads?.[0]?.finalUrl).find(Boolean),
    }),
  };
};

// APPROVAL: the negatives that will actually be created. A draft made with the engine carries its plan. A draft from BEFORE the engine holds
// the old unconditional list - so it is re-judged here, with the same checks, and only what survives and is clearly justified is applied; the
// outcome is saved on the draft so it can be seen. Judging failures never block an approval: the safe fallback is simply no negatives.
const resolveNegativePlan = async ({ draft, organizationId, headers, customerId }) => {
  if (draft.negativeKeywordPlan?.applied) return draft.negativeKeywordPlan;
  const legacy = (draft.negativeKeywords || []).filter((t) => typeof t === 'string');
  if (legacy.length === 0) return { applied: [] };
  try {
    const context = await buildContext(organizationId);
    const { positiveKeywords, campaignText } = draftCampaignInputs(draft);
    const searchTerms = await fetchSearchTerms(gaqlPost(headers, customerId));
    const plan = {
      ...BASELINE_NEGATIVE_ENGINE.buildPlan({ legacyTerms: legacy, positiveKeywords, businessText: businessSelfText(context), campaignText, searchTerms }),
      note: 'This draft was made before negative keywords were checked against your business; they were reviewed when it was approved.',
    };
    await draft.update({ negativeKeywordPlan: plan, negativeKeywords: BASELINE_NEGATIVE_ENGINE.appliedTerms(plan) }).catch(() => {});
    return plan;
  } catch (err) {
    console.error('[googleCampaignBuilder] could not review the negative keywords, applying none:', err.message);
    return { applied: [] };
  }
};

// Google's place lookup (not customer-specific).
const geoSuggestPost = (headers) => (body) => axios.post(`${GOOGLE_ADS_BASE}/geoTargetConstants:suggest`, body, { headers }).then((r) => r.data);

// DRAFT time: validates where the person said they sell, against Google. Names and types are Google's, not the client's; a place that
// doesn't fit the chosen mode (a country picked as a city...) is refused. Plain Worldwide with no exclusions needs no Google call.
const decideLocation = async ({ adAccount, input }) => {
  const needsGoogle = (input?.targets?.length || 0) + (input?.exclusions?.length || 0) > 0;
  let post = null;
  if (needsGoogle) {
    try {
      const account = await GoogleAdAccount.unscoped().findByPk(adAccount.id);
      post = geoSuggestPost(googleHeaders(await getAccessToken(decrypt(account.refreshToken)), account.loginCustomerId));
    } catch (err) {
      console.error('[googleCampaignBuilder] could not reach Google to check the chosen places:', extractGoogleAdsErrorMessage(err));
      throw new AppError("Couldn't check those places with Google just now. Try again in a moment.", 502, 'GOOGLE_API_ERROR');
    }
  }
  try {
    return await validateLocationTargeting({ input, post });
  } catch (err) {
    if (err instanceof AppError) throw err;
    console.error('[googleCampaignBuilder] checking places failed:', extractGoogleAdsErrorMessage(err));
    throw new AppError("Couldn't check those places with Google just now. Try again in a moment.", 502, 'GOOGLE_API_ERROR');
  }
};

// APPROVAL, preparation phase: re-verifies the places against Google before anything is created (a place can be retired between draft and
// approval). Drafts from before location targeting have none stored and use the organization's country, as they always did.
const prepareLocation = async ({ draft, organizationId, headers }) => {
  const stored = draft.locationTargeting;
  if (stored?.mode) {
    try {
      const record = await validateLocationTargeting({ input: { ...stored, acknowledgeWorldwide: stored.mode === 'WORLDWIDE' }, post: geoSuggestPost(headers) });
      return { record, geoConstants: positiveGeoResourceNames(record) };
    } catch (err) {
      if (!(err instanceof AppError)) throw err;
      throw new AppError(`The location targeting chosen for this draft no longer holds: ${err.message} Nothing was created on your Google Ads account - generate a new draft and choose again.`, err.statusCode, err.code);
    }
  }
  const organization = await Organization.findByPk(organizationId);
  if (!organization?.country) {
    throw new AppError('This organization has no country set - approving would create a real campaign with no location targeting, which Google defaults to serving worldwide. Add a country under your organization settings first.', 400, 'VALIDATION_ERROR');
  }
  const legacy = await resolveGeoTargetConstant(headers, organization.country);
  if (!legacy) {
    throw new AppError(`Could not resolve a real Google geo-target for country "${organization.country}" - approving would create a real campaign with no location targeting.`, 400, 'VALIDATION_ERROR');
  }
  return { record: null, legacy, geoConstants: [legacy] };
};

// Place search for the "where do you sell?" step. Restricted to a country when one is given. Returns the country this organization is in
// as a SUGGESTION to prefill - it is never applied automatically.
const searchLocationsForAccount = async (organizationId, userId, { adAccountId, q, kind, countryCode }) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const account = await GoogleAdAccount.unscoped().findOne({ where: { id: adAccountId, organizationId, status: 'connected' } });
  if (!account) throw new AppError('Google Ads account not found.', 404, 'NOT_FOUND');
  const organization = await Organization.findByPk(organizationId);
  const defaultCountryCode = (organization?.country && countryNameToIsoCode(organization.country)) || null;
  try {
    const post = geoSuggestPost(googleHeaders(await getAccessToken(decrypt(account.refreshToken)), account.loginCustomerId));
    const results = await searchLocations({ post, query: q, kind: ['COUNTRY', 'STATE', 'CITY'].includes(kind) ? kind : 'ANY', countryCode: countryCode || undefined });
    return { defaultCountryCode, results };
  } catch (err) {
    if (err instanceof AppError) throw err;
    console.error('[googleCampaignBuilder] place search failed:', extractGoogleAdsErrorMessage(err));
    throw new AppError("Couldn't search Google's places just now. Try again in a moment.", 502, 'GOOGLE_API_ERROR');
  }
};

// POSTs a mutate to one Google Ads customer's resource endpoint and resolves to the body.
const gadsMutate = (headers, customerId) => (path, operations) =>
  axios.post(`${GOOGLE_ADS_BASE}/customers/${customerId}/${path}:mutate`, { operations }, { headers }).then((r) => r.data);

// Runs a GAQL query against one Google Ads customer.
const gaqlPost = (headers, customerId) => (body) =>
  axios.post(`${GOOGLE_ADS_BASE}/customers/${customerId}/googleAds:search`, body, { headers }).then((r) => r.data);

const biddingError = (blocked, prefix = '', suffix = '') =>
  new AppError(`${prefix}${blocked.reason} ${blocked.fix}${suffix}`, blocked.retryable ? 502 : 400, blocked.retryable ? 'GOOGLE_API_ERROR' : 'VALIDATION_ERROR');

// DRAFT time. Chooses the bidding strategy from what the business is trying to achieve and what this account can
// actually support - see googleBidding.service - AND validates the conversion setup the person confirmed (which conversion
// action(s) the campaign should optimize toward) against the account's real, current actions. The strategy is then judged on
// THAT action's history, not the whole account's. A goal that cannot be pursued, or a choice that doesn't hold up, is refused
// here with the reason and the fix, before anything is generated or saved. An unreadable account is refused too, as
// retryable: the old code silently fell back to Maximize Clicks on any error. Traffic needs no conversion setup and no
// account data, so a Traffic draft makes no Google call at all.
const decideBidding = async ({ adAccount, goal, campaignType, dailyBudget, currency, override, conversionGoalType, conversionActionIds }) => {
  const needsConversionSetup = goal !== 'TRAFFIC';
  // A Traffic draft needs no account data - except Performance Max, which cannot bid for clicks and is adjusted to a conversion strategy the account must support.
  const needsAccountSignals = !needsConversionSetup && ((override && override !== 'MAXIMIZE_CLICKS') || (campaignType === 'PERFORMANCE_MAX' && !override));
  let signals = null;
  let conversionSetup = null;
  if (needsConversionSetup || needsAccountSignals) {
    let headers = null;
    let customerId = null;
    try {
      const account = await GoogleAdAccount.unscoped().findByPk(adAccount.id);
      headers = googleHeaders(await getAccessToken(decrypt(account.refreshToken)), account.loginCustomerId);
      customerId = account.googleCustomerId;
    } catch (err) {
      console.error('[googleCampaignBuilder] could not read the account to choose a bidding strategy:', extractGoogleAdsErrorMessage(err));
    }
    if (headers && needsConversionSetup) {
      let setup = null;
      try {
        setup = await fetchConversionSetup(gaqlPost(headers, customerId));
      } catch (err) {
        console.error("[googleCampaignBuilder] could not read the account's conversion actions:", extractGoogleAdsErrorMessage(err));
      }
      if (!setup) throw biddingError({ reason: "Couldn't read this Google Ads account's conversion actions just now.", fix: 'Try again in a moment.', retryable: true });
      const { selected, warnings } = validateSelection({ goalType: conversionGoalType, businessGoal: goal, selectedIds: conversionActionIds, setup, customerId });
      const spend = await fetchScopedCost(gaqlPost(headers, customerId), selected.map((a) => a.id));
      signals = signalsFromSelection({ selected, costMicros30: spend?.costMicros30 ?? 0, costBasis: spend?.costBasis, trackingStatus: setup.trackingStatus, metricsUnavailable: setup.metricsUnavailable || !spend });
      conversionSetup = buildConversionSetupRecord({ goalType: conversionGoalType, selected, warnings });
    } else if (headers) {
      signals = await fetchBiddingSignals(gaqlPost(headers, customerId));
    }
  }
  const decision = decideBiddingStrategy({ goal, campaignType, signals, dailyBudget: Number(dailyBudget), currency, override: override || null });
  if (decision.blocked) throw biddingError(decision.blocked);
  return { bidding: { ...decision, decidedAt: new Date().toISOString() }, conversionSetup };
};

// APPROVAL time. Sends the strategy that was reviewed - but first re-checks its HARD prerequisites against the account
// as it is now (conversion tracking can be removed between draft and approval). Called during preparation, before
// anything exists on Google's side: it can refuse, and a refusal after the budget was created would strand the budget.
// Drafts from before goal-driven bidding have no stored decision and use the older tracking-based rule.
const resolveCampaignBidding = async ({ draft, headers, customerId, plan = null }) => {
  const stored = draft.bidding;
  if (!stored?.strategy) return resolveBiddingStrategy(headers, customerId);
  if (stored.strategy !== 'MAXIMIZE_CLICKS') {
    // The draft was judged on the conversion action(s) the person chose, so the re-check must be too - judging it on the whole
    // account here would refuse a strategy that is valid for the chosen action just because OTHER actions differ (e.g. have no
    // values). Without a conversion setup (a Traffic draft overridden to a conversion strategy, or an older draft) the whole
    // account is the only scope there is.
    let signals;
    if (plan) {
      const spend = await fetchScopedCost(gaqlPost(headers, customerId), plan.selected.map((a) => a.id));
      signals = signalsFromSelection({ selected: plan.selected, costMicros30: spend?.costMicros30 ?? 0, costBasis: spend?.costBasis, trackingStatus: plan.trackingStatus, metricsUnavailable: plan.metricsUnavailable || !spend });
    } else {
      signals = await fetchBiddingSignals(gaqlPost(headers, customerId));
    }
    const again = decideBiddingStrategy({
      goal: stored.goal,
      campaignType: draft.advertisingChannelType,
      signals,
      dailyBudget: Number(draft.dailyBudget),
      currency: draft.currency,
      override: stored.strategy,
    });
    if (again.blocked) {
      throw biddingError(
        again.blocked,
        `This draft's bidding strategy (${STRATEGIES[stored.strategy]}) no longer fits this Google Ads account: `,
        ' Nothing was created on your Google Ads account - generate a new draft once that is sorted.'
      );
    }
  }
  return toCampaignBidding(stored);
};

// APPROVAL, preparation phase: before anything exists on Google's side, re-check that the conversion action(s) the person
// confirmed are still there and usable (an action can be removed between draft and approval). Refusing here creates nothing;
// refusing after the campaign exists would leave a campaign steered by account-default goals. Null when there is nothing to
// configure (a Traffic draft, or one from before conversion setup existed).
const prepareConversionGoal = async ({ draft, headers, customerId }) => {
  const record = draft.conversionSetup;
  if (!record?.actions?.length) return null;
  const setup = await fetchConversionSetup(gaqlPost(headers, customerId));
  try {
    const { selected } = validateSelection({ goalType: record.goalType, businessGoal: draft.businessGoal, selectedIds: record.actions.map((a) => a.id), setup, customerId });
    return { selected, conversionCustomer: setup.conversionCustomer, trackingStatus: setup.trackingStatus, metricsUnavailable: setup.metricsUnavailable };
  } catch (err) {
    if (!(err instanceof AppError)) throw err;
    throw new AppError(`The conversion setup chosen for this draft no longer holds: ${err.message} Nothing was created on your Google Ads account - generate a new draft and choose again.`, err.statusCode, err.code);
  }
};

// APPROVAL, after the campaign exists: make it optimize toward exactly the chosen conversion action(s). The campaign is created
// PAUSED, so nothing spends while this is pending - which is why a failure here does not fail the approval, but is recorded
// loudly on the draft (status 'failed', with the reason) and can be retried. Until it succeeds, enabling the campaign would
// have it optimize toward the account's default goals, so the draft says so.
const applyConversionGoal = async ({ draft, headers, customerId, campaignResourceName, plan }) => {
  if (!plan) return;
  try {
    const result = await configureCampaignConversionGoal({
      post: gaqlPost(headers, customerId),
      mutate: (path, operations) => axios.post(`${GOOGLE_ADS_BASE}/customers/${customerId}/${path}:mutate`, { operations }, { headers }).then((r) => r.data),
      customerId,
      campaignResourceName,
      selected: plan.selected,
      conversionCustomer: plan.conversionCustomer,
      trackingStatus: plan.trackingStatus,
    });
    await draft.update({
      conversionSetup: { ...draft.conversionSetup, status: 'configured', customGoal: result.customGoal, customGoalReused: result.customGoalReused, verified: result.verified, configuredAt: new Date().toISOString(), error: null },
    });
  } catch (err) {
    const message = err instanceof AppError ? err.message : extractGoogleAdsErrorMessage(err);
    console.error(`[googleCampaignBuilder] conversion goal setup failed for draft ${draft.id}:`, message);
    await draft.update({ conversionSetup: { ...draft.conversionSetup, status: 'failed', error: message } });
  }
};

// Which of the business's own creatives go into the asset group. An explicit
// choice is VALIDATED, never silently replaced: each must be this workspace's
// own, finished creative of the right shape, within the per-ratio limit. Only
// when nobody chose anything for a ratio is the newest-first default used - and
// that is reported (autoSelected) so the review can say so instead of passing
// a default off as a decision.
const pickAssetGroupCreatives = async (organizationId, { landscapeCreativeIds, squareCreativeIds, productName, goalDescription }) => {
  const usable = { organizationId, status: 'completed', imageUrl: { [Op.ne]: null } };
  // Every finished image may be used (adAssetSelection): the ranking only decides the default pick.
  const selection = await adAssets.assess(organizationId, { productName, goalText: goalDescription, assetTypes: ['creative'] });
  const entryById = new Map([...selection.eligible, ...selection.excluded].map((e) => [e.assetId, e]));
  const records = { landscape: [], square: [] };
  const load = async (ids, ratio, label, key) => {
    if (Array.isArray(ids) && ids.length) {
      const unique = [...new Set(ids.map(Number))];
      if (unique.length > PMAX.MAX_IMAGES_PER_RATIO) {
        throw new AppError(`Choose at most ${PMAX.MAX_IMAGES_PER_RATIO} ${label} images.`, 400, 'VALIDATION_ERROR');
      }
      const rows = await Creative.findAll({ where: { ...usable, id: unique, aspectRatio: ratio } });
      if (rows.length !== unique.length) {
        throw new AppError(`Some of the chosen ${label} images aren't available - each must be one of this workspace's finished ${ratio} creatives.`, 400, 'VALIDATION_ERROR');
      }
      records[key] = unique.map((id) => adAssets.selectionRecord(entryById.get(id), 'person'));
      return { rows: unique.map((id) => rows.find((r) => r.id === id)), explicit: true };
    }
    // nobody chose: the best-ranked eligible images of this shape
    // an automatic pick only takes images that are allowed to go out; a person may choose others and approve them before launch
    const ranked = [];
    for (const e of selection.eligible.filter((x) => x.aspectRatio === ratio)) {
      if (ranked.length >= PMAX.MAX_IMAGES_PER_RATIO) break;
      if (await assetGate.isSourceEligible(organizationId, 'creative', e.assetId)) ranked.push(e);
    }
    const rows = ranked.length ? await Creative.findAll({ where: { ...usable, id: ranked.map((e) => e.assetId), aspectRatio: ratio } }) : [];
    const ordered = ranked.map((e) => rows.find((r) => r.id === e.assetId)).filter(Boolean);
    records[key] = ordered.map((r) => adAssets.selectionRecord(entryById.get(r.id), 'automatic'));
    return { rows: ordered, explicit: false };
  };
  const [landscape, square] = await Promise.all([load(landscapeCreativeIds, '16:9', 'landscape (16:9)', 'landscape'), load(squareCreativeIds, '1:1', 'square (1:1)', 'square')]);
  return { landscape: landscape.rows, square: square.rows, autoSelected: !landscape.explicit || !square.explicit, selection: records, excluded: selection.excluded.filter((e) => e.assetType === 'creative') };
};

// Google's "daily budget of at least 3x your CPA" guidance, compared against
// this account's real cost per conversion over the last 30 days (Google's own
// window for CPA). Strictly advisory and never fatal: no history, a failed
// lookup, or too few conversions to mean anything all simply yield null.
const fetchBudgetAdvisory = async ({ adAccount, dailyBudget, currency }) => {
  try {
    const account = await GoogleAdAccount.unscoped().findByPk(adAccount.id);
    const headers = googleHeaders(await getAccessToken(decrypt(account.refreshToken)), account.loginCustomerId);
    const response = await axios.post(
      `${GOOGLE_ADS_BASE}/customers/${account.googleCustomerId}/googleAds:search`,
      { query: 'SELECT metrics.cost_micros, metrics.conversions FROM customer WHERE segments.date DURING LAST_30_DAYS' },
      { headers }
    );
    const rows = response.data.results || [];
    const costMicros = rows.reduce((sum, r) => sum + Number(r.metrics?.costMicros || 0), 0);
    const conversions = rows.reduce((sum, r) => sum + Number(r.metrics?.conversions || 0), 0);
    return computeBudgetAdvisory({ dailyBudget, costMicros, conversions, currency });
  } catch (err) {
    console.error('[googleCampaignBuilder] budget advisory unavailable, continuing without it:', extractGoogleAdsErrorMessage(err));
    return null;
  }
};

const generatePerformanceMaxDraft = async ({ organizationId, userId, data, adAccount, plan, planBinding, planIsHistory, finalUrl, businessContext, dnaContext, decisionInputs, learning, bidding, conversionSetup, locationTargeting }) => {
  const [organization, brandProfile] = await Promise.all([
    Organization.findByPk(organizationId),
    BrandProfile.findOne({ where: { organizationId } }),
  ]);
  const businessName = resolveBusinessName(brandProfile?.name, organization?.name);

  const { landscape, square, autoSelected, selection: imageSelection } = await pickAssetGroupCreatives(organizationId, data);
  // The parts of the asset group beyond text and images. Checked BEFORE any AI spend: a video that can't be found, or an audience that isn't in the account,
  // is refused here. Automation is an explicit choice, OFF unless chosen (Google's own defaults switch text, video and image automation ON).
  const { videos: videoRecords } = await prepareVideos(data.youtubeVideos);
  const audienceRecords = await prepareAudiences({ adAccountId: adAccount.id, ids: data.audienceSignalIds });
  const automationRecord = { choice: pmaxExtras.validateAutomationChoice(data.assetAutomation), status: 'pending', verified: null, corrected: false, error: null, configuredAt: null };
  const missing = [];
  if (landscape.length === 0) missing.push(`a 16:9 image in Creative Studio (Google needs a 1.91:1 landscape image, which is cropped from 16:9)`);
  if (square.length === 0) missing.push(`a 1:1 square image in Creative Studio`);
  if (!brandProfile?.logoUrl) missing.push('a brand logo (add one in Brand Setup)');
  if (missing.length) {
    throw new AppError(
      `Performance Max needs assets this business doesn't have yet: ${missing.join('; ')}. Add them, or choose a Search campaign instead.`,
      400,
      'VALIDATION_ERROR'
    );
  }

  // Retail: when a Merchant Center is linked to this Google Ads account the campaign advertises its products, unless the person turned that off. Chosen from what Google
  // itself lists; one the person asks for that is not linked is refused, and a read that fails only stops a campaign the person explicitly asked to be retail.
  let retail = null;
  const askedForRetail = data.useMerchant === true || Boolean(data.merchantId);
  if (data.useMerchant !== false) {
    try {
      retail = googleMerchant.choose(await loadMerchantCenters(adAccount), { merchantId: data.merchantId, feedLabel: data.feedLabel }, businessName);
    } catch (err) {
      if (askedForRetail || err.statusCode === 400) throw err;
      console.error('[googleCampaignBuilder] Merchant Center unavailable, building an ordinary Performance Max campaign:', err.message);
    }
    if (!retail && askedForRetail) throw new AppError('No Merchant Center is linked to this Google Ads account. Link one in Google Ads (Tools > Linked accounts) or turn the product feed off.', 400, 'VALIDATION_ERROR');
  } else googleMerchant.cleanFeedLabel(data.feedLabel);

  const promptParts = [
    `Business context:\n${formatContextAsText(businessContext)}\n`,
    `Budget: ${data.budgetAmount} ${adAccount.currencyCode || 'USD'}`,
    `Goal: "${data.goalDescription}"`,
    `Landing page: ${finalUrl}`,
  ];
  if (plan?.adCopyStrategy) promptParts.push(`\n${planIsHistory ? `${planFreshness.historyNote(planBinding.freshness)}\nOutdated ad copy strategy` : 'Ad copy strategy'}: ${plan.adCopyStrategy}`);
  if (dnaContext) promptParts.push(`\n${dnaContext}`);

  let raw;
  try {
    raw = await aiProvider.generateText({ json: true, schema: schemas.googlePmaxCampaign, system: PMAX_SYSTEM_PROMPT, prompt: promptParts.join('\n'), maxTokens: 2500 });
  } catch (err) {
    console.error('[googleCampaignBuilder] Performance Max AI call failed:', err.message);
    throw new AppError('Could not generate a campaign draft right now. Please try again.', 502, 'AI_PROVIDER_ERROR');
  }
  const parsed = parseAiJson(raw);
  if (!parsed || typeof parsed.campaignName !== 'string' || !parsed.campaignName.trim()) {
    aiLog.failure({ operation: 'googleCampaignBuilder', kind: 'invalid_shape', raw, detail: 'invalid Performance Max draft structure' });
    throw new AppError('Could not generate a valid campaign draft. Please try again.', 502, 'AI_PARSE_ERROR');
  }
  // Google's real limits, enforced here (not just requested in the prompt)
  // BEFORE anything is persisted, so a bad AI response leaves no orphan draft.
  const text = cleanAndValidateTextAssets(parsed);
  const campaignName = parsed.campaignName.trim().slice(0, 100);
  // Themes the person typed come first, then the AI's - all cleaned the same way.
  const searchThemes = cleanSearchThemes([...(Array.isArray(data.searchThemes) ? data.searchThemes : []), ...(Array.isArray(parsed.searchThemes) ? parsed.searchThemes : [])]);
  // Legacy column, kept coherent with the decision (the decision itself lives in `bidding`).
  const biddingFocus = bidding.strategy === 'MAXIMIZE_CONVERSION_VALUE' ? 'CONVERSION_VALUE' : 'CONVERSIONS';
  const budgetAdvisory = await fetchBudgetAdvisory({ adAccount, dailyBudget: data.budgetAmount, currency: adAccount.currencyCode || 'USD' });

  const draft = await GoogleCampaignDraft.create({
    organizationId,
    adAccountId: adAccount.id,
    googleCampaignPlanId: plan?.id || null,
    goalDescription: data.goalDescription,
    planFreshness: planBinding.freshness,
    planAdherence: planBinding.adherence,
    createdByUserId: userId,
    name: campaignName,
    advertisingChannelType: 'PERFORMANCE_MAX',
    containsEuPoliticalAdvertising: data.containsEuPoliticalAdvertising,
    // Opted OUT of final URL expansion unless explicitly allowed: ad spend
    // goes to the page that was reviewed, not wherever Google decides.
    urlExpansionOptOut: !data.allowUrlExpansion,
    merchantId: retail ? retail.merchant.id : null,
    merchantName: retail ? retail.merchant.name || null : null,
    feedLabel: retail ? retail.feedLabel : null,
    retailReason: retail ? retail.reason : null,
    biddingFocus,
    businessGoal: data.businessGoal,
    bidding,
    conversionSetup,
    locationTargeting,
    assetAutomation: automationRecord,
    budgetAdvisory,
    dailyBudget: data.budgetAmount,
    currency: adAccount.currencyCode || 'USD',
    endDate: data.endDate,
    language: data.language,
    businessBrainVersion: decisionInputs.brain.version,
    creativeDnaVersion: decisionInputs.dna?.version ?? null,
    strategyVersion: decisionInputs.strategy?.version ?? null,
    status: 'draft',
  });
  await GoogleCampaignDraftAssetGroup.create({
    campaignDraftId: draft.id,
    name: `${campaignName} - Asset Group 1`.slice(0, 120),
    finalUrl,
    headlines: text.headlines,
    longHeadlines: text.longHeadlines,
    descriptions: text.descriptions,
    businessName,
    landscapeCreativeIds: landscape.map((c) => c.id),
    squareCreativeIds: square.map((c) => c.id),
    searchThemes,
    youtubeVideos: videoRecords,
    audienceSignals: audienceRecords,
    imagesAutoSelected: autoSelected,
    creativeSelection: { landscape: imageSelection.landscape, square: imageSelection.square },
    // Snapshotted now, so a later logo change can't silently alter a draft
    // someone has already reviewed.
    logoUrl: brandProfile.logoUrl,
  });

  await saveGoogleDecisionRecord({
    organizationId, userId, draft, data, adAccount, plan, decisionInputs, learning, parsed, bidding, location: locationTargeting, keywordReport: null, negativeKeywords: [], channelType: 'PERFORMANCE_MAX', keywordGroups: [],
    creative: {
      searchThemes,
      audienceSignalCount: audienceRecords.length,
      items: [{ adSet: 'Asset group 1', headline: text.headlines[0], detail: `${text.headlines.length} headlines, ${text.longHeadlines.length} long headlines, ${text.descriptions.length} descriptions, ${landscape.length + square.length} images, ${videoRecords.length} videos` }],
    },
  });

  return getDraft(organizationId, userId, draft.id);
};

const withFullDraft = {
  include: [
    { model: GoogleAdAccount, as: 'adAccount' },
    { model: GoogleCampaignDraftAdGroup, as: 'adGroups', include: [{ model: GoogleCampaignDraftAd, as: 'ads' }] },
    { model: GoogleCampaignDraftAssetGroup, as: 'assetGroups' },
  ],
};

// Performance Max drafts reference this app's own creatives by id; the
// review UI needs to SEE which images will be used before anyone approves
// spend, so the real image URLs are attached to the response.
// After any step that can change what is configured: a campaign that exists is 'approved' only if everything asked for is set up, otherwise 'approved_needs_attention'.
const settleStatus = async (draft) => {
  if (!draftStatus.isApprovedStatus(draft.status)) return;
  const next = draftStatus.settledStatus(draft);
  if (next !== draft.status) await draft.update({ status: next });
};

const withResolvedAssetGroupImages = async (draft) => {
  const plain = draft.toJSON();
  plain.attention = draftStatus.isApprovedStatus(plain.status) ? draftStatus.attentionSummary(plain) : null;
  for (const group of plain.assetGroups || []) {
    const ids = [...(group.landscapeCreativeIds || []), ...(group.squareCreativeIds || [])];
    const creatives = ids.length ? await Creative.findAll({ where: { id: ids, organizationId: draft.organizationId }, attributes: ['id', 'imageUrl'] }) : [];
    const urlById = Object.fromEntries(creatives.map((c) => [c.id, c.imageUrl]));
    group.landscapeImages = (group.landscapeCreativeIds || []).map((id) => ({ id, url: urlById[id] || null }));
    group.squareImages = (group.squareCreativeIds || []).map((id) => ({ id, url: urlById[id] || null }));
    // logoUrl is a private storage key, which no <img> can load. The review
    // screen gets a short-lived signed display URL instead (the raw key stays
    // untouched - approval reads it through storage).
    group.logoDisplayUrl = buildDisplayUrl(draft.organizationId, group.logoUrl);
  }
  return plain;
};

// Editing a Performance Max draft BEFORE it's approved - the images, the copy, the search
// themes. Everything goes through the same validation as generation, so an edit can
// never produce something Google would refuse. The business name and logo are not
// editable here: they come from the brand profile.
// A link a person typed, or - when they cleared it - the business website. Google needs a link on every ad, so blank with no website is refused.
const linkOrBusinessSite = async (organizationId, input) => {
  const typed = cleanLinkOrThrow(input);
  if (typed) return typed;
  const site = await businessWebsite.forOrganization(organizationId);
  if (!site) throw new AppError('Enter a link for this ad. There is no business website to fall back on - add one under Brand Setup, or type the page you want people sent to.', 400, 'VALIDATION_ERROR');
  return site;
};

// Changes where one Search ad of a draft sends people. Only a draft that has not been approved can change.
const updateAdFinalUrl = async (organizationId, userId, adId, { finalUrl }) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const ad = await GoogleCampaignDraftAd.findByPk(adId, { include: [{ model: GoogleCampaignDraftAdGroup, as: 'adGroup', include: [{ model: GoogleCampaignDraft, as: 'campaignDraft' }] }] });
  const draft = ad && ad.adGroup && ad.adGroup.campaignDraft;
  if (!draft || draft.organizationId !== organizationId) throw new AppError('Ad not found.', 404, 'NOT_FOUND');
  if (draft.status !== 'draft') throw new AppError('Only a draft that has not been approved can be edited.', 400, 'VALIDATION_ERROR');
  await ad.update({ finalUrl: await linkOrBusinessSite(organizationId, finalUrl) });
  return getDraft(organizationId, userId, draft.id);
};

const updateAssetGroup = async (organizationId, userId, assetGroupId, data) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const group = await GoogleCampaignDraftAssetGroup.findByPk(assetGroupId, { include: [{ model: GoogleCampaignDraft, as: 'campaignDraft' }] });
  if (!group || group.campaignDraft.organizationId !== organizationId) throw new AppError('Asset group not found.', 404, 'NOT_FOUND');
  if (group.campaignDraft.status !== 'draft') throw new AppError('Only a draft that has not been approved can be edited.', 400, 'VALIDATION_ERROR');

  const updates = {};
  if (data.landscapeCreativeIds || data.squareCreativeIds) {
    const picked = await pickAssetGroupCreatives(organizationId, {
      landscapeCreativeIds: data.landscapeCreativeIds || group.landscapeCreativeIds,
      squareCreativeIds: data.squareCreativeIds || group.squareCreativeIds,
    });
    if (picked.landscape.length === 0 || picked.square.length === 0) {
      throw new AppError('Performance Max needs at least one landscape (16:9) and one square (1:1) image.', 400, 'VALIDATION_ERROR');
    }
    updates.landscapeCreativeIds = picked.landscape.map((c) => c.id);
    updates.squareCreativeIds = picked.square.map((c) => c.id);
    updates.imagesAutoSelected = false; // someone chose these
    updates.creativeSelection = { landscape: picked.selection.landscape, square: picked.selection.square };
  }
  if (data.headlines || data.longHeadlines || data.descriptions) {
    try {
      const cleaned = cleanAndValidateTextAssets({
        headlines: data.headlines || group.headlines,
        longHeadlines: data.longHeadlines || group.longHeadlines,
        descriptions: data.descriptions || group.descriptions,
      });
      Object.assign(updates, cleaned);
    } catch (err) {
      if (err.code !== 'AI_PARSE_ERROR') throw err;
      // The same rules as for the AI's copy, worded for a person's edit and reported as theirs to fix.
      throw new AppError(err.message.replace("The AI's Performance Max copy didn't meet", "That copy doesn't meet").replace(' Please try again.', ''), 400, 'VALIDATION_ERROR');
    }
  }
  if (data.searchThemes) updates.searchThemes = cleanSearchThemes(data.searchThemes);
  if (data.finalUrl !== undefined) updates.finalUrl = (await linkOrBusinessSite(organizationId, data.finalUrl));
  if (data.youtubeVideos) updates.youtubeVideos = (await prepareVideos(data.youtubeVideos)).videos;
  if (data.audienceSignalIds) updates.audienceSignals = await prepareAudiences({ adAccountId: group.campaignDraft.adAccountId, ids: data.audienceSignalIds });

  await group.update(updates);
  return getDraft(organizationId, userId, group.campaignDraftId);
};

// The creatives that can fill each Performance Max image slot, for a person to choose from.
const listEligibleCreatives = async (organizationId, userId) => {
  await assertMembership(organizationId, userId);
  const find = (aspectRatio) =>
    Creative.findAll({
      where: { organizationId, status: 'completed', imageUrl: { [Op.ne]: null }, aspectRatio },
      attributes: ['id', 'imageUrl', 'createdAt'],
      order: [['createdAt', 'DESC']],
      limit: 50,
    });
  const [landscape, square] = await Promise.all([find('16:9'), find('1:1')]);
  return { landscape: landscape.map((r) => r.toJSON()), square: square.map((r) => r.toJSON()) };
};

// The conversion setup screen: the account's real conversion actions for a chosen goal type, ranked, with a recommendation.
const getConversionSetupView = async (organizationId, userId, { adAccountId, goalType, businessGoal }) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  if (!GOAL_TYPES[goalType]) throw new AppError('Choose a conversion goal type.', 400, 'VALIDATION_ERROR');
  const account = await GoogleAdAccount.unscoped().findOne({ where: { id: adAccountId, organizationId, status: 'connected' } });
  if (!account) throw new AppError('Google Ads account not found.', 404, 'NOT_FOUND');
  let setup;
  try {
    const headers = googleHeaders(await getAccessToken(decrypt(account.refreshToken)), account.loginCustomerId);
    setup = await fetchConversionSetup(gaqlPost(headers, account.googleCustomerId));
  } catch (err) {
    console.error("[googleCampaignBuilder] could not read the account's conversion actions:", extractGoogleAdsErrorMessage(err));
    throw new AppError("Couldn't read this Google Ads account's conversion actions just now. Try again in a moment.", 502, 'GOOGLE_API_ERROR');
  }
  const businessContextText = await buildContext(organizationId).then(formatContextAsText).catch(() => null);
  const view = await buildSetupView({ setup, customerId: account.googleCustomerId, goalType, businessGoal, businessContextText, generateText: aiProvider.generateText });
  return { goalTypes: Object.entries(GOAL_TYPES).map(([id, g]) => ({ id, label: g.label, description: g.description })), ...view };
};

// Re-runs the campaign's conversion-goal setup for an approved draft whose setup failed (or never ran). Safe to repeat:
// an existing custom goal is reused and the same settings are simply applied again. Owner only, like approval.
const retryConversionGoal = async (organizationId, userId, draftId) => {
  await assertMembership(organizationId, userId, OWNER_ROLE);
  const draft = await GoogleCampaignDraft.findOne({ where: { id: draftId, organizationId }, include: [{ model: GoogleAdAccount.unscoped(), as: 'adAccount' }] });
  if (!draft) throw new AppError('Draft not found.', 404, 'NOT_FOUND');
  if (!draftStatus.isApprovedStatus(draft.status) || !draft.googleCampaignId) throw new AppError('Only an approved draft has a campaign whose conversion goal can be set up.', 400, 'VALIDATION_ERROR');
  if (!draft.conversionSetup?.actions?.length) throw new AppError('This draft has no conversion setup to apply.', 400, 'VALIDATION_ERROR');
  if (draft.conversionSetup.status !== 'configured') {
    const customerId = draft.adAccount.googleCustomerId;
    const headers = googleHeaders(await getAccessToken(decrypt(draft.adAccount.refreshToken)), draft.adAccount.loginCustomerId);
    const plan = await prepareConversionGoal({ draft, headers, customerId });
    await applyConversionGoal({ draft, headers, customerId, campaignResourceName: draft.googleCampaignId, plan });
  }
  await settleStatus(draft);
  return getDraft(organizationId, userId, draft.id);
};

// Creates a website conversion action in the person's Google Ads account (or returns the one already there) and hands back the tag
// to install. It changes their ACCOUNT, not just a draft, so it is owner-only like approval - and the request must carry an explicit
// confirmation (the validator enforces it). See createConversionAction for why it is created as secondary unless asked otherwise.
const createConversionActionForAccount = async (organizationId, userId, { adAccountId, goalType, name, defaultValue, makePrimary }) => {
  await assertMembership(organizationId, userId, OWNER_ROLE);
  const account = await GoogleAdAccount.unscoped().findOne({ where: { id: adAccountId, organizationId, status: 'connected' } });
  if (!account) throw new AppError('Google Ads account not found.', 404, 'NOT_FOUND');
  await ensureAccountDetails(account); // a conversion value is in the account's currency: never "USD" by default
  const customerId = account.googleCustomerId;
  let headers;
  let setup;
  try {
    headers = googleHeaders(await getAccessToken(decrypt(account.refreshToken)), account.loginCustomerId);
    setup = await fetchConversionSetup(gaqlPost(headers, customerId));
  } catch (err) {
    console.error("[googleCampaignBuilder] could not read the account's conversion actions:", extractGoogleAdsErrorMessage(err));
    throw new AppError("Couldn't read this Google Ads account's conversion actions just now. Try again in a moment.", 502, 'GOOGLE_API_ERROR');
  }
  try {
    const result = await createConversionAction({
      post: gaqlPost(headers, customerId),
      mutate: gadsMutate(headers, customerId),
      customerId,
      setup,
      goalType,
      name,
      defaultValue,
      currency: account.currencyCode,
      makePrimary: !!makePrimary,
    });
    return { ...result, goalType };
  } catch (err) {
    if (err instanceof AppError) throw err;
    if (isGoogleRevokedTokenError(err)) await account.update({ status: 'revoked' });
    throw new AppError(`Google couldn't create the conversion action: ${extractGoogleAdsErrorMessage(err)}`, 502, 'GOOGLE_API_ERROR');
  }
};

// The tag for an existing conversion action - so the install instructions can be shown again later, and so a person can see whether
// the action has started recording (a brand-new action shows 0 until its tag is live).
const getConversionActionTag = async (organizationId, userId, { adAccountId, actionId }) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const account = await GoogleAdAccount.unscoped().findOne({ where: { id: adAccountId, organizationId, status: 'connected' } });
  if (!account) throw new AppError('Google Ads account not found.', 404, 'NOT_FOUND');
  let setup;
  let snippets;
  try {
    const headers = googleHeaders(await getAccessToken(decrypt(account.refreshToken)), account.loginCustomerId);
    setup = await fetchConversionSetup(gaqlPost(headers, account.googleCustomerId));
    const action = setup.actions.find((a) => a.id === String(actionId));
    if (!action) throw new AppError('That conversion action was not found (or is not enabled) in this Google Ads account.', 404, 'NOT_FOUND');
    snippets = await fetchTagSnippets(gaqlPost(headers, account.googleCustomerId), action.id);
    const where = Object.values(CREATABLE).find((c) => c.category === action.category)?.where || null;
    return { action, snippets, where, recording: action.conversions30 > 0 };
  } catch (err) {
    if (err instanceof AppError) throw err;
    throw new AppError("Couldn't read this conversion action from Google Ads just now. Try again in a moment.", 502, 'GOOGLE_API_ERROR');
  }
};

// ---- Performance Max: video, audience signals, asset automation ----

// A Google Ads account's headers + a GAQL caller + a mutate caller, for one connected ad account.
const accountCalls = async (adAccountId) => {
  const account = await GoogleAdAccount.unscoped().findByPk(adAccountId);
  const headers = googleHeaders(await getAccessToken(decrypt(account.refreshToken)), account.loginCustomerId);
  return { headers, customerId: account.googleCustomerId, post: gaqlPost(headers, account.googleCustomerId), mutate: gadsMutate(headers, account.googleCustomerId) };
};

const youtubeFetcher = (url) => axios.get(url, { timeout: pmaxExtras.LIMITS.OEMBED_TIMEOUT_MS, validateStatus: () => true }).then((r) => ({ status: r.status, data: r.data }));

// What a person typed -> videos Google can use: parsed from any YouTube link form, de-duplicated, at most 5, and checked against YouTube. A video YouTube
// says doesn't exist (or is private) is refused; one that merely couldn't be confirmed is kept and says so. The length (over 10 seconds) can't be checked
// without a YouTube API key - Google's own validation at creation is the last word on that.
const prepareVideos = async (list) => {
  const { ids, rejected } = pmaxExtras.normalizeVideos(list);
  if (rejected.length) throw new AppError(`These can't be used as videos: ${rejected.map((r) => `"${r.input}" - ${r.reason}`).join(' ')}`, 400, 'VALIDATION_ERROR');
  if (!ids.length) return { videos: [] };
  const checks = await pmaxExtras.checkYoutubeVideos({ ids, fetcher: youtubeFetcher });
  const gone = checks.filter((c) => c.status === 'not_found');
  if (gone.length) throw new AppError(gone.map((c) => `Video ${c.id}: ${c.note}`).join(' '), 400, 'VALIDATION_ERROR');
  return { videos: checks.map((c) => ({ id: c.id, title: c.title, status: c.status, note: c.note })) };
};

// The audiences chosen, verified against the account's real audiences.
const prepareAudiences = async ({ adAccountId, ids }) => {
  if (!ids?.length) return [];
  let audiences;
  try {
    audiences = await pmaxExtras.listAccountAudiences({ post: (await accountCalls(adAccountId)).post });
  } catch (err) {
    console.error("[googleCampaignBuilder] could not read the account's audiences:", extractGoogleAdsErrorMessage(err));
    throw new AppError("Couldn't read this Google Ads account's audiences just now. Try again in a moment.", 502, 'GOOGLE_API_ERROR');
  }
  return pmaxExtras.validateAudienceSelection({ ids, audiences });
};

// APPROVAL, preparation phase: the saved audiences must still exist. Refusing here creates nothing.
const reverifyAudiences = async ({ assetGroup, post }) => {
  const saved = assetGroup.audienceSignals || [];
  if (!saved.length) return [];
  try {
    return pmaxExtras.validateAudienceSelection({ ids: saved.map((a) => a.id), audiences: await pmaxExtras.listAccountAudiences({ post }) });
  } catch (err) {
    if (!(err instanceof AppError)) throw err;
    throw new AppError(`The audiences chosen for this draft no longer hold: ${err.message} Nothing was created on your Google Ads account - edit the audiences and approve again.`, err.statusCode, err.code);
  }
};

// APPROVAL, after the campaign exists: confirm Google holds the asset automation settings that were chosen (they are sent with the campaign) and correct them
// if not. The campaign is PAUSED, so a failure is recorded on the draft (and retryable) rather than failing the approval.
const applyAssetAutomation = async ({ draft, headers, customerId, campaignResourceName, wanted }) => {
  const record = draft.assetAutomation || { choice: pmaxExtras.AUTOMATION_OFF };
  try {
    const result = await pmaxExtras.verifyAutomation({ post: gaqlPost(headers, customerId), mutate: gadsMutate(headers, customerId), customerId, campaignResourceName, wanted });
    await draft.update({ assetAutomation: { ...record, status: 'configured', verified: result.verified, corrected: result.corrected, error: null, configuredAt: new Date().toISOString() } });
  } catch (err) {
    const message = err instanceof AppError ? err.message : extractGoogleAdsErrorMessage(err);
    console.error(`[googleCampaignBuilder] asset automation check failed for draft ${draft.id}:`, message);
    await draft.update({ assetAutomation: { ...record, status: 'failed', error: message } });
  }
};

const retryAssetAutomation = async (organizationId, userId, draftId) => {
  await assertMembership(organizationId, userId, OWNER_ROLE);
  const draft = await GoogleCampaignDraft.findOne({ where: { id: draftId, organizationId }, include: [{ model: GoogleAdAccount.unscoped(), as: 'adAccount' }] });
  if (!draft) throw new AppError('Draft not found.', 404, 'NOT_FOUND');
  if (draft.advertisingChannelType !== 'PERFORMANCE_MAX' || !draftStatus.isApprovedStatus(draft.status) || !draft.googleCampaignId) throw new AppError("Only an approved Performance Max draft has a campaign whose asset automation can be checked.", 400, 'VALIDATION_ERROR');
  if (draft.assetAutomation?.status !== 'configured') {
    const headers = googleHeaders(await getAccessToken(decrypt(draft.adAccount.refreshToken)), draft.adAccount.loginCustomerId);
    const wanted = pmaxExtras.wantedAutomationSettings(draft.assetAutomation?.choice || pmaxExtras.AUTOMATION_OFF, draft.urlExpansionOptOut !== false);
    await applyAssetAutomation({ draft, headers, customerId: draft.adAccount.googleCustomerId, campaignResourceName: draft.googleCampaignId, wanted });
  }
  await settleStatus(draft);
  return getDraft(organizationId, userId, draft.id);
};

// The account's own audiences, for choosing audience signals.
const listAudiencesForAccount = async (organizationId, userId, { adAccountId }) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const account = await GoogleAdAccount.unscoped().findOne({ where: { id: adAccountId, organizationId, status: 'connected' } });
  if (!account) throw new AppError('Google Ads account not found.', 404, 'NOT_FOUND');
  try {
    return { audiences: await pmaxExtras.listAccountAudiences({ post: (await accountCalls(account.id)).post }) };
  } catch (err) {
    console.error("[googleCampaignBuilder] could not read the account's audiences:", extractGoogleAdsErrorMessage(err));
    throw new AppError("Couldn't read this Google Ads account's audiences just now. Try again in a moment.", 502, 'GOOGLE_API_ERROR');
  }
};

// Lets the form show what each pasted video is, before anything is generated.
const checkVideosForPerson = async (organizationId, userId, { videos }) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const { ids, rejected } = pmaxExtras.normalizeVideos(videos);
  const checks = ids.length ? await pmaxExtras.checkYoutubeVideos({ ids, fetcher: youtubeFetcher }) : [];
  return { videos: checks, rejected, requirement: 'Videos must be public or unlisted on YouTube and longer than 10 seconds (up to 5). This check cannot tell how long a video is - Google checks that when the campaign is created.' };
};

// APPROVAL, after the campaign and its ad groups exist: set AI Max exactly as chosen (on or off) and READ IT BACK. The campaign is PAUSED, so a failure here
// does not fail the approval - it is recorded on the draft (status 'failed', with the reason) and can be retried. Until it succeeds the campaign could run
// with Google's defaults, so the draft says so.
const applyAiMax = async ({ draft, headers, customerId, campaignResourceName }) => {
  const record = draft.aiMax;
  if (!record?.choice) return;
  try {
    const result = await aiMaxArch.configureAiMax({
      post: gaqlPost(headers, customerId),
      mutate: gadsMutate(headers, customerId),
      customerId,
      campaignResourceName,
      adGroups: (draft.adGroups || []).map((g) => ({ resourceName: g.googleAdGroupId, intent: g.intent, name: g.name })),
      choice: record.choice,
    });
    await draft.update({ aiMax: { ...record, status: 'configured', verified: result.verified, changes: result.changes, configuredAt: new Date().toISOString(), error: null } });
  } catch (err) {
    const message = err instanceof AppError ? err.message : extractGoogleAdsErrorMessage(err);
    console.error(`[googleCampaignBuilder] AI Max setup failed for draft ${draft.id}:`, message);
    await draft.update({ aiMax: { ...record, status: 'failed', error: message } });
  }
};

// Re-runs the AI Max setup for an approved draft whose setup failed (or never ran). Safe to repeat: every write sets an ABSOLUTE value (never a toggle), so repeating it changes nothing that is already right. Owner only.
const retryAiMax = async (organizationId, userId, draftId) => {
  await assertMembership(organizationId, userId, OWNER_ROLE);
  const draft = await GoogleCampaignDraft.findOne({ where: { id: draftId, organizationId }, include: [{ model: GoogleAdAccount.unscoped(), as: 'adAccount' }, { model: GoogleCampaignDraftAdGroup, as: 'adGroups' }] });
  if (!draft) throw new AppError('Draft not found.', 404, 'NOT_FOUND');
  if (!draftStatus.isApprovedStatus(draft.status) || !draft.googleCampaignId) throw new AppError('Only an approved draft has a campaign whose AI Max setting can be applied.', 400, 'VALIDATION_ERROR');
  if (!draft.aiMax?.choice) throw new AppError('This draft has no AI Max choice to apply.', 400, 'VALIDATION_ERROR');
  if (draft.aiMax.status !== 'configured') {
    const headers = googleHeaders(await getAccessToken(decrypt(draft.adAccount.refreshToken)), draft.adAccount.loginCustomerId);
    await applyAiMax({ draft, headers, customerId: draft.adAccount.googleCustomerId, campaignResourceName: draft.googleCampaignId });
  }
  await settleStatus(draft);
  return getDraft(organizationId, userId, draft.id);
};

// A person's edits to a Search draft's KEYWORDS: add one to an ad group, or take one out. Every addition is vetted exactly as a generated keyword is and
// can't be one an applied negative would block; removing the last keyword of an ad group removes the ad group; a draft can't be left with none.
// Everything is saved together or not at all. Volume for a new keyword is looked up when Google is reachable - a keyword the person chose on purpose is
// kept even with no measurable volume, but they are told.
const updateDraftKeywords = async (organizationId, userId, draftId, { remove = [], add = [] }) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const draft = await GoogleCampaignDraft.findOne({
    where: { id: draftId, organizationId },
    include: [{ model: GoogleCampaignDraftAdGroup, as: 'adGroups', include: [{ model: GoogleCampaignDraftAd, as: 'ads' }] }],
  });
  if (!draft) throw new AppError('Draft not found.', 404, 'NOT_FOUND');
  if (draft.advertisingChannelType !== 'SEARCH') throw new AppError('Keywords apply to Search campaigns.', 400, 'VALIDATION_ERROR');
  if (draft.status !== 'draft') throw new AppError('Only a draft that has not been approved can be edited.', 400, 'VALIDATION_ERROR');

  const editContext = await buildContext(organizationId).catch(() => null);
  const negatives = draft.negativeKeywordPlan?.applied
    ? draft.negativeKeywordPlan.applied.map((e) => ({ term: e.term, matchType: e.matchType }))
    : (draft.negativeKeywords || []).filter((t) => typeof t === 'string').map((term) => ({ term, matchType: 'PHRASE' }));
  const result = applyKeywordEdits({
    groups: draft.adGroups.map((g) => ({ id: g.id, name: g.name, intent: g.intent || null, keywords: g.keywords || [] })),
    remove,
    add,
    businessText: businessSelfText(editContext),
    intentCtx: buildIntentContext(editContext),
    smartBidding: isSmartBidding(draft.bidding?.strategy),
    appliedNegatives: negatives,
  });

  // real volume for what was added (when Google can be asked)
  const warnings = [...result.warnings];
  if (result.added.length) {
    const io = await googleKeywordIo(draft.adAccountId);
    if (io.metricsPost) {
      const metrics = await fetchKeywordMetrics({ post: io.metricsPost, keywords: result.added.map((a) => a.text), geoTargetConstants: positiveGeoResourceNames(draft.locationTargeting) });
      for (const g of result.groups) {
        for (const k of g.keywords) {
          const m = k.source === 'user' && result.added.some((a) => a.text === k.text && a.group === g.name) ? metrics.byText.get(k.text) : null;
          if (!m) continue;
          k.volume = m.volume;
          k.competition = m.competition;
          if (m.volume === 0 && metrics.ok) warnings.push(`"${k.text}": Google reports no measurable monthly searches for this - ads on it would almost never show. It was kept because you chose it.`);
        }
      }
    }
  }

  const kept = result.groups.reduce((n, g) => n + g.keywords.length, 0);
  const prior = draft.keywordReport || { steps: [], dropped: [], changed: [], warnings: [], addedFromIdeas: 0, demandChecked: false };
  // Only the thin-campaign warning is recomputed after an edit (in either of its two wordings); everything else that was true stays true.
  const stale = /^Only \d+ valid keywords?\b/;
  const report = {
    ...prior,
    kept,
    thin: kept < KEYWORD_LIMITS.THIN_BELOW,
    changed: [...(prior.changed || []), ...result.notes.map((n) => ({ text: n.slice(1, n.indexOf('"', 1)), notes: [n.slice(n.indexOf(':') + 2)] }))],
    warnings: [
      ...new Set([
        ...(prior.warnings || []).filter((w) => !stale.test(w)),
        ...warnings,
        ...(kept < KEYWORD_LIMITS.THIN_BELOW ? [`Only ${kept} valid keyword${kept === 1 ? '' : 's'} - this campaign will reach a narrow set of searches.`] : []),
      ]),
    ],
    edits: [...(prior.edits || []), ...result.removed.map((r) => ({ type: 'removed', ...r })), ...result.added.map((a) => ({ type: 'added', ...a }))].slice(-100),
  };

  await sequelize.transaction(async (transaction) => {
    for (const g of result.groups) await GoogleCampaignDraftAdGroup.update({ keywords: g.keywords }, { where: { id: g.id }, transaction });
    for (const g of result.removedGroups) {
      await GoogleCampaignDraftAd.destroy({ where: { campaignDraftAdGroupId: g.id }, transaction });
      await GoogleCampaignDraftAdGroup.destroy({ where: { id: g.id }, transaction });
    }
    await draft.update({ keywordReport: report }, { transaction });
  });
  return getDraft(organizationId, userId, draft.id);
};

// A person's edits to a Search draft's negative keywords: accept a suggestion, take an applied term out, or add their own. Every change is
// re-judged: a term that would block the campaign's own keywords is refused; other risks must be acknowledged (the error says what they are).
const updateNegativeKeywords = async (organizationId, userId, draftId, { apply = [], remove = [], add = [], acknowledgeRisks = false }) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const draft = await GoogleCampaignDraft.findOne({
    where: { id: draftId, organizationId },
    include: [{ model: GoogleCampaignDraftAdGroup, as: 'adGroups', include: [{ model: GoogleCampaignDraftAd, as: 'ads' }] }],
  });
  if (!draft) throw new AppError('Draft not found.', 404, 'NOT_FOUND');
  if (draft.advertisingChannelType !== 'SEARCH') throw new AppError('Negative keywords apply to Search campaigns.', 400, 'VALIDATION_ERROR');
  if (draft.status !== 'draft') throw new AppError('Only a draft that has not been approved can be edited.', 400, 'VALIDATION_ERROR');
  if (!draft.negativeKeywordPlan?.applied) throw new AppError('This draft has not been reviewed yet - its negative keywords are checked when it is approved.', 400, 'VALIDATION_ERROR');

  const { positiveKeywords, campaignText } = draftCampaignInputs(draft);
  let plan = draft.negativeKeywordPlan;
  for (const term of apply) plan = BASELINE_NEGATIVE_ENGINE.applySuggested({ plan, term, positiveKeywords });
  for (const term of remove) plan = BASELINE_NEGATIVE_ENGINE.unapplyTerm({ plan, term });
  if (add.length) {
    const businessText = businessSelfText(await buildContext(organizationId).catch(() => null));
    const searchTerms = await loadSearchTerms(draft.adAccountId);
    for (const a of add) {
      plan = BASELINE_NEGATIVE_ENGINE.addTerm({ plan, term: a.term, matchType: a.matchType, positiveKeywords, businessText, campaignText, searchTerms, acknowledgeRisks });
    }
  }
  await draft.update({ negativeKeywordPlan: plan, negativeKeywords: BASELINE_NEGATIVE_ENGINE.appliedTerms(plan) });
  return getDraft(organizationId, userId, draft.id);
};

// A person's edits to a Search draft's SITELINKS: the whole list is saved at once (add, change, remove), checked against Google's limits first. Only while the draft is
// waiting for approval, and only on Search - nothing is sent to Google here. Fewer than two is allowed (they can be added later) but Google shows none until there are two.
const KNOWN_KINDS = new Set(['collection', 'services', 'pricing', 'product', 'reviews', 'about', 'shipping', 'faq', 'contact', 'blog', 'page']);
const updateDraftSitelinks = async (organizationId, userId, draftId, { sitelinks }) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const draft = await GoogleCampaignDraft.findOne({ where: { id: draftId, organizationId } });
  if (!draft) throw new AppError('Campaign draft not found.', 404, 'NOT_FOUND');
  if (draft.status !== 'draft') throw new AppError('This draft has already been processed, so its sitelinks can no longer be changed here.', 400, 'VALIDATION_ERROR');
  if (draft.advertisingChannelType !== 'SEARCH') throw new AppError('Sitelinks are added to Search campaigns. This is a Performance Max campaign.', 400, 'VALIDATION_ERROR');
  const before = new Map(((draft.assets && draft.assets.sitelinks) || []).map((x) => [sitelinkPageKey(x.finalUrl), x]));
  const cleaned = googleSitelinks.cleanList((sitelinks || []).map((x) => ({ ...x, kind: KNOWN_KINDS.has(x && x.kind) ? x.kind : 'custom' })));
  const next = cleaned.map((x) => {
    const old = before.get(sitelinkPageKey(x.finalUrl));
    const same = old && old.linkText === x.linkText && (old.description1 || null) === x.description1 && (old.description2 || null) === x.description2;
    return { ...x, kind: old ? old.kind : x.kind, edited: old ? (same ? !!old.edited : true) : true };
  });
  await draft.update({ assets: { ...(draft.assets || {}), sitelinks: next } });
  return getDraft(organizationId, userId, draftId);
};

// Pages of the business that are not yet a sitelink on this draft (nor an ad's own page), best first - what the person picks from when adding one.
const getSitelinkSuggestions = async (organizationId, userId, draftId) => {
  await assertMembership(organizationId, userId);
  const draft = await GoogleCampaignDraft.findOne({ where: { id: draftId, organizationId }, include: [{ model: GoogleCampaignDraftAdGroup, as: 'adGroups', include: [{ model: GoogleCampaignDraftAd, as: 'ads' }] }] });
  if (!draft) throw new AppError('Campaign draft not found.', 404, 'NOT_FOUND');
  if (draft.advertisingChannelType !== 'SEARCH') return [];
  const adUrls = (draft.adGroups || []).flatMap((g) => (g.ads || []).map((a) => a.finalUrl)).filter(Boolean);
  const siteUrl = adUrls[0] || (await businessWebsite.forOrganization(organizationId));
  if (!siteUrl) return [];
  const context = await buildContext(organizationId);
  return googleSitelinks.suggestions({ context, siteUrl, used: (draft.assets && draft.assets.sitelinks) || [], exclude: adUrls, goal: draft.goalDescription });
};

const listDrafts = async (organizationId, userId) => {
  await assertMembership(organizationId, userId);
  const drafts = await GoogleCampaignDraft.findAll({ where: { organizationId }, order: [['createdAt', 'DESC']], ...withFullDraft });
  return Promise.all(drafts.map(withResolvedAssetGroupImages));
};

const getDraft = async (organizationId, userId, draftId) => {
  await assertMembership(organizationId, userId);
  const draft = await GoogleCampaignDraft.findOne({ where: { id: draftId, organizationId }, ...withFullDraft });
  if (!draft) throw new AppError('Campaign draft not found.', 404, 'NOT_FOUND');
  return withResolvedAssetGroupImages(draft);
};

const rejectDraft = async (organizationId, userId, draftId) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const draft = await GoogleCampaignDraft.findOne({ where: { id: draftId, organizationId } });
  if (!draft) throw new AppError('Campaign draft not found.', 404, 'NOT_FOUND');
  if (draft.status !== 'draft') throw new AppError('This draft has already been processed.', 400, 'VALIDATION_ERROR');
  await draft.destroy();
};

const googleHeaders = googleAdsHeaders;

const getAccessToken = async (refreshToken) => {
  const response = await axios.post('https://oauth2.googleapis.com/token', null, {
    params: {
      client_id: env.google.adsClientId,
      client_secret: env.google.adsClientSecret,
      refresh_token: refreshToken,
      grant_type: 'refresh_token',
    },
  });
  return response.data.access_token;
};

// Real geo-targeting - closes the most critical gap found in this
// builder: with no location criterion at all, Google's own
// documentation confirms a campaign defaults to showing worldwide,
// generating cost with no realistic path to a return. Resolves the
// business's real country (the same field already used for Meta's
// targeting) into a genuine Google-assigned geo target constant via
// Google's own suggest endpoint, rather than guessing or maintaining a
// hardcoded country-to-ID table ourselves.
// Now only the path for drafts created BEFORE location targeting existed. It used to take the first suggestion for the name, whatever
// it was - so a name shared by a country and a US state or a city could resolve to the wrong thing. It is restricted to the country's own
// ISO code when this app can map it, and the result must actually be a COUNTRY.
const resolveGeoTargetConstant = async (headers, countryName) => {
  const isoCode = countryNameToIsoCode(countryName);
  const response = await axios.post(
    `${GOOGLE_ADS_BASE}/geoTargetConstants:suggest`,
    { locale: 'en', ...(isoCode ? { countryCode: isoCode } : {}), locationNames: { names: [countryName] } },
    { headers }
  );
  const country = (response.data.geoTargetConstantSuggestions || []).find(
    (s) => s.geoTargetConstant?.targetType === 'Country' && s.geoTargetConstant?.status !== 'REMOVAL_PLANNED'
  );
  return country ? country.geoTargetConstant.resourceName : null;
};

// Real language resolution - closes gap #12, giving multi-lingual
// businesses a genuine way to target their actual language rather than
// an unconfigurable default. Resolved via a live GAQL lookup against
// Google's own language_constant data, not a hardcoded ID table - a
// wrong hardcoded ID would silently target the wrong language
// entirely, and this app can't fully verify IDs for every possible
// language code up front the way it can for a handful it looked up
// directly. Defaults to English's real, resolved resource name if the
// given code doesn't match anything targetable.
const resolveLanguageConstant = async (headers, customerId, languageCode) => {
  const escaped = languageCode.replace(/['\\]/g, '\\$&');
  const response = await axios.post(
    `${GOOGLE_ADS_BASE}/customers/${customerId}/googleAds:search`,
    {
      query: `SELECT language_constant.resource_name FROM language_constant WHERE language_constant.code = '${escaped}' AND language_constant.targetable = true`,
    },
    { headers }
  );
  let resourceName = response.data.results?.[0]?.languageConstant?.resourceName;
  if (!resourceName && languageCode !== 'en') {
    const fallback = await axios.post(
      `${GOOGLE_ADS_BASE}/customers/${customerId}/googleAds:search`,
      { query: `SELECT language_constant.resource_name FROM language_constant WHERE language_constant.code = 'en' AND language_constant.targetable = true` },
      { headers }
    );
    resourceName = fallback.data.results?.[0]?.languageConstant?.resourceName;
  }
  return resourceName || null;
};

// Chooses a real, working bidding strategy rather than defaulting to
// one blindly. Current guidance no longer recommends Manual CPC as a
// starting point - it optimizes for cheap clicks, not the business
// outcome the campaign actually exists for. But Maximize Conversions
// needs real conversion data to have anything to optimize against;
// switching every campaign to it regardless of whether that data
// exists would trade one ungrounded default for another. So this
// checks the account's real, current conversion tracking status first:
// Maximize Conversions when real tracking already exists,
// Maximize Clicks - a genuine improvement over manual bidding, and
// safe with zero conversion data - when it doesn't.
//
// Now only the fallback for drafts created BEFORE goal-driven bidding (they have no stored decision). Maximize
// Clicks is TargetSpend in Google's API - there is no maximizeClicks campaign field, which this used to send.
const resolveBiddingStrategy = async (headers, customerId) => {
  try {
    const response = await axios.post(
      `${GOOGLE_ADS_BASE}/customers/${customerId}/googleAds:search`,
      { query: 'SELECT customer.conversion_tracking_setting.conversion_tracking_status FROM customer' },
      { headers }
    );
    const status = response.data.results?.[0]?.customer?.conversionTrackingSetting?.conversionTrackingStatus;
    if (status && status !== 'NOT_CONVERSION_TRACKED' && status !== 'UNSPECIFIED' && status !== 'UNKNOWN') {
      return { maximizeConversions: {} };
    }
  } catch (err) {
    console.error('[googleCampaignBuilder] conversion tracking status check failed, defaulting to Maximize Clicks:', extractGoogleAdsErrorMessage(err));
  }
  return { targetSpend: {} };
};

// Real audience segment resolution - closes Search's rough equivalent
// of the interest-targeting gap already closed for Meta. Resolves a
// real, plain-language keyword into a genuine Google-assigned
// user_interest segment (in-market or affinity only - the two
// predefined, universally-available segment types, not custom
// segments requiring separate setup) via a direct GAQL name match,
// rather than guessing or maintaining a hardcoded interest-to-ID table.
const resolveUserInterest = async (headers, customerId, keyword) => {
  const escaped = keyword.replace(/['\\]/g, '\\$&');
  const response = await axios.post(
    `${GOOGLE_ADS_BASE}/customers/${customerId}/googleAds:search`,
    {
      query: `SELECT user_interest.resource_name, user_interest.name FROM user_interest WHERE user_interest.name LIKE '%${escaped}%' AND user_interest.taxonomy_type IN ('IN_MARKET', 'AFFINITY') AND user_interest.launched_to_all = true LIMIT 1`,
    },
    { headers }
  );
  return response.data.results?.[0]?.userInterest?.resourceName || null;
};

// Unlike Meta, Google Ads has no universal minimum daily budget for
// Search campaigns at all - confirmed directly against Google's own
// guidance ("Google Ads does not have a set maximum or minimum"), so
// there's no equivalent hard floor to query and enforce. Rather than
// invent an arbitrary number, this checks the real thing that actually
// determines whether a budget can function: the campaign's daily
// budget against the real, Google-reported average CPC of its own
// actual keywords. If the budget can't even cover the cheapest
// keyword's average cost per click, the campaign is functionally
// broken - unable to generate meaningful traffic no matter how correct
// everything else is.
const getMinimumViableDailyBudgetMicros = async (headers, customerId, geoTargetConstants, allKeywordTexts) => {
  if (allKeywordTexts.length === 0) return null;
  const response = await axios.post(
    `${GOOGLE_ADS_BASE}/customers/${customerId}:generateKeywordHistoricalMetrics`,
    {
      keywords: [...new Set(allKeywordTexts)],
      // Every positively targeted place (none for Worldwide or a radius - the estimate is then not location-specific, which is fine for a sanity check).
      geoTargetConstants: geoTargetConstants?.length ? geoTargetConstants : undefined,
      keywordPlanNetwork: 'GOOGLE_SEARCH',
      language: 'languageConstants/1000', // English - this app doesn't track a business language preference yet, and this is an estimate for a sanity check, not a hard requirement
    },
    { headers }
  );
  const cpcs = (response.data.results || [])
    .map((r) => Number(r.keywordMetrics?.averageCpcMicros))
    .filter((v) => Number.isFinite(v) && v > 0);
  if (cpcs.length === 0) return null;
  return Math.min(...cpcs);
};

// The actual real-money-capable step - requires owner role specifically
// (not just editor), the same highest bar Meta's Step 33 requires for
// its own approval. Every real object is created PAUSED, matching
// Meta's exact safety guarantee: nothing spends automatically the
// moment it's created, a human must separately activate it.
//
// Real sequence, matching Google's actual resource model: a Budget must
// exist before a Campaign can reference it, a Campaign before its Ad
// Groups, an Ad Group before its Keywords and Ads - each a distinct,
// sequential real API call, not one atomic operation.
// Performance Max requires conversion tracking. Unlike resolveBiddingStrategy
// (which quietly falls back to Maximize Clicks), there is no fallback here
// - so this reports true / false / null, where null means the check itself
// failed. A failed CHECK doesn't block (Google will reject a genuinely
// untracked account itself); only a definite "not tracked" does.
const getConversionTrackingState = async (headers, customerId) => {
  try {
    const response = await axios.post(
      `${GOOGLE_ADS_BASE}/customers/${customerId}/googleAds:search`,
      { query: 'SELECT customer.conversion_tracking_setting.conversion_tracking_status FROM customer' },
      { headers }
    );
    const status = response.data.results?.[0]?.customer?.conversionTrackingSetting?.conversionTrackingStatus;
    if (!status) return null;
    return !['NOT_CONVERSION_TRACKED', 'UNSPECIFIED', 'UNKNOWN'].includes(status);
  } catch (err) {
    console.error('[googleCampaignBuilder] conversion tracking check failed, not blocking on it:', extractGoogleAdsErrorMessage(err));
    return null;
  }
};

// Performance Max approval, in two deliberately different phases.
//
// PREPARATION (token, targeting, conversion tracking, fetching and
// converting every image) happens first and changes nothing on Google. A
// failure here - an image too small, no conversion tracking - is something
// the person can fix, so it must NOT burn the draft; it's reported and the
// draft stays approvable.
//
// CREATION is a single all-or-nothing request (see
// buildPerformanceMaxOperations), so if it fails nothing exists on the
// account. Unlike the stage-by-stage Search flow there is nothing stranded
// to account for, so the draft is left retryable too, with the real error
// recorded - never marked failed over objects that were never created.
// An existing Performance Max campaign that an interrupted attempt of THIS draft created: same name, Performance Max, and the draft's own budget.
const findExistingPerformanceMax = async ({ headers, customerId, draft }) => {
  const q = googleLookup(headers, customerId);
  const budget = (await q(`SELECT campaign_budget.resource_name FROM campaign_budget WHERE campaign_budget.name = '${gaqlText(pmaxBudgetName(draft))}' AND campaign_budget.status != 'REMOVED'`))[0]?.campaignBudget?.resourceName;
  if (!budget) return null;
  const campaign = (await q(`SELECT campaign.resource_name FROM campaign WHERE campaign.name = '${gaqlText(draft.name)}' AND campaign.advertising_channel_type = 'PERFORMANCE_MAX' AND campaign.campaign_budget = '${gaqlText(budget)}' AND campaign.status != 'REMOVED'`))[0]?.campaign?.resourceName;
  if (!campaign) return null;
  const assetGroup = (await q(`SELECT asset_group.resource_name FROM asset_group WHERE campaign.resource_name = '${gaqlText(campaign)}' AND asset_group.status != 'REMOVED'`))[0]?.assetGroup?.resourceName || null;
  return { budget, campaign, assetGroup };
};

// The account's time zone, which a campaign's start time is written in. It is stored when the account is connected - but that read can fail (a Test-access Cloud project,
// for one), leaving none. Then it is asked of Google now and saved. Never guessed: with no zone the person is told to retry, before anything is created.
const customerTimeZone = async (adAccount, post) => {
  if (isValidTimeZone(adAccount.timeZone)) return adAccount.timeZone;
  try {
    const res = await post({ query: 'SELECT customer.time_zone, customer.descriptive_name, customer.currency_code FROM customer' });
    const c = res.results?.[0]?.customer || {};
    if (isValidTimeZone(c.timeZone)) {
      const fill = { timeZone: c.timeZone };
      if (!adAccount.name && c.descriptiveName) fill.name = c.descriptiveName;
      if (!adAccount.currencyCode && c.currencyCode) fill.currencyCode = c.currencyCode;
      await adAccount.update(fill).catch((err) => console.error('[googleCampaignBuilder] could not save the account details read from Google:', err.message));
      return c.timeZone;
    }
  } catch (err) {
    console.error("[googleCampaignBuilder] could not read the account's time zone:", extractGoogleAdsErrorMessage(err));
  }
  throw new AppError("Couldn't read this Google Ads account's time zone just now, which a campaign's start time needs. Nothing was created on your Google Ads account. Try again in a moment.", 502, 'GOOGLE_API_ERROR');
};

const approvePerformanceMaxDraft = async ({ organizationId, userId, draft }) => {
  const assetGroup = draft.assetGroups?.[0];
  if (!assetGroup) throw new AppError('This Performance Max draft has no asset group to create. Reject it and generate a new one.', 400, 'VALIDATION_ERROR');
  const customerId = draft.adAccount.googleCustomerId;

  let headers;
  let locationPlan;
  let audiencePlan = [];
  let videoPlan = null;
  let automationSettings = null;
  let languageConstant = null;
  let biddingFields = null;
  let conversionGoalPlan = null;
  let pmaxTimeZone = null;
  let images;
  // Image quality gate: checked before anything is created on Google
  await assetGate.assertEligible(organizationId, [...assetGroup.landscapeCreativeIds, ...assetGroup.squareCreativeIds].map((sourceId) => ({ sourceType: 'creative', sourceId })), { suffix: ' Nothing was created on Google.' });

  try {
    const accessToken = await getAccessToken(decrypt(draft.adAccount.refreshToken));
    headers = googleHeaders(accessToken, draft.adAccount.loginCustomerId);

    // Where the campaign runs, re-verified with Google before anything is created.
    locationPlan = await prepareLocation({ draft, organizationId, headers });

    if ((await getConversionTrackingState(headers, customerId)) === false) {
      throw new AppError('Performance Max optimizes toward conversions, but this Google Ads account has no conversion tracking set up. Set up conversion tracking in Google Ads first, or build a Search campaign instead.', 400, 'VALIDATION_ERROR');
    }

    // Re-checks the reviewed strategy's prerequisites before anything is created (see resolveCampaignBidding).
    conversionGoalPlan = await prepareConversionGoal({ draft, headers, customerId });
    biddingFields = await resolveCampaignBidding({ draft, headers, customerId, plan: conversionGoalPlan });
    pmaxTimeZone = await customerTimeZone(draft.adAccount, gaqlPost(headers, customerId));
    // The audiences and videos chosen at review must still be there: re-checked BEFORE anything is created. A video the account already holds as an asset
    // is linked instead of created (creating it again can be refused, which would fail the whole all-or-nothing request).
    audiencePlan = await reverifyAudiences({ assetGroup, post: gaqlPost(headers, customerId) });
    const videoIds = (assetGroup.youtubeVideos || []).map((v) => v.id);
    videoPlan = { ids: videoIds, existing: await pmaxExtras.resolveVideoAssets({ post: gaqlPost(headers, customerId), ids: videoIds }) };
    automationSettings = pmaxExtras.wantedAutomationSettings(draft.assetAutomation?.choice || pmaxExtras.AUTOMATION_OFF, draft.urlExpansionOptOut !== false);

    try {
      languageConstant = await resolveLanguageConstant(headers, customerId, draft.language || 'en');
    } catch (err) {
      // Non-critical, same reasoning as the Search flow: a campaign without an explicit language criterion still runs.
      console.error('[googleCampaignBuilder] language resolution failed, continuing without it:', extractGoogleAdsErrorMessage(err));
    }

    const ids = [...assetGroup.landscapeCreativeIds, ...assetGroup.squareCreativeIds];
    const creatives = await Creative.findAll({ where: { id: ids, organizationId, status: 'completed' } });
    const urlsFor = (idList) => idList.map((id) => creatives.find((c) => c.id === id)?.imageUrl).filter(Boolean);
    images = await prepareAllImages({
      landscapeUrls: urlsFor(assetGroup.landscapeCreativeIds),
      squareUrls: urlsFor(assetGroup.squareCreativeIds),
      // The column is named logoUrl but holds the private storage KEY
      // snapshotted from the brand profile - read through storage, never
      // fetched as a URL.
      logoKey: assetGroup.logoUrl,
    });
  } catch (err) {
    if (err instanceof AppError) throw err;
    const message = extractGoogleAdsErrorMessage(err);
    console.error(`[googleCampaignBuilder] Performance Max preparation failed for draft ${draft.id}:`, message);
    if (isGoogleRevokedTokenError(err)) await draft.adAccount.update({ status: 'revoked' });
    throw new AppError(`Could not prepare this Performance Max campaign: ${message.replace(/\.+$/, '')}. Nothing was created on your Google Ads account - you can try again.`, 502, 'GOOGLE_API_ERROR');
  }

  const toGoogleDate = (d) => new Date(d).toISOString().slice(0, 10);
  const { operations } = buildPerformanceMaxOperations({
    customerId,
    draft,
    assetGroup,
    budgetMicros: Math.round(Number(draft.dailyBudget) * MICROS_PER_UNIT),
    startAt: startNowInTimeZone(pmaxTimeZone),
    endDate: toGoogleDate(draft.endDate),
    locationPlan,
    languageConstant,
    images,
    bidding: biddingFields,
    videos: videoPlan,
    assetAutomationSettings: automationSettings,
  });

  let created;
  let adopted = false;
  try {
    // A request that succeeded but whose answer was lost (a crash, a dropped connection) leaves a real campaign the platform never recorded. Before
    // creating, look for it - by name, channel and THIS draft's own budget - and adopt it instead of creating a second one.
    created = draft.googleCampaignId ? null : await findExistingPerformanceMax({ headers, customerId, draft });
    if (draft.googleCampaignId && !created) created = { budget: draft.googleBudgetId, campaign: draft.googleCampaignId, assetGroup: assetGroup.googleAssetGroupId };
    if (created) {
      adopted = true;
    } else {
      const response = await axios.post(`${GOOGLE_ADS_BASE}/customers/${customerId}/googleAds:mutate`, { mutateOperations: operations }, { headers, maxBodyLength: Infinity });
      created = parseMutateResults(response.data);
    }
  } catch (err) {
    const message = extractGoogleAdsErrorMessage(err);
    console.error(`[googleCampaignBuilder] Performance Max creation failed for draft ${draft.id}:`, message);
    await draft.update({ errorMessage: message });
    if (isGoogleRevokedTokenError(err)) await draft.adAccount.update({ status: 'revoked' });
    throw new AppError(`Google rejected this Performance Max campaign: ${message.replace(/\.+$/, '')}. Google applies it as one all-or-nothing request, so nothing was created on your account - you can fix the issue and approve again, or reject this draft.`, 502, 'GOOGLE_API_ERROR');
  }

  await draft.update({ googleBudgetId: created.budget, googleCampaignId: created.campaign, status: draftStatus.settledStatus(draft), // not 'approved' until the conversion goal and automation are confirmed
    approvedByUserId: userId, approvedAt: new Date(), errorMessage: null });
  // Search themes go in their own request AFTER the campaign exists, with per-theme failure handling: a
  // policy rejection of one optional hint must never undo - or fail - an otherwise-valid campaign.
  const signalPost = (body) => axios.post(`${GOOGLE_ADS_BASE}/customers/${customerId}/googleAds:mutate`, body, { headers }).then((r) => r.data);
  const signalsDone = adopted && assetGroup.signalsStatus != null; // a previous attempt already applied them
  const themesStatus = !signalsDone && assetGroup.searchThemes?.length
    ? await applySearchThemes({ post: signalPost, describeError: extractGoogleAdsErrorMessage, assetGroupResourceName: created.assetGroup, themes: assetGroup.searchThemes })
    : null;
  // Existing account audiences are attached as signals the same way: own request, per-signal failure handling, never able to undo the campaign.
  const audiencesStatus = !signalsDone && audiencePlan.length
    ? await pmaxExtras.applyAudienceSignals({ post: signalPost, describeError: extractGoogleAdsErrorMessage, assetGroupResourceName: created.assetGroup, audiences: audiencePlan })
    : null;
  const signalsStatus = themesStatus || audiencesStatus ? { ...(themesStatus || { attempted: 0, applied: 0, failed: [], message: null }), ...(audiencesStatus ? { audiences: audiencesStatus } : {}) } : null;
  await assetGroup.update({ googleAssetGroupId: created.assetGroup, ...(signalsDone ? {} : { signalsStatus }) });

  // Steer the (still PAUSED) campaign toward exactly the conversion action(s) the person chose. Never fails the approval.
  await applyConversionGoal({ draft, headers, customerId, campaignResourceName: created.campaign, plan: conversionGoalPlan });
  // Google's Performance Max defaults switch text, video and image automation ON. Confirm the chosen settings (sent with the campaign) really took.
  await applyAssetAutomation({ draft, headers, customerId, campaignResourceName: created.campaign, wanted: automationSettings });
  await settleStatus(draft);
};

// Reads from Google Ads (GAQL) used to find objects that may already exist from an earlier, interrupted attempt.
const googleLookup = (headers, customerId) => {
  const post = gaqlPost(headers, customerId);
  return async (query) => (await post({ query })).results || [];
};
const gaqlText = (value) => String(value ?? '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
const keywordKey = (text, matchType) => `${String(text || '').trim().toLowerCase()}|${String(matchType || '').toUpperCase()}`;
// Something this draft created was removed on Google by the person. Creation never brings back what a person deliberately deleted, so it stops and says so.
const removedOnGoogle = (what) => new AppError(`${what} was removed on Google Ads, so this campaign will not be re-created. Reject this draft and generate a new one if you want it back. Nothing was changed on Google.`, 409, 'REMOVED_ON_GOOGLE');

// The Merchant Centers linked to a Google Ads account (read from Google), for retail Performance Max.
const loadMerchantCenters = async (adAccount) => {
  try {
    const account = await GoogleAdAccount.unscoped().findByPk(adAccount.id);
    const headers = googleHeaders(await getAccessToken(decrypt(account.refreshToken)), account.loginCustomerId);
    return await googleMerchant.list(googleLookup(headers, account.googleCustomerId));
  } catch (err) {
    console.error('[googleCampaignBuilder] could not read the linked Merchant Centers:', extractGoogleAdsErrorMessage(err));
    const e = new AppError('Could not read the Merchant Center accounts linked to your Google Ads account right now. Try again in a moment.', 502, 'GOOGLE_API_ERROR');
    throw e;
  }
};

const listMerchantCenters = async (organizationId, userId, adAccountId) => {
  await assertMembership(organizationId, userId);
  const account = await GoogleAdAccount.unscoped().findOne({ where: { id: adAccountId, organizationId, status: 'connected' } });
  if (!account) throw new AppError('Google Ads account not found or not connected.', 404, 'NOT_FOUND');
  return loadMerchantCenters(account);
};

// A person's choice on a Performance Max draft: turn retail off, or pick the Merchant Center / feed label. Only while it is still a draft.
const updateDraftRetail = async (organizationId, userId, draftId, body) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const draft = await GoogleCampaignDraft.findOne({ where: { id: draftId, organizationId } });
  if (!draft) throw new AppError('Campaign draft not found.', 404, 'NOT_FOUND');
  if (draft.status !== 'draft') throw new AppError('Only a draft that has not been approved can be edited.', 400, 'VALIDATION_ERROR');
  if (draft.advertisingChannelType !== 'PERFORMANCE_MAX') throw new AppError('A product feed is used by Performance Max campaigns.', 400, 'VALIDATION_ERROR');
  if (body.useMerchant === false) {
    await draft.update({ merchantId: null, merchantName: null, feedLabel: null, retailReason: null });
    return getDraft(organizationId, userId, draftId);
  }
  const links = await loadMerchantCenters({ id: draft.adAccountId });
  const choice = googleMerchant.choose(links, { merchantId: body.merchantId || draft.merchantId || undefined, feedLabel: body.feedLabel !== undefined ? body.feedLabel : draft.feedLabel }, '');
  if (!choice) throw new AppError('No Merchant Center is linked to this Google Ads account. Link one in Google Ads (Tools > Linked accounts) first.', 400, 'VALIDATION_ERROR');
  await draft.update({ merchantId: choice.merchant.id, merchantName: choice.merchant.name || null, feedLabel: choice.feedLabel, retailReason: body.merchantId || body.feedLabel !== undefined ? { ...choice.reason, source: 'person' } : choice.reason });
  return getDraft(organizationId, userId, draftId);
};

const AD_MARKER_KEY = 'mktad'; // letters and numbers only: Google refuses other characters
const adMarker = (draftId, adId) => `${draftId}-${adId}`;
const hasAnyMarker = (e) => (e.ad?.urlCustomParameters || []).some((p) => p.key === AD_MARKER_KEY);
const adSignature = (finalUrl, headlines) => `${String(finalUrl || '').trim()}|${[...(headlines || [])].map((h) => String(h).trim().toLowerCase()).sort().join('\u0001')}`;

const approveDraftInternal = async (organizationId, userId, draftId) => {
  await assertMembership(organizationId, userId, OWNER_ROLE);
  const draft = await GoogleCampaignDraft.findOne({
    where: { id: draftId, organizationId },
    include: [
      { model: GoogleAdAccount.unscoped(), as: 'adAccount' },
      { model: GoogleCampaignDraftAdGroup, as: 'adGroups', include: [{ model: GoogleCampaignDraftAd, as: 'ads' }] },
      { model: GoogleCampaignDraftAssetGroup, as: 'assetGroups' },
    ],
  });
  if (!draft) throw new AppError('Campaign draft not found.', 404, 'NOT_FOUND');
  // 'failed' is accepted too: drafts left that way by older versions can now be resumed safely, because whatever already exists on Google is adopted, not created again.
  if (!['draft', 'failed'].includes(draft.status)) throw new AppError('This draft has already been processed.', 400, 'VALIDATION_ERROR');

  // Checked BEFORE the creation try/catch below, which marks a draft
  // permanently failed on any error - a missing declaration is something to
  // fix, not a reason to destroy the draft. Only reachable for a draft
  // created before the declaration existed: the app never answers this legal
  // self-declaration on the advertiser's behalf.
  if (typeof draft.containsEuPoliticalAdvertising !== 'boolean') {
    throw new AppError('This draft was created before Google required an EU political advertising declaration, and has none on record. Reject it and generate a new draft, which will ask you to answer it.', 400, 'VALIDATION_ERROR');
  }

  // The campaign review: anything it marks as a blocker stops a first approval, before anything is sent to Google. (A draft resuming after a failure is not re-reviewed.)
  if (draft.status === 'draft') await require('./campaignScorecard.service').gateApproval('google', organizationId, userId, draftId);

  if (draft.advertisingChannelType === 'PERFORMANCE_MAX') {
    await approvePerformanceMaxDraft({ organizationId, userId, draft });
    return getDraft(organizationId, userId, draft.id);
  }

  const customerId = draft.adAccount.googleCustomerId;

  // Flips to true the moment the first real object is about to be created on Google's side. Everything before that
  // (access, targeting, the budget sanity check, the bidding re-check) is PREPARATION: a refusal there created nothing,
  // so it must not be reported as a half-finished creation or burn the draft - see the catch below.
  let createdOnGoogle = false;

  try {
    const accessToken = await getAccessToken(decrypt(draft.adAccount.refreshToken));
    const headers = googleHeaders(accessToken, draft.adAccount.loginCustomerId);

    // Where the campaign runs, re-verified with Google BEFORE anything is created (it is also what the budget check below estimates for).
    const locationPlan = await prepareLocation({ draft, organizationId, headers });

    // A real, data-driven budget sanity check - closes gap #10. Checked
    // before anything is created on Google's side, so a genuinely
    // unworkable budget is caught with nothing to clean up afterward.
    const allKeywordTexts = draft.adGroups.flatMap((ag) => (ag.keywords || []).map((k) => k.text));
    try {
      const minViableMicros = await getMinimumViableDailyBudgetMicros(headers, customerId, locationPlan.geoConstants, allKeywordTexts);
      const dailyBudgetMicros = Math.round(Number(draft.dailyBudget) * MICROS_PER_UNIT);
      if (minViableMicros && dailyBudgetMicros < minViableMicros) {
        const minViableUnits = (minViableMicros / MICROS_PER_UNIT).toFixed(2);
        throw new AppError(
          `This daily budget (${draft.dailyBudget} ${draft.currency}) is below the real average cost-per-click of even the cheapest keyword in this campaign (about ${minViableUnits} ${draft.currency}) - it likely couldn't generate a single click on an average day. Increase the daily budget to at least ${minViableUnits} ${draft.currency}, or remove the highest-cost keywords.`,
          400,
          'VALIDATION_ERROR'
        );
      }
    } catch (err) {
      if (err instanceof AppError) throw err;
      // The estimate itself failing (e.g. too-niche keywords with no
      // real data) shouldn't block an otherwise-viable campaign - this
      // is a sanity check, not a hard, always-available Google minimum.
      console.error('[googleCampaignBuilder] budget sanity check failed, continuing without it:', extractGoogleAdsErrorMessage(err));
    }

    // Settled HERE, before anything exists on Google's side: it can refuse (the account's conversion setup may have
    // changed since the draft was written), and a refusal after the budget was created would strand that budget.
    // The chosen conversion action(s) must still be usable BEFORE anything is created - and they are also the scope the bidding
    // strategy is re-checked against, so this comes first.
    const conversionGoalPlan = await prepareConversionGoal({ draft, headers, customerId });
    const biddingStrategy = await resolveCampaignBidding({ draft, headers, customerId, plan: conversionGoalPlan });

    // Creation is RESUMABLE. Every object is saved the moment Google confirms it, and before any object is created the platform first asks Google
    // whether it already exists (a crash or a lost response can leave one that was never saved). An object that exists is adopted, never created twice,
    // so approving again simply continues from the first missing piece.
    const q = googleLookup(headers, customerId);
    const mutate = gadsMutate(headers, customerId);
    // Asked FIRST, before the budget exists on Google: a campaign start time is written in the account's time zone, and with none known nothing is created.
    const searchTimeZone = await customerTimeZone(draft.adAccount, gaqlPost(headers, customerId));
    // What this creation has already applied; saved as it goes, so a retry never re-applies what the person has since edited or removed on Google.
    // A copy of what was saved, never the saved object itself: saving compares the new record with the old one, and if they were the same object a change made during a
    // resumed attempt (an item adopted or created this time) would look like "nothing changed" and never be written.
    const record = { assets: {}, negatives: [], locations: false, rebuild: { campaign: false, adGroups: [] }, ...JSON.parse(JSON.stringify(draft.googleCreationRecord || {})) };
    // A draft started by the previous build has no record. If it already got as far as an ad group, the places, negative keywords and assets steps are long
    // finished, and whatever the person has since changed on Google must not be re-applied - so those steps are skipped for it.
    if (!draft.googleCreationRecord && draft.adGroups.some((g) => g.googleAdGroupId)) record.legacy = true;
    const mayRebuildCampaign = () => Boolean(record.rebuild?.campaign);
    const mayRebuildGroup = (id) => (record.rebuild?.adGroups || []).includes(id);
    const saveRecord = () => draft.update({ googleCreationRecord: JSON.parse(JSON.stringify(record)) }); // a deep copy: Sequelize would not notice a change inside a shared object
    if (record.legacy && !draft.googleCreationRecord) await saveRecord(); // remembered, so a later attempt treats it the same way

    // 1. Budget, referenced by the campaign next. The name is unique to this draft, so it can be found again.
    createdOnGoogle = true; // set BEFORE the call: if it fails mid-flight the budget may still exist
    const budgetName = `${draft.name} Budget #${draft.id}`.slice(0, 120);
    let budgetResourceName = draft.googleBudgetId;
    if (!budgetResourceName) {
      const budgetRows = (await q(`SELECT campaign_budget.resource_name, campaign_budget.status FROM campaign_budget WHERE campaign_budget.name = '${gaqlText(budgetName)}'`)).map((r) => r.campaignBudget);
      let foundBudget = budgetRows.find((b) => b.status !== 'REMOVED');
      if (!foundBudget && budgetRows.length > 0 && !mayRebuildCampaign()) throw removedOnGoogle('This campaign\'s budget');
      budgetResourceName = foundBudget?.resourceName;
      if (!budgetResourceName) {
        const created = await mutate('campaignBudgets', [{
          create: {
            name: budgetName,
            amountMicros: Math.round(Number(draft.dailyBudget) * MICROS_PER_UNIT),
            // Budgets are shareable by default in Google Ads; this dedicated budget must not sit in the shared library and pool spend with another campaign.
            explicitlyShared: false,
          },
        }]);
        budgetResourceName = created.results[0].resourceName;
      }
      await draft.update({ googleBudgetId: budgetResourceName });
    }

    // A real, enforced stop date; the start date is today in the CUSTOMER's time zone (Google refuses a start in the past, and today in UTC can be yesterday there).
    const toGoogleDate = (d) => new Date(d).toISOString().slice(0, 10);
    const startAt = startNowInTimeZone(searchTimeZone);
    const endDate = toGoogleDate(draft.endDate);

    // 2. Campaign, created PAUSED - never enabled automatically. Found again by name AND by this draft's own budget, so a campaign the person already
    // had under the same name is never mistaken for it.
    let campaignResourceName = draft.googleCampaignId;
    if (campaignResourceName) {
      // Saved from an earlier attempt: make sure it is still there before building on it.
      const state = (await q(`SELECT campaign.status FROM campaign WHERE campaign.resource_name = '${gaqlText(campaignResourceName)}'`))[0]?.campaign?.status;
      if (!state || state === 'REMOVED') throw removedOnGoogle('This campaign');
    } else {
      const campaignRows = (await q(`SELECT campaign.resource_name, campaign.status FROM campaign WHERE campaign.name = '${gaqlText(draft.name)}' AND campaign.campaign_budget = '${gaqlText(budgetResourceName)}'`)).map((r) => r.campaign);
      const foundCampaign = campaignRows.find((c) => c.status !== 'REMOVED');
      if (!foundCampaign && campaignRows.length > 0 && !mayRebuildCampaign()) throw removedOnGoogle('This campaign');
      campaignResourceName = foundCampaign?.resourceName;
      if (!campaignResourceName) {
        const created = await mutate('campaigns', [{
          create: {
            name: draft.name,
            status: 'PAUSED',
            advertisingChannelType: draft.advertisingChannelType,
            campaignBudget: budgetResourceName,
            ...biddingStrategy,
            // How people are matched to the places - always sent explicitly, so what the draft shows is what runs.
            ...(locationPlan.record ? { geoTargetTypeSetting: geoTargetTypeSetting(locationPlan.record) } : {}),
            // Required by Google on every API-created campaign. The advertiser's own answer, stored on the draft - never assumed.
            containsEuPoliticalAdvertising: draft.containsEuPoliticalAdvertising ? 'CONTAINS_EU_POLITICAL_ADVERTISING' : 'DOES_NOT_CONTAIN_EU_POLITICAL_ADVERTISING',
            // v25 has no start_date / end_date on a campaign: these are date-times in the customer's time zone (see googleDates.util).
            startDateTime: startAt,
            endDateTime: endDateTime(endDate),
            // Explicit rather than left to an undocumented default. Search Partners on (same intent as Search); Display Expansion off (text-only ads).
            networkSettings: { targetGoogleSearch: true, targetSearchNetwork: true, targetContentNetwork: false, targetPartnerSearchNetwork: false },
          },
        }]);
        campaignResourceName = created.results[0].resourceName;
      }
      await draft.update({ googleCampaignId: campaignResourceName });
      if (record.rebuild?.campaign) { record.rebuild.campaign = false; await saveRecord(); }
    }

    // Every place - targets, radius areas and exclusions - in ONE request, which Google applies all-or-nothing, so either all of them exist or none do.
    // Worldwide has none (no location criteria shows everywhere, which is exactly what was chosen).
    const locationCriteria = locationPlan.record
      ? buildLocationCriteria({ campaignResourceName, locationTargeting: locationPlan.record })
      : [{ campaign: campaignResourceName, location: { geoTargetConstant: locationPlan.legacy } }];
    if (locationCriteria.length > 0) {
      // Applied once. If it was applied before, the person's own changes to the places on Google are left alone.
      if (!record.locations && !record.legacy) {
        const placed = await q(`SELECT campaign_criterion.resource_name FROM campaign_criterion WHERE campaign.resource_name = '${gaqlText(campaignResourceName)}' AND campaign_criterion.type = 'LOCATION'`);
        if (placed.length === 0) await mutate('campaignCriteria', locationCriteria.map((create) => ({ create })));
        record.locations = true; await saveRecord();
      }
    }

    // Real negative keywords. Non-critical by design: a campaign without negatives still reaches the right audience, it is just less budget-efficient.
    // Only what the engine APPLIED (or, for an older draft, what survived re-judging) - each with the match type it was judged under. Only the missing ones are added.
    const negativePlan = await resolveNegativePlan({ draft, organizationId, headers, customerId });
    if ((negativePlan.applied || []).length > 0 && !record.legacy) {
      try {
        const have = new Set((await q(`SELECT campaign_criterion.keyword.text, campaign_criterion.keyword.match_type FROM campaign_criterion WHERE campaign.resource_name = '${gaqlText(campaignResourceName)}' AND campaign_criterion.negative = TRUE AND campaign_criterion.type = 'KEYWORD'`)).map((r) => keywordKey(r.campaignCriterion?.keyword?.text, r.campaignCriterion?.keyword?.matchType)));
        const done = new Set(record.negatives);
        const keyOf = (e) => keywordKey(e.term, e.matchType === 'EXACT' ? 'EXACT' : 'PHRASE');
        // Added once each: one the person has since removed on Google is not added back.
        const missing = negativePlan.applied.filter((e) => !have.has(keyOf(e)) && !done.has(keyOf(e)));
        if (missing.length > 0) {
          await mutate('campaignCriteria', missing.map((e) => ({ create: { campaign: campaignResourceName, negative: true, keyword: { text: e.term, matchType: e.matchType === 'EXACT' ? 'EXACT' : 'PHRASE' } } })));
        }
        record.negatives = [...new Set([...record.negatives, ...negativePlan.applied.map(keyOf)])]; await saveRecord();
      } catch (err) {
        console.error(`[googleCampaignBuilder] applying negative keywords failed, continuing without them:`, extractGoogleAdsErrorMessage(err));
      }
    }

    // No language criterion on Search campaigns: Google removed manual language targeting from Search and AI Max for Search in September 2026
    // (adding CampaignCriterion.language fails with OPERATION_NOT_PERMITTED_FOR_CONTEXT). Performance Max is unaffected.

    // Real ad assets (callouts, structured snippet, sitelinks): create the asset, then link it to the campaign. Non-critical by design. Assets cannot be edited in
    // Google Ads (an edit is a NEW asset), so text cannot identify them later; instead the platform records the asset and the link it made for each item.
    // An item with a recorded link is finished for good: edited on Google, removed on Google, it is left exactly as the person has it. An item with no
    // record is first looked for by its text (a crash can leave one that was never recorded), and only then created.
    // Sitelinks run as their own step, so a problem with one kind of asset can never cost the campaign the others.
    const applyAssetItems = async (items, { columns, fieldTypes }) => {
      const pending = record.legacy ? [] : items.filter((it) => !record.assets[it.key]?.link);
      if (pending.length === 0) return;
      const linked = await q(`SELECT campaign_asset.resource_name, campaign_asset.field_type, asset.resource_name, ${columns} FROM campaign_asset WHERE campaign.resource_name = '${gaqlText(campaignResourceName)}' AND campaign_asset.field_type IN (${fieldTypes.map((f) => `'${f}'`).join(', ')})`);
      const toCreate = [];
      for (const it of pending) {
        const existing = linked.find((r) => it.match(r));
        if (existing) { record.assets[it.key] = { asset: existing.asset?.resourceName || null, link: existing.campaignAsset.resourceName }; continue; }
        toCreate.push(it);
      }
      if (toCreate.length > 0) {
        const needAsset = toCreate.filter((it) => !record.assets[it.key]?.asset);
        if (needAsset.length > 0) {
          const made = await mutate('assets', needAsset.map((it) => ({ create: it.body })));
          needAsset.forEach((it, i) => { record.assets[it.key] = { asset: made.results[i].resourceName, link: null }; });
          await saveRecord();
        }
        const links = await mutate('campaignAssets', toCreate.map((it) => ({ create: { campaign: campaignResourceName, asset: record.assets[it.key].asset, fieldType: it.fieldType } })));
        toCreate.forEach((it, i) => { record.assets[it.key] = { asset: record.assets[it.key].asset, link: links.results[i].resourceName }; });
      }
      await saveRecord();
    };
    try {
      const wantedCallouts = draft.assets?.callouts?.length >= 2 ? draft.assets.callouts : [];
      const wantedSnippet = draft.assets?.structuredSnippet || null;
      const items = [
        ...wantedCallouts.map((text) => ({ key: `callout:${String(text).trim().toLowerCase()}`, fieldType: 'CALLOUT', body: { calloutAsset: { calloutText: text } }, match: (r) => String(r.asset?.calloutAsset?.calloutText || '').trim().toLowerCase() === String(text).trim().toLowerCase() })),
        ...(wantedSnippet ? [{ key: 'snippet', fieldType: 'STRUCTURED_SNIPPET', body: { structuredSnippetAsset: { header: wantedSnippet.header, values: wantedSnippet.values } }, match: (r) => r.campaignAsset?.fieldType === 'STRUCTURED_SNIPPET' }] : []),
      ];
      await applyAssetItems(items, { columns: 'asset.callout_asset.callout_text, asset.structured_snippet_asset.header', fieldTypes: ['CALLOUT', 'STRUCTURED_SNIPPET'] });
    } catch (err) {
      console.error(`[googleCampaignBuilder] applying ad assets failed, continuing without them:`, extractGoogleAdsErrorMessage(err));
    }
    // Sitelinks: only when there are at least two (Google shows none otherwise). The outcome is written on the draft so the person can see it.
    if (draft.advertisingChannelType === 'SEARCH' && (draft.assets?.sitelinks || []).length > 0) {
      const wanted = draft.assets.sitelinks.length >= googleSitelinks.LIMITS.MIN ? draft.assets.sitelinks : [];
      let sitelinkOutcome;
      try {
        const sameLink = (r, x) => String(r.asset?.sitelinkAsset?.linkText || '').trim().toLowerCase() === x.linkText.toLowerCase() && sitelinkPageKey((r.asset?.finalUrls || [])[0] || '') === sitelinkPageKey(x.finalUrl);
        const items = wanted.map((x) => ({
          key: `sitelink:${sitelinkPageKey(x.finalUrl)}|${x.linkText.toLowerCase()}`,
          fieldType: 'SITELINK',
          body: { sitelinkAsset: { linkText: x.linkText, ...(x.description1 && x.description2 ? { description1: x.description1, description2: x.description2 } : {}) }, finalUrls: [x.finalUrl] },
          match: (r) => sameLink(r, x),
        }));
        await applyAssetItems(items, { columns: 'asset.sitelink_asset.link_text, asset.final_urls', fieldTypes: ['SITELINK'] });
        const made = items.filter((it) => record.assets[it.key]?.link).length;
        sitelinkOutcome = { wanted: draft.assets.sitelinks.length, created: made, error: wanted.length === 0 ? 'Fewer than two sitelinks were set, and Google shows none unless there are at least two.' : made < items.length ? 'Some sitelinks could not be added.' : null };
      } catch (err) {
        const message = extractGoogleAdsErrorMessage(err);
        console.error(`[googleCampaignBuilder] applying sitelinks failed, continuing without them:`, message);
        sitelinkOutcome = { wanted: draft.assets.sitelinks.length, created: Object.keys(record.assets || {}).filter((k) => k.startsWith('sitelink:') && record.assets[k]?.link).length, error: `Google did not accept the sitelinks: ${message}` };
      }
      try { await draft.update({ assets: { ...(draft.assets || {}), sitelinkOutcome } }); } catch (err) { console.error('[googleCampaignBuilder] could not record the sitelink outcome:', err.message); }
    }

    // 3-5. Ad group, keywords, and ads - per ad group. Each object is saved as soon as it exists; whatever already exists is adopted on a retry.
    for (const adGroup of draft.adGroups) {
      let adGroupResourceName = adGroup.googleAdGroupId;
      if (adGroupResourceName) {
        // Saved from an earlier attempt: if the person has since removed it on Google, it stays removed (and so do its keywords and ads).
        const state = (await q(`SELECT ad_group.status FROM ad_group WHERE ad_group.resource_name = '${gaqlText(adGroupResourceName)}'`))[0]?.adGroup?.status;
        if (!state || state === 'REMOVED') continue;
      } else {
        const groupRows = (await q(`SELECT ad_group.resource_name, ad_group.status FROM ad_group WHERE ad_group.campaign = '${gaqlText(campaignResourceName)}' AND ad_group.name = '${gaqlText(adGroup.name)}'`)).map((r) => r.adGroup);
        const foundGroup = groupRows.find((g) => g.status !== 'REMOVED');
        if (!foundGroup && groupRows.length > 0 && !mayRebuildGroup(adGroup.id) && !mayRebuildCampaign()) { await adGroup.update({ googleAdGroupId: groupRows[0].resourceName }); continue; }
        adGroupResourceName = foundGroup?.resourceName;
        if (!adGroupResourceName) {
          const created = await mutate('adGroups', [{
            create: {
              name: adGroup.name,
              campaign: campaignResourceName,
              status: 'ENABLED',
              // Observation mode from the moment this ad group exists - the correctness-defining setting for any Search audience signal. Without bidOnly
              // the ad group would only serve to that audience, defeating keyword-based Search targeting.
              targetingSetting: { targetRestrictions: [{ targetingDimension: 'AUDIENCE', bidOnly: true }] },
            },
          }]);
          adGroupResourceName = created.results[0].resourceName;
        }
        await adGroup.update({ googleAdGroupId: adGroupResourceName });
        if (mayRebuildGroup(adGroup.id)) { record.rebuild.adGroups = record.rebuild.adGroups.filter((id) => id !== adGroup.id); await saveRecord(); }
      }

      if (adGroup.keywords?.length > 0) {
        const have = new Set((await q(`SELECT ad_group_criterion.keyword.text, ad_group_criterion.keyword.match_type FROM ad_group_criterion WHERE ad_group.resource_name = '${gaqlText(adGroupResourceName)}' AND ad_group_criterion.type = 'KEYWORD' AND ad_group_criterion.negative = FALSE`)).map((r) => keywordKey(r.adGroupCriterion?.keyword?.text, r.adGroupCriterion?.keyword?.matchType)));
        // A keyword the person removed on Google still counts as present: it is not brought back.
        const missing = adGroup.keywords.filter((k) => !have.has(keywordKey(k.text, k.matchType)));
        if (missing.length > 0) {
          const created = await mutate('adGroupCriteria', missing.map((k) => ({ create: { adGroup: adGroupResourceName, status: 'ENABLED', keyword: { text: k.text, matchType: k.matchType } } })));
          await adGroup.update({ googleKeywordIds: [...(adGroup.googleKeywordIds || []), ...(created.results || []).map((r) => r.resourceName)] });
        }
      }

      // Real audience signals: genuinely additive only (the Observation setting above guarantees they never narrow who the ad can reach). A failure
      // for one keyword means one less signal for this ad group, never blocks it. Reconciled ONE BY ONE against the interests already on the ad group
      // (including ones the person removed, which stay removed): only the missing ones are added.
      if (adGroup.audienceKeywords?.length > 0) {
        try {
          const resourceNames = [...new Set((await Promise.all(adGroup.audienceKeywords.map((k) => resolveUserInterest(headers, customerId, k)))).filter(Boolean))];
          if (resourceNames.length > 0) {
            const present = new Set((await q(`SELECT ad_group_criterion.user_interest.user_interest_category FROM ad_group_criterion WHERE ad_group.resource_name = '${gaqlText(adGroupResourceName)}' AND ad_group_criterion.type = 'USER_INTEREST'`)).map((r) => r.adGroupCriterion?.userInterest?.userInterestCategory));
            const missing = resourceNames.filter((rn) => !present.has(rn));
            if (missing.length > 0) {
              await mutate('adGroupCriteria', missing.map((resourceName) => ({ create: { adGroup: adGroupResourceName, status: 'ENABLED', userInterest: { userInterestCategory: resourceName } } })));
            }
          }
        } catch (err) {
          console.error(`[googleCampaignBuilder] applying audience signals failed for ad group "${adGroup.name}", continuing without them:`, extractGoogleAdsErrorMessage(err));
        }
      }

      // Ads have no name to look up, so each one carries a marker (a custom parameter that has no effect unless a URL template uses it) naming the draft ad it
      // came from. An existing ad is recognised by that marker FIRST - so an ad edited on Google since is still recognised and left exactly as the person
      // changed it, and one the person removed stays removed. Ads created before markers existed are recognised by landing page and exact headlines.
      let existingAds = null;
      const claimed = new Set((adGroup.ads || []).map((a) => a.googleAdId).filter(Boolean));
      for (const ad of adGroup.ads) {
        if (ad.googleAdId) continue;
        if (existingAds === null) {
          existingAds = (await q(`SELECT ad_group_ad.resource_name, ad_group_ad.status, ad_group_ad.ad.final_urls, ad_group_ad.ad.responsive_search_ad.headlines, ad_group_ad.ad.url_custom_parameters FROM ad_group_ad WHERE ad_group.resource_name = '${gaqlText(adGroupResourceName)}'`)).map((r) => r.adGroupAd);
        }
        const marker = adMarker(draft.id, ad.id);
        const byMarker = existingAds.find((e) => !claimed.has(e.resourceName) && (e.ad?.urlCustomParameters || []).some((p) => p.key === AD_MARKER_KEY && p.value === marker));
        const signature = adSignature(ad.finalUrl, ad.headlines);
        const bySignature = () => existingAds.find((e) => !claimed.has(e.resourceName) && e.status !== 'REMOVED' && !hasAnyMarker(e) && adSignature((e.ad?.finalUrls || [])[0], (e.ad?.responsiveSearchAd?.headlines || []).map((h) => h.text)) === signature);
        let adResourceName = (byMarker || bySignature())?.resourceName;
        if (!adResourceName) {
          const created = await mutate('adGroupAds', [{
            create: {
              adGroup: adGroupResourceName,
              status: 'PAUSED',
              ad: {
                finalUrls: [ad.finalUrl],
                urlCustomParameters: [{ key: AD_MARKER_KEY, value: marker }],
                responsiveSearchAd: {
                  headlines: ad.headlines.map((text) => ({ text })),
                  descriptions: ad.descriptions.map((text) => ({ text })),
                  ...(ad.path1 ? { path1: ad.path1 } : {}),
                },
              },
            },
          }]);
          adResourceName = created.results[0].resourceName;
        }
        claimed.add(adResourceName);
        await ad.update({ googleAdId: adResourceName });
      }
    }

    // Steer the (still PAUSED) campaign toward exactly the conversion action(s) the person chose. Never fails the approval.
    await applyConversionGoal({ draft, headers, customerId, campaignResourceName, plan: conversionGoalPlan });
    // Make the (still PAUSED) campaign's AI Max settings exactly what was chosen, and read them back. Never fails the approval.
    await applyAiMax({ draft, headers, customerId, campaignResourceName });

    await draft.update({ status: draftStatus.settledStatus(draft), approvedByUserId: userId, approvedAt: new Date(), errorMessage: null }); // 'approved_needs_attention' if the conversion goal or AI Max setup did not take
    return getDraft(organizationId, userId, draft.id);
  } catch (err) {
    // Nothing exists on Google yet: this was a preparation refusal or failure. The draft stays approvable/retryable
    // and the message says what actually happened (Performance Max has always behaved this way). Before this, such a
    // refusal was reported as "failed partway through ... objects were kept" and the draft was marked failed - both false.
    if (!createdOnGoogle) {
      if (err instanceof AppError) throw err;
      const message = extractGoogleAdsErrorMessage(err);
      console.error(`[googleCampaignBuilder] preparation failed for draft ${draft.id}:`, message);
      if (isGoogleRevokedTokenError(err)) await draft.adAccount.update({ status: 'revoked' });
      throw new AppError(`Could not prepare this campaign: ${message.replace(/\.+$/, '')}. Nothing was created on your Google Ads account - you can try again.`, 502, 'GOOGLE_API_ERROR');
    }
    if (err instanceof AppError && err.code === 'REMOVED_ON_GOOGLE') {
      await draft.update({ status: 'draft', errorMessage: err.message });
      throw err;
    }
    // Whatever was already created is saved on the draft and is adopted, never duplicated, on the next attempt. So the draft is NOT marked failed:
    // it stays approvable, and approving again continues from the first missing piece.
    const message = extractGoogleAdsErrorMessage(err);
    console.error(`[googleCampaignBuilder] approval stopped partway for draft ${draft.id}:`, message);
    await draft.update({ status: 'draft', errorMessage: message });
    if (isGoogleRevokedTokenError(err)) await draft.adAccount.update({ status: 'revoked' });
    throw new AppError(`Campaign creation stopped partway through: ${message}. What was already created on Google is saved and will not be created twice - approve again to continue from where it stopped.`, 502, 'GOOGLE_API_ERROR');
  }
};

// The one explicit, person-initiated way to rebuild what was removed on Google. Nothing is ever recreated silently: this first SHOWS what was removed and
// only on confirmation resets those parts of the draft so the next approval builds them again. A removed campaign means the whole campaign is built anew
// (new budget if needed, every ad group, keyword and ad); a removed ad group is rebuilt with its own keywords and ads. Search drafts that are not yet approved.
const rebuildRemoved = async (organizationId, userId, draftId, { confirm = false } = {}) => {
  await assertMembership(organizationId, userId, OWNER_ROLE);
  const draft = await GoogleCampaignDraft.findOne({
    where: { id: draftId, organizationId },
    include: [
      { model: GoogleAdAccount.unscoped(), as: 'adAccount' },
      { model: GoogleCampaignDraftAdGroup, as: 'adGroups', include: [{ model: GoogleCampaignDraftAd, as: 'ads' }] },
    ],
  });
  if (!draft) throw new AppError('Campaign draft not found.', 404, 'NOT_FOUND');
  if (draft.advertisingChannelType !== 'SEARCH') throw new AppError('Rebuilding removed parts is available for Search campaigns. For a Performance Max campaign, reject this draft and generate a new one.', 400, 'VALIDATION_ERROR');
  if (!['draft', 'failed'].includes(draft.status)) throw new AppError('This campaign was already approved, so there is nothing left to finish. Generate a new draft to create it again.', 400, 'VALIDATION_ERROR');
  if (!draft.googleCampaignId) return { removed: { campaign: false, adGroups: [] }, rebuilt: false, message: 'Nothing has been created on Google yet, so there is nothing to rebuild. Approve the draft to create it.' };

  let accessToken;
  try { accessToken = await getAccessToken(decrypt(draft.adAccount.refreshToken)); } catch (err) {
    throw new AppError(`Could not reach Google Ads to check what was removed: ${extractGoogleAdsErrorMessage(err)}. Nothing was changed.`, 502, 'GOOGLE_API_ERROR');
  }
  const q = googleLookup(googleHeaders(accessToken, draft.adAccount.loginCustomerId), draft.adAccount.googleCustomerId);
  let campaignRemoved; const removedGroups = [];
  try {
    const state = (await q(`SELECT campaign.status FROM campaign WHERE campaign.resource_name = '${gaqlText(draft.googleCampaignId)}'`))[0]?.campaign?.status;
    campaignRemoved = !state || state === 'REMOVED';
    if (!campaignRemoved) {
      for (const g of draft.adGroups) {
        if (!g.googleAdGroupId) continue;
        const gs = (await q(`SELECT ad_group.status FROM ad_group WHERE ad_group.resource_name = '${gaqlText(g.googleAdGroupId)}'`))[0]?.adGroup?.status;
        if (!gs || gs === 'REMOVED') removedGroups.push(g);
      }
    }
  } catch (err) {
    throw new AppError(`Could not check Google Ads: ${extractGoogleAdsErrorMessage(err)}. Nothing was changed.`, 502, 'GOOGLE_API_ERROR');
  }
  const removed = { campaign: campaignRemoved, adGroups: campaignRemoved ? [] : removedGroups.map((g) => ({ id: g.id, name: g.name })) };
  if (!removed.campaign && removed.adGroups.length === 0) return { removed, rebuilt: false, message: 'Nothing was removed on Google, so there is nothing to rebuild.' };
  if (!confirm) {
    return {
      removed, rebuilt: false, needsConfirmation: true,
      message: removed.campaign
        ? 'This campaign was removed on Google. Confirm to build it again from this draft: a new campaign with all its ad groups, keywords and ads, created paused.'
        : `These ad groups were removed on Google: ${removed.adGroups.map((g) => g.name).join(', ')}. Confirm to build them again, with their keywords and ads. The rest of the campaign is not touched.`,
    };
  }

  const record = { assets: {}, negatives: [], locations: false, ...(draft.googleCreationRecord || {}), rebuild: { campaign: false, adGroups: [], ...(draft.googleCreationRecord?.rebuild || {}) } };
  const forget = async (g) => {
    await g.update({ googleAdGroupId: null, googleKeywordIds: null });
    for (const ad of g.ads || []) await ad.update({ googleAdId: null });
  };
  if (removed.campaign) {
    for (const g of draft.adGroups) await forget(g);
    await draft.update({ googleCampaignId: null, googleBudgetId: null, errorMessage: null, status: 'draft', googleCreationRecord: { assets: {}, negatives: [], locations: false, rebuild: { campaign: true, adGroups: [] } } });
  } else {
    for (const g of removedGroups) await forget(g);
    record.rebuild.adGroups = [...new Set([...record.rebuild.adGroups, ...removedGroups.map((g) => g.id)])];
    await draft.update({ errorMessage: null, status: 'draft', googleCreationRecord: JSON.parse(JSON.stringify(record)) });
  }
  return { removed, rebuilt: true, message: 'Ready to rebuild. Approve the draft to create the removed parts again.' };
};

// Authorization runs BEFORE the idempotency claim, with the same bar the
// inner function enforces: a replayed result is served straight from the
// cache without the inner function ever running, so if the check lived
// only inside it, any user could be handed another organization's cached
// approval result. The key is also scoped to the organization, so a
// replay can never cross tenants.
const approveDraft = async (organizationId, userId, draftId) => {
  await assertMembership(organizationId, userId, OWNER_ROLE);
  return runIdempotent(`google-campaign-approve-${organizationId}-${draftId}`, () => approveDraftInternal(organizationId, userId, draftId));
};

// The campaign is built with what this business's OWN past campaigns have shown - what worked AND what failed - and it records exactly which learnings it was given, so its
// result can later be measured against them. A learning that is unproven is only ever offered as "worth testing", and nothing here is ever described to the AI as proven.
const generateDraft = async (organizationId, userId, data) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  // If the ledger cannot be read the campaign really is built without learnings - and the record says that is why, rather than leaving it to look as if there were none to give.
  const learning = await learningLoop.getLearningContext(organizationId, 'google').catch((err) => {
    console.error('[googleBuilder] could not read the learning ledger:', err.message);
    return { text: null, selections: [], ledgerError: err };
  });
  const draft = await generateDraftCore(organizationId, userId, data, learning);
  // The draft is saved and is returned whatever happens next. A failure to record what it was given is reported on the draft (learningProvenance) and can be retried
  // (POST .../learning/provenance/retry); it is never swallowed and never causes the draft to be generated or saved a second time.
  const target = { organizationId, platform: 'google', targetType: 'google_campaign_draft', targetId: draft.id };
  const learningProvenance = learning.ledgerError
    ? await learningLoop.recordLedgerUnavailable({ ...target, error: learning.ledgerError })
    : await learningLoop.recordProvenance({ ...target, selections: learning.selections });
  return { ...(typeof draft.toJSON === 'function' ? draft.toJSON() : draft), learningProvenance };
};

module.exports = { listMerchantCenters, updateDraftRetail, updateAdFinalUrl,
  settleStatus,
  rebuildRemoved,
  findExistingPerformanceMax, getDecisionRecord, RSA_LIMITS, cleanRsaText, cleanSearchExtensions, resolveLanguageConstant, generateDraft, listDrafts, getDraft, rejectDraft, approveDraft, updateDraftSitelinks, getSitelinkSuggestions, updateAssetGroup, pickAssetGroupCreatives, listEligibleCreatives, getConversionSetupView, retryConversionGoal, searchLocationsForAccount, updateNegativeKeywords, updateDraftKeywords, retryAiMax, retryAssetAutomation, listAudiencesForAccount, checkVideosForPerson, createConversionActionForAccount, getConversionActionTag };


