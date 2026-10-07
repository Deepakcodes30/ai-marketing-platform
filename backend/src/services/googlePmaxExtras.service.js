// Performance Max: the parts of an asset group beyond text and images - video, audience signals - and the asset AUTOMATIONS Google switches on by default.
//
// What Google documents (Google Ads API, asset automation settings, v25) and what this module therefore does:
//   - For Performance Max Google's own defaults are: text asset automation ON (Google writes headlines/descriptions), enhanced YouTube video generation
//     ON (Google makes videos), image enhancement ON (Google edits your images), and final-URL-expansion text assets ON (and "cannot be opted out of if
//     final URL expansion is active"). A campaign that doesn't say otherwise therefore ships content nobody here reviewed. So every campaign states all
//     four explicitly, defaults them OFF, and the result is read back from Google.
//   - Videos are optional, must be on YouTube as public or unlisted, must be longer than 10 seconds, and at most 5 per asset group. With no video "one may
//     be generated for you from other creative".
//   - An audience signal references an Audience resource (customers/{id}/audiences/{id}). An Audience scoped to a single asset group can't be reused.
//
// What is deliberately NOT here: creating new audiences from scratch (several dimension types whose exact request shapes could not be verified),
// automated video crawling (opting in means confirming you own the rights to videos Google finds), and text guidelines (field shape unverified).

const AppError = require('../errors/AppError');

const LIMITS = {
  MAX_VIDEOS: 5, // Google's help: "up to 5 videos"
  MAX_AUDIENCES: 10, // conservative; Google documents no explicit cap
  OEMBED_TIMEOUT_MS: 5000,
};

// ------------------------------------------------------------------- YouTube

const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;

// A video ID from whatever a person pastes: a bare ID, watch / youtu.be / shorts / embed / live links. Playlists and channels have no single video
// and return null.
const parseYoutubeId = (input) => {
  const raw = String(input ?? '').trim();
  if (VIDEO_ID.test(raw)) return raw;
  let url;
  try {
    url = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
  } catch (err) {
    return null;
  }
  const host = url.hostname.replace(/^(www|m)\./i, '').toLowerCase();
  let id = null;
  if (host === 'youtu.be') id = url.pathname.split('/')[1];
  else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    if (url.pathname === '/watch') id = url.searchParams.get('v');
    else id = url.pathname.match(/^\/(?:shorts|embed|live|v)\/([^/?#]+)/)?.[1];
  }
  return id && VIDEO_ID.test(id) ? id : null;
};

// Turns what a person typed into video IDs - or says exactly which entries can't be used. Duplicates collapse.
const normalizeVideos = (list) => {
  const ids = [];
  const rejected = [];
  for (const input of Array.isArray(list) ? list : []) {
    if (!String(input ?? '').trim()) continue;
    const id = parseYoutubeId(input);
    if (!id) rejected.push({ input: String(input).slice(0, 120), reason: "That isn't a link to a single YouTube video (or an 11-character video ID)." });
    else if (!ids.includes(id)) ids.push(id);
  }
  if (ids.length > LIMITS.MAX_VIDEOS) {
    for (const extra of ids.splice(LIMITS.MAX_VIDEOS)) rejected.push({ input: extra, reason: `A Performance Max asset group takes at most ${LIMITS.MAX_VIDEOS} videos.` });
  }
  return { ids, rejected };
};

// YouTube's public oEmbed endpoint says whether a video can be found: 200 = a public (or unlisted) video; 404 = not found or PRIVATE. That is the most that
// can be checked without a YouTube API key - it can NOT tell how long the video is, and Google requires more than 10 seconds, so the requirement is shown to
// the person and Google's own validation remains the last word. `fetcher(url)` resolves to { status, data }.
const checkYoutubeVideos = async ({ ids, fetcher }) =>
  Promise.all(
    ids.map(async (id) => {
      try {
        const res = await fetcher(`https://www.youtube.com/oembed?url=${encodeURIComponent(`https://www.youtube.com/watch?v=${id}`)}&format=json`);
        if (res.status === 200) return { id, status: 'ok', title: res.data?.title || null, note: null };
        if (res.status === 404) return { id, status: 'not_found', title: null, note: "YouTube can't find this video - it may be private or deleted. Google needs a public or unlisted video." };
        if (res.status === 401) return { id, status: 'unverified', title: null, note: 'Embedding is turned off for this video. Google may still accept it, but this could not be confirmed.' };
        return { id, status: 'unverified', title: null, note: "YouTube didn't answer clearly, so this video could not be confirmed." };
      } catch (err) {
        return { id, status: 'unverified', title: null, note: "YouTube couldn't be reached, so this video could not be confirmed." };
      }
    })
  );

// The account may already hold a given YouTube video as an asset (an earlier campaign used it). Creating the same video asset again can be refused, which
// would fail the whole all-or-nothing creation - so an existing asset is LINKED instead. Returns { videoId: resourceName }; unreadable = {} (then it is created).
const resolveVideoAssets = async ({ post, ids }) => {
  if (!ids.length) return {};
  try {
    const list = ids.map((id) => `'${id}'`).join(', ');
    const body = await post({ query: `SELECT asset.resource_name, asset.youtube_video_asset.youtube_video_id FROM asset WHERE asset.type = 'YOUTUBE_VIDEO' AND asset.youtube_video_asset.youtube_video_id IN (${list})` });
    const out = {};
    for (const row of body.results || []) {
      const id = row.asset?.youtubeVideoAsset?.youtubeVideoId;
      if (id && row.asset.resourceName) out[id] = row.asset.resourceName;
    }
    return out;
  } catch (err) {
    return {};
  }
};

// ----------------------------------------------------------------- audiences

// The account's own audiences that can be attached as signals. One scoped to a single asset group belongs to that asset group and can't be reused.
const listAccountAudiences = async ({ post }) => {
  const body = await post({ query: 'SELECT audience.resource_name, audience.id, audience.name, audience.description, audience.scope FROM audience' });
  return (body.results || [])
    .map((r) => r.audience)
    .filter((a) => a?.resourceName && a.scope !== 'ASSET_GROUP')
    .map((a) => ({ id: String(a.id || String(a.resourceName).split('/').pop()), resourceName: a.resourceName, name: a.name || `Audience ${a.id}`, description: a.description || null }))
    .sort((x, y) => x.name.localeCompare(y.name));
};

// The chosen audiences must exist in the account right now.
const validateAudienceSelection = ({ ids, audiences }) => {
  const wanted = [...new Set((ids || []).map((v) => String(v).replace(/\D/g, '')).filter(Boolean))];
  if (wanted.length > LIMITS.MAX_AUDIENCES) throw new AppError(`Choose at most ${LIMITS.MAX_AUDIENCES} audiences.`, 400, 'VALIDATION_ERROR');
  const chosen = wanted.map((id) => audiences.find((a) => a.id === id));
  if (chosen.some((a) => !a)) {
    throw new AppError("One of the audiences you chose isn't available in this Google Ads account any more (it was removed, or it belongs to a single asset group). Pick again from the current list.", 400, 'VALIDATION_ERROR');
  }
  return chosen.map(({ id, resourceName, name }) => ({ id, resourceName, name }));
};

// Audience signals go in their own request AFTER the campaign exists, with per-signal failure handling: one rejected optional hint must never undo - or
// fail - an otherwise valid campaign. Same shape of result as the search-theme signals.
const applyAudienceSignals = async ({ post, describeError, assetGroupResourceName, audiences }) => {
  if (!audiences?.length) return { attempted: 0, applied: 0, failed: [], message: null };
  const operations = audiences.map((a) => ({ assetGroupSignalOperation: { create: { assetGroup: assetGroupResourceName, audience: { audience: a.resourceName } } } }));
  try {
    const response = await post({ mutateOperations: operations, partialFailure: true });
    const applied = (response?.mutateOperationResponses || []).filter((r) => r.assetGroupSignalResult).length;
    const failed = [];
    const partial = response?.partialFailureError;
    if (partial) {
      for (const detail of partial.details || []) {
        for (const e of detail.errors || []) {
          const index = e.location?.fieldPathElements?.find((p) => p.fieldName === 'mutate_operations')?.index;
          failed.push({ name: audiences[index]?.name ?? null, reason: e.message });
        }
      }
      if (!failed.length) failed.push({ name: null, reason: partial.message || 'Google rejected some audiences.' });
    }
    return { attempted: audiences.length, applied, failed, message: failed.length ? `${applied} of ${audiences.length} audiences were accepted by Google.` : null };
  } catch (err) {
    return { attempted: audiences.length, applied: 0, failed: [], message: `Audiences could not be applied: ${describeError(err)}` };
  }
};

// ---------------------------------------------------------------- automation

const AUTOMATION_OFF = { textAssetAutomation: false, enhancedVideoGeneration: false, imageEnhancement: false };

// Only a real boolean true turns anything on. Everything else is OFF - never Google's default of on.
const validateAutomationChoice = (choice) => ({
  textAssetAutomation: choice?.textAssetAutomation === true,
  enhancedVideoGeneration: choice?.enhancedVideoGeneration === true,
  imageEnhancement: choice?.imageEnhancement === true,
});

// Final-URL-expansion text assets can't be opted out of while final URL expansion is active (Google), so that setting simply FOLLOWS the existing URL
// expansion choice instead of being a separate toggle that could contradict it. All four are stated every time.
const wantedAutomationSettings = (choice, urlExpansionOptOut) => {
  const s = (on) => (on ? 'OPTED_IN' : 'OPTED_OUT');
  return [
    { assetAutomationType: 'TEXT_ASSET_AUTOMATION', assetAutomationStatus: s(choice.textAssetAutomation) },
    { assetAutomationType: 'FINAL_URL_EXPANSION_TEXT_ASSET_AUTOMATION', assetAutomationStatus: s(!urlExpansionOptOut) },
    { assetAutomationType: 'GENERATE_ENHANCED_YOUTUBE_VIDEOS', assetAutomationStatus: s(choice.enhancedVideoGeneration) },
    { assetAutomationType: 'GENERATE_IMAGE_ENHANCEMENT', assetAutomationStatus: s(choice.imageEnhancement) },
  ];
};

const readAutomation = async (post, campaignId) => {
  const body = await post({ query: `SELECT campaign.id, campaign.asset_automation_settings FROM campaign WHERE campaign.id = ${Number(campaignId)}` });
  const c = body.results?.[0]?.campaign;
  if (!c) throw new AppError("Couldn't read the campaign's asset automation settings back from Google.", 502, 'GOOGLE_API_ERROR');
  return Object.fromEntries((c.assetAutomationSettings || []).map((a) => [a.assetAutomationType, a.assetAutomationStatus]));
};

const mismatches = (wanted, actual) =>
  wanted.filter((w) => actual[w.assetAutomationType] !== w.assetAutomationStatus).map((w) => `${w.assetAutomationType.toLowerCase().replace(/_/g, ' ')} is ${actual[w.assetAutomationType] ? actual[w.assetAutomationType].toLowerCase().replace(/_/g, ' ') : "left to Google's default (on)"}, not ${w.assetAutomationStatus.toLowerCase().replace(/_/g, ' ')}`);

// The settings go in WITH the campaign (Google's own Performance Max sample does exactly that). This then READS THEM BACK, and only if Google holds something
// else - an unset setting means Google's default, which is on - does it write a correction (one update, naming all four) and read again. An absent entry is
// never treated as "off".
const verifyAutomation = async ({ post, mutate, customerId, campaignResourceName, wanted }) => {
  const campaignId = String(campaignResourceName).split('/').pop();
  let actual = await readAutomation(post, campaignId);
  let corrected = false;
  if (mismatches(wanted, actual).length) {
    await mutate('campaigns', [{ update: { resourceName: `customers/${customerId}/campaigns/${campaignId}`, assetAutomationSettings: wanted }, updateMask: 'asset_automation_settings' }]);
    corrected = true;
    actual = await readAutomation(post, campaignId);
  }
  const problems = mismatches(wanted, actual);
  if (problems.length) {
    throw new AppError(`Google accepted the asset automation settings but they don't read back as chosen (${problems.join('; ')}). Until this is fixed Google may generate text, video or edited images for this campaign that you never reviewed - check its asset automation settings in Google Ads before enabling it.`, 502, 'GOOGLE_API_ERROR');
  }
  return { verified: true, corrected };
};

module.exports = {
  LIMITS,
  parseYoutubeId,
  normalizeVideos,
  checkYoutubeVideos,
  resolveVideoAssets,
  listAccountAudiences,
  validateAudienceSelection,
  applyAudienceSignals,
  AUTOMATION_OFF,
  validateAutomationChoice,
  wantedAutomationSettings,
  verifyAutomation,
};
