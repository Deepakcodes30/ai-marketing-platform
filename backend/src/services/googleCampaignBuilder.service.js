const axios = require('axios');
const {
  GoogleCampaignDraft,
  GoogleCampaignDraftAdGroup,
  GoogleCampaignDraftAd,
  GoogleCampaignPlan,
  GoogleAdAccount,
  BrandProfile,
} = require('../models');
const { assertMembership } = require('./organizationAccess.service');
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

const SYSTEM_PROMPT = `You are writing a real, launch-ready Google Search Ads campaign structure. Given a business's real context, a budget, ad groups with real keywords, and a goal, write the actual ad group names, and for EACH ad group, real Responsive Search Ad content.

Every ad group needs 3-15 headlines (each 30 characters or fewer - Google's real limit) and 2-4 descriptions (each 90 characters or fewer - Google's real limit). Ground every headline/description in the real business context and keyword themes given - reference actual products/value propositions, don't write generic ad copy. If real proven ad copy patterns are given, follow them.

Respond with ONLY a JSON object matching exactly this shape:
{
  "campaignName": "string",
  "adGroups": [
    {"name": "string - matching one of the given ad group themes", "headlines": ["string", ...], "descriptions": ["string", ...]}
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

  const draft = await GoogleCampaignDraft.create({
    organizationId,
    adAccountId: adAccount.id,
    googleCampaignPlanId: plan?.id || null,
    createdByUserId: userId,
    name: parsed.campaignName,
    advertisingChannelType: 'SEARCH',
    dailyBudget: data.budgetAmount,
    currency: adAccount.currencyCode || 'USD',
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

    const adGroup = await GoogleCampaignDraftAdGroup.create({
      campaignDraftId: draft.id,
      name: aiAdGroup.name,
      keywords: validKeywords,
    });
    await GoogleCampaignDraftAd.create({
      campaignDraftAdGroupId: adGroup.id,
      headlines,
      descriptions,
      finalUrl,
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
const approveDraft = async (organizationId, userId, draftId) => {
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

    // 1. Budget, referenced by the campaign next.
    const budgetResponse = await axios.post(
      `${GOOGLE_ADS_BASE}/customers/${customerId}/campaignBudgets:mutate`,
      { operations: [{ create: { name: `${draft.name} Budget ${Date.now()}`, amountMicros: Math.round(Number(draft.dailyBudget) * MICROS_PER_UNIT) } }] },
      { headers }
    );
    const budgetResourceName = budgetResponse.data.results[0].resourceName;
    await draft.update({ googleBudgetId: budgetResourceName });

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
              manualCpc: {},
            },
          },
        ],
      },
      { headers }
    );
    const campaignResourceName = campaignResponse.data.results[0].resourceName;
    const googleCampaignId = campaignResourceName.split('/').pop();
    await draft.update({ googleCampaignId: campaignResourceName });

    // 3-5. Ad group, keywords, and ad - per ad group, each a distinct
    // real call. One ad group failing doesn't roll back the ones that
    // already succeeded - the real Google IDs already created are kept,
    // exactly like Meta's own partial-failure handling.
    for (const adGroup of draft.adGroups) {
      const adGroupResponse = await axios.post(
        `${GOOGLE_ADS_BASE}/customers/${customerId}/adGroups:mutate`,
        { operations: [{ create: { name: adGroup.name, campaign: campaignResourceName, status: 'ENABLED' } }] },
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

module.exports = { generateDraft, listDrafts, getDraft, rejectDraft, approveDraft };


