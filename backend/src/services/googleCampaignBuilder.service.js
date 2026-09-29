const axios = require('axios');
const {
  GoogleCampaignDraft,
  GoogleCampaignDraftAdGroup,
  GoogleCampaignDraftAd,
  GoogleCampaignPlan,
  GoogleAdAccount,
  BrandProfile,
  Organization,
} = require('../models');
const { assertMembership } = require('./organizationAccess.service');
const { runIdempotent } = require('./idempotency.service');
const { isGoogleRevokedTokenError } = require('../utils/googleErrors.util');
const { buildContext, formatContextAsText } = require('./businessBrain.service');
const { getLatestDnaContext } = require('./googleCreativeIntelligence.service');
const { decrypt } = require('../utils/tokenEncryption.util');
const { microsToUnits } = require('./googleAds.service');
const { VALID_MATCH_TYPES } = require('./googleCampaignPlanner.service');
const { parseAiJson } = require('../utils/parseAiJson.util');
const aiProvider = require('./ai');
const env = require('../config/env');
const AppError = require('../errors/AppError');

const EDITOR_ROLES = ['owner', 'admin', 'editor'];
const OWNER_ROLE = ['owner']; // approving real spend requires the highest role, same bar as Meta's Step 33
const GOOGLE_ADS_BASE = `https://googleads.googleapis.com/${env.google.adsApiVersion}`;
const MICROS_PER_UNIT = 1_000_000;

// Google Ads API errors are never nested under an "error" key - that's
// Meta's shape, not Google's. Google's real structure wraps the specific,
// actionable GoogleAdsError objects inside response.data.details[0].errors,
// with response.data.message itself only ever a generic summary like
// "Request contains an invalid argument." Reading only that generic
// summary (or worse, falling through to Axios's own "Request failed with
// status code 400") would leave every real failure reason invisible.
const extractGoogleAdsErrorMessage = (err) => {
  const failureDetail = err.response?.data?.details?.find((d) => d['@type']?.includes('GoogleAdsFailure'));
  const specificErrors = failureDetail?.errors;
  if (specificErrors?.length) {
    return specificErrors
      .map((e) => {
        const field = e.location?.fieldPathElements?.map((p) => p.fieldName).join('.');
        return field ? `${e.message} (field: ${field})` : e.message;
      })
      .join('; ');
  }
  return err.response?.data?.message || err.message;
};

// A conservative, well-researched starter set - not an exhaustive
// account-wide list, since over-blocking a brand-new campaign with no
// real search-term data yet is a genuine, well-documented risk. Limited
// to the two categories every industry source agrees are safe to
// exclude for virtually any commercial business: job/career seekers and
// DIY/informational intent. Deliberately excludes more business-
// dependent terms like "free" or "cheap", which some businesses
// genuinely offer - those are left to the AI's business-specific
// judgment below instead of a blanket, one-size-fits-all exclusion.
const UNIVERSAL_NEGATIVE_KEYWORDS = [
  'jobs', 'careers', 'hiring', 'employment', 'salary', 'resume', 'internship',
  'how to', 'tutorial', 'diy', 'do it yourself', 'course', 'wikipedia', 'what is',
];

const SYSTEM_PROMPT = `You are writing a real, launch-ready Google Search Ads campaign structure. Given a business's real context, a budget, ad groups with real keywords, and a goal, write the actual ad group names, and for EACH ad group, real Responsive Search Ad content.

Every ad group needs 3-15 headlines (each 30 characters or fewer - Google's real limit) and 2-4 descriptions (each 90 characters or fewer - Google's real limit). Ground every headline/description in the real business context and keyword themes given - reference actual products/value propositions, don't write generic ad copy. If real proven ad copy patterns are given, follow them.

Also suggest 3-8 real, campaign-wide negative keywords specific to THIS business and its actual keyword themes - genuinely likely irrelevant or low-intent searches someone might make that would waste budget (e.g. a related product/service this business doesn't actually offer, a genuinely different intent the given keywords could be confused with). Do not repeat generic terms like "free" or "jobs" - a universal baseline already covers those. Only suggest something if it's a real, specific risk for this business; an empty list is fine if nothing genuinely applies.

Also write 4-8 real callouts (each 25 characters or fewer - Google's real limit) - short, specific selling points grounded in the real business context (e.g. "Same-Day Response", "Licensed & Insured"), not generic filler. And, only if it genuinely fits this business, one structured snippet: pick EXACTLY ONE header from "Service Catalog" or "Types" (whichever fits better - these are the only two safe, universally-applicable headers; every other real Google Ads header like "Amenities" or "Featured Hotels" only fits specific verticals and must not be used here) with 3-10 real values (each 25 characters or fewer). Omit structuredSnippet entirely if neither header genuinely fits.

Also write a real display path for EACH ad group: 15 characters or fewer, lowercase, no spaces, a real word or short phrase from that specific ad group's own keyword theme (not the campaign as a whole) - shown appended to the domain in the ad's displayed URL to reinforce relevance to whoever sees it (e.g. "yoga-classes" for a Yoga Classes ad group, not a generic word that could apply to any ad group).

Also suggest 1-3 real audience interest keywords for EACH ad group - genuine in-market or affinity interests someone likely to want this specific ad group's offering would have (e.g. "yoga" and "fitness" for a Yoga Classes ad group, not generic terms). These only ever ADD signal for Smart Bidding to use - they never narrow who the ad can reach, so it's fine to suggest a real, honest interest even if not every person with that interest would convert.

Respond with ONLY a JSON object matching exactly this shape:
{
  "campaignName": "string",
  "negativeKeywords": ["string", ...],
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
const generateDraft = async (organizationId, userId, data) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);

  const adAccount = await GoogleAdAccount.findOne({ where: { id: data.adAccountId, organizationId, status: 'connected' } });
  if (!adAccount) throw new AppError('Ad account not found or not connected.', 404, 'NOT_FOUND');

  let plan = null;
  if (data.campaignPlanId) {
    plan = await GoogleCampaignPlan.findOne({ where: { id: data.campaignPlanId, organizationId } });
  }
  // Real creation logic (the approval step) only supports Search
  // campaigns for now - Performance Max uses Asset Groups, a genuinely
  // different resource model this platform doesn't build against yet.
  // Rather than half-build that, drafts are scoped to Search only, with
  // a clear message rather than a silent gap.
  if (plan && plan.recommendedChannelType !== 'SEARCH') {
    throw new AppError(
      'Only Search campaigns can be built and launched right now - Performance Max uses a different structure (Asset Groups) this platform doesn\'t support yet. Generate a new plan requesting Search, or build this one manually.',
      400,
      'VALIDATION_ERROR'
    );
  }

  const finalUrl = data.finalUrl || (await BrandProfile.findOne({ where: { organizationId } }))?.website;
  if (!finalUrl) {
    throw new AppError('A landing page URL is required for a real Google ad - provide one, or add a website to your Brand Profile first.', 400, 'VALIDATION_ERROR');
  }

  const [businessContext, dnaContext] = await Promise.all([
    buildContext(organizationId),
    getLatestDnaContext(organizationId).catch(() => null),
  ]);

  const keywordGroups = plan?.keywordRecommendations?.length
    ? plan.keywordRecommendations
    : [{ adGroupName: 'General', keywords: [{ text: data.goalDescription.split(' ').slice(0, 3).join(' '), matchType: 'BROAD' }] }];

  const promptParts = [
    `Business context:\n${formatContextAsText(businessContext)}\n`,
    `Budget: ${data.budgetAmount} ${adAccount.currencyCode || 'USD'}`,
    `Goal: "${data.goalDescription}"`,
    `Real ad group themes and keywords to write ads for:\n${keywordGroups.map((g) => `- ${g.adGroupName}: ${g.keywords.map((k) => k.text).join(', ')}`).join('\n')}`,
  ];
  if (plan?.adCopyStrategy) promptParts.push(`\nAd copy strategy: ${plan.adCopyStrategy}`);
  if (dnaContext) promptParts.push(`\n${dnaContext}`);

  let raw;
  try {
    raw = await aiProvider.generateText({ system: SYSTEM_PROMPT, prompt: promptParts.join('\n'), maxTokens: 2500 });
  } catch (err) {
    console.error('[googleCampaignBuilder] AI call failed:', err.message);
    throw new AppError('Could not generate a campaign draft right now. Please try again.', 502, 'AI_PROVIDER_ERROR');
  }

  const parsed = parseAiJson(raw);
  if (!parsed?.campaignName || !Array.isArray(parsed.adGroups) || parsed.adGroups.length === 0) {
    console.error('[googleCampaignBuilder] invalid draft structure from AI:', raw);
    throw new AppError('Could not generate a valid campaign draft. Please try again.', 502, 'AI_PARSE_ERROR');
  }

  // Real strings only, reasonable length, deduplicated against the
  // universal baseline (and each other) - the AI's suggestions
  // supplement, never replace, the conservative baseline above.
  const aiNegatives = (Array.isArray(parsed.negativeKeywords) ? parsed.negativeKeywords : [])
    .filter((k) => typeof k === 'string' && k.trim().length > 0 && k.length <= 80)
    .map((k) => k.trim().toLowerCase());
  const negativeKeywords = [...new Set([...UNIVERSAL_NEGATIVE_KEYWORDS, ...aiNegatives])];

  // Real limits, enforced here rather than trusted from the prompt
  // alone: callouts and structured snippet values must each be 25
  // characters or fewer (Google's real limit), and the structured
  // snippet header is only ever "Service Catalog" or "Types" - the
  // allowlist from the prompt, enforced again in code so a header
  // Google would flag as a mismatch can never reach the API.
  const callouts = (Array.isArray(parsed.callouts) ? parsed.callouts : [])
    .filter((c) => typeof c === 'string' && c.trim().length > 0 && c.length <= 25)
    .map((c) => c.trim());
  const SAFE_SNIPPET_HEADERS = ['Service Catalog', 'Types'];
  let structuredSnippet = null;
  if (parsed.structuredSnippet && SAFE_SNIPPET_HEADERS.includes(parsed.structuredSnippet.header)) {
    const values = (Array.isArray(parsed.structuredSnippet.values) ? parsed.structuredSnippet.values : [])
      .filter((v) => typeof v === 'string' && v.trim().length > 0 && v.length <= 25)
      .map((v) => v.trim());
    if (values.length >= 3) {
      structuredSnippet = { header: parsed.structuredSnippet.header, values: values.slice(0, 10) };
    }
  }
  const assets = { callouts, structuredSnippet };

  const draft = await GoogleCampaignDraft.create({
    organizationId,
    adAccountId: adAccount.id,
    googleCampaignPlanId: plan?.id || null,
    createdByUserId: userId,
    name: parsed.campaignName,
    advertisingChannelType: 'SEARCH',
    dailyBudget: data.budgetAmount,
    currency: adAccount.currencyCode || 'USD',
    endDate: data.endDate,
    negativeKeywords,
    assets,
    language: data.language,
    status: 'draft',
  });

  for (const aiAdGroup of parsed.adGroups) {
    // Real headline/description LENGTH limits enforced here, not left to
    // Google's own API to reject at creation time - the same principle
    // as validating Meta's CTA types before persisting a draft.
    const headlines = (aiAdGroup.headlines || []).filter((h) => h && h.length <= 30).slice(0, 15);
    const descriptions = (aiAdGroup.descriptions || []).filter((d) => d && d.length <= 90).slice(0, 4);
    if (headlines.length < 3 || descriptions.length < 2) {
      console.error(`[googleCampaignBuilder] ad group "${aiAdGroup.name}" had too few valid headlines/descriptions after length filtering, skipping`);
      continue;
    }

    const matchingKeywordGroup = keywordGroups.find((g) => g.adGroupName === aiAdGroup.name) || keywordGroups[0];
    const validKeywords = (matchingKeywordGroup.keywords || []).filter((k) => k.text && VALID_MATCH_TYPES.includes(k.matchType));

    // 15 characters or fewer (Google's real limit) and no spaces
    // (Google rejects them) - omitted entirely rather than truncated or
    // guessed if it fails either check, since a wrong path is worse
    // than no path at all.
    const rawPath1 = typeof aiAdGroup.path1 === 'string' ? aiAdGroup.path1.trim().toLowerCase() : '';
    const path1 = rawPath1.length > 0 && rawPath1.length <= 15 && !rawPath1.includes(' ') ? rawPath1 : null;

    // Real strings only, reasonable length, deduplicated, capped at 3 -
    // resolved to real Google user_interest segments at approval time,
    // when a real access token is already available. Kept as plain
    // suggested keywords here since generateDraft makes no real Google
    // API calls by design.
    const audienceKeywords = [...new Set(
      (Array.isArray(aiAdGroup.audienceKeywords) ? aiAdGroup.audienceKeywords : [])
        .filter((k) => typeof k === 'string' && k.trim().length > 0 && k.length <= 80)
        .map((k) => k.trim())
    )].slice(0, 3);

    const adGroup = await GoogleCampaignDraftAdGroup.create({
      campaignDraftId: draft.id,
      name: aiAdGroup.name,
      keywords: validKeywords,
      audienceKeywords,
    });
    await GoogleCampaignDraftAd.create({
      campaignDraftAdGroupId: adGroup.id,
      headlines,
      descriptions,
      finalUrl,
      path1,
    });
  }

  return getDraft(organizationId, userId, draft.id);
};

const withFullDraft = {
  include: [
    { model: GoogleAdAccount, as: 'adAccount' },
    { model: GoogleCampaignDraftAdGroup, as: 'adGroups', include: [{ model: GoogleCampaignDraftAd, as: 'ads' }] },
  ],
};

const listDrafts = async (organizationId, userId) => {
  await assertMembership(organizationId, userId);
  return GoogleCampaignDraft.findAll({ where: { organizationId }, order: [['createdAt', 'DESC']], ...withFullDraft });
};

const getDraft = async (organizationId, userId, draftId) => {
  await assertMembership(organizationId, userId);
  const draft = await GoogleCampaignDraft.findOne({ where: { id: draftId, organizationId }, ...withFullDraft });
  if (!draft) throw new AppError('Campaign draft not found.', 404, 'NOT_FOUND');
  return draft;
};

const rejectDraft = async (organizationId, userId, draftId) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const draft = await GoogleCampaignDraft.findOne({ where: { id: draftId, organizationId } });
  if (!draft) throw new AppError('Campaign draft not found.', 404, 'NOT_FOUND');
  if (draft.status !== 'draft') throw new AppError('This draft has already been processed.', 400, 'VALIDATION_ERROR');
  await draft.destroy();
};

const googleHeaders = (accessToken) => ({
  Authorization: `Bearer ${accessToken}`,
  'developer-token': env.google.adsDeveloperToken,
  'Content-Type': 'application/json',
});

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
const resolveGeoTargetConstant = async (headers, countryName) => {
  const response = await axios.post(
    `${GOOGLE_ADS_BASE}/geoTargetConstants:suggest`,
    { locationNames: { names: [countryName] } },
    { headers }
  );
  const suggestion = response.data.geoTargetConstantSuggestions?.[0];
  if (!suggestion) return null;
  return suggestion.geoTargetConstant.resourceName;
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
  return { maximizeClicks: {} };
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
const getMinimumViableDailyBudgetMicros = async (headers, customerId, geoTargetConstant, allKeywordTexts) => {
  if (allKeywordTexts.length === 0) return null;
  const response = await axios.post(
    `${GOOGLE_ADS_BASE}/customers/${customerId}:generateKeywordHistoricalMetrics`,
    {
      keywords: [...new Set(allKeywordTexts)],
      geoTargetConstants: geoTargetConstant ? [geoTargetConstant] : undefined,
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
const approveDraftInternal = async (organizationId, userId, draftId) => {
  await assertMembership(organizationId, userId, OWNER_ROLE);
  const draft = await GoogleCampaignDraft.findOne({
    where: { id: draftId, organizationId },
    include: [
      { model: GoogleAdAccount.unscoped(), as: 'adAccount' },
      { model: GoogleCampaignDraftAdGroup, as: 'adGroups', include: [{ model: GoogleCampaignDraftAd, as: 'ads' }] },
    ],
  });
  if (!draft) throw new AppError('Campaign draft not found.', 404, 'NOT_FOUND');
  if (draft.status !== 'draft') throw new AppError('This draft has already been processed.', 400, 'VALIDATION_ERROR');

  const customerId = draft.adAccount.googleCustomerId;

  try {
    const accessToken = await getAccessToken(decrypt(draft.adAccount.refreshToken));
    const headers = googleHeaders(accessToken);

    // Resolved early, before anything is created on Google's side -
    // needed for both the budget check right below and the actual
    // geo-targeting criterion applied later, so it's only resolved once.
    const organization = await Organization.findByPk(organizationId);
    if (!organization?.country) {
      throw new AppError(
        `This organization has no country set - approving would create a real campaign with no location targeting, which Google defaults to serving worldwide. Add a country under Brand Setup first.`,
        400,
        'VALIDATION_ERROR'
      );
    }
    const geoTargetConstant = await resolveGeoTargetConstant(headers, organization.country);
    if (!geoTargetConstant) {
      throw new AppError(
        `Could not resolve a real Google geo-target for country "${organization.country}" - approving would create a real campaign with no location targeting, which Google defaults to serving worldwide. Check the country set under Brand Setup.`,
        400,
        'VALIDATION_ERROR'
      );
    }

    // A real, data-driven budget sanity check - closes gap #10. Checked
    // before anything is created on Google's side, so a genuinely
    // unworkable budget is caught with nothing to clean up afterward.
    const allKeywordTexts = draft.adGroups.flatMap((ag) => (ag.keywords || []).map((k) => k.text));
    try {
      const minViableMicros = await getMinimumViableDailyBudgetMicros(headers, customerId, geoTargetConstant, allKeywordTexts);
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

    // 1. Budget, referenced by the campaign next.
    const budgetResponse = await axios.post(
      `${GOOGLE_ADS_BASE}/customers/${customerId}/campaignBudgets:mutate`,
      {
        operations: [
          {
            create: {
              name: `${draft.name} Budget ${Date.now()}`,
              amountMicros: Math.round(Number(draft.dailyBudget) * MICROS_PER_UNIT),
              // Budgets are shareable by default in Google Ads - without
              // this, this dedicated, single-campaign budget would sit
              // in the account's shared budget library and could be
              // accidentally assigned to another campaign later,
              // unexpectedly pooling spend between two campaigns that
              // were never meant to share one.
              explicitlyShared: false,
            },
          },
        ],
      },
      { headers }
    );
    const budgetResourceName = budgetResponse.data.results[0].resourceName;
    await draft.update({ googleBudgetId: budgetResourceName });

    // A real, enforced stop date - without this, a campaign runs
    // indefinitely once approved and unpaused. Format is yyyy-mm-dd,
    // Google's own required format for these fields; start_date is set
    // to today, formatted the same way, so the campaign has a genuine,
    // complete date range from the moment it's created.
    const toGoogleDate = (d) => new Date(d).toISOString().slice(0, 10);
    const startDate = toGoogleDate(Date.now());
    const endDate = toGoogleDate(draft.endDate);

    const biddingStrategy = await resolveBiddingStrategy(headers, customerId);

    // 2. Campaign, created PAUSED - never enabled automatically.
    const campaignResponse = await axios.post(
      `${GOOGLE_ADS_BASE}/customers/${customerId}/campaigns:mutate`,
      {
        operations: [
          {
            create: {
              name: draft.name,
              status: 'PAUSED',
              advertisingChannelType: draft.advertisingChannelType,
              campaignBudget: budgetResourceName,
              ...biddingStrategy,
              startDate,
              endDate,
              // Explicit rather than left to an undocumented default.
              // Search Partners kept on - same search intent as Google
              // Search itself, safe additional reach. Display Expansion
              // deliberately off - this app generates text-only
              // Responsive Search Ad copy, not creative built for
              // passive-browsing Display placements, so enabling it
              // would risk diluting spend on a fundamentally different
              // kind of traffic the ads were never designed for.
              networkSettings: {
                targetGoogleSearch: true,
                targetSearchNetwork: true,
                targetContentNetwork: false,
                targetPartnerSearchNetwork: false,
              },
            },
          },
        ],
      },
      { headers }
    );
    const campaignResourceName = campaignResponse.data.results[0].resourceName;
    await draft.update({ googleCampaignId: campaignResourceName });

    // Real geo-targeting criterion, using the geoTargetConstant already
    // resolved at the start of approveDraft - the campaign now exists,
    // so this criterion can finally reference it.
    await axios.post(
      `${GOOGLE_ADS_BASE}/customers/${customerId}/campaignCriteria:mutate`,
      { operations: [{ create: { campaign: campaignResourceName, location: { geoTargetConstant } } }] },
      { headers }
    );

    // Real negative keywords - closes the gap where campaigns had none
    // at all, letting ads show for irrelevant, adjacent searches that
    // waste real budget. Phrase match balances real coverage against
    // the well-documented risk of broad match over-blocking legitimate
    // traffic. Non-critical by design (unlike geo-targeting above): a
    // campaign without negatives still reaches the right audience, it's
    // just less budget-efficient, so a failure here shouldn't block an
    // otherwise-successful approval.
    if (draft.negativeKeywords?.length > 0) {
      try {
        await axios.post(
          `${GOOGLE_ADS_BASE}/customers/${customerId}/campaignCriteria:mutate`,
          {
            operations: draft.negativeKeywords.map((text) => ({
              create: { campaign: campaignResourceName, negative: true, keyword: { text, matchType: 'PHRASE' } },
            })),
          },
          { headers }
        );
      } catch (err) {
        console.error(`[googleCampaignBuilder] applying negative keywords failed, continuing without them:`, extractGoogleAdsErrorMessage(err));
      }
    }

    // Real language targeting - closes gap #12. Non-critical by design,
    // same reasoning as negative keywords: a campaign without an
    // explicit language criterion still runs, this is an important
    // refinement for multi-lingual markets, not a hard requirement like
    // geo-targeting, so a resolution failure shouldn't block an
    // otherwise-successful approval.
    try {
      const languageResourceName = await resolveLanguageConstant(headers, customerId, draft.language || 'en');
      if (languageResourceName) {
        await axios.post(
          `${GOOGLE_ADS_BASE}/customers/${customerId}/campaignCriteria:mutate`,
          { operations: [{ create: { campaign: campaignResourceName, language: { languageConstant: languageResourceName } } }] },
          { headers }
        );
      }
    } catch (err) {
      console.error(`[googleCampaignBuilder] applying language targeting failed, continuing without it:`, extractGoogleAdsErrorMessage(err));
    }

    // Real ad assets (callouts, structured snippet) - closes the gap
    // where campaigns had no extensions at all, despite them being a
    // real Quality Score component. Two real steps per Google's own
    // flow: create the asset, then link it to the campaign with the
    // matching fieldType. Non-critical by design, same reasoning as
    // negative keywords: a campaign without assets still runs and
    // reaches the right audience, just less effectively, so a failure
    // here shouldn't block an otherwise-successful approval.
    try {
      const assetOps = [];
      if (draft.assets?.callouts?.length >= 2) {
        for (const text of draft.assets.callouts) {
          assetOps.push({ create: { calloutAsset: { calloutText: text } } });
        }
      }
      if (draft.assets?.structuredSnippet) {
        assetOps.push({
          create: {
            structuredSnippetAsset: {
              header: draft.assets.structuredSnippet.header,
              values: draft.assets.structuredSnippet.values,
            },
          },
        });
      }
      if (assetOps.length > 0) {
        const assetResponse = await axios.post(
          `${GOOGLE_ADS_BASE}/customers/${customerId}/assets:mutate`,
          { operations: assetOps },
          { headers }
        );
        const campaignAssetOps = assetResponse.data.results.map((result, i) => ({
          create: {
            campaign: campaignResourceName,
            asset: result.resourceName,
            fieldType: assetOps[i].create.calloutAsset ? 'CALLOUT' : 'STRUCTURED_SNIPPET',
          },
        }));
        await axios.post(
          `${GOOGLE_ADS_BASE}/customers/${customerId}/campaignAssets:mutate`,
          { operations: campaignAssetOps },
          { headers }
        );
      }
    } catch (err) {
      console.error(`[googleCampaignBuilder] applying ad assets failed, continuing without them:`, extractGoogleAdsErrorMessage(err));
    }

    // 3-5. Ad group, keywords, and ad - per ad group, each a distinct
    // real call. One ad group failing doesn't roll back the ones that
    // already succeeded - the real Google IDs already created are kept,
    // exactly like Meta's own partial-failure handling.
    for (const adGroup of draft.adGroups) {
      const adGroupResponse = await axios.post(
        `${GOOGLE_ADS_BASE}/customers/${customerId}/adGroups:mutate`,
        {
          operations: [
            {
              create: {
                name: adGroup.name,
                campaign: campaignResourceName,
                status: 'ENABLED',
                // Observation mode from the moment this ad group
                // exists - the critical, correctness-defining setting
                // for any Search audience signal. Getting this wrong
                // (omitting it, or leaving bidOnly false) would
                // silently narrow the ad group to only serve to this
                // audience, defeating keyword-based Search targeting
                // entirely rather than just adding a bidding signal.
                targetingSetting: { targetRestrictions: [{ targetingDimension: 'AUDIENCE', bidOnly: true }] },
              },
            },
          ],
        },
        { headers }
      );
      const adGroupResourceName = adGroupResponse.data.results[0].resourceName;
      await adGroup.update({ googleAdGroupId: adGroupResourceName });

      if (adGroup.keywords?.length > 0) {
        await axios.post(
          `${GOOGLE_ADS_BASE}/customers/${customerId}/adGroupCriteria:mutate`,
          {
            operations: adGroup.keywords.map((k) => ({
              create: { adGroup: adGroupResourceName, status: 'ENABLED', keyword: { text: k.text, matchType: k.matchType } },
            })),
          },
          { headers }
        );
      }

      // Real audience signals - closes gap #9. Genuinely additive only:
      // the Observation setting above guarantees these never narrow who
      // the ad can reach, only give Smart Bidding real signal about who's
      // more likely to convert. A resolution failure for one keyword just
      // means one less signal for this ad group, never blocks it.
      if (adGroup.audienceKeywords?.length > 0) {
        try {
          const resourceNames = (
            await Promise.all(adGroup.audienceKeywords.map((k) => resolveUserInterest(headers, customerId, k)))
          ).filter(Boolean);
          if (resourceNames.length > 0) {
            await axios.post(
              `${GOOGLE_ADS_BASE}/customers/${customerId}/adGroupCriteria:mutate`,
              {
                operations: resourceNames.map((resourceName) => ({
                  create: { adGroup: adGroupResourceName, status: 'ENABLED', userInterest: { userInterestCategory: resourceName } },
                })),
              },
              { headers }
            );
          }
        } catch (err) {
          console.error(`[googleCampaignBuilder] applying audience signals failed for ad group "${adGroup.name}", continuing without them:`, extractGoogleAdsErrorMessage(err));
        }
      }

      for (const ad of adGroup.ads) {
        const adResponse = await axios.post(
          `${GOOGLE_ADS_BASE}/customers/${customerId}/adGroupAds:mutate`,
          {
            operations: [
              {
                create: {
                  adGroup: adGroupResourceName,
                  status: 'PAUSED',
                  ad: {
                    finalUrls: [ad.finalUrl],
                    responsiveSearchAd: {
                      headlines: ad.headlines.map((text) => ({ text })),
                      descriptions: ad.descriptions.map((text) => ({ text })),
                      ...(ad.path1 ? { path1: ad.path1 } : {}),
                    },
                  },
                },
              },
            ],
          },
          { headers }
        );
        await ad.update({ googleAdId: adResponse.data.results[0].resourceName });
      }
    }

    await draft.update({ status: 'approved', approvedByUserId: userId, approvedAt: new Date() });
    return getDraft(organizationId, userId, draft.id);
  } catch (err) {
    // Real Google IDs already created (budget, campaign, any completed ad
    // groups) are kept on the draft rows exactly as they were set above -
    // never discarded, so what actually exists on Google stays visible
    // and accounted for even when a later step in the sequence fails.
    const message = extractGoogleAdsErrorMessage(err);
    console.error(`[googleCampaignBuilder] approval failed for draft ${draft.id}:`, message);
    await draft.update({ status: 'failed', errorMessage: message });
    if (isGoogleRevokedTokenError(err)) await draft.adAccount.update({ status: 'revoked' });
    throw new AppError(`Campaign creation failed partway through: ${message}. Any real objects already created were kept - review before retrying.`, 502, 'GOOGLE_API_ERROR');
  }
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

module.exports = { generateDraft, listDrafts, getDraft, rejectDraft, approveDraft };


