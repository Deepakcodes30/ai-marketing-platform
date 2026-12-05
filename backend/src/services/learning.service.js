// The learning loop, end to end:
//
//   real performance -> LEARNINGS (what worked, what failed, how well each has held up) -> guidance for the NEXT campaign (and a record of exactly what it was given)
//   -> that campaign's real performance, compared fairly with the ones before it -> the verdict feeds back into the learnings it followed
//
// Two things make this a loop rather than a pile of reports: every campaign RECORDS which learnings it was given, and every launched campaign is MEASURED against its predecessors,
// with the result flowing back so a learning that keeps failing loses standing. Nothing here claims causation - see learningLedger and campaignAssessment for how evidence is graded.
//
// Measurement works the same way on both platforms: a launched campaign's first 14 serving days are compared with the account's earlier campaigns (assessGoogleCampaigns,
// assessMetaCampaigns), and both run in the daily learning refresh. Meta reads the daily rows its sync keeps; only sales, leads and traffic campaigns are judged, because
// awareness and engagement have no result this method can compare honestly.

const { Op } = require('sequelize');
const AppError = require('../errors/AppError');
const {
  sequelize, GoogleAdAccount, GoogleCampaign, GoogleCampaignDraft, CampaignDraft, MetaCampaign, MarketingLearning, LearningApplication, LearningProvenance, CampaignAssessment,
} = require('../models');
const { assertMembership } = require('./organizationAccess.service');
const businessBrain = require('./businessBrain.service');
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
// `frozenSources`: sources that could NOT be read this run. Not being able to look is not evidence that a learning stopped being true, so those learnings are not
// aged towards retirement (a source that merely had nothing new to say is different: that does count as "not seen again").
const foldObservations = async (organizationId, observations, now = new Date(), { frozenSources = [] } = {}) => {
  const frozen = new Set(frozenSources);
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
    if (touched.has(row.dedupeKey) || frozen.has(row.source)) continue;
    const status = ledger.deriveStatus(plain(row), now);
    if (status !== row.status) {
      if (status === 'retired') counts.retired += 1;
      await row.update({ status });
    }
  }
  return { ...counts, total: byKey.size };
};

// Re-reads what the real campaigns show and folds it into the ledger. Safe to run as often as you like: an observation counts once per independent 30-day window.
//
// Every source stands alone. Each one ends in exactly one of three outcomes, reported in `outcomes` (and, as plain text kept for older readers, in `sources`):
//   success           it was read and had enough data
//   insufficient_data it was read, but there is not enough yet to say anything
//   unavailable       it could not be read (a database or Google/Meta failure); nothing is concluded from that, and the learnings it produced earlier are left exactly as they were
// The inputs two Google sources share (the connected accounts, the business context) are loaded separately, so a Google failure there marks only the Google sources
// unavailable - Meta and organic learning still refresh.
const refreshLedger = async (organizationId, userId, { now = new Date() } = {}) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const observations = [];
  const sources = {};
  const outcomes = {};
  const run = async (name, fn) => {
    try {
      const r = await fn();
      const note = r.note || 'ok';
      sources[name] = note;
      outcomes[name] = note === 'ok' ? { status: 'success', note: null } : { status: 'insufficient_data', note };
      observations.push(...(r.observations || []));
    } catch (err) {
      sources[name] = `unavailable: ${err.message}`;
      outcomes[name] = { status: 'unavailable', note: err.message };
    }
  };
  // shared inputs: a failure is remembered and raised by the sources that need the input, instead of escaping or being swallowed
  const shared = {};
  const load = async (key, fn) => {
    try { shared[key] = { value: await fn() }; } catch (err) { shared[key] = { error: err }; }
  };
  const need = (key, what) => {
    if (shared[key]?.error) throw new Error(`${what} could not be read (${shared[key].error.message})`);
    return shared[key].value;
  };

  await run('google_dna', async () => {
    const computed = await googleCreative.computeAttributeStats(organizationId, userId);
    return { observations: ledger.fromGoogleDna(computed), note: computed.sufficientData ? 'ok' : computed.reason || 'not enough per-ad data yet' };
  });

  await load('accounts', () => GoogleAdAccount.unscoped().findAll({ where: { organizationId, status: 'connected' } }));
  await load('context', async () => (shared.accounts.value && shared.accounts.value.length ? businessBrain.buildContext(organizationId) : null));
  await run('google_asset_pattern', async () => {
    const accounts = need('accounts', 'The connected Google accounts');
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
    const accounts = need('accounts', 'The connected Google accounts');
    const businessContext = need('context', 'The business context');
    const intentCtx = buildIntentContext(businessContext);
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
    return { observations: analysis.observations, note: analysis.sufficientData ? 'ok' : analysis.reason || 'not enough measured posts yet' };
  });

  const frozenSources = Object.keys(outcomes).filter((k) => outcomes[k].status === 'unavailable');
  return { ...(await foldObservations(organizationId, observations, now, { frozenSources })), sources, outcomes };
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

// ---------------------------------------------------------------- provenance
//
// Records what a campaign was given. Without this nothing could ever be measured, so a failure here must never look like "it was given nothing".
//   * The exact selection (learning ids, modes, status at that moment) is kept in `learning_provenance`, one row per campaign draft, with a status:
//       recorded     every selected learning is written to learning_applications
//       failed       the write did not complete; the selection is kept and the write can be retried (retryProvenance), as often as needed, without a duplicate
//       unavailable  the ledger could not be read when the campaign was built, so it truly was given nothing, and the record says why
//   * The write is all-or-nothing (one transaction), idempotent (unique index + ignore duplicates) and checked afterwards (every selected learning must now exist).
//   * A campaign whose record is not settled is left out of the with/without-learnings comparison, and its verdict is not fed back to learnings until it is.
//   * None of this touches the draft: a failure here never loses, duplicates or rebuilds a campaign.
const TARGET_MODELS = { [GOOGLE_DRAFT]: GoogleCampaignDraft, [META_DRAFT]: CampaignDraft };
const snapshotOf = (selections) => (selections || []).map((x) => ({ learningId: x.learningId, mode: x.mode, status: x.status }));
const shortError = (err) => String((err && err.message) || err || 'unknown error').slice(0, 500);

const provenanceView = (row) => ({
  status: row.status,
  expected: row.expectedCount,
  recorded: row.recordedCount,
  attempts: row.attempts,
  error: row.lastError || null,
  retryable: row.status === 'failed',
  recordedAt: row.recordedAt || null,
});

// All-or-nothing: either every selected learning is written (or already was), or this throws.
const writeApplications = async ({ organizationId, platform, targetType, targetId, snapshot, transaction }) => {
  if (!snapshot.length) return 0;
  await LearningApplication.bulkCreate(
    snapshot.map((x) => ({ organizationId, platform, targetType, targetId, learningId: x.learningId, mode: x.mode, statusAtTime: x.status })),
    { ignoreDuplicates: true, transaction }
  );
  // INSERT IGNORE also hides other refusals (for example a learning deleted since it was read), so count what is really there
  const have = await LearningApplication.count({ where: { organizationId, targetType, targetId, learningId: { [Op.in]: snapshot.map((x) => x.learningId) } }, transaction });
  if (have < snapshot.length) throw new Error(`only ${have} of ${snapshot.length} learnings could be recorded`);
  return have;
};

// Writes the applications and marks the provenance row recorded, in one transaction. Throws on any failure (and then nothing was changed).
const persistProvenance = async ({ organizationId, platform, targetType, targetId, snapshot, skipIfRecorded = false }) => sequelize.transaction(async (transaction) => {
  const existing = await LearningProvenance.findOne({ where: { targetType, targetId }, transaction, lock: transaction.LOCK.UPDATE });
  if (existing && existing.organizationId !== Number(organizationId)) throw new AppError('Campaign not found.', 404, 'NOT_FOUND');
  // a retry that waited for the lock while another retry finished the job has nothing left to do
  if (skipIfRecorded && existing && existing.status === 'recorded') { existing.alreadyRecorded = true; return existing; }
  const recorded = await writeApplications({ organizationId, platform, targetType, targetId, snapshot, transaction });
  const now = new Date();
  const fields = { organizationId, platform, targetType, targetId, status: 'recorded', selections: snapshot, expectedCount: snapshot.length, recordedCount: recorded, lastError: null, lastAttemptAt: now, recordedAt: now };
  if (existing) return existing.update({ ...fields, attempts: existing.attempts + 1 }, { transaction });
  return LearningProvenance.create({ ...fields, attempts: 1 }, { transaction });
});

// After a failed write: keep what was selected, so it can be retried exactly. Never downgrades a record that has since succeeded.
const saveProvenanceState = async ({ organizationId, platform, targetType, targetId, snapshot, status, error }) => {
  const existing = await LearningProvenance.findOne({ where: { targetType, targetId } });
  const fields = { organizationId, platform, targetType, targetId, status, lastError: shortError(error), lastAttemptAt: new Date() };
  if (existing) {
    if (existing.status === 'recorded') return existing;
    return existing.update({ ...fields, attempts: existing.attempts + 1 });
  }
  return LearningProvenance.create({ ...fields, selections: snapshot, expectedCount: snapshot.length, recordedCount: 0, attempts: 1 });
};

// MySQL picks one of two transactions that lock the same rows in opposite order and cancels it; the cancelled one is safe to simply run again (nothing was changed).
const isDeadlock = (err) => !!err && ((err.parent && err.parent.code === 'ER_LOCK_DEADLOCK') || (err.original && err.original.code === 'ER_LOCK_DEADLOCK') || err.code === 'ER_LOCK_DEADLOCK');
const persistWithRetry = async (args, attempts = 3) => {
  for (let i = 1; ; i += 1) {
    try { return await persistProvenance(args); } catch (err) {
      if (!isDeadlock(err) || i >= attempts) throw err;
      await new Promise((r) => setTimeout(r, 20 + Math.floor(Math.random() * 60)));
    }
  }
};

// Called by the campaign builders right after a draft is saved. Never throws: the draft is already safe and must be returned either way.
const recordProvenance = async ({ organizationId, platform, targetType, targetId, selections }) => {
  const snapshot = snapshotOf(selections);
  try {
    return provenanceView(await persistWithRetry({ organizationId, platform, targetType, targetId, snapshot }));
  } catch (err) {
    console.error(`[learning] could not record the learnings used by ${targetType} ${targetId}:`, shortError(err));
    let saved = false;
    try {
      const row = await saveProvenanceState({ organizationId, platform, targetType, targetId, snapshot, status: 'failed', error: err });
      if (row.status === 'recorded') return provenanceView(row); // a parallel attempt got there first
      saved = true;
    } catch (inner) { console.error('[learning] could not keep the selection for a retry either:', shortError(inner)); }
    return { status: 'failed', expected: snapshot.length, recorded: 0, attempts: 1, error: shortError(err), retryable: saved, recordedAt: null };
  }
};

// The ledger could not be read when the campaign was built: it was given nothing, and the record says that is why.
const recordLedgerUnavailable = async ({ organizationId, platform, targetType, targetId, error }) => {
  try {
    return provenanceView(await saveProvenanceState({ organizationId, platform, targetType, targetId, snapshot: [], status: 'unavailable', error }));
  } catch (err) {
    console.error('[learning] could not note that the ledger was unavailable:', shortError(err));
    return { status: 'unavailable', expected: 0, recorded: 0, attempts: 1, error: shortError(error), retryable: false, recordedAt: null };
  }
};

// Kept for callers and tests that only want the write: idempotent and all-or-nothing, returns how many learnings are recorded.
const recordApplications = async ({ organizationId, platform, targetType, targetId, selections }) => sequelize.transaction((transaction) => writeApplications({ organizationId, platform, targetType, targetId, snapshot: snapshotOf(selections), transaction }));

// Retry a failed record. Safe to repeat or run twice at once: the selection is the one kept when the campaign was built, the write is idempotent, and the row is locked.
const retryProvenance = async (organizationId, userId, { targetType, targetId }) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const Target = TARGET_MODELS[targetType];
  const target = Target ? await Target.findOne({ where: { id: targetId, organizationId }, attributes: ['id'] }) : null;
  if (!target) throw new AppError('Campaign not found.', 404, 'NOT_FOUND');
  const row = await LearningProvenance.findOne({ where: { organizationId, targetType, targetId } });
  if (!row) throw new AppError('There is no record of learnings to retry for this campaign.', 404, 'NOT_FOUND');
  if (row.status === 'recorded') return { retried: false, provenance: provenanceView(row) };
  if (row.status === 'unavailable') throw new AppError('The learning ledger could not be read when this campaign was built, so it was built without learnings. There is nothing to record.', 409, 'PROVENANCE_NOT_RETRYABLE');
  try {
    const done = await persistProvenance({ organizationId, platform: row.platform, targetType, targetId, snapshot: row.selections, skipIfRecorded: true });
    return { retried: !done.alreadyRecorded, provenance: provenanceView(done) };
  } catch (err) {
    await saveProvenanceState({ organizationId, platform: row.platform, targetType, targetId, snapshot: row.selections, status: 'failed', error: err }).catch(() => {});
    throw new AppError(`The learnings this campaign used could not be recorded yet (${shortError(err)}). Nothing was lost - try again.`, 503, 'PROVENANCE_RECORD_FAILED');
  }
};

// Used before a campaign is measured: heals a failed record if it can. `resolved` = the record is settled (recorded, or nothing was ever given), so counts can be trusted.
const settleProvenance = async (organizationId, targetType, targetId) => {
  const row = await LearningProvenance.findOne({ where: { organizationId, targetType, targetId } });
  if (!row || row.status !== 'failed') return { resolved: true, status: row ? row.status : 'legacy' };
  try {
    await persistProvenance({ organizationId, platform: row.platform, targetType, targetId, snapshot: row.selections, skipIfRecorded: true });
    return { resolved: true, status: 'recorded' };
  } catch (err) {
    await saveProvenanceState({ organizationId, platform: row.platform, targetType, targetId, snapshot: row.selections, status: 'failed', error: err }).catch(() => {});
    return { resolved: false, status: 'failed' };
  }
};

const getApplications = async (organizationId, userId, { targetType, targetId }) => {
  await assertMembership(organizationId, userId);
  const rows = await LearningApplication.findAll({ where: { organizationId, targetType, targetId }, include: [{ model: MarketingLearning, as: 'learning' }], order: [['id', 'ASC']] });
  const prov = await LearningProvenance.findOne({ where: { organizationId, targetType, targetId } });
  // a campaign built before provenance was tracked has no row; its applications are all there is
  const provenance = prov ? provenanceView(prov) : { status: 'legacy', expected: rows.length, recorded: rows.length, attempts: 0, error: null, retryable: false, recordedAt: null };
  return { provenance, applications: rows.map((a) => ({ mode: a.mode, statusAtTime: a.statusAtTime, learning: { id: a.learning.id, claim: a.learning.claim, status: a.learning.status, kind: a.learning.kind, source: a.learning.source, experimentId: a.learning.source === 'experiment' ? a.learning.evidence?.experimentId || null : null } })) };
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

// A verdict that was decided but could not be fed back yet because the record of what the campaign was given was unsettled: settle it now, and feed it back once.
const healDecided = async (existing, organizationId, targetType, targetId) => {
  if (existing.learningsUpdatedAt) return 0;
  const prov = await settleProvenance(organizationId, targetType, targetId);
  if (!prov.resolved) return 0;
  const applied = await LearningApplication.count({ where: { organizationId, targetType, targetId } });
  const { provenanceUnresolved, ...detail } = existing.detail || {};
  await existing.update({ learningsApplied: applied, detail });
  return feedBackToLearnings(existing);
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
    // Everything about one campaign - finding its account, reading Google, saving the verdict - stays inside this try, so one campaign (or one disconnected account)
    // that cannot be assessed is reported on its own and never costs the others their results.
    try {
      const existing = await CampaignAssessment.findOne({ where: { targetType: GOOGLE_DRAFT, targetId: draft.id, windowDays: assess.THRESHOLDS.WINDOW_DAYS } });
      if (existing && ['BETTER', 'WORSE', 'SIMILAR'].includes(existing.verdict)) { results.push({ draftId: draft.id, verdict: existing.verdict, reused: true, learningsUpdated: await healDecided(existing, organizationId, GOOGLE_DRAFT, draft.id) }); continue; }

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
      const prov = await settleProvenance(organizationId, GOOGLE_DRAFT, draft.id);
      const applied = await LearningApplication.count({ where: { organizationId, targetType: GOOGLE_DRAFT, targetId: draft.id } });
      const fields = { organizationId, platform: 'google', targetType: GOOGLE_DRAFT, targetId: draft.id, campaignResource: draft.googleCampaignId, goal: draft.businessGoal, windowDays: assess.THRESHOLDS.WINDOW_DAYS, metric: judged.metric || null, verdict: judged.verdict, z: judged.z ?? null, detail: prov.resolved ? judged : { ...judged, provenanceUnresolved: true }, learningsApplied: applied, assessedAt: new Date() };
      const row = existing ? await existing.update(fields) : await CampaignAssessment.create(fields);
      const updated = prov.resolved ? await feedBackToLearnings(row) : 0;
      results.push({ draftId: draft.id, verdict: row.verdict, learningsUpdated: updated, ...(prov.resolved ? {} : { provenanceUnresolved: true }) });
      } catch (err) {
      results.push({ draftId: draft.id, error: err.message });
    }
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
    try {
    const existing = await CampaignAssessment.findOne({ where: { targetType: META_DRAFT, targetId: draft.id, windowDays: assess.THRESHOLDS.WINDOW_DAYS } });
    if (existing && ['BETTER', 'WORSE', 'SIMILAR'].includes(existing.verdict)) { results.push({ draftId: draft.id, verdict: existing.verdict, reused: true, learningsUpdated: await healDecided(existing, organizationId, META_DRAFT, draft.id) }); continue; }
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
      const prov = await settleProvenance(organizationId, META_DRAFT, draft.id);
      const applied = await LearningApplication.count({ where: { organizationId, targetType: META_DRAFT, targetId: draft.id } });
      const fields = { organizationId, platform: 'meta', targetType: META_DRAFT, targetId: draft.id, campaignResource: String(draft.metaCampaignId), goal, windowDays: assess.THRESHOLDS.WINDOW_DAYS, metric: judged.metric || null, verdict: judged.verdict, z: judged.z ?? null, detail: prov.resolved ? judged : { ...judged, provenanceUnresolved: true }, learningsApplied: applied, assessedAt: new Date() };
      const row = existing ? await existing.update(fields) : await CampaignAssessment.create(fields);
      const updated = prov.resolved ? await feedBackToLearnings(row) : 0;
      results.push({ draftId: draft.id, verdict: row.verdict, learningsUpdated: updated, ...(prov.resolved ? {} : { provenanceUnresolved: true }) });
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
  // a campaign whose record of what it was given could not be saved is neither "with" nor "without" learnings - it is left out of that comparison until the record is settled
  const comparable = decided.filter((r) => !(r.detail && r.detail.provenanceUnresolved));
  const unresolved = decided.length - comparable.length;
  const withL = tally(comparable.filter((r) => r.learningsApplied > 0));
  const withoutL = tally(comparable.filter((r) => r.learningsApplied === 0));
  const all = tally(decided);
  const statements = [];
  if (decided.length < 3) statements.push(`Too early to say whether the loop is working: ${decided.length} campaign${decided.length === 1 ? ' has' : 's have'} a decided result, and at least 3 are needed before any trend means anything.`);
  else statements.push(`Of ${all.n} campaigns with a decided result, ${all.better} beat their baseline, ${all.similar} were similar and ${all.worse} did worse.`);
  if (withL.n >= 3 && withoutL.n >= 3) statements.push(`Campaigns built with learnings: ${withL.better} better, ${withL.similar} similar, ${withL.worse} worse (of ${withL.n}). Without: ${withoutL.better} better, ${withoutL.similar} similar, ${withoutL.worse} worse (of ${withoutL.n}). This is not a controlled experiment - other things changed between campaigns.`);
  else statements.push(`Too few campaigns to compare the ones built with learnings (${withL.n}) against those without (${withoutL.n}) - at least 3 of each are needed.`);
  if (unresolved > 0) statements.push(`${unresolved} campaign${unresolved === 1 ? ' is' : 's are'} left out of that comparison because the record of which learnings ${unresolved === 1 ? 'it was' : 'they were'} given could not be saved yet. Retry it from the campaign's details.`);
  const learnings = await MarketingLearning.findAll({ where: { organizationId }, attributes: ['status', 'kind', 'platform'] });
  const ledgerCounts = {};
  for (const l of learnings) ledgerCounts[l.status] = (ledgerCounts[l.status] || 0) + 1;
  return {
    statements,
    campaigns: { assessed: rows.length, pending: rows.filter((r) => r.verdict === 'PENDING').length, inconclusive: rows.filter((r) => r.verdict === 'INCONCLUSIVE').length, ...all },
    provenanceUnresolved: unresolved,
    withLearnings: withL,
    withoutLearnings: withoutL,
    ledger: ledgerCounts,
    assessments: rows.map((r) => ({ id: r.id, targetType: r.targetType, targetId: r.targetId, name: nameOf.get(`${r.targetType}:${r.targetId}`) || `Campaign ${r.targetId}`, goal: r.goal, verdict: r.verdict, metric: r.metric, z: r.z == null ? null : Number(r.z), learningsApplied: r.learningsApplied, provenanceUnresolved: !!(r.detail && r.detail.provenanceUnresolved), reasons: r.detail?.reasons || [], caveats: r.detail?.caveats || [], campaignWindow: r.detail?.campaignWindow || null, baselineCampaigns: r.detail?.baselineCampaigns || [], assessedAt: r.assessedAt })),
  };
};

module.exports = { foldObservations, refreshLedger, refreshOrganic, listLearnings, getLearningContext, getGuidanceText, recordApplications, recordProvenance, recordLedgerUnavailable, retryProvenance, settleProvenance, getApplications, assessGoogleCampaigns, assessMetaCampaigns, getScorecard, GOOGLE_DRAFT, META_DRAFT };
