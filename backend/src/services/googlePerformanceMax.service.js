const axios = require('axios');
const { startDateTime, endDateTime } = require('../utils/googleDates.util');
const sharp = require('sharp');
const AppError = require('../errors/AppError');
const { buildLocationCriteria, geoTargetTypeSetting } = require('./googleLocation.service');
const env = require('../config/env');
const storage = require('./storage');

// Google's real Performance Max asset requirements, from the Google Ads
// API's own "Asset Requirements" page (developers.google.com/google-ads/api/
// performance-max/asset-requirements): every asset group needs at least
// 3 headlines (30 chars), 1 long headline (90), 2 descriptions (90), a
// business name (25), a 1.91:1 landscape image, a 1:1 square image and a
// 1:1 logo - and a non-retail asset group may only be created together
// with those assets, in ONE bulk mutate (a half-populated one is
// rejected), which is also what makes creation here all-or-nothing.
const PMAX = {
  HEADLINE: { min: 3, max: 15, chars: 30, shortChars: 15 },
  LONG_HEADLINE: { min: 1, max: 5, chars: 90 },
  DESCRIPTION: { min: 2, max: 5, chars: 90, shortChars: 60 },
  BUSINESS_NAME_CHARS: 25,
  // Search themes are SIGNALS (hints about likely converters), never targeting. Google's documented cap
  // is 25 per asset group (raised to 50 in 2025) - the lower, older number is used so a stale limit can
  // never make a request fail. Google documents a TOO_MANY_WORDS error but not its threshold, so the word
  // and character caps here are deliberately conservative: they only ever drop a theme, never fail one.
  SEARCH_THEME: { max: 25, chars: 80, words: 5 },
  // Google's own guidance: average daily budget of at least 3x CPA. A recommendation with a stated
  // consequence (slower ramp-up, fewer conversions), not a hard minimum - so it warns, never blocks.
  BUDGET_CPA_MULTIPLE: 3,
  // My own noise guard, not Google's: a CPA from a handful of conversions says nothing reliable.
  MIN_CONVERSIONS_FOR_CPA: 5,
  MAX_IMAGES_PER_RATIO: 5, // Google allows 20; five is plenty of variety without bloating a first draft
  IMAGE: {
    MAX_BYTES: 5_000_000, // under Google's 5120 KB ceiling
    LANDSCAPE_RATIO: 1.91,
    LANDSCAPE_OUT: [1200, 628],
    SQUARE_OUT: 1200,
    LOGO_OUT: 1200,
    MIN: { landscape: [600, 314], square: [300, 300], logo: [128, 128] },
  },
};

const charLength = (text) => Array.from(text).length;

// ---------------------------------------------------------------- text

const cleanList = (list, { maxChars, max, stripExclamation }) => {
  const seen = new Set();
  const out = [];
  for (const raw of Array.isArray(list) ? list : []) {
    if (typeof raw !== 'string') continue;
    let text = raw.replace(/\s+/g, ' ').trim();
    // Exclamation marks are removed from headlines conservatively - Google's
    // ad editorial policy disallows them in Search headlines, and a
    // rejected asset would block the whole atomic creation.
    if (stripExclamation) text = text.replace(/!/g, '').replace(/\s+/g, ' ').trim();
    if (!text || charLength(text) > maxChars) continue; // over-length is dropped, never truncated mid-word
    const key = text.toLowerCase();
    if (seen.has(key)) continue; // Google rejects duplicate assets within an asset group
    seen.add(key);
    out.push(text);
    if (out.length >= max) break;
  }
  return out;
};

// Enforced here rather than trusted from the prompt: the same principle as
// the Search builder's headline filtering. Anything that would make Google
// refuse the whole asset group is caught now, with a clear message, not at
// approval time.
const cleanAndValidateTextAssets = ({ headlines, longHeadlines, descriptions }) => {
  const cleaned = {
    headlines: cleanList(headlines, { maxChars: PMAX.HEADLINE.chars, max: PMAX.HEADLINE.max, stripExclamation: true }),
    longHeadlines: cleanList(longHeadlines, { maxChars: PMAX.LONG_HEADLINE.chars, max: PMAX.LONG_HEADLINE.max, stripExclamation: true }),
    descriptions: cleanList(descriptions, { maxChars: PMAX.DESCRIPTION.chars, max: PMAX.DESCRIPTION.max, stripExclamation: false }),
  };
  const problems = [];
  if (cleaned.headlines.length < PMAX.HEADLINE.min) problems.push(`only ${cleaned.headlines.length} valid headline(s) (need ${PMAX.HEADLINE.min}+, each ${PMAX.HEADLINE.chars} characters or fewer)`);
  else if (!cleaned.headlines.some((h) => charLength(h) <= PMAX.HEADLINE.shortChars)) problems.push(`no headline of ${PMAX.HEADLINE.shortChars} characters or fewer`);
  if (cleaned.longHeadlines.length < PMAX.LONG_HEADLINE.min) problems.push(`no valid long headline (${PMAX.LONG_HEADLINE.chars} characters or fewer)`);
  if (cleaned.descriptions.length < PMAX.DESCRIPTION.min) problems.push(`only ${cleaned.descriptions.length} valid description(s) (need ${PMAX.DESCRIPTION.min}+, each ${PMAX.DESCRIPTION.chars} characters or fewer)`);
  else if (!cleaned.descriptions.some((d) => charLength(d) <= PMAX.DESCRIPTION.shortChars)) problems.push(`no description of ${PMAX.DESCRIPTION.shortChars} characters or fewer`);
  if (problems.length) {
    throw new AppError(`The AI's Performance Max copy didn't meet Google's asset requirements: ${problems.join('; ')}. Please try again.`, 502, 'AI_PARSE_ERROR');
  }
  return cleaned;
};

// Never truncated: Google requires the business name to match the
// advertiser's domain or verified name, so a clipped name would be wrong
// rather than merely short.
const resolveBusinessName = (brandName, organizationName) => {
  const name = String(brandName || organizationName || '').replace(/\s+/g, ' ').trim();
  if (!name) {
    throw new AppError('Performance Max needs a business name - set one in Brand Setup first.', 400, 'VALIDATION_ERROR');
  }
  if (charLength(name) > PMAX.BUSINESS_NAME_CHARS) {
    throw new AppError(
      `Your business name ("${name}") is ${charLength(name)} characters, over Google's ${PMAX.BUSINESS_NAME_CHARS}-character limit for Performance Max. Set a shorter business name in Brand Setup - it has to match your domain or verified name, so it isn't shortened automatically.`,
      400,
      'VALIDATION_ERROR'
    );
  }
  return name;
};

// ------------------------------------------------------------ signals

const BIDDING_FOCUS = ['CONVERSIONS', 'CONVERSION_VALUE'];

// Cleans a list of proposed search themes. Over-length or over-wordy themes are DROPPED (never clipped
// into a different phrase), characters Google rejects as illegal are removed, duplicates collapse.
const cleanSearchThemes = (list) => {
  const seen = new Set();
  const out = [];
  for (const raw of Array.isArray(list) ? list : []) {
    if (typeof raw !== 'string') continue;
    const text = raw.replace(/[^\p{L}\p{N}\s'-]/gu, ' ').replace(/\s+/g, ' ').trim();
    if (!text || charLength(text) > PMAX.SEARCH_THEME.chars || text.split(' ').length > PMAX.SEARCH_THEME.words) continue;
    const key = text.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(text);
    if (out.length >= PMAX.SEARCH_THEME.max) break;
  }
  return out;
};

// Search themes are applied in their OWN request, after the campaign exists, with partialFailure on.
// Google can reject a theme on policy grounds (SEARCH_THEME_POLICY_VIOLATION); inside the atomic creation
// that one rejection would roll back the whole campaign over an optional hint. Here each theme succeeds or
// fails on its own, and the outcome is returned for the draft to record - never thrown.
const applySearchThemes = async ({ post, describeError, assetGroupResourceName, themes }) => {
  if (!themes?.length) return { attempted: 0, applied: 0, failed: [], message: null };
  const operations = themes.map((text) => ({ assetGroupSignalOperation: { create: { assetGroup: assetGroupResourceName, searchTheme: { text } } } }));
  try {
    const response = await post({ mutateOperations: operations, partialFailure: true });
    const applied = (response?.mutateOperationResponses || []).filter((r) => r.assetGroupSignalResult).length;
    const failed = [];
    const partial = response?.partialFailureError;
    if (partial) {
      for (const detail of partial.details || []) {
        for (const e of detail.errors || []) {
          const index = e.location?.fieldPathElements?.find((p) => p.fieldName === 'mutate_operations')?.index;
          failed.push({ text: themes[index] ?? null, reason: e.message });
        }
      }
      if (!failed.length) failed.push({ text: null, reason: partial.message || 'Google rejected some search themes.' });
    }
    return { attempted: themes.length, applied, failed, message: failed.length ? `${applied} of ${themes.length} search themes were accepted by Google.` : null };
  } catch (err) {
    return { attempted: themes.length, applied: 0, failed: [], message: `Search themes could not be applied: ${describeError(err)}` };
  }
};

// Google's "daily budget of at least 3x your CPA" guidance, checked against the account's own recent cost
// per conversion. Returns null when there isn't enough history to say anything honest.
const computeBudgetAdvisory = ({ dailyBudget, costMicros, conversions, currency }) => {
  const conv = Number(conversions) || 0;
  if (conv < PMAX.MIN_CONVERSIONS_FOR_CPA) return null;
  const cpa = Number(costMicros) / 1_000_000 / conv;
  if (!(cpa > 0)) return null;
  const recommendedDailyBudget = Math.round(cpa * PMAX.BUDGET_CPA_MULTIPLE * 100) / 100;
  return {
    status: Number(dailyBudget) >= recommendedDailyBudget ? 'ok' : 'low',
    averageCpa: Math.round(cpa * 100) / 100,
    recommendedDailyBudget,
    dailyBudget: Number(dailyBudget),
    currency,
    conversionsConsidered: Math.round(conv),
    basis: 'your account\'s average cost per conversion over the last 30 days',
  };
};

// Brand guidelines are Google's DEFAULT for new Performance Max campaigns (Google's deprecations page, July 2025:
// "brand guidelines enabled (which is the default for new campaigns)" - business name and logo are then linked
// to the CAMPAIGN via CampaignAsset, not the asset group). Following that default is the path Google's own
// samples take; pinning it off relied on an opt-out that is documented but not the default. Set
// GOOGLE_PMAX_BRAND_GUIDELINES=false to link them to the asset group instead.
const brandGuidelinesEnabled = () => String(process.env.GOOGLE_PMAX_BRAND_GUIDELINES ?? 'true').toLowerCase() !== 'false';

// -------------------------------------------------------------- images

const fetchImage = async (url) => {
  let parsed;
  try { parsed = new URL(url); } catch { throw new AppError('A creative has an invalid image URL.', 400, 'VALIDATION_ERROR'); }
  const isLocalDev = process.env.NODE_ENV !== 'production' && ['localhost', '127.0.0.1'].includes(parsed.hostname);
  if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && isLocalDev)) {
    throw new AppError('Creative images must be served over HTTPS.', 400, 'VALIDATION_ERROR');
  }
  const response = await axios.get(url, { responseType: 'arraybuffer', timeout: 20000, maxContentLength: 25 * 1024 * 1024, maxBodyLength: 25 * 1024 * 1024 });
  return Buffer.from(response.data);
};

// The brand logo is stored as a PRIVATE storage key - deliberately never a
// publicly fetchable URL (see brandProfile.service) - so it cannot be
// fetched like a creative's imageUrl; handing the key to fetchImage fails
// with "invalid image URL", which made every Performance Max approval
// fail at the logo step. Read the same way the app's own private-asset
// route does: Cloudinary hands out a short-lived signed URL (fetched over
// HTTPS from Cloudinary's own host), the local provider reads the file.
const readStoredLogo = async (key) => {
  if (env.storage.provider === 'cloudinary') {
    return fetchImage(storage.getSignedUrl(key, 'image'));
  }
  const buffer = storage.readPrivateFile(key);
  if (!buffer) {
    throw new AppError('The brand logo file could not be found. Re-upload your logo in Brand Setup.', 400, 'VALIDATION_ERROR');
  }
  return buffer;
};

// Normalizes orientation first so the dimensions measured are the
// dimensions actually displayed (a phone photo's EXIF rotation would
// otherwise swap width and height).
const normalize = async (buffer) => {
  try {
    const { data, info } = await sharp(buffer, { failOn: 'error' }).rotate().toBuffer({ resolveWithObject: true });
    return { data, width: info.width, height: info.height };
  } catch {
    throw new AppError('A creative image could not be read as a valid image file.', 400, 'VALIDATION_ERROR');
  }
};

const toJpeg = async (pipeline) => {
  // Transparency flattened onto white - JPEG has no alpha channel.
  for (const quality of [88, 70]) {
    const out = await pipeline.clone().flatten({ background: '#ffffff' }).jpeg({ quality, mozjpeg: true }).toBuffer();
    if (out.length <= PMAX.IMAGE.MAX_BYTES) return out;
  }
  throw new AppError('A creative image is too large to send to Google (limit is about 5 MB) even after compression.', 400, 'VALIDATION_ERROR');
};

// Google requires EXACTLY 1.91:1 for the landscape slot (an off-ratio image
// fails with ASPECT_RATIO_NOT_ALLOWED at link time). This app's library
// produces 16:9 (1.78:1), so that's cropped - a ~7% trim off the top and
// bottom, gentle enough to be safe. Anything further from 1.91:1 (4:3,
// 9:16, ...) would lose too much of the image, so it is refused rather
// than butchered.
const processLandscape = async (buffer) => {
  const { data, width, height } = await normalize(buffer);
  const ratio = width / height;
  if (Math.abs(ratio - PMAX.IMAGE.LANDSCAPE_RATIO) / PMAX.IMAGE.LANDSCAPE_RATIO > 0.1) {
    throw new AppError(`A landscape image is ${ratio.toFixed(2)}:1 - too far from 1.91:1 to crop safely. Use a 16:9 creative.`, 400, 'VALIDATION_ERROR');
  }
  let cropW = width;
  let cropH = Math.round(width / PMAX.IMAGE.LANDSCAPE_RATIO);
  if (cropH > height) { cropH = height; cropW = Math.round(height * PMAX.IMAGE.LANDSCAPE_RATIO); }
  const [minW, minH] = PMAX.IMAGE.MIN.landscape;
  if (cropW < minW || cropH < minH) {
    throw new AppError(`A landscape image is too small (${cropW}x${cropH} after cropping; Google needs at least ${minW}x${minH}).`, 400, 'VALIDATION_ERROR');
  }
  let pipeline = sharp(data).extract({ left: Math.floor((width - cropW) / 2), top: Math.floor((height - cropH) / 2), width: cropW, height: cropH });
  if (cropW > PMAX.IMAGE.LANDSCAPE_OUT[0]) pipeline = pipeline.resize(PMAX.IMAGE.LANDSCAPE_OUT[0], PMAX.IMAGE.LANDSCAPE_OUT[1], { fit: 'fill' });
  return toJpeg(pipeline);
};

const processSquare = async (buffer) => {
  const { data, width, height } = await normalize(buffer);
  if (Math.abs(width / height - 1) > 0.1) {
    throw new AppError(`A square image is ${width}x${height} - not close enough to 1:1. Use a 1:1 creative.`, 400, 'VALIDATION_ERROR');
  }
  const side = Math.min(width, height);
  const [minW] = PMAX.IMAGE.MIN.square;
  if (side < minW) throw new AppError(`A square image is too small (${side}px; Google needs at least ${minW}x${minW}).`, 400, 'VALIDATION_ERROR');
  let pipeline = sharp(data).extract({ left: Math.floor((width - side) / 2), top: Math.floor((height - side) / 2), width: side, height: side });
  if (side > PMAX.IMAGE.SQUARE_OUT) pipeline = pipeline.resize(PMAX.IMAGE.SQUARE_OUT, PMAX.IMAGE.SQUARE_OUT, { fit: 'fill' });
  return toJpeg(pipeline);
};

// A logo can be any shape, but Google's LOGO slot must be 1:1. Padded to a
// square with a transparent background - the logo itself is never cropped
// or stretched.
const processLogo = async (buffer) => {
  const { data, width, height } = await normalize(buffer);
  const [minSide] = PMAX.IMAGE.MIN.logo;
  if (Math.max(width, height) < minSide) {
    throw new AppError(`The brand logo is too small (${width}x${height}; Google needs at least ${minSide}x${minSide}). Upload a larger logo in Brand Setup.`, 400, 'VALIDATION_ERROR');
  }
  const scaled = await sharp(data).resize({ width: PMAX.IMAGE.LOGO_OUT, height: PMAX.IMAGE.LOGO_OUT, fit: 'inside', withoutEnlargement: true }).toBuffer({ resolveWithObject: true });
  const side = Math.max(scaled.info.width, scaled.info.height);
  const padX = side - scaled.info.width;
  const padY = side - scaled.info.height;
  const out = await sharp(scaled.data)
    .extend({ top: Math.floor(padY / 2), bottom: Math.ceil(padY / 2), left: Math.floor(padX / 2), right: Math.ceil(padX / 2), background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png({ compressionLevel: 9 })
    .toBuffer();
  if (out.length > PMAX.IMAGE.MAX_BYTES) throw new AppError('The brand logo file is too large to send to Google (limit is about 5 MB).', 400, 'VALIDATION_ERROR');
  return out;
};

// Every image is fetched, validated and converted BEFORE anything is sent
// to Google. A usable image of each required kind is mandatory; extras that
// fail are skipped (logged), not fatal - one bad creative shouldn't sink an
// otherwise-valid campaign.
const prepareAllImages = async ({ landscapeUrls, squareUrls, logoKey }, fetcher = fetchImage, logoReader = readStoredLogo) => {
  const run = async (sources, processor, kind, read = fetcher) => {
    const ok = [];
    const reasons = [];
    for (const url of sources) {
      try { ok.push((await processor(await read(url))).toString('base64')); }
      catch (err) { reasons.push(err.message); console.error(`[googlePerformanceMax] skipped a ${kind} image:`, err.message); }
    }
    if (ok.length === 0) {
      throw new AppError(`No usable ${kind} image for Performance Max${reasons.length ? ` - ${reasons[0]}` : ''}`, 400, 'VALIDATION_ERROR');
    }
    return ok;
  };
  const landscape = await run(landscapeUrls, processLandscape, 'landscape (1.91:1)');
  const square = await run(squareUrls, processSquare, 'square (1:1)');
  const logo = (await run([logoKey], processLogo, 'logo', logoReader))[0];
  return { landscape, square, logo };
};

// ---------------------------------------------------------- operations

// ONE GoogleAdsService.Mutate payload creating everything together, with
// temporary (negative-id) resource names so operations can reference each
// other - budget, campaign, targeting, every asset, the asset group and
// its asset links. Google applies a bulk mutate atomically, so a failure
// anywhere leaves NOTHING behind on the account (unlike the Search flow,
// which creates objects stage by stage and has to keep what it already made).
// Order matters: a resource must appear before anything that references it.
//
// brandGuidelinesEnabled follows Google's default (on): the business name and
// logo link to the CAMPAIGN (campaignAssetOperation, below). With it off
// (GOOGLE_PMAX_BRAND_GUIDELINES=false) they link to the ASSET GROUP instead.
// The list always carries the final-URL-expansion setting, derived from the draft's choice (opted out = OPTED_OUT). A caller-supplied entry wins.
const FINAL_URL_EXPANSION = 'FINAL_URL_EXPANSION_TEXT_ASSET_AUTOMATION';
const withFinalUrlExpansion = (settings, optedOut) => {
  const list = Array.isArray(settings) ? settings : [];
  if (list.some((a) => a.assetAutomationType === FINAL_URL_EXPANSION)) return list;
  return [...list, { assetAutomationType: FINAL_URL_EXPANSION, assetAutomationStatus: optedOut ? 'OPTED_OUT' : 'OPTED_IN' }];
};

// Unique to the draft, so an interrupted creation can be recognised on Google and adopted instead of repeated.
const pmaxBudgetName = (draft) => `${draft.name} Budget #${draft.id}`.slice(0, 120);

const buildPerformanceMaxOperations = ({ customerId, draft, assetGroup, budgetMicros, startDate, startAt = null, endDate, locationPlan, languageConstant, images, bidding = null, brandGuidelines = brandGuidelinesEnabled() , videos = null, assetAutomationSettings = null}) => {
  const resource = (type, id) => `customers/${customerId}/${type}/${id}`;
  const BUDGET = resource('campaignBudgets', -1);
  const CAMPAIGN = resource('campaigns', -2);
  const GROUP = resource('assetGroups', -3);
  const stamp = Date.now();
  let nextAssetId = -10;
  const operations = [];

  operations.push({
    campaignBudgetOperation: {
      create: { resourceName: BUDGET, name: pmaxBudgetName(draft), amountMicros: budgetMicros, explicitlyShared: false },
    },
  });

  operations.push({
    campaignOperation: {
      create: {
        resourceName: CAMPAIGN,
        name: draft.name,
        status: 'PAUSED', // never enabled automatically; the only entity whose status is set, per Google's own sample
        advertisingChannelType: 'PERFORMANCE_MAX',
        campaignBudget: BUDGET,
        // Retail: the Merchant Center whose products this campaign advertises (Google's ShoppingSetting). The feed label picks one feed of it when it has several.
        ...(draft.merchantId ? { shoppingSetting: { merchantId: String(draft.merchantId), ...(draft.feedLabel ? { feedLabel: draft.feedLabel } : {}) } } : {}),
        // Performance Max supports exactly two strategies and no manual bidding. No target CPA/ROAS is set:
        // constraining bids before there is conversion history makes a campaign under-deliver.
        // The reviewed decision (goal-driven; see googleBidding.service). Drafts from before it fall back to the old toggle.
        ...(bidding || (draft.biddingFocus === 'CONVERSION_VALUE' ? { maximizeConversionValue: {} } : { maximizeConversions: {} })),
        // How people are matched to the places - always sent explicitly, so what the draft shows is what runs.
        ...(locationPlan?.record ? { geoTargetTypeSetting: geoTargetTypeSetting(locationPlan.record) } : {}),
        // Campaign.url_expansion_opt_out no longer exists in the Google Ads API; final URL expansion is now the FINAL_URL_EXPANSION_TEXT_ASSET_AUTOMATION
        // asset automation setting, so it is stated inside assetAutomationSettings and nothing is sent at campaign level.
        // Google's Performance Max defaults switch text, video and image automation ON. They are always stated, so nothing is left to a default.
        assetAutomationSettings: withFinalUrlExpansion(assetAutomationSettings, draft.urlExpansionOptOut !== false),
        brandGuidelinesEnabled: brandGuidelines,
        containsEuPoliticalAdvertising: draft.containsEuPoliticalAdvertising ? 'CONTAINS_EU_POLITICAL_ADVERTISING' : 'DOES_NOT_CONTAIN_EU_POLITICAL_ADVERTISING',
        // v25 has no start_date / end_date on a campaign: these are date-times in the customer's time zone (see googleDates.util).
        startDateTime: startAt || startDateTime(startDate),
        endDateTime: endDateTime(endDate),
      },
    },
  });

  // Every place (targets, radius areas, exclusions) goes into the same atomic request as the campaign itself. Drafts from before location
  // targeting get the single country criterion they always did.
  const locationCriteria = locationPlan?.record
    ? buildLocationCriteria({ campaignResourceName: CAMPAIGN, locationTargeting: locationPlan.record })
    : [{ campaign: CAMPAIGN, location: { geoTargetConstant: locationPlan?.legacy } }];
  for (const create of locationCriteria) operations.push({ campaignCriterionOperation: { create } });
  if (languageConstant) {
    operations.push({ campaignCriterionOperation: { create: { campaign: CAMPAIGN, language: { languageConstant } } } });
  }

  // One asset per distinct string, linked as many times as it's used.
  const textAssets = new Map();
  const textAsset = (text) => {
    if (!textAssets.has(text)) {
      const name = resource('assets', nextAssetId--);
      textAssets.set(text, name);
      operations.push({ assetOperation: { create: { resourceName: name, textAsset: { text } } } });
    }
    return textAssets.get(text);
  };
  const links = [];
  const brandLinks = []; // business name + logo: on the CAMPAIGN when brand guidelines are on, else on the asset group
  for (const text of assetGroup.headlines) links.push({ asset: textAsset(text), fieldType: 'HEADLINE' });
  for (const text of assetGroup.longHeadlines) links.push({ asset: textAsset(text), fieldType: 'LONG_HEADLINE' });
  for (const text of assetGroup.descriptions) links.push({ asset: textAsset(text), fieldType: 'DESCRIPTION' });
  (brandGuidelines ? brandLinks : links).push({ asset: textAsset(assetGroup.businessName), fieldType: 'BUSINESS_NAME' });

  const imageAsset = (base64, label) => {
    const name = resource('assets', nextAssetId--);
    operations.push({ assetOperation: { create: { resourceName: name, name: `${draft.name} ${label} ${stamp}`.slice(0, 120), imageAsset: { data: base64 } } } });
    return name;
  };
  images.landscape.forEach((b64, i) => links.push({ asset: imageAsset(b64, `landscape ${i + 1}`), fieldType: 'MARKETING_IMAGE' }));
  images.square.forEach((b64, i) => links.push({ asset: imageAsset(b64, `square ${i + 1}`), fieldType: 'SQUARE_MARKETING_IMAGE' }));
  (brandGuidelines ? brandLinks : links).push({ asset: imageAsset(images.logo, 'logo'), fieldType: 'LOGO' });

  // YouTube videos (optional, at most 5, public or unlisted, over 10 seconds). A video the account already holds as an asset is LINKED - creating the
  // same video asset again can be refused, which would fail this whole all-or-nothing request. Otherwise the asset is created from its video ID.
  for (const id of videos?.ids || []) {
    const existing = videos.existing?.[id];
    if (existing) {
      links.push({ asset: existing, fieldType: 'YOUTUBE_VIDEO' });
      continue;
    }
    const name = resource('assets', nextAssetId--);
    operations.push({ assetOperation: { create: { resourceName: name, youtubeVideoAsset: { youtubeVideoId: id } } } });
    links.push({ asset: name, fieldType: 'YOUTUBE_VIDEO' });
  }

  operations.push({
    assetGroupOperation: { create: { resourceName: GROUP, name: assetGroup.name, campaign: CAMPAIGN, finalUrls: [assetGroup.finalUrl] } },
  });
  // Retail needs the asset group to say which products it covers: one root listing group that includes every product in the feed.
  if (draft.merchantId) {
    operations.push({ assetGroupListingGroupFilterOperation: { create: { assetGroup: GROUP, type: 'UNIT_INCLUDED', vertical: 'SHOPPING' } } });
  }
  for (const link of links) {
    operations.push({ assetGroupAssetOperation: { create: { assetGroup: GROUP, asset: link.asset, fieldType: link.fieldType } } });
  }
  for (const link of brandLinks) {
    operations.push({ campaignAssetOperation: { create: { campaign: CAMPAIGN, asset: link.asset, fieldType: link.fieldType } } });
  }
  return { operations, tempNames: { BUDGET, CAMPAIGN, GROUP } };
};

// The mutate response lists one result per operation, in order, each under
// a key naming its type.
const parseMutateResults = (responseData) => {
  const results = responseData?.mutateOperationResponses || [];
  const find = (key) => results.find((r) => r[key])?.[key]?.resourceName || null;
  return { budget: find('campaignBudgetResult'), campaign: find('campaignResult'), assetGroup: find('assetGroupResult') };
};

module.exports = {
  PMAX,
  pmaxBudgetName,
  cleanAndValidateTextAssets,
  resolveBusinessName,
  prepareAllImages,
  readStoredLogo,
  processLandscape,
  processSquare,
  processLogo,
  buildPerformanceMaxOperations,
  parseMutateResults,
  PMAX_BIDDING_FOCUS: BIDDING_FOCUS,
  cleanSearchThemes,
  applySearchThemes,
  computeBudgetAdvisory,
  brandGuidelinesEnabled,
};
