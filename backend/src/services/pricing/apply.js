// Puts a published plan change into the tables billing reads, when its time comes. The version was written when it was published and is never edited: what
// happened to it (applied, cancelled) is recorded beside it.
const { Op, literal } = require('sequelize');
const m = require('../../models');
const audit = require('./audit');
const kinds = require('./kinds');

const notHappened = literal('NOT EXISTS (SELECT 1 FROM plan_version_events e WHERE e.version_id = `PlanVersion`.`id`)');
const pending = (where = {}, options = {}) => m.PlanVersion.findAll({ where: { source: 'admin', ...where, [Op.and]: [notHappened] }, order: [['effectiveFrom', 'ASC'], ['id', 'ASC']], ...options });

// Plans the panel has published a change to (not counting cancelled ones). The price file and command-line price commands leave these alone, so that
// an old file cannot silently undo what an administrator published.
const managedPlanSlugs = async () => {
  const notCancelled = literal("NOT EXISTS (SELECT 1 FROM plan_version_events e WHERE e.version_id = `PlanVersion`.`id` AND e.event = 'cancelled')");
  const versions = await m.PlanVersion.findAll({ where: { source: 'admin', [Op.and]: [notCancelled] }, attributes: ['planId'] });
  const plans = await m.Plan.findAll({ where: { id: versions.map((v) => v.planId) }, attributes: ['slug'] });
  return new Set(plans.map((p) => p.slug));
};

// `plan` must already be locked for update by `transaction`.
const write = async (plan, version, { transaction, actorUserId = null }) => {
  await plan.update({
    pricePaise: version.pricePaise, priceMonthly: version.pricePaise === null ? null : version.pricePaise / 100, monthlyCredits: version.monthlyCredits,
    trialDays: version.trialDays, limits: version.limits, termOptions: version.termOptions, isActive: version.isActive,
  }, { transaction });
  const wanted = await m.Feature.findAll({ where: { key: version.features || [] }, attributes: ['id'], transaction });
  // A capability that was added to the plan by a release after this change was published is not something the change decided about, so it stays.
  const current = await m.PlanFeature.findAll({ where: { planId: plan.id }, transaction });
  const later = await m.Feature.findAll({ where: { id: current.map((l) => l.featureId), createdAt: { [Op.gt]: version.createdAt } }, attributes: ['id'], transaction });
  const keep = new Set([...wanted, ...later].map((f) => f.id));
  await m.PlanFeature.destroy({ where: { planId: plan.id }, transaction });
  await m.PlanFeature.bulkCreate([...keep].map((featureId) => ({ planId: plan.id, featureId })), { transaction });
  await m.PlanVersionEvent.create({ versionId: version.id, event: 'applied', actorUserId }, { transaction });
};

// Writes one published action cost, pack or rules version into what billing reads. The caller holds the live row's lock.
const writeOther = async (kind, version, { transaction, actorUserId = null, row = undefined }) => {
  const target = row === undefined ? await kinds.KINDS[kind].liveRow(version, { transaction, lock: transaction.LOCK.UPDATE }) : row;
  if (target || kind === 'policy') await kinds.KINDS[kind].write(target, version, { transaction });
  await m.PriceVersionEvent.create({ kind, versionId: version.id, event: 'applied', actorUserId }, { transaction });
};

// -> number of scheduled changes applied now
const applyDue = async (now = new Date()) => {
  const due = await pending({ effectiveFrom: { [Op.lte]: now } });
  const others = [];
  for (const kind of Object.keys(kinds.KINDS)) for (const version of await kinds.pending(kind, { effectiveFrom: { [Op.lte]: now } })) others.push({ kind, version });
  if (!due.length && !others.length) return 0;
  // Whoever has paid must have their terms on record before what they bought changes under them.
  await require('./sync').captureTerms(now);
  let applied = 0;
  for (const version of due) {
    await m.sequelize.transaction(async (transaction) => {
      const plan = await m.Plan.findByPk(version.planId, { transaction, lock: transaction.LOCK.UPDATE });
      if (!plan || await m.PlanVersionEvent.findOne({ where: { versionId: version.id }, transaction })) return; // applied or cancelled meanwhile
      await write(plan, version, { transaction });
      await audit.record({ actorLabel: 'system:scheduler', action: 'pricing.plan_applied', entityType: 'plan', entityId: plan.id, next: { versionId: version.id, effectiveFrom: version.effectiveFrom } }, { transaction });
      applied += 1;
    });
  }
  for (const { kind, version } of others) {
    await m.sequelize.transaction(async (transaction) => {
      const row = await kinds.KINDS[kind].liveRow(version, { transaction, lock: transaction.LOCK.UPDATE });
      if (await m.PriceVersionEvent.findOne({ where: { kind, versionId: version.id }, transaction })) return; // applied or cancelled meanwhile
      try { await writeOther(kind, version, { transaction, row }); } catch (err) {
        if (err.name === 'SequelizeUniqueConstraintError') return; // another server applied it first
        throw err;
      }
      await audit.record({ actorLabel: 'system:scheduler', action: 'pricing.change_applied', entityType: kinds.KINDS[kind].entityType, entityId: kinds.KINDS[kind].keyOf(version), next: { versionId: version.id, effectiveFrom: version.effectiveFrom } }, { transaction });
      applied += 1;
    });
  }
  return applied;
};

module.exports = { pending, write, writeOther, applyDue, managedPlanSlugs };
