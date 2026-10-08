// The learning loop, end to end:
//
//   real performance -> LEARNINGS (what worked, what failed, how well each has held up) -> guidance for the NEXT campaign (and a record of exactly what it was given)
//   -> that campaign's real performance, compared fairly with the ones before it -> the verdict feeds back into the learnings it followed
//
// Two things make this a loop rather than a pile of reports: every campaign RECORDS which learnings it was given, and every launched campaign is MEASURED against its predecessors,
// with the result flowing back so a learning that keeps failing loses standing. Nothing here claims causation - see learningLedger and campaignAssessment for how evidence is graded.
//
// Measurement is built for Google, where campaign performance can be read by date. Meta campaigns learn and apply learnings and record provenance, but are not yet assessed: the
// platform stores Meta insights as windowed snapshots, not daily rows, so the first 14 serving days cannot be compared honestly.

const { Op } = require('sequelize');
const AppError = require('../errors/AppError');
const {
  GoogleAdAccount, GoogleCampaign, GoogleCampaignDraft, CampaignDraft, MetaCampaign, MarketingLearning, LearningApplication, CampaignAssessment,
} = require('../models');
const { assertMembership } = require('./organizationAccess.service');
const { buildContext } = require('./businessBrain.service');
const { businessSelfText } = require('./googleNegativeKeywords.service');
const { buildIntentContext } = require('./googleIntent.service');
const { searchAll } = require('./googleReportingSync.service');
const googleCreative = require('./googleCreativeIntelligence.service');
const metaCreative = require('./creativeDna.service');
const googleIntel = require('./googleIntelligence.service');
const metaDaily = require('./metaDailySync.service');
const ledger = require('./learningLedger.service');
const assess = require('./campaignAssessment.service');
const organicDna = require('./contentDna/analyze');

const EDITOR_ROLES = ['owner', 'admin', 'editor'];
const GOOGLE_DRAFT = 'google_campaign_draft';
const META_DRAFT = 'meta_campaign_draft';
const num = (v) => Number(v || 0);
const plain = (row) => (row && row.get ? row.get({ plain: true }) : row);
const today = () => new Date().toISOString().slice(0, 10);

const LEDGER_FIELDS = ['claim', 'scope', 'evidence', 'status', 'kind', 'observations', 'replications', 'contradictions', 'appliedCount', 'betterCount', 'worseCount', 'lastBasisKey', 'lastObservedAt'];
const pickFields = (row) => Object.fromEntries(LEDGER_FIELDS.map((k) => [k, row[k]]));

// ------------------------------------------------------------------ the ledger

// Folds observations into the ledger. An observation counts once per independent 30-day window; a learning nobody re-observed for long enough is retired.
const foldObservations = async (organizationId, observations, now = new Date()) => {
  const existing = await MarketingLearning.findAll({ where: { organizationId } });
  const byKey = new Map(existing.map((e) => [e.dedupeKey, e]));
  const counts = { created: 0, replicated: 0, contradicted: 0, refreshed: 0, retired: 0 };
  const touched = new Set();
  for (const obs of observations) {
    const key = ledger.dedupeKey(obs);
    if (touched.has(key)) continue; // the same learning twice in one run is one observation
    touched.add(key);
    const row = byKey.get(key);
    const merged = ledger.mergeObservation(row ? plain(row) : null, obs, { now });
    counts[merged.change] += 1;
    if (row) await row.update(pickFields(merged));
    else byKey.set(key, await MarketingLearning.create({ organizationId, platform: merged.platform, source: merged.source, dimension: merged.dimension, value: merged.value, dedupeKey: merged.dedupeKey, firstObservedAt: merged.firstObservedAt, ...pickFields(merged) }));
  }
  // a learning nobody has re-observed for long enough is retired - evidence goes stale
  for (const row of byKey.values()) {
    if (touched.has(row.dedupeKey)) continue;
    const status = ledger.deriveStatus(plain(row), now);
    if (status !== row.status) {
      if (status === 'retired') counts.retired += 1;
      await row.update({ status });
    }
  }
  return { ...counts, total: byKey.size };
};

// Re-reads what the real campaigns show and folds it into the ledger. Safe to run as often as you like: an observation counts once per independent 30-day window.
const refreshLedger = async (organizationId, userId, { now = new Date() } = {}) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const observations = [];
  const sources = {};
  const run = async (name, fn) => {
    try {
      const r = await fn();
      sources[name] = r.note || 'ok';
      observations.push(...r.observations);
    } catch (err) {
      sources[name] = `unavailable: ${err.message}`;
    }
  };

  await run('google_dna', async () => {
    const computed = await googleCreative.computeAttributeStats(organizationId, userId);
    return { observations: ledger.fromGoogleDna(computed), note: computed.sufficientData ? 'ok' : computed.reason || 'not enough per-ad data yet' };
  });

  const accounts = await GoogleAdAccount.unscoped().findAll({ where: { organizationId, status: 'connected' } });
  const businessContext = accounts.length ? await buildContext(organizationId).catch(() => null) : null;
  const intentCtx = buildIntentContext(businessContext);
  await run('google_asset_pattern', async () => {
    const seen = new Set();
    const patterns = [];
    for (const a of accounts) {
      for (const p of (await googleIntel.getCreativeIntelligence(organizationId, userId, { adAccountId: a.id })).patterns) {
        const k = `${p.fieldType}|${p.feature}`;
        if (!seen.has(k)) { seen.add(k); patterns.push(p); }
      }
    }
    return { observations: ledger.fromAssetPatterns(patterns), note: patterns.length ? 'ok' : 'no clear copy patterns yet' };
  });
  await run('google_search_word', async () => {
    const terms = [];
    for (const a of accounts) terms.push(...(await googleIntel.loadAnalysisInput(organizationId, a, null)).terms);
    const r = ledger.fromSearchWords({ terms, businessText: businessSelfText(businessContext), brandNames: intentCtx.brandNames || [], competitorNames: intentCtx.competitorNames || [] });
    return { observations: r.observations, note: r.reason || 'ok' };
  });
  await run('meta_dna', async () => {
    const computed = await metaCreative.computeAttributeStats(organizationId, userId);
    return { observations: ledger.fromMetaDna(computed), note: computed.sufficientData ? 'ok' : 'not enough per-ad data yet' };
  });

  await run('organic_dna', async () => {
    const analysis = await organicDna.analyseOrg(organizationId, { now });
    return { observations: analysis.observations, note: analysis.sufficientData ? 'ok' : analysis.reason };
  });

  return { ...(await foldObservations(organizationId, observations, now)), sources };
};

// Folds only what the brand's own published posts show into the ledger (the Content DNA refresh uses this; the daily refresh above does it too).
const refreshOrganic = async (organizationId, { now = new Date() } = {}) => {
  const analysis = await organicDna.analyseOrg(organizationId, { now });
  return { ...(await foldObservations(organizationId, analysis.observations, now)), note: analysis.sufficientData ? 'ok' : analysis.reason };
};

const STATUS_ORDER = { confirmed: 0, supported: 1, hypothesis: 2, contradicted: 3, retired: 4 };
const listLearnings = async (organizationId, userId, { platform, status, kind } = {}) => {
  await assertMembership(organizationId, userId);
  const rows = await MarketingLearning.findAll({ where: { organizationId, ...(platform ? { platform } : {}), ...(status ? { status } : {}), ...(kind ? { kind } : {}) }, order: [['lastObservedAt', 'DESC']] });
  return { learnings: rows.sort((a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status]) };
};

// ------------------------------------------------------- guidance + provenance

// The guidance the next campaign is given, and exactly which learnings it contains.
const getLearningContext = async (organizationId, platform) => {
  const rows = await MarketingLearning.findAll({ where: { organizationId, platform } });
  return ledger.buildLearningContext(rows.map(plain), platform);
};

// Guidance text for generators that have no draft to record provenance against (captions, hooks, planners, ad copy, anomaly advice).
// Prefers the ledger; falls back to the older per-platform text so nothing regresses while a ledger is still empty.
const getGuidanceText = async (organizationId, platform) => {
  try {
    const ctx = await getLearningContext(organizationId, platform);
    if (ctx.text) return ctx.text;
  } catch (err) {
    // fall through to the older source
  }
  const source = platform === 'google' ? googleCreative : metaCreative;
  return source.getLatestDnaContext(organizationId).catch(() => null);
};

// Records what a campaign was given. Without this nothing could ever be measured.
const recordApplications = async ({ organizationId, platform, targetType, targetId, selections }) => {
  for (const s of selections || []) {
    await LearningApplication.findOrCreate({ where: { learningId: s.learningId, targetType, targetId }, defaults: { organizationId, platform, mode: s.mode, statusAtTime: s.status } });
  }
  return (selections || []).length;
};

const getApplications = async (organizationId, userId, { targetType, targetId }) => {
  await assertMembership(organizationId, userId);
  const rows = await LearningApplication.findAll({ where: { organizationId, targetType, targetId }, include: [{ model: MarketingLearning, as: 'learning' }], order: [['id', 'ASC']] });
  return { applications: rows.map((a) => ({ mode: a.mode, statusAtTime: a.statusAtTime, learning: { id: a.learning.id, claim: a.learning.claim, status: a.learning.status, kind: a.learning.kind, source: a.learning.source, experimentId: a.learning.source === 'experiment' ? a.learning.evidence?.experimentId || null : null } })) };
};

// -------------------------------------------------------------------- measuring

const campaignIdOf = (resourceName) => String(resourceName || '').split('/').pop();

const fetchDaily = async (post, googleCampaignId) => {
  const to = today();
  const from = assess.addDays(to, -assess.THRESHOLDS.LOOKBACK_DAYS);
  const results = await searchAll(post, `SELECT segments.date, metrics.impressions, metrics.clicks, metrics.cost_micros, metrics.conversions, metrics.conversions_value FROM campaign WHERE campaign.id = ${Number(googleCampaignId)} AND segments.date BETWEEN '${from}' AND '${to}'`);
  return assess.parseDailyRows(results);
};

// Applies a decided verdict to the learnings the campaign was given - exactly once.
const feedBackToLearnings = async (assessment) => {
  if (assessment.learningsUpdatedAt || !['BETTER', 'WORSE', 'SIMILAR'].includes(assessment.verdict)) return 0;
  const apps = await LearningApplication.findAll({ where: { targetType: assessment.targetType, targetId: assessment.targetId }, include: [{ model: MarketingLearning, as: 'learning' }] });
  for (const a of apps) {
    const next = ledger.applyAssessment(plain(a.learning), assessment.verdict);
    await a.learning.update({ appliedCount: next.appliedCount, betterCount: next.betterCount, worseCount: next.worseCount, status: next.status });
  }
  await assessment.update({ learningsUpdatedAt: new Date() });
  return apps.length;
};

// Compares each launched Google campaign's first 14 serving days with the account's earlier campaigns' first 14 days, saves the verdict, and feeds it back to the learnings that
// campaign followed. A decided verdict is final; pending and inconclusive ones are re-evaluated each time (conversions arrive late, baselines mature).
const assessGoogleCampaigns = async (organizationId, userId, { adAccountId } = {}) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const drafts = await GoogleCampaignDraft.findAll({ where: { organizationId, status: { [Op.in]: ['approved', 'approved_needs_attention'] }, googleCampaignId: { [Op.ne]: null }, ...(adAccountId ? { adAccountId } : {}) }, order: [['approvedAt', 'ASC']] });
  const goalByCampaign = new Map(drafts.map((d) => [campaignIdOf(d.googleCampaignId), d.businessGoal]));
  const results = [];
  const callsByAccount = new Map();
  const dailyCache = new Map();

  for (const draft of drafts) {
    const existing = await CampaignAssessment.findOne({ where: { targetType: GOOGLE_DRAFT, targetId: draft.id, windowDays: assess.THRESHOLDS.WINDOW_DAYS } });
    if (existing && ['BETTER', 'WORSE', 'SIMILAR'].includes(existing.verdict)) { results.push({ draftId: draft.id, verdict: existing.verdict, reused: true }); continue; }

    const account = await googleIntel.loadAccount(organizationId, draft.adAccountId);
    if (!callsByAccount.has(account.id)) callsByAccount.set(account.id, await googleIntel.callsFor(account));
    const { post } = callsByAccount.get(account.id);
    // one read per campaign per run - a failure is cached too, so an unreadable campaign isn't retried for every draft
    const daily = (id) => {
      const key = `${account.id}:${id}`;
      if (!dailyCache.has(key)) dailyCache.set(key, fetchDaily(post, id));
      return dailyCache.get(key);
    };
    let judged;
    try {
      const targetId = campaignIdOf(draft.googleCampaignId);
      const targetDays = await googleIntel.guarded(account, () => daily(targetId));
      const campaign = { ...assess.windowMetrics(targetDays, assess.THRESHOLDS.WINDOW_DAYS, today()) };
      campaign.firstServing = campaign.start;
      // the account's other campaigns of the same type are the baseline candidates
      const others = await GoogleCampaign.findAll({ where: { adAccountId: account.id, advertisingChannelType: draft.advertisingChannelType, googleCampaignId: { [Op.ne]: targetId } }, order: [['createdAt', 'DESC']], limit: 12 });
      const candidates = [];
      const unreadable = [];
      for (const o of others) {
        let days;
        try {
          days = await googleIntel.guarded(account, () => daily(o.googleCampaignId));
        } catch (err) {
          // One earlier campaign that can't be read is left out of the baseline (and the verdict says so) - it must not stop every other campaign being assessed.
          // A revoked token is different: every read would fail, so that aborts rather than quietly emptying the baseline.
          if (err.code === 'GOOGLE_AUTH_REVOKED') throw err;
          unreadable.push({ id: o.googleCampaignId, reason: "its performance couldn't be read from Google" });
          continue;
        }
        const m = assess.windowMetrics(days, assess.THRESHOLDS.WINDOW_DAYS, today());
        candidates.push({ id: o.googleCampaignId, name: o.name, firstServing: m.start, goal: goalByCampaign.get(String(o.googleCampaignId)) || null, metrics: m });
      }
      const picked = campaign.start ? assess.selectBaselines({ candidates, campaign, goal: draft.businessGoal }) : { used: [], excluded: [], goalUnknownCount: 0 };
      const verdict = assess.judge({ goal: draft.businessGoal, campaign, baselines: picked.used.map((c) => c.metrics), goalUnknownCount: picked.goalUnknownCount });
      judged = { ...verdict, campaignWindow: { start: campaign.start, end: campaign.end, impressions: campaign.impressions, clicks: campaign.clicks, cost: Math.round(campaign.cost * 100) / 100, conversions: Math.round(campaign.conversions * 100) / 100, value: Math.round(campaign.value * 100) / 100 }, baselineCampaigns: picked.used.map((c) => ({ id: c.id, name: c.name, goalKnown: !!c.goal, start: c.metrics.start })), excluded: [...picked.excluded, ...unreadable] };
    } catch (err) {
      results.push({ draftId: draft.id, error: err.message });
      continue;
    }
    const applied = await LearningApplication.count({ where: { targetType: GOOGLE_DRAFT, targetId: draft.id } });
    const fields = { organizationId, platform: 'google', targetType: GOOGLE_DRAFT, targetId: draft.id, campaignResource: draft.googleCampaignId, goal: draft.businessGoal, windowDays: assess.THRESHOLDS.WINDOW_DAYS, metric: judged.metric || null, verdict: judged.verdict, z: judged.z ?? null, detail: judged, learningsApplied: applied, assessedAt: new Date() };
    const row = existing ? await existing.update(fields) : await CampaignAssessment.create(fields);
    const updated = await feedBackToLearnings(row);
    results.push({ draftId: draft.id, verdict: row.verdict, learningsUpdated: updated });
  }
  return { assessed: results };
};

// ---------------------------------------------------------------- Meta: measuring

// The same fair comparison as Google (first 14 serving days vs the account's earlier campaigns), read from the daily rows the Meta sync now keeps.
// Only sales, leads and traffic campaigns are judged: awareness and engagement have no result this method can compare honestly.
const assessMetaCampaigns = async (organizationId, userId, { adAccountId } = {}) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const drafts = await CampaignDraft.findAll({ where: { organizationId, status: 'created', metaCampaignId: { [Op.ne]: null }, ...(adAccountId ? { adAccountId } : {}) }, order: [['approvedAt', 'ASC']] });
  const results = [];
  for (const draft of drafts) {
    const existing = await CampaignAssessment.findOne({ where: { targetType: META_DRAFT, targetId: draft.id, windowDays: assess.THRESHOLDS.WINDOW_DAYS } });
    if (existing && ['BETTER', 'WORSE', 'SIMILAR'].includes(existing.verdict)) { results.push({ draftId: draft.id, verdict: existing.verdict, reused: true }); continue; }
    try {
      const goal = metaDaily.goalFromObjective(draft.objective);
      let judged;
      const campaignRow = await MetaCampaign.findOne({ where: { adAccountId: draft.adAccountId, metaCampaignId: String(draft.metaCampaignId) } });
      if (!goal) {
        judged = { goal: null, verdict: 'INCONCLUSIVE', reasons: ['Awareness, engagement and app campaigns have no result (sales, leads or clicks) that can be compared fairly, so they are not judged.'], caveats: assess.CAVEATS || [] };
      } else if (!campaignRow) {
        judged = { goal, verdict: 'PENDING', reasons: ['The campaign has not been synced from Meta yet.'], caveats: assess.CAVEATS || [] };
      } else {
        const campaign = assess.windowMetrics(await metaDaily.loadDaily(campaignRow.id, goal), assess.THRESHOLDS.WINDOW_DAYS, today());
        campaign.firstServing = campaign.start;
        const others = await MetaCampaign.findAll({ where: { adAccountId: draft.adAccountId, id: { [Op.ne]: campaignRow.id } }, order: [['createdAt', 'DESC']], limit: 12 });
        const candidates = [];
        for (const o of others) {
          const m = assess.windowMetrics(await metaDaily.loadDaily(o.id, goal), assess.THRESHOLDS.WINDOW_DAYS, today());
          candidates.push({ id: o.metaCampaignId, name: o.name, firstServing: m.start, goal: metaDaily.goalFromObjective(o.objective) || o.objective || null, metrics: m });
        }
        const picked = campaign.start ? assess.selectBaselines({ candidates, campaign, goal }) : { used: [], excluded: [], goalUnknownCount: 0 };
        const verdict = assess.judge({ goal, campaign, baselines: picked.used.map((c) => c.metrics), goalUnknownCount: picked.goalUnknownCount });
        judged = { ...verdict, campaignWindow: { start: campaign.start, end: campaign.end, impressions: campaign.impressions, clicks: campaign.clicks, cost: Math.round(campaign.cost * 100) / 100, conversions: Math.round(campaign.conversions * 100) / 100, value: Math.round(campaign.value * 100) / 100 }, baselineCampaigns: picked.used.map((c) => ({ id: c.id, name: c.name, goalKnown: !!c.goal, start: c.metrics.start })), excluded: picked.excluded };
      }
      const applied = await LearningApplication.count({ where: { targetType: META_DRAFT, targetId: draft.id } });
      const fields = { organizationId, platform: 'meta', targetType: META_DRAFT, targetId: draft.id, campaignResource: String(draft.metaCampaignId), goal, windowDays: assess.THRESHOLDS.WINDOW_DAYS, metric: judged.metric || null, verdict: judged.verdict, z: judged.z ?? null, detail: judged, learningsApplied: applied, assessedAt: new Date() };
      const row = existing ? await existing.update(fields) : await CampaignAssessment.create(fields);
      const updated = await feedBackToLearnings(row);
      results.push({ draftId: draft.id, verdict: row.verdict, learningsUpdated: updated });
    } catch (err) {
      results.push({ draftId: draft.id, error: err.message });
    }
  }
  return { assessed: results };
};

// ------------------------------------------------------------------ the scorecard

const tally = (rows) => {
  const t = { n: rows.length, better: 0, worse: 0, similar: 0 };
  for (const r of rows) t[r.verdict.toLowerCase()] += 1;
  return t;
};

// Is the loop actually working? Answered with counts and honest limits - and nothing at all until there is enough to say.
const getScorecard = async (organizationId, userId) => {
  await assertMembership(organizationId, userId);
  const rows = await CampaignAssessment.findAll({ where: { organizationId }, order: [['createdAt', 'ASC']] });
  const gDrafts = rows.length ? await GoogleCampaignDraft.findAll({ where: { id: rows.filter((r) => r.targetType === GOOGLE_DRAFT).map((r) => r.targetId) }, attributes: ['id', 'name'] }) : [];
  const mDrafts = rows.length ? await CampaignDraft.findAll({ where: { id: rows.filter((r) => r.targetType === META_DRAFT).map((r) => r.targetId) }, attributes: ['id', 'name'] }) : [];
  const nameOf = new Map([...gDrafts.map((d) => [`${GOOGLE_DRAFT}:${d.id}`, d.name]), ...mDrafts.map((d) => [`${META_DRAFT}:${d.id}`, d.name])]);
  const decided = rows.filter((r) => ['BETTER', 'WORSE', 'SIMILAR'].includes(r.verdict));
  const withL = tally(decided.filter((r) => r.learningsApplied > 0));
  const withoutL = tally(decided.filter((r) => r.learningsApplied === 0));
  const all = tally(decided);
  const statements = [];
  if (decided.length < 3) statements.push(`Too early to say whether the loop is working: ${decided.length} campaign${decided.length === 1 ? ' has' : 's have'} a decided result, and at least 3 are needed before any trend means anything.`);
  else statements.push(`Of ${all.n} campaigns with a decided result, ${all.better} beat their baseline, ${all.similar} were similar and ${all.worse} did worse.`);
  if (withL.n >= 3 && withoutL.n >= 3) statements.push(`Campaigns built with learnings: ${withL.better} better, ${withL.similar} similar, ${withL.worse} worse (of ${withL.n}). Without: ${withoutL.better} better, ${withoutL.similar} similar, ${withoutL.worse} worse (of ${withoutL.n}). This is not a controlled experiment - other things changed between campaigns.`);
  else statements.push(`Too few campaigns to compare the ones built with learnings (${withL.n}) against those without (${withoutL.n}) - at least 3 of each are needed.`);
  const learnings = await MarketingLearning.findAll({ where: { organizationId }, attributes: ['status', 'kind', 'platform'] });
  const ledgerCounts = {};
  for (const l of learnings) ledgerCounts[l.status] = (ledgerCounts[l.status] || 0) + 1;
  return {
    statements,
    campaigns: { assessed: rows.length, pending: rows.filter((r) => r.verdict === 'PENDING').length, inconclusive: rows.filter((r) => r.verdict === 'INCONCLUSIVE').length, ...all },
    withLearnings: withL,
    withoutLearnings: withoutL,
    ledger: ledgerCounts,
    assessments: rows.map((r) => ({ id: r.id, targetType: r.targetType, targetId: r.targetId, name: nameOf.get(`${r.targetType}:${r.targetId}`) || `Campaign ${r.targetId}`, goal: r.goal, verdict: r.verdict, metric: r.metric, z: r.z == null ? null : Number(r.z), learningsApplied: r.learningsApplied, reasons: r.detail?.reasons || [], caveats: r.detail?.caveats || [], campaignWindow: r.detail?.campaignWindow || null, baselineCampaigns: r.detail?.baselineCampaigns || [], assessedAt: r.assessedAt })),
  };
};

module.exports = { foldObservations, refreshLedger, refreshOrganic, listLearnings, getLearningContext, getGuidanceText, recordApplications, getApplications, assessGoogleCampaigns, assessMetaCampaigns, getScorecard, GOOGLE_DRAFT, META_DRAFT };
