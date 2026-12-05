// Google intelligence: the orchestration around the pure engines - loads the real reporting data, reads what is LIVE in the account, saves proposals, and applies the
// ones a person approves.
//
// Nothing changes a live campaign on its own. A proposal becomes a change only when an OWNER approves it, and at that moment it is checked AGAIN against what is live
// right now (the data it was based on may be days old): a keyword that has since appeared, a negative that would now block a keyword, a search that has converted since.

const axios = require('axios');
const { Op } = require('sequelize');
const env = require('../config/env');
const AppError = require('../errors/AppError');
const {
  GoogleAdAccount, GoogleCampaign, GoogleAdGroup, GoogleAd, GoogleAdPerformance, GoogleAssetPerformance, GoogleSearchTerm, GoogleLandingPagePerformance,
  GoogleSearchTermProposal, GoogleCampaignDraft, GoogleCampaignDraftAdGroup,
} = require('../models');
const { assertMembership } = require('./organizationAccess.service');
const { decrypt } = require('../utils/tokenEncryption.util');
const { googleAdsHeaders } = require('../utils/googleAdsHeaders.util');
const { isGoogleRevokedTokenError } = require('../utils/googleErrors.util');
const aiProvider = require('./ai');
const { buildContext } = require('./businessBrain.service');
const { businessSelfText, buildCorpus, wouldBlock, tokens } = require('./googleNegativeKeywords.service');
const { vetKeyword } = require('./googleKeywords.service');
const { buildIntentContext, buildLandingPageCandidates, INTENTS } = require('./googleIntent.service');
const { syncGranularReporting, searchAll, WINDOW_DAYS, sha1, windowDates } = require('./googleReportingSync.service');
const engine = require('./googleSearchTermIntelligence.service');
const assets = require('./googleAssetIntelligence.service');
const { suggestCopy } = require('./googleCopySuggestions.service');

const ADS_API_BASE = `https://googleads.googleapis.com/${env.google.adsApiVersion}`;
const EDITOR_ROLES = ['owner', 'admin', 'editor'];
const OWNER_ROLE = ['owner']; // changing a live campaign needs the highest role, same bar as approving spend
const MAX_COPY_AI_CALLS = 5;
const num = (v) => Number(v || 0);
const norm = (t) => String(t ?? '').trim().toLowerCase().replace(/\s+/g, ' ');

const describeError = (err) => err.response?.data?.error?.details?.[0]?.errors?.[0]?.message || err.response?.data?.error?.message || err.response?.data?.message || err.message;
const gaqlString = (s) => String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'");

const getAccessToken = async (refreshToken) => {
  const r = await axios.post('https://oauth2.googleapis.com/token', null, { params: { client_id: env.google.adsClientId, client_secret: env.google.adsClientSecret, refresh_token: refreshToken, grant_type: 'refresh_token' } });
  return r.data.access_token;
};

const loadAccount = async (organizationId, adAccountId) => {
  const where = { organizationId, status: 'connected', ...(adAccountId ? { id: adAccountId } : {}) };
  const account = await GoogleAdAccount.unscoped().findOne({ where });
  if (!account) throw new AppError('Google Ads account not found.', 404, 'NOT_FOUND');
  return account;
};

const callsFor = async (account) => {
  const headers = googleAdsHeaders(await getAccessToken(decrypt(account.refreshToken)), account.loginCustomerId);
  const customerId = account.googleCustomerId;
  return {
    customerId,
    post: (body) => axios.post(`${ADS_API_BASE}/customers/${customerId}/googleAds:search`, body, { headers }).then((r) => r.data),
    mutate: (path, operations) => axios.post(`${ADS_API_BASE}/customers/${customerId}/${path}:mutate`, { operations }, { headers }).then((r) => r.data),
  };
};

// Wraps a Google call: a revoked token marks the account and says so; any other failure is reported in Google's own words.
const guarded = async (account, fn) => {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof AppError) throw err;
    if (isGoogleRevokedTokenError(err)) {
      await account.update({ status: 'revoked' });
      throw new AppError('Google Ads access was revoked for this account. Reconnect it to continue.', 401, 'GOOGLE_AUTH_REVOKED');
    }
    throw new AppError(`Google Ads said: ${describeError(err)}`, 502, 'GOOGLE_API_ERROR');
  }
};

// ------------------------------------------------------------- live targeting

// What is ACTUALLY in the account right now: each ad group's keywords and negatives, and each campaign's negatives. (Shared negative lists are not read.)
const fetchLiveTargeting = async (post) => {
  const keywords = new Map();
  const negatives = new Map();
  const campaignNegatives = new Map();
  const push = (map, id, entry) => map.set(id, [...(map.get(id) || []), entry]);
  for (const r of await searchAll(post, "SELECT ad_group.id, ad_group_criterion.keyword.text, ad_group_criterion.keyword.match_type, ad_group_criterion.negative FROM ad_group_criterion WHERE ad_group_criterion.type = 'KEYWORD' AND ad_group_criterion.status != 'REMOVED'")) {
    const kw = r.adGroupCriterion?.keyword;
    if (!kw?.text || !r.adGroup?.id) continue;
    push(r.adGroupCriterion.negative ? negatives : keywords, String(r.adGroup.id), { text: String(kw.text).toLowerCase(), matchType: kw.matchType || 'BROAD' });
  }
  for (const r of await searchAll(post, "SELECT campaign.id, campaign_criterion.keyword.text, campaign_criterion.keyword.match_type FROM campaign_criterion WHERE campaign_criterion.type = 'KEYWORD' AND campaign_criterion.negative = TRUE")) {
    const kw = r.campaignCriterion?.keyword;
    if (kw?.text && r.campaign?.id) push(campaignNegatives, String(r.campaign.id), { text: String(kw.text).toLowerCase(), matchType: kw.matchType || 'BROAD' });
  }
  return { keywords, negatives, campaignNegatives };
};

// ------------------------------------------------------------ loading the data

const sumPerf = (rows) => rows.reduce((t, r) => ({ impressions: t.impressions + num(r.impressions), clicks: t.clicks + num(r.clicks), cost: t.cost + num(r.cost), conversions: t.conversions + num(r.conversions), conversionsValue: t.conversionsValue + num(r.conversionsValue) }), { impressions: 0, clicks: 0, cost: 0, conversions: 0, conversionsValue: 0 });

// The Search ad groups of an account with everything the engine needs. `live` may be null (the overview needs no live read).
const loadAnalysisInput = async (organizationId, account, live) => {
  const campaigns = await GoogleCampaign.findAll({ where: { adAccountId: account.id, advertisingChannelType: 'SEARCH' } });
  const campaignById = new Map(campaigns.map((c) => [c.id, c]));
  const adGroups = campaigns.length ? await GoogleAdGroup.findAll({ where: { campaignId: campaigns.map((c) => c.id) }, include: [{ model: GoogleAd, as: 'ads' }] }) : [];
  const where = { adAccountId: account.id, windowDays: WINDOW_DAYS };
  const [perf, terms, landing] = await Promise.all([GoogleAdPerformance.findAll({ where }), GoogleSearchTerm.findAll({ where }), GoogleLandingPagePerformance.findAll({ where })]);
  const perfByAd = new Map(perf.map((p) => [p.googleAdRef, p]));

  // Which intent each live ad group was built for, when this platform built it: the draft ad group's resource name ends with the live ad group's id.
  const drafts = await GoogleCampaignDraft.findAll({ where: { organizationId }, attributes: ['id'] });
  const draftGroups = drafts.length ? await GoogleCampaignDraftAdGroup.findAll({ where: { campaignDraftId: drafts.map((d) => d.id), googleAdGroupId: { [Op.ne]: null } }, attributes: ['googleAdGroupId', 'intent'] }) : [];
  const intentByGoogleId = new Map(draftGroups.filter((g) => g.intent).map((g) => [String(g.googleAdGroupId).split('/').pop(), g.intent]));

  const map = new Map();
  for (const g of adGroups) {
    const campaign = campaignById.get(g.campaignId);
    const enabledAds = (g.ads || []).filter((a) => a.status !== 'REMOVED');
    const adPerf = sumPerf(enabledAds.map((a) => perfByAd.get(a.id)).filter(Boolean));
    const byUrl = new Map();
    for (const l of landing.filter((x) => x.googleAdGroupRef === g.id)) {
      const e = byUrl.get(l.url) || { url: l.url, clicks: 0, conversions: 0, cost: 0 };
      e.clicks += num(l.clicks); e.conversions += num(l.conversions); e.cost += num(l.cost);
      byUrl.set(l.url, e);
    }
    const topAd = [...enabledAds].sort((a, b) => num(perfByAd.get(b.id)?.clicks) - num(perfByAd.get(a.id)?.clicks))[0];
    map.set(g.id, {
      ref: g.id,
      name: g.name,
      googleAdGroupId: g.googleAdGroupId,
      campaignRef: g.campaignId,
      googleCampaignId: campaign?.googleCampaignId,
      intent: intentByGoogleId.get(String(g.googleAdGroupId)) || null,
      adsText: enabledAds.flatMap((a) => [...(a.headlines || []), ...(a.descriptions || [])]),
      finalUrl: topAd?.finalUrl || null,
      adPerformance: adPerf,
      liveKeywords: live ? live.keywords.get(String(g.googleAdGroupId)) || [] : [],
      liveNegatives: live ? [...(live.negatives.get(String(g.googleAdGroupId)) || []), ...(live.campaignNegatives.get(String(campaign?.googleCampaignId)) || [])] : [],
      landing: [...byUrl.values()],
    });
  }
  const termRows = terms.map((t) => ({ id: t.id, term: t.term, adGroupRef: t.googleAdGroupRef, campaignRef: t.googleCampaignRef, status: t.status, impressions: num(t.impressions), clicks: num(t.clicks), cost: num(t.cost), conversions: num(t.conversions), conversionsValue: num(t.conversionsValue), triggerKeywords: t.triggerKeywords, matchSources: t.matchSources })).filter((t) => map.has(t.adGroupRef));
  return { adGroups: map, terms: termRows };
};

const buildAnalysisContext = async (organizationId, adGroups, liveTargetingKnown) => {
  const businessContext = await buildContext(organizationId).catch(() => null);
  const urls = [...adGroups.values()].map((g) => g.finalUrl).filter((u) => /^https:\/\//.test(u || ''));
  const defaultUrl = urls.sort((a, b) => urls.filter((x) => x === b).length - urls.filter((x) => x === a).length)[0] || null;
  return {
    businessContext,
    businessText: businessSelfText(businessContext),
    intentCtx: buildIntentContext(businessContext),
    landingCandidates: defaultUrl ? buildLandingPageCandidates({ context: businessContext, defaultUrl }) : [],
    windowDays: WINDOW_DAYS,
    liveTargetingKnown,
  };
};

// ---------------------------------------------------------------- proposals

const saveProposals = async ({ organizationId, account, proposals }) => {
  const existing = await GoogleSearchTermProposal.findAll({ where: { adAccountId: account.id } });
  const keyOf = (ref, type, dedupe) => `${ref}|${type}|${dedupe}`;
  const index = new Map(existing.map((e) => [keyOf(e.googleAdGroupRef, e.type, e.dedupeKey), e]));
  const fresh = new Set();
  let created = 0;
  let updated = 0;
  for (const p of proposals) {
    const k = keyOf(p.adGroupRef, p.type, p.dedupeKey);
    fresh.add(k);
    const payload = { ...p.payload, appliable: p.appliable, warnings: p.warnings, confidence: p.confidence };
    const row = index.get(k);
    if (!row) {
      await GoogleSearchTermProposal.create({ organizationId, adAccountId: account.id, googleCampaignRef: p.campaignRef, googleAdGroupRef: p.adGroupRef, type: p.type, dedupeKey: p.dedupeKey, payload, evidence: p.evidence, status: 'proposed' });
      created++;
    } else if (row.status === 'proposed' || row.status === 'stale') {
      // still true: refresh the evidence. A person's decision (applied / dismissed / failed) is never overwritten.
      await row.update({ payload, evidence: p.evidence, status: 'proposed' });
      updated++;
    }
  }
  // proposals the data no longer supports
  let stale = 0;
  for (const e of existing) {
    if (e.status === 'proposed' && !fresh.has(keyOf(e.googleAdGroupRef, e.type, e.dedupeKey))) {
      await e.update({ status: 'stale' });
      stale++;
    }
  }
  return { created, updated, stale };
};

// AI-written lines for the ad-copy proposals (validated by suggestCopy), plus replacement suggestions for headlines/descriptions Google rates LOW.
const addCopyProposals = async ({ organizationId, proposals, adGroups, assetRows, ctx, intentLabelFor }) => {
  const competitorNames = ctx.intentCtx?.competitorNames || [];
  const generateText = aiProvider.generateText;
  // Read once for all the suggestions in this run: what this business's own Google campaigns have shown.
  // (required here, not at the top: learning.service itself requires this file, so a top-level require would see a half-loaded module)
  const learnings = await require('./learning.service').getGuidanceText(organizationId, 'google').catch(() => null);
  const ratedByGroup = new Map();
  for (const r of assetRows) {
    if (!ratedByGroup.has(r.adGroupRef)) ratedByGroup.set(r.adGroupRef, []);
    ratedByGroup.get(r.adGroupRef).push(r);
  }
  let aiCalls = 0;
  for (const p of proposals.filter((x) => x.type === 'AD_COPY' && x.payload.kind === 'GAP')) {
    if (aiCalls >= MAX_COPY_AI_CALLS) break;
    const ag = adGroups.get(p.adGroupRef);
    const rows = ratedByGroup.get(p.adGroupRef) || [];
    aiCalls++;
    const res = await suggestCopy({ generateText, fieldType: 'HEADLINE', adGroupName: ag.name, intentLabel: intentLabelFor(ag), existing: rows.filter((r) => r.fieldType === 'HEADLINE').map((r) => r.text).concat(ag.adsText), best: assets.bestAssets(rows).filter((r) => r.fieldType === 'HEADLINE').map((r) => r.text), winningTerms: p.payload.winningTerms, missingWords: p.payload.missingWords, businessText: ctx.businessText, competitorNames, learnings });
    p.payload.suggestions = res.suggestions;
  }
  const lows = assets.lowPerformers(assetRows);
  for (const [ref, list] of [...lows].slice(0, MAX_COPY_AI_CALLS)) {
    const ag = adGroups.get(ref);
    if (!ag) continue;
    for (const fieldType of ['HEADLINE', 'DESCRIPTION']) {
      const lowOfType = list.filter((r) => r.fieldType === fieldType);
      if (!lowOfType.length) continue;
      const rows = ratedByGroup.get(ref) || [];
      const res = aiCalls < MAX_COPY_AI_CALLS * 2
        ? await suggestCopy({ generateText, fieldType, adGroupName: ag.name, intentLabel: intentLabelFor(ag), existing: rows.filter((r) => r.fieldType === fieldType).map((r) => r.text), best: assets.bestAssets(rows).filter((r) => r.fieldType === fieldType).map((r) => r.text), winningTerms: [], businessText: ctx.businessText, competitorNames, learnings })
        : { suggestions: [] };
      aiCalls++;
      const texts = [...new Set(lowOfType.map((r) => r.text))].sort();
      proposals.push({
        type: 'AD_COPY',
        adGroupRef: ref,
        campaignRef: ag.campaignRef,
        dedupeKey: sha1(`AD_COPY|REPLACE|${fieldType}|${texts.join('|')}`),
        confidence: 'medium',
        payload: { kind: 'REPLACE_LOW', adGroupName: ag.name, fieldType, replace: lowOfType.map((r) => ({ text: r.text, impressions: num(r.impressions), ...assets.adMetrics(r) })), suggestions: res.suggestions },
        appliable: false,
        warnings: [],
        evidence: { assets: lowOfType.length, windowDays: WINDOW_DAYS },
      });
    }
  }
};

const loadAssetRows = async (account) => {
  const rows = await GoogleAssetPerformance.findAll({ where: { adAccountId: account.id, windowDays: WINDOW_DAYS }, include: [{ model: GoogleAd, as: 'ad', attributes: ['id', 'adGroupId', 'name'] }] });
  return rows.map((r) => ({ googleAdRef: r.googleAdRef, adGroupRef: r.ad?.adGroupId, adName: r.ad?.name, fieldType: r.fieldType, text: r.text, pinnedField: r.pinnedField, performanceLabel: r.performanceLabel, enabled: r.enabled, impressions: num(r.impressions), clicks: num(r.clicks), cost: num(r.cost), conversions: num(r.conversions), conversionsValue: num(r.conversionsValue) }));
};

const generateProposals = async (organizationId, userId, { adAccountId }) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const account = await loadAccount(organizationId, adAccountId);
  if (!(await GoogleSearchTerm.count({ where: { adAccountId: account.id } })) && !(await GoogleAdPerformance.count({ where: { adAccountId: account.id } }))) {
    throw new AppError("No search-term or ad performance data has been synced for this account yet. Run a sync first - it needs a campaign that has been running and collecting clicks.", 400, 'NO_DATA');
  }
  const calls = await callsFor(account);
  let live = null;
  try {
    live = await fetchLiveTargeting(calls.post);
  } catch (err) {
    if (isGoogleRevokedTokenError(err)) { await account.update({ status: 'revoked' }); throw new AppError('Google Ads access was revoked for this account. Reconnect it to continue.', 401, 'GOOGLE_AUTH_REVOKED'); }
    console.error('[googleIntelligence] could not read live keywords:', describeError(err));
  }
  const { adGroups, terms } = await loadAnalysisInput(organizationId, account, live);
  const ctx = await buildAnalysisContext(organizationId, adGroups, live !== null);
  const result = engine.buildProposals({ terms, adGroups, ctx });
  const assetRows = (await loadAssetRows(account)).filter((r) => adGroups.has(r.adGroupRef));
  await addCopyProposals({ organizationId, proposals: result.proposals, adGroups, assetRows, ctx, intentLabelFor: (ag) => (ag.intent ? INTENTS[ag.intent]?.label : null) });
  const saved = await saveProposals({ organizationId, account, proposals: result.proposals });
  const byType = {};
  for (const p of result.proposals) byType[p.type] = (byType[p.type] || 0) + 1;
  return { ...saved, proposals: byType, withheld: result.withheld.length, withheldDetail: result.withheld.slice(0, 20), summary: result.summary, liveTargetingRead: live !== null };
};

const listProposals = async (organizationId, userId, { adAccountId, status, type }) => {
  await assertMembership(organizationId, userId);
  const where = { organizationId, ...(adAccountId ? { adAccountId } : {}), ...(type ? { type } : {}) };
  if (status) where.status = status;
  else where.status = { [Op.in]: ['proposed', 'failed'] };
  const rows = await GoogleSearchTermProposal.findAll({
    where,
    include: [{ model: GoogleAdGroup, as: 'adGroup', attributes: ['id', 'name'] }, { model: GoogleCampaign, as: 'campaign', attributes: ['id', 'name'] }],
    order: [['updatedAt', 'DESC']],
  });
  const counts = {};
  for (const r of await GoogleSearchTermProposal.findAll({ where: { organizationId, ...(adAccountId ? { adAccountId } : {}) }, attributes: ['status', 'type'] })) counts[r.status] = (counts[r.status] || 0) + 1;
  return { proposals: rows, counts };
};

const loadProposal = async (organizationId, proposalId) => {
  const p = await GoogleSearchTermProposal.findOne({ where: { id: proposalId, organizationId }, include: [{ model: GoogleCampaign, as: 'campaign' }, { model: GoogleAdGroup, as: 'adGroup' }] });
  if (!p) throw new AppError('Proposal not found.', 404, 'NOT_FOUND');
  return p;
};

const dismissProposal = async (organizationId, userId, proposalId) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const p = await loadProposal(organizationId, proposalId);
  if (p.status === 'applied') throw new AppError('This was already applied to the campaign.', 400, 'VALIDATION_ERROR');
  await p.update({ status: 'dismissed', decidedByUserId: userId, decidedAt: new Date() });
  return p;
};

const refuse = async (p, status, message) => {
  await p.update({ status, error: message });
  throw new AppError(message, 400, 'VALIDATION_ERROR');
};

// Applies one approved proposal to the LIVE campaign - after checking it again against what is live right now.
const applyProposal = async (organizationId, userId, proposalId) => {
  await assertMembership(organizationId, userId, OWNER_ROLE);
  const p = await loadProposal(organizationId, proposalId);
  if (p.status !== 'proposed' && p.status !== 'failed') throw new AppError(`This proposal is ${p.status} and can't be applied.`, 400, 'VALIDATION_ERROR');
  if (p.type !== 'ADD_KEYWORD' && p.type !== 'ADD_NEGATIVE') throw new AppError('Ad copy and landing page findings are advice - there is no automatic change to make. Edit the ads or the page yourself, then dismiss this.', 400, 'VALIDATION_ERROR');
  if (p.payload.appliable === false) throw new AppError(p.payload.warnings?.[0] || 'This proposal cannot be applied automatically.', 400, 'VALIDATION_ERROR');

  const account = await loadAccount(organizationId, p.adAccountId);
  const { text, matchType, googleAdGroupId } = p.payload;
  const calls = await callsFor(account).catch((err) => { throw new AppError(`Couldn't reach Google Ads: ${describeError(err)}`, 502, 'GOOGLE_API_ERROR'); });

  // What is live RIGHT NOW. If it can't be read, nothing is applied - safety checks that can't run are not skipped.
  let live;
  try {
    live = await fetchLiveTargeting(calls.post);
  } catch (err) {
    await guarded(account, async () => { throw err; });
  }
  const positives = live.keywords.get(String(googleAdGroupId)) || [];
  const negatives = [...(live.negatives.get(String(googleAdGroupId)) || []), ...(live.campaignNegatives.get(String(p.campaign?.googleCampaignId)) || [])];
  const adGroupRN = `customers/${calls.customerId}/adGroups/${googleAdGroupId}`;
  const asNeg = (n) => ({ tokens: tokens(n.text), matchType: n.matchType === 'EXACT' ? 'EXACT' : n.matchType === 'BROAD' ? 'BROAD' : 'PHRASE' });

  let operation;
  if (p.type === 'ADD_KEYWORD') {
    if (positives.some((k) => norm(k.text) === norm(text) && k.matchType === matchType)) return markStale(p, 'This keyword has since been added to the ad group.');
    const blocker = negatives.map(asNeg).find((n) => wouldBlock(n, tokens(text)));
    if (blocker) await refuse(p, 'failed', 'A negative keyword in this ad group or campaign would block it, so it could never show. Remove that negative first.');
    const businessContext = await buildContext(organizationId).catch(() => null);
    const v = vetKeyword({ text, matchType, source: 'search_terms' }, { corpus: buildCorpus(businessSelfText(businessContext)), smartBidding: true });
    if (!v.keep) await refuse(p, 'failed', `This keyword no longer passes the checks: ${v.reasons.join(' ')}`);
    operation = { create: { adGroup: adGroupRN, status: 'ENABLED', keyword: { text, matchType } } };
  } else {
    const blocked = positives.find((k) => wouldBlock({ tokens: tokens(text), matchType: 'EXACT' }, tokens(k.text)));
    if (blocked) await refuse(p, 'failed', `This negative would block your keyword "${blocked.text}" in this ad group.`);
    if (negatives.map(asNeg).some((n) => wouldBlock(n, tokens(text)))) return markStale(p, 'This search is already blocked by a negative keyword.');
    // converted since? read it fresh - the data behind the proposal may be days old
    const w = windowDates(new Date());
    const fresh = await guarded(account, () => calls.post({ query: `SELECT metrics.conversions, metrics.clicks FROM search_term_view WHERE search_term_view.search_term = '${gaqlString(text)}' AND ad_group.id = ${Number(googleAdGroupId)} AND segments.date BETWEEN '${w.from}' AND '${w.to}'` }));
    const conv = (fresh.results || []).reduce((n, r) => n + num(r.metrics?.conversions), 0);
    if (conv > 0) return markStale(p, `This search has converted ${Math.round(conv * 100) / 100} time(s) since the proposal was made, so blocking it would lose business.`);
    operation = { create: { adGroup: adGroupRN, status: 'ENABLED', negative: true, keyword: { text, matchType: 'EXACT' } } };
  }

  try {
    const res = await guarded(account, () => calls.mutate('adGroupCriteria', [operation]));
    await p.update({ status: 'applied', appliedResource: res.results?.[0]?.resourceName || null, error: null, decidedByUserId: userId, decidedAt: new Date() });
    return p;
  } catch (err) {
    await p.update({ status: 'failed', error: err.message });
    throw err;
  }
};

const markStale = async (p, message) => {
  await p.update({ status: 'stale', error: message });
  throw new AppError(message, 409, 'CONFLICT');
};

// ------------------------------------------------------------------ read views

const getOverview = async (organizationId, userId, { adAccountId }) => {
  await assertMembership(organizationId, userId);
  const account = await loadAccount(organizationId, adAccountId);
  const { adGroups, terms } = await loadAnalysisInput(organizationId, account, null);
  const summary = engine.summarize({ terms, adGroups });
  const lastSyncedAt = await GoogleSearchTerm.max('syncedAt', { where: { adAccountId: account.id } });
  const classed = terms.map((t) => ({ ...t, class: engine.classifyTerm(t, engine.adGroupBaseline(adGroups.get(t.adGroupRef)).cpa), adGroupName: adGroups.get(t.adGroupRef).name }));
  const view = (t) => ({ term: t.term, adGroupName: t.adGroupName, status: t.status, ...engine.termEvidence(t, adGroups.get(t.adGroupRef), WINDOW_DAYS), class: t.class });
  return {
    hasData: terms.length > 0,
    windowDays: WINDOW_DAYS,
    lastSyncedAt,
    summary,
    coveragePerAdGroup: [...adGroups.values()].map((g) => ({ adGroupRef: g.ref, name: g.name, clicks: g.adPerformance.clicks, coverage: summary.coveragePerAdGroup[g.ref] ?? null })),
    topWinners: classed.filter((t) => t.class === 'WINNER').sort((a, b) => b.conversions - a.conversions).slice(0, 10).map(view),
    topWaste: classed.filter((t) => t.class === 'WASTE').sort((a, b) => b.cost - a.cost).slice(0, 10).map(view),
    note: 'Google withholds the search terms behind part of your traffic, so these figures cover only the searches it reports. Coverage shows how much that is.',
  };
};

const listSearchTerms = async (organizationId, userId, { adAccountId, cls, limit = 100 }) => {
  await assertMembership(organizationId, userId);
  const account = await loadAccount(organizationId, adAccountId);
  const { adGroups, terms } = await loadAnalysisInput(organizationId, account, null);
  const rows = terms.map((t) => { const ag = adGroups.get(t.adGroupRef); return { term: t.term, adGroupName: ag.name, status: t.status, ...engine.termEvidence(t, ag, WINDOW_DAYS), class: engine.classifyTerm(t, engine.adGroupBaseline(ag).cpa) }; });
  return { terms: rows.filter((r) => !cls || r.class === cls).sort((a, b) => b.cost - a.cost).slice(0, Math.min(Number(limit) || 100, 500)) };
};

// Per-ad performance, the ad that is winning INSIDE each ad group, headline/description results with Google's own labels, and landing pages.
const getCreativeIntelligence = async (organizationId, userId, { adAccountId }) => {
  await assertMembership(organizationId, userId);
  const account = await loadAccount(organizationId, adAccountId);
  const perf = await GoogleAdPerformance.findAll({ where: { adAccountId: account.id, windowDays: WINDOW_DAYS }, include: [{ model: GoogleAd, as: 'ad', include: [{ model: GoogleAdGroup, as: 'adGroup', attributes: ['id', 'name'] }] }] });
  const adRows = perf.filter((p) => p.ad?.adGroup).map((p) => ({ googleAdRef: p.googleAdRef, adName: p.ad.name, adGroupRef: p.ad.adGroup.id, adGroupName: p.ad.adGroup.name, impressions: num(p.impressions), clicks: num(p.clicks), cost: num(p.cost), conversions: num(p.conversions), conversionsValue: num(p.conversionsValue) }));
  const assetRows = await loadAssetRows(account);
  const businessContext = await buildContext(organizationId).catch(() => null);
  const brandNames = buildIntentContext(businessContext).brandNames || [];
  const aggregated = assets.aggregateAssets(assetRows);
  return {
    windowDays: WINDOW_DAYS,
    adComparisons: assets.compareAdsWithinGroups(adRows),
    headlines: aggregated.filter((a) => a.fieldType === 'HEADLINE').slice(0, 30),
    descriptions: aggregated.filter((a) => a.fieldType === 'DESCRIPTION').slice(0, 15),
    patterns: assets.featurePatterns(assetRows, { brandNames }),
    patternCaveat: assets.PATTERN_CAVEAT,
    note: 'Asset figures are per ad-and-asset pairing and are not additive - one impression shows several assets at once. Use them to compare assets, not to total them.',
  };
};

// A fresh pull of structure and reporting for the account (the usual sync is once a day).
const syncReportingNow = async (organizationId, userId, { adAccountId }) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const account = await loadAccount(organizationId, adAccountId);
  const calls = await callsFor(account);
  const result = await guarded(account, () => syncGranularReporting({ post: calls.post, account, force: true }));
  return result;
};

module.exports = {
  fetchLiveTargeting, loadAnalysisInput, generateProposals, listProposals, applyProposal, dismissProposal,
  getOverview, listSearchTerms, getCreativeIntelligence, syncReportingNow, gaqlString, callsFor, loadAccount, guarded,
};
