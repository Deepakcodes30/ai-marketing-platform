// Subscription & Pricing: what each plan is now, and publishing a change to it. A published change is a new version with a date; nothing that exists is
// edited, and paid terms keep what they were bought with. Each change asks for the password and a reason and is written to the audit log with it.
const { Op } = require('sequelize');
const m = require('../../models');
const env = require('../../config/env');
const AppError = require('../../errors/AppError');
const audit = require('../pricing/audit');
const access = require('./access.service');
const sync = require('../pricing/sync');
const publishing = require('../pricing/apply');
const resolver = require('../pricing/resolver');
const { MONTHS, termsOf } = require('../pricing/terms');

const LIMITS = { seats: 'Team members', adAccounts: 'Ad accounts', workspaces: 'Workspaces', productImport: 'Products per import' };
const YEAR_MS = 366 * 86400000;
const TRIAL = 'trial';
const invalid = (message) => new AppError(message, 422, 'VALIDATION_ERROR');
const wholeSecond = (d) => new Date(Math.floor(d.getTime() / 1000) * 1000);
const record = (actor, entry, options) => audit.record({ ...access.actorOf(actor.user, actor.member, actor.ctx), ...entry }, options);

// ---- the shape the panel works with --------------------------------------------------------------------------------------------------------------
// A version or a live plan -> { onSale, pricePaise, monthlyCredits, trialDays, terms, limits, features }
const shapeOf = (v) => ({
  onSale: !!v.isActive, pricePaise: v.pricePaise ?? null, monthlyCredits: v.monthlyCredits ?? 0, trialDays: v.trialDays ?? null,
  terms: termsOf(v).map((t) => ({ months: t.months, discountPercent: t.discountPercent })),
  limits: Object.fromEntries(Object.keys(LIMITS).map((k) => [k, v.limits?.[k] ?? null])),
  features: [...(v.features || [])].sort(),
});

const isStandard = (terms) => terms.length === MONTHS.length && terms.every((t, i) => t.months === MONTHS[i] && !t.discountPercent);
// The panel's shape -> the columns of a version. Things that were never set stay null, and limits this screen does not know about are kept.
const columnsOf = (values, current) => {
  const limits = { ...(current.limits || {}) };
  for (const key of Object.keys(LIMITS)) { if (values.limits[key] === null) delete limits[key]; else limits[key] = values.limits[key]; }
  const terms = [...values.terms].sort((a, b) => a.months - b.months);
  return {
    planSlug: current.planSlug, isActive: values.onSale, pricePaise: values.pricePaise, monthlyCredits: values.monthlyCredits, trialDays: values.trialDays,
    limits: Object.keys(limits).length ? limits : null, features: [...values.features].sort(), termOptions: isStandard(terms) ? null : terms,
  };
};

const money = (paise) => (paise === null ? 'no price' : `₹${(paise / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`);
const termText = (terms) => terms.map((t) => `${t.months} mo${t.discountPercent ? ` (${t.discountPercent}% off)` : ''}`).join(', ');
const changesBetween = (from, to, names) => {
  const out = [];
  const add = (field, label, a, b) => { if (a !== b) out.push({ field, label, from: a, to: b }); };
  add('onSale', 'On sale', from.onSale ? 'yes' : 'no', to.onSale ? 'yes' : 'no');
  add('pricePaise', 'Price per month, before GST', money(from.pricePaise), money(to.pricePaise));
  add('monthlyCredits', 'Included credits', String(from.monthlyCredits), String(to.monthlyCredits));
  add('trialDays', 'Trial length in days', String(from.trialDays ?? 'no limit'), String(to.trialDays ?? 'no limit'));
  add('terms', 'Billing terms', termText(from.terms), termText(to.terms));
  for (const [key, label] of Object.entries(LIMITS)) add(`limits.${key}`, label, String(from.limits[key] ?? 'unlimited'), String(to.limits[key] ?? 'unlimited'));
  const added = to.features.filter((f) => !from.features.includes(f));
  const removed = from.features.filter((f) => !to.features.includes(f));
  if (added.length) out.push({ field: 'featuresAdded', label: 'Features added', from: '', to: added.map((k) => names.get(k) || k).join(', ') });
  if (removed.length) out.push({ field: 'featuresRemoved', label: 'Features removed', from: removed.map((k) => names.get(k) || k).join(', '), to: '' });
  return out;
};

// ---- reading -------------------------------------------------------------------------------------------------------------------------------------
const featureList = async () => (await m.Feature.findAll({ order: [['category', 'ASC'], ['name', 'ASC']] })).map((f) => ({ key: f.key, name: f.name, category: f.category }));

// The version the live plan came from: the newest one that is neither cancelled nor still waiting.
const appliedVersionId = async (planId) => {
  const skip = [...await resolver.cancelledPlanVersions(), ...(await publishing.pending({ planId })).map((v) => v.id)];
  const version = await m.PlanVersion.findOne({ where: { planId, ...(skip.length ? { id: { [Op.notIn]: skip } } : {}) }, order: [['effectiveFrom', 'DESC'], ['id', 'DESC']] });
  return version ? version.id : null;
};

const paidSubscriptions = (planId) => m.BillingSubscription.count({ where: { planId, status: 'active', paidThrough: { [Op.gt]: new Date() } } });
const isDefault = (plan) => !!env.defaultPlanName && plan.name === env.defaultPlanName;

const describePlan = async (plan) => {
  const [pending] = await publishing.pending({ planId: plan.id });
  const current = shapeOf({ ...sync.planValues(plan), isActive: plan.isActive });
  let scheduled = null;
  if (pending) {
    const names = new Map((await featureList()).map((f) => [f.key, f.name]));
    const entry = await m.AdminAuditLog.findOne({ where: { action: 'pricing.published', entityType: 'plan', entityId: String(plan.id) }, order: [['id', 'DESC']] });
    scheduled = { versionId: pending.id, effectiveAt: pending.effectiveFrom, values: shapeOf(pending), changes: changesBetween(current, shapeOf(pending), names), by: entry?.actorLabel || null, reason: entry?.reason || null };
  }
  return {
    id: plan.id, slug: plan.slug, name: plan.name, billingPeriod: plan.billingPeriod, isTrial: plan.slug === TRIAL, isDefault: isDefault(plan),
    current, versionId: await appliedVersionId(plan.id), scheduled, paidBusinesses: await paidSubscriptions(plan.id),
  };
};

const planOr404 = async (planId) => {
  const plan = await sync.loadPlan(planId);
  if (!plan) throw new AppError('Plan not found.', 404, 'NOT_FOUND');
  return plan;
};

// History is brought up to date first (sync.mirror): what is shown is then a recorded version, and changes made outside the panel are on record.

const plans = async () => {
  await sync.mirror();
  const rows = await m.Plan.findAll({ include: [{ model: m.Feature, as: 'features' }], order: [['monthlyCredits', 'ASC'], ['id', 'ASC']] });
  return { plans: await Promise.all(rows.map(describePlan)), features: await featureList(), limitLabels: LIMITS, months: MONTHS, protection: env.pricing.termProtection };
};

const history = async (planId) => {
  await planOr404(planId);
  const versions = await m.PlanVersion.findAll({ where: { planId }, order: [['id', 'DESC']], limit: 100 });
  const events = await m.PlanVersionEvent.findAll({ where: { versionId: versions.map((v) => v.id) } });
  const entries = await m.AdminAuditLog.findAll({ where: { entityType: 'plan', entityId: String(planId), action: ['pricing.published', 'pricing.publish_cancelled'] }, order: [['id', 'ASC']] });
  const of = (versionId, action) => entries.find((e) => e.action === action && e.newValue?.versionId === versionId);
  return {
    versions: versions.map((v) => {
      const done = new Set(events.filter((e) => e.versionId === v.id).map((e) => e.event));
      const published = of(v.id, 'pricing.published');
      const cancelled = of(v.id, 'pricing.publish_cancelled');
      return {
        id: v.id, effectiveAt: v.effectiveFrom, createdAt: v.createdAt, source: v.source,
        state: done.has('cancelled') ? 'cancelled' : v.source === 'admin' && !done.has('applied') ? 'scheduled' : 'applied',
        values: shapeOf(v), by: published?.actorLabel || null, reason: published?.reason || null, cancelledBy: cancelled?.actorLabel || null, cancelReason: cancelled?.reason || null,
      };
    }),
  };
};

// ---- checking a change ---------------------------------------------------------------------------------------------------------------------------
const checkRules = (plan, values, features) => {
  const known = new Set(features.map((f) => f.key));
  const unknown = values.features.filter((f) => !known.has(f));
  if (unknown.length) throw invalid(`Unknown feature: ${unknown.join(', ')}.`);
  const isTrial = plan.slug === TRIAL;
  if ((isTrial || isDefault(plan)) && !values.onSale && plan.isActive) throw invalid(`The ${plan.name} plan is what new or lapsed businesses are put on, so it cannot be retired.`);
  if (isTrial && values.pricePaise !== null) throw invalid('The trial is free: leave its price empty.');
  if (!isTrial && values.onSale && values.pricePaise === null && plan.pricePaise !== null) throw invalid('A plan that is on sale needs a price. Take it off sale to remove the price.');
  if (new Set(values.terms.map((t) => t.months)).size !== values.terms.length) throw invalid('Each billing term can appear once.');
};

const effectiveTime = (effectiveAt) => {
  if (!effectiveAt) return null; // now
  const at = wholeSecond(new Date(effectiveAt));
  if (at.getTime() < Date.now() + 60000) throw invalid('Choose a time at least a minute from now, or publish immediately.');
  if (at.getTime() > Date.now() + YEAR_MS) throw invalid('Choose a time within a year.');
  return at;
};

// Who a change reaches: businesses in a paid term keep what they bought; everyone else on the plan gets it the moment it applies.
const impactOf = async (plan) => {
  const paid = await paidSubscriptions(plan.id);
  const total = await m.Organization.count({ where: { planId: plan.id } });
  return { paid, others: Math.max(0, total - paid), protection: env.pricing.termProtection };
};

const prepare = async (planId, input) => {
  const plan = await planOr404(planId);
  const features = await featureList();
  checkRules(plan, input.values, features);
  const at = effectiveTime(input.effectiveAt);
  const live = { ...sync.planValues(plan), isActive: plan.isActive };
  const columns = columnsOf(input.values, live);
  const changes = changesBetween(shapeOf(live), shapeOf(columns), new Map(features.map((f) => [f.key, f.name])));
  if (!changes.length) throw new AppError('Nothing is different from the plan as it is now.', 422, 'NO_CHANGE');
  const impact = await impactOf(plan);
  const touchesWhatPaidFor = changes.some((c) => c.field === 'monthlyCredits' || c.field.startsWith('limits.') || c.field.startsWith('features'));
  // With protection switched off, a change to credits, limits or features would reach people in the middle of a term they paid for.
  if (!env.pricing.termProtection && impact.paid && touchesWhatPaidFor) throw new AppError('Paid-term protection is switched off (PRICING_TERM_PROTECTION), so this would change what businesses have already paid for. Switch it on first.', 409, 'PROTECTION_OFF');
  const warnings = [];
  const field = (name) => changes.find((c) => c.field === name);
  if (columns.isActive && !columns.features.length) warnings.push('This plan includes no features: a business on it cannot use anything that a plan unlocks.');
  if (field('pricePaise')) warnings.push('The new price applies to checkouts started from then on. Payments already made are not changed.');
  if (field('monthlyCredits')) warnings.push(plan.billingPeriod === 'one_time' ? 'Businesses that already received these credits keep what they got. Only new grants use the new number.' : 'Credits already granted for this month stay as they are. The new number applies from the next monthly grant.');
  if (touchesWhatPaidFor && impact.paid) warnings.push(`${impact.paid} paid business${impact.paid === 1 ? ' keeps' : 'es keep'} the credits, limits and features they bought until their term ends.`);
  if (field('featuresAdded') && impact.paid) warnings.push('Added features reach paid businesses on this plan too, as soon as the change applies.');
  if (touchesWhatPaidFor && impact.others) warnings.push(`${impact.others} business${impact.others === 1 ? '' : 'es'} on this plan without a paid term get${impact.others === 1 ? 's' : ''} the new limits and features as soon as it applies.`);
  if (field('onSale') && !input.values.onSale) warnings.push('Nobody can buy this plan once it applies. Businesses already on it are not moved.');
  return { plan, columns, at, changes, impact, warnings };
};

const preview = async (planId, input) => {
  await sync.mirror();
  const { changes, impact, warnings, at } = await prepare(planId, input);
  return { changes, impact, warnings, effectiveAt: at };
};

// ---- publishing ----------------------------------------------------------------------------------------------------------------------------------
const publish = async (actor, planId, input) => {
  await access.assertPassword(actor.user.id, input.password);
  await sync.run(); // scheduled changes due by now are applied, and every paid business has its terms on record
  const { plan, columns, at, changes } = await prepare(planId, input);
  const versionId = await m.sequelize.transaction(async (transaction) => {
    // the plan's lock makes two people publishing the same plan take turns
    const locked = await m.Plan.findByPk(plan.id, { transaction, lock: transaction.LOCK.UPDATE });
    const [waiting] = await publishing.pending({ planId: plan.id }, { transaction });
    if (waiting) throw new AppError('A change to this plan is already scheduled. Cancel it before publishing another.', 409, 'ALREADY_SCHEDULED');
    const newest = await m.PlanVersion.findOne({ where: { planId: plan.id, id: { [Op.notIn]: [0, ...await resolver.cancelledPlanVersions(transaction)] } }, order: [['effectiveFrom', 'DESC'], ['id', 'DESC']], transaction });
    if ((newest?.id ?? null) !== input.expectedVersionId) throw new AppError('This plan changed while you were editing it. Reload and try again.', 409, 'STALE');
    const now = wholeSecond(new Date());
    const version = await m.PlanVersion.create({ planId: plan.id, ...columns, effectiveFrom: at || now, source: 'admin', createdBy: actor.user.id }, { transaction });
    await record(actor, {
      action: 'pricing.published', entityType: 'plan', entityId: plan.id, reason: input.reason,
      previous: sync.planValues(await sync.loadPlan(plan.id, transaction)), next: { versionId: version.id, effectiveFrom: version.effectiveFrom, scheduled: !!at, ...columns },
    }, { transaction });
    if (!at) await publishing.write(locked, version, { transaction, actorUserId: actor.user.id });
    return version.id;
  });
  return { versionId, effectiveAt: at, scheduled: !!at, changes };
};

const cancel = async (actor, versionId, { reason, password }) => {
  await access.assertPassword(actor.user.id, password);
  await publishing.applyDue();
  const version = await m.PlanVersion.findByPk(versionId);
  if (!version || version.source !== 'admin') throw new AppError('Scheduled change not found.', 404, 'NOT_FOUND');
  await m.sequelize.transaction(async (transaction) => {
    await m.Plan.findByPk(version.planId, { transaction, lock: transaction.LOCK.UPDATE });
    const done = await m.PlanVersionEvent.findOne({ where: { versionId: version.id }, transaction });
    if (done) throw new AppError(done.event === 'applied' ? 'That change has already taken effect. Publish a new one to change it.' : 'That change is already cancelled.', 409, 'NOT_SCHEDULED');
    await m.PlanVersionEvent.create({ versionId: version.id, event: 'cancelled', actorUserId: actor.user.id }, { transaction });
    await record(actor, { action: 'pricing.publish_cancelled', entityType: 'plan', entityId: version.planId, reason, next: { versionId: version.id, effectiveFrom: version.effectiveFrom } }, { transaction });
  });
};

module.exports = { plans, history, preview, publish, cancel, LIMITS, record, effectiveTime, wholeSecond, money };
