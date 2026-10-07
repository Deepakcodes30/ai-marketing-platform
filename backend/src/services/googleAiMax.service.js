// AI Max for Search.
//
// AI Max is an optimization layer inside a Search campaign (not a campaign type). It expands which searches can trigger the ads beyond the keywords,
// can write ad text from the landing page ("text customization"), and can send people to a different page on the site ("Final URL expansion").
// The platform thinks in "keywords -> ads"; AI Max changes that, because keywords become SIGNALS rather than limits. So the decision has to be
// deliberate, and it has to sit alongside the rest of the structure (intent, landing pages, negatives) instead of being left to Google's defaults.
//
// What Google documents, and what this module therefore does:
//   - The API field is campaign.ai_max_setting.enable_ai_max (writable). bundling_required is output-only and is never written.
//   - Search term matching, text customization and Final URL expansion all "require conversion-based Smart Bidding in order to function effectively"
//     (Maximize Conversions, Maximize Conversion Value, Target CPA, Target ROAS) - and search term matching doesn't run on manual CPC. So enabling
//     it on Maximize Clicks is refused here rather than allowed to waste spend.
//   - Final URL expansion requires text customization.
//   - Text customization and Final URL expansion are controlled through campaign.asset_automation_settings (TEXT_ASSET_AUTOMATION,
//     FINAL_URL_EXPANSION_TEXT_ASSET_AUTOMATION; OPTED_IN / OPTED_OUT).
//   - Search term matching can be switched off per ad group (ad_group.ai_max_ad_group_setting.disable_search_term_matching).
//   - Toggling AI Max while editing text customization on the same campaign "may fail", so each is its own update.
//   - Google's own UI defaults new campaigns to ALL THREE ON, including Final URL expansion. This platform defaults everything OFF and makes the
//     person choose - and reads the result back, because a setting Google quietly changed is worse than one never set.

const AppError = require('../errors/AppError');
const { isSmartBidding } = require('./googleKeywords.service');

const OFF = { enabled: false, textCustomization: false, finalUrlExpansion: false };

// AI Max search-term matching widens what an ad group can match. For these intents that is exactly what you don't want: searches for the business
// by name, for a competitor, or from people who are only learning would be diluted by expansion. They get matching switched off at the ad group.
const MATCHING_OFF_INTENTS = ['BRAND', 'COMPETITOR', 'INFORMATIONAL'];
const disablesMatching = (intent) => MATCHING_OFF_INTENTS.includes(intent);

const idFromResource = (rn) => String(rn || '').split('/').pop();
const fieldMask = (...paths) => paths.join(',');

// Can AI Max work for this campaign, and is it likely to help? Eligibility is Google's own requirement; the recommendation is only a read of the data.
const assessAiMax = ({ strategy, conversionsLast30Days }) => {
  const eligible = isSmartBidding(strategy);
  const notes = [
    'Your keywords become signals rather than limits: AI Max can match searches that never contained them, using your landing pages and ads.',
    'Negative keywords are still honored. Search terms AI Max adds appear in the search terms report marked as AI Max, so you can review and exclude them.',
    'Text customization lets Google write headlines and descriptions from your landing page. Those lines are not ones you reviewed here.',
    'Final URL expansion lets Google send a search to a different page on your site. It overrides the landing page chosen for each ad group (and any pinned assets) whenever Google predicts another page will do better.',
  ];
  if (!eligible) {
    return {
      eligible: false,
      recommendation: 'not_eligible',
      reasons: [`AI Max needs conversion-based Smart Bidding (Maximize Conversions, Maximize Conversion Value, Target CPA or Target ROAS) to work. This campaign's bidding strategy is ${String(strategy || 'not set').replace(/_/g, ' ').toLowerCase()}.`],
      notes,
    };
  }
  const hasHistory = Number(conversionsLast30Days) > 0;
  return {
    eligible: true,
    recommendation: hasHistory ? 'good_fit' : 'possible',
    reasons: hasHistory
      ? ['This campaign uses conversion-based Smart Bidding and the conversion action you chose has recent conversions, which is what AI Max learns from.']
      : ['This campaign uses conversion-based Smart Bidding, but the conversion action you chose has no recent conversions, so AI Max would have little to learn from at first.'],
    notes,
  };
};

// Turns what the person asked for into a choice that can be trusted. Off unless explicitly on; the two sub-features mean nothing when it is off; and
// Final URL expansion needs text customization (Google's rule). Enabling it where it can't work is refused, not allowed with a warning.
const validateChoice = ({ choice, assessment }) => {
  const c = choice || {};
  const enabled = c.enabled === true;
  if (!enabled) {
    if (c.textCustomization === true || c.finalUrlExpansion === true) {
      throw new AppError('Text customization and Final URL expansion are part of AI Max - turn AI Max on to use them, or turn them off.', 400, 'VALIDATION_ERROR');
    }
    return { ...OFF };
  }
  if (!assessment.eligible) throw new AppError(`AI Max can't be turned on for this campaign. ${assessment.reasons[0]}`, 400, 'VALIDATION_ERROR');
  const textCustomization = c.textCustomization === true;
  const finalUrlExpansion = c.finalUrlExpansion === true;
  if (finalUrlExpansion && !textCustomization) {
    throw new AppError('Final URL expansion requires text customization (Google turns Final URL expansion off whenever text customization is off). Turn on text customization too, or leave Final URL expansion off.', 400, 'VALIDATION_ERROR');
  }
  return { enabled: true, textCustomization, finalUrlExpansion };
};

const buildRecord = ({ choice, assessment }) => ({ choice, assessment, status: 'pending', verified: null, error: null, configuredAt: null });

// What the campaign should look like on Google, given the choice.
const wantedAssetAutomation = (choice) => [
  { assetAutomationType: 'TEXT_ASSET_AUTOMATION', assetAutomationStatus: choice.textCustomization ? 'OPTED_IN' : 'OPTED_OUT' },
  { assetAutomationType: 'FINAL_URL_EXPANSION_TEXT_ASSET_AUTOMATION', assetAutomationStatus: choice.finalUrlExpansion ? 'OPTED_IN' : 'OPTED_OUT' },
];

const readCampaign = async (post, campaignId) => {
  const body = await post({ query: `SELECT campaign.id, campaign.ai_max_setting.enable_ai_max, campaign.asset_automation_settings FROM campaign WHERE campaign.id = ${Number(campaignId)}` });
  const c = body.results?.[0]?.campaign;
  if (!c) throw new AppError("Couldn't read the campaign's AI Max settings back from Google.", 502, 'GOOGLE_API_ERROR');
  const status = (type) => (c.assetAutomationSettings || []).find((a) => a.assetAutomationType === type)?.assetAutomationStatus || null;
  return { enabled: c.aiMaxSetting?.enableAiMax === true, text: status('TEXT_ASSET_AUTOMATION'), fue: status('FINAL_URL_EXPANSION_TEXT_ASSET_AUTOMATION') };
};

// Makes ONE campaign's AI Max settings what the person chose, in the order and separation Google's docs call for, then READS THEM BACK.
//   post(body)           runs a GAQL query
//   mutate(path, ops)    POSTs customers/{id}/{path}:mutate
//   adGroups             [{ resourceName, intent, name }] - the ad groups that exist on Google now
// When AI Max is OFF by choice nothing is written unless Google reports it on (its UI defaults new campaigns to on): then it is switched off and verified.
const configureAiMax = async ({ post, mutate, customerId, campaignResourceName, adGroups = [], choice }) => {
  const campaignId = idFromResource(campaignResourceName);
  const campaignRn = `customers/${customerId}/campaigns/${campaignId}`;
  const changes = [];
  const before = await readCampaign(post, campaignId);

  const setEnabled = async (enableAiMax) => {
    await mutate('campaigns', [{ update: { resourceName: campaignRn, aiMaxSetting: { enableAiMax } }, updateMask: fieldMask('ai_max_setting.enable_ai_max') }]);
    changes.push(enableAiMax ? 'turned AI Max on' : 'turned AI Max off');
  };
  const setAssets = async (list) => {
    // The whole list is written with BOTH types stated: the API doesn't document replace-versus-merge, so nothing is left to chance.
    await mutate('campaigns', [{ update: { resourceName: campaignRn, assetAutomationSettings: list }, updateMask: fieldMask('asset_automation_settings') }]);
    changes.push('set text customization / Final URL expansion');
  };

  if (choice.enabled) {
    await setEnabled(true); // its own update: toggling AI Max together with text customization may fail
    await setAssets(wantedAssetAutomation(choice));
    const off = adGroups.filter((g) => g.resourceName && disablesMatching(g.intent));
    if (off.length) {
      await mutate('adGroups', off.map((g) => ({ update: { resourceName: g.resourceName, aiMaxAdGroupSetting: { disableSearchTermMatching: true } }, updateMask: fieldMask('ai_max_ad_group_setting.disable_search_term_matching') })));
      changes.push(`switched search term matching off for ${off.length} ad group${off.length === 1 ? '' : 's'} (brand, competitor, informational)`);
    }
  } else if (before.enabled || before.text === 'OPTED_IN' || before.fue === 'OPTED_IN') {
    await setEnabled(false);
    await setAssets(wantedAssetAutomation(choice));
  }

  // Trust but verify.
  const after = await readCampaign(post, campaignId);
  const problems = [];
  if (after.enabled !== choice.enabled) problems.push(`AI Max is ${after.enabled ? 'on' : 'off'} on Google, not ${choice.enabled ? 'on' : 'off'} as chosen`);
  if (choice.enabled) {
    if ((after.text === 'OPTED_IN') !== choice.textCustomization) problems.push(`text customization is ${after.text === 'OPTED_IN' ? 'on' : 'off'} on Google, not ${choice.textCustomization ? 'on' : 'off'} as chosen`);
    if ((after.fue === 'OPTED_IN') !== choice.finalUrlExpansion) problems.push(`Final URL expansion is ${after.fue === 'OPTED_IN' ? 'on' : 'off'} on Google, not ${choice.finalUrlExpansion ? 'on' : 'off'} as chosen`);
    const planned = adGroups.filter((g) => g.resourceName && disablesMatching(g.intent));
    if (planned.length) {
      const body = await post({ query: `SELECT ad_group.id, ad_group.ai_max_ad_group_setting.disable_search_term_matching FROM ad_group WHERE campaign.id = ${Number(campaignId)}` });
      const off = new Set((body.results || []).filter((r) => r.adGroup?.aiMaxAdGroupSetting?.disableSearchTermMatching === true).map((r) => r.adGroup.resourceName));
      const missed = planned.filter((g) => !off.has(g.resourceName));
      if (missed.length) problems.push(`search term matching is still on for ${missed.map((g) => `"${g.name}"`).join(', ')}`);
    }
  }
  if (problems.length) {
    throw new AppError(`Google accepted the AI Max settings but they don't read back as chosen (${problems.join('; ')}). Check this campaign's AI Max settings in Google Ads before enabling it.`, 502, 'GOOGLE_API_ERROR');
  }
  return { verified: true, changes };
};

module.exports = {
  OFF,
  MATCHING_OFF_INTENTS,
  disablesMatching,
  assessAiMax,
  validateChoice,
  buildRecord,
  wantedAssetAutomation,
  configureAiMax,
};
