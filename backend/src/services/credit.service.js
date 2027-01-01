// The credit ledger. Rules that keep it correct:
//   * Every change to one business's credits happens inside a database transaction that first locks that business's billing_accounts row, so two requests for the same
//     business are strictly one-after-the-other (and different businesses never wait for each other). That single lock is why balances cannot go negative or be double-spent.
//   * Spending TAKES credits at reserve time (a "hold") and puts them back if the action fails (release) - so a slow action can never be paid for twice, and a failed one is free.
//   * Credits sit in lots that expire (monthly plan credits do not roll over); spending uses the lot that expires soonest first.
//   * Every movement is appended to credit_transactions; nothing is ever edited or deleted there.
//   * Every grant and hold can carry an idempotency key, so a retried request or a re-run job can never create the credits (or the charge) twice.
const crypto = require('crypto');
const { Op, literal } = require('sequelize');
const { sequelize, BillingAccount, CreditLot, CreditHold, CreditTransaction, CreditAction, Organization, Plan, BillingSubscription } = require('../models');
const AppError = require('../errors/AppError');
const env = require('../config/env');
const resolver = require('./pricing/resolver');
const { CHARGE_UNIT } = require('./pricing/chargeUnit');

const MODES = ['default', 'off', 'shadow', 'enforce'];
const SOURCES = ['plan', 'topup', 'comp', 'adjustment'];
const clock = { now: () => new Date() }; // tests move time through this

const int = (n, name) => {
  if (!Number.isInteger(n) || n <= 0) throw new AppError(`${name} must be a positive whole number.`, 422, 'VALIDATION_ERROR');
  return n;
};
const monthKey = (d) => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
const nextMonthStart = (d) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1));
const addDays = (d, n) => new Date(d.getTime() + n * 86400000);
const notExpired = (now) => ({ [Op.or]: [{ expiresAt: null }, { expiresAt: { [Op.gt]: now } }] });
// earliest expiry first, lots that never expire last
const spendOrder = [[literal('expires_at IS NULL'), 'ASC'], ['expiresAt', 'ASC'], ['id', 'ASC']];

// ---- mode ---------------------------------------------------------------------------------------------------------------------------------------------
const resolveMode = (row) => (row && row.mode && row.mode !== 'default' ? row.mode : env.billing.defaultMode);
const getMode = async (organizationId) => resolveMode(await BillingAccount.findByPk(organizationId, { attributes: ['organizationId', 'mode'] }));

// ---- locking ------------------------------------------------------------------------------------------------------------------------------------------
// The row is created OUTSIDE the transaction (a duplicate insert inside one can deadlock two racers that both then want the row lock).
const withLock = async (organizationId, fn) => {
  const orgId = int(Number(organizationId), 'organizationId');
  await sequelize.query('INSERT IGNORE INTO billing_accounts (organization_id, mode, created_at, updated_at) VALUES (?, ?, NOW(), NOW())', { replacements: [orgId, 'default'] });
  return sequelize.transaction(async (t) => {
    const account = await BillingAccount.findByPk(orgId, { transaction: t, lock: t.LOCK.UPDATE });
    return fn(t, account);
  });
};

const log = (t, row) => CreditTransaction.create(row, { transaction: t });

// ---- plan and grants ----------------------------------------------------------------------------------------------------------------------------------
const compActive = (account, now) => !!account.compPlanId && (!account.compUntil || account.compUntil > now);
const paidUntil = async (organizationId, now, t) => {
  const sub = await BillingSubscription.findByPk(Number(organizationId), { transaction: t });
  return sub && sub.status === 'active' && sub.paidThrough > now ? sub.paidThrough : null;
};

// The paid time is over but the hourly billing job has not moved the business to the trial plan yet: nothing more is given for the plan that ended.
const termRanOut = async (organizationId, planId, now, t) => {
  const sub = await BillingSubscription.findByPk(Number(organizationId), { transaction: t });
  return !!sub && sub.status === 'active' && sub.planId === planId && sub.paidThrough <= now;
};

// `plan` is the plan as it applies to this business: during a paid term its credits and limits are the ones that were bought.
const effectivePlan = async (organizationId, account, t, now = clock.now()) => {
  // What was paid for comes first: free access never replaces a plan during its paid term. It counts again afterwards if it has not ended.
  if (compActive(account, now) && !(await paidUntil(organizationId, now, t))) {
    const plan = await Plan.findByPk(account.compPlanId, { transaction: t });
    if (plan) return { plan, comp: true };
  }
  const org = await Organization.findByPk(organizationId, { attributes: ['id', 'planId', 'createdAt'], transaction: t });
  if (!org) return { plan: null, comp: false, org: null };
  const plan = org.planId ? await Plan.findByPk(org.planId, { transaction: t }) : null;
  const term = plan ? await resolver.paidTerm(organizationId, plan.id, { at: now, transaction: t }) : null;
  if (!term) return { plan, comp: false, org };
  return { plan: { ...plan.get({ plain: true }), monthlyCredits: term.monthlyCredits ?? plan.monthlyCredits, limits: term.limits }, comp: false, org };
};

// The plan given free of charge that applies right now, or null.
const freePlanId = async (organizationId, now = clock.now()) => {
  const account = await BillingAccount.findByPk(Number(organizationId));
  return account && compActive(account, now) && !(await paidUntil(organizationId, now)) ? account.compPlanId : null;
};

// The plan a business is on right now (a granted trial/comp plan counts), or null. Read-only.
const planOf = async (organizationId) => {
  const account = await BillingAccount.findByPk(organizationId);
  const { plan } = await effectivePlan(organizationId, account || {}, undefined);
  return plan;
};

// Writes the lot + its transaction row unless this idempotency key was already used. Returns { lot, created }.
const addLot = async (t, { organizationId, source, amount, expiresAt = null, idempotencyKey, note = null, createdBy = null }) => {
  const existing = await CreditLot.findOne({ where: { idempotencyKey }, transaction: t });
  if (existing) {
    if (Number(existing.organizationId) !== Number(organizationId)) throw new AppError('That grant key belongs to another business.', 409, 'IDEMPOTENCY_CONFLICT');
    if (existing.source !== source || existing.granted !== amount) throw new AppError('That grant key was already used for a different grant.', 409, 'IDEMPOTENCY_CONFLICT');
    return { lot: existing, created: false };
  }
  const lot = await CreditLot.create({ organizationId, source, granted: amount, remaining: amount, expiresAt, idempotencyKey, note, createdBy }, { transaction: t });
  await log(t, { organizationId, type: source === 'adjustment' ? 'adjust' : 'grant', amount, lotId: lot.id, note: note || `${source} grant`, createdBy });
  return { lot, created: true };
};

// The plan's credits for the current period, once. Monthly plans get a lot per calendar month (UTC) that expires at the month's end - no rollover.
// A one-time plan (the trial) gets one lot that expires when the trial does. Calling this any number of times, from any number of requests, grants once.
const ensurePeriodGrant = async (organizationId, account, t, now = clock.now()) => {
  const { plan, comp, org } = await effectivePlan(organizationId, account, t, now);
  if (!plan || !(plan.monthlyCredits > 0)) return null;
  const source = comp ? 'comp' : 'plan';
  // A period is granted once. If it already has been, that is final even when the plan's credits have changed since: this month's credits stay as they
  // were given and the new number applies from the next grant. (Checking the amount here would refuse every credit check until the month ended.)
  const granted = (key) => CreditLot.findOne({ where: { organizationId, source, idempotencyKey: key }, attributes: ['id'], transaction: t });
  if (plan.billingPeriod === 'one_time') {
    let expiresAt = null;
    if (comp) expiresAt = account.compUntil || null;
    else if (plan.trialDays && org) expiresAt = addDays(org.createdAt, plan.trialDays);
    if (expiresAt && expiresAt <= now) return null; // the trial is already over
    const onceKey = `${source}:${organizationId}:once:${plan.id}`;
    if (await granted(onceKey)) return null;
    return addLot(t, { organizationId, source, amount: plan.monthlyCredits, expiresAt, idempotencyKey: onceKey, note: `${plan.name} credits` });
  }
  const key = comp ? `comp:${organizationId}:${monthKey(now)}:${plan.id}` : `plan:${organizationId}:${monthKey(now)}:${plan.id}`;
  if (await granted(key)) return null;
  if (!comp && await termRanOut(organizationId, plan.id, now, t)) return null;
  return addLot(t, { organizationId, source, amount: plan.monthlyCredits, expiresAt: nextMonthStart(now), idempotencyKey: key, note: `${plan.name} monthly credits` });
};

const expireLots = async (organizationId, t, now = clock.now()) => {
  const lots = await CreditLot.findAll({ where: { organizationId, remaining: { [Op.gt]: 0 }, expiresAt: { [Op.lte]: now } }, transaction: t });
  for (const lot of lots) {
    await log(t, { organizationId, type: 'expire', amount: -lot.remaining, lotId: lot.id, note: 'unused credits expired' });
    await lot.update({ remaining: 0 }, { transaction: t });
  }
  return lots.length;
};

// Brings one business's ledger up to date (expiry, then this period's grant). Always called with the lock held.
const refresh = async (organizationId, account, t, now = clock.now()) => {
  await expireLots(organizationId, t, now);
  await ensurePeriodGrant(organizationId, account, t, now);
};

const spendable = (organizationId, t, now) => CreditLot.findAll({ where: { organizationId, remaining: { [Op.gt]: 0 }, ...notExpired(now) }, order: spendOrder, transaction: t });

// Takes `amount` out of the lots, soonest-expiring first. Returns the allocations, or null if there is not enough (nothing is changed then).
const take = async (t, organizationId, amount, tx) => {
  const now = clock.now();
  const lots = await spendable(organizationId, t, now);
  const total = lots.reduce((n, l) => n + l.remaining, 0);
  if (total < amount) return { allocations: null, available: total };
  let left = amount;
  const allocations = [];
  for (const lot of lots) {
    if (left <= 0) break;
    const use = Math.min(lot.remaining, left);
    await lot.update({ remaining: lot.remaining - use }, { transaction: t });
    allocations.push({ lotId: lot.id, amount: use });
    await log(t, { organizationId, lotId: lot.id, type: tx.type, amount: -use, holdId: tx.holdId || null, actionKey: tx.actionKey || null, note: tx.note || null, createdBy: tx.createdBy || null });
    left -= use;
  }
  return { allocations, available: total };
};

// ---- reading ------------------------------------------------------------------------------------------------------------------------------------------
// What an action costs today (the panel's published value), or null when it is free.
const priceOf = async (actionKey) => {
  const a = await CreditAction.findByPk(actionKey);
  return a && a.isActive ? a.credits : null;
};
// What THIS business is charged: during a paid term the lower of the cost at purchase and today's cost. null = free.
const costFor = (current, term, actionKey) => {
  const bought = term?.actionCosts?.[actionKey];
  return resolver.protectedCost({ credits: current, unit: CHARGE_UNIT }, bought).credits;
};
const protectingTerm = (organizationId) => (env.pricing.termProtection && organizationId ? resolver.termAt(Number(organizationId), clock.now()) : null);
const priceFor = async (organizationId, actionKey) => {
  const a = await CreditAction.findByPk(actionKey);
  if (!a) return null;
  return costFor(a.isActive ? a.credits : 0, await protectingTerm(organizationId), actionKey) || null;
};
// The price list, as it applies to one business when an organizationId is given.
const prices = async (organizationId = null) => {
  const rows = await CreditAction.findAll({ where: { isActive: true } });
  const term = await protectingTerm(organizationId);
  return rows.map((a) => ({ action: a.actionKey, label: a.label, credits: costFor(a.credits, term, a.actionKey), provisional: !!a.provisional }))
    .sort((a, b) => b.credits - a.credits || a.action.localeCompare(b.action));
};

const balance = async (organizationId) => {
  const mode = await getMode(organizationId);
  if (mode === 'off') return { mode, enabled: false };
  return withLock(organizationId, async (t, account) => {
    const now = clock.now();
    await refresh(organizationId, account, t, now);
    const lots = await spendable(organizationId, t, now);
    const held = await CreditHold.findAll({ where: { organizationId, status: 'held' }, attributes: ['amount'], transaction: t });
    const { plan, comp } = await effectivePlan(organizationId, account, t, now);
    return {
      mode,
      enabled: true,
      balance: lots.reduce((n, l) => n + l.remaining, 0),
      pending: held.reduce((n, h) => n + h.amount, 0),
      plan: plan ? { name: plan.name, slug: plan.slug, monthlyCredits: plan.monthlyCredits, billingPeriod: plan.billingPeriod, limits: plan.limits || null } : null,
      comp: comp ? { until: account.compUntil, note: account.compNote } : null,
      nextReset: plan && plan.billingPeriod === 'monthly' ? nextMonthStart(now) : null,
      lots: lots.map((l) => ({ source: l.source, remaining: l.remaining, granted: l.granted, expiresAt: l.expiresAt })),
    };
  });
};

const history = async (organizationId, { limit = 50, beforeId = null } = {}) => {
  const where = { organizationId };
  if (beforeId) where.id = { [Op.lt]: beforeId };
  const rows = await CreditTransaction.findAll({ where, order: [['id', 'DESC']], limit: Math.min(Math.max(Number(limit) || 50, 1), 200) });
  return rows.map((r) => ({ id: r.id, type: r.type, amount: r.amount, action: r.actionKey, note: r.note, createdAt: r.createdAt }));
};

// ---- spending -----------------------------------------------------------------------------------------------------------------------------------------
// Takes the credits for one action. Throws 402 INSUFFICIENT_CREDITS (nothing is taken). With an idempotency key, asking again returns the SAME hold instead of taking twice.
const reserve = async ({ organizationId, actionKey, amount, userId = null, requestId = null, route = null, idempotencyKey = null }) => {
  int(amount, 'amount');
  if (idempotencyKey && String(idempotencyKey).length > 160) throw new AppError('Idempotency key is too long.', 422, 'VALIDATION_ERROR');
  // comparison only (PRICING_SHADOW=true): the amount charged is still `amount`
  if (env.pricing.shadow) await require('./pricing/shadow').observe(Number(organizationId), actionKey);
  return withLock(organizationId, async (t, account) => {
    if (idempotencyKey) {
      const prior = await CreditHold.findOne({ where: { idempotencyKey }, transaction: t });
      if (prior) {
        if (prior.organizationId !== Number(organizationId)) throw new AppError('That key belongs to another business.', 409, 'IDEMPOTENCY_CONFLICT');
        // the same key must mean the same request: a different action or price under a known key is a client bug (or an attack), not a retry
        if (prior.actionKey !== actionKey || Number(prior.amount) !== Number(amount)) throw new AppError('That Idempotency-Key was already used for a different request.', 409, 'IDEMPOTENCY_CONFLICT');
        return { hold: prior, reused: true };
      }
    }
    await refresh(Number(organizationId), account, t);
    const hold = await CreditHold.create({ organizationId: Number(organizationId), userId, actionKey, amount, status: 'held', allocations: [], idempotencyKey, requestId, route }, { transaction: t });
    const { allocations, available } = await take(t, Number(organizationId), amount, { type: 'spend', holdId: hold.id, actionKey });
    if (!allocations) {
      // roll the whole transaction back: the hold row must not exist if the credits were not there
      throw new AppError('You do not have enough credits for this.', 402, 'INSUFFICIENT_CREDITS', { required: amount, available, action: actionKey });
    }
    await hold.update({ allocations }, { transaction: t });
    return { hold, reused: false };
  });
};

const orgOfHold = async (holdId) => {
  const peek = await CreditHold.findByPk(holdId, { attributes: ['id', 'organizationId'] });
  return peek ? peek.organizationId : null;
};

// The action succeeded: the credits stay spent. Safe to call again.
const commit = async (holdId) => {
  const orgId = await orgOfHold(holdId);
  if (!orgId) return false;
  return withLock(orgId, async (t) => {
    const hold = await CreditHold.findByPk(holdId, { transaction: t });
    if (hold.status === 'committed') return true;
    if (hold.status !== 'held') return false;
    await hold.update({ status: 'committed', settledAt: clock.now() }, { transaction: t });
    return true;
  });
};

// Puts a hold's credits back. `held` -> released (the action failed), `committed` -> refunded (support decided to refund). Safe to call again.
const giveBack = async (holdId, { reason, final, from }) => {
  const orgId = await orgOfHold(holdId);
  if (!orgId) return false;
  // returned credits whose own lot has expired live this long, so a failed action is never a silent loss
  const { refundValidDays } = await resolver.rulesFor(orgId, clock.now());
  return withLock(orgId, async (t) => {
    const hold = await CreditHold.findByPk(holdId, { transaction: t });
    if (!from.includes(hold.status)) return false;
    const now = clock.now();
    for (const a of hold.allocations || []) {
      const lot = await CreditLot.findByPk(a.lotId, { transaction: t });
      const live = lot && (!lot.expiresAt || lot.expiresAt > now);
      if (live) {
        await lot.update({ remaining: Math.min(lot.granted, lot.remaining + a.amount) }, { transaction: t });
        await log(t, { organizationId: orgId, type: 'refund', amount: a.amount, lotId: lot.id, holdId: hold.id, actionKey: hold.actionKey, note: reason });
      } else {
        await addLot(t, { organizationId: orgId, source: 'adjustment', amount: a.amount, expiresAt: addDays(now, refundValidDays), idempotencyKey: `refund:${hold.id}:${a.lotId}`, note: `${reason} (original credits had expired; hold ${hold.id})` });
      }
    }
    await hold.update({ status: final, settledAt: now, idempotencyKey: null }, { transaction: t }); // freeing the key lets the user retry the same action
    return true;
  });
};
const release = (holdId, reason = 'action failed') => giveBack(holdId, { reason, final: 'released', from: ['held'] });
const refund = (holdId, reason = 'refunded') => giveBack(holdId, { reason, final: 'refunded', from: ['held', 'committed'] });

// ---- grants and admin ---------------------------------------------------------------------------------------------------------------------------------
const grant = async ({ organizationId, source, amount, expiresAt = null, idempotencyKey, note = null, createdBy = null }) => {
  if (!SOURCES.includes(source) || source === 'plan') throw new AppError('source must be topup, comp or adjustment.', 422, 'VALIDATION_ERROR');
  int(amount, 'amount');
  if (!idempotencyKey) throw new AppError('A grant needs an idempotency key.', 422, 'VALIDATION_ERROR');
  if (expiresAt && Number.isNaN(new Date(expiresAt).getTime())) throw new AppError('expiresAt is not a date.', 422, 'VALIDATION_ERROR');
  const org = await Organization.findByPk(organizationId, { attributes: ['id'] });
  if (!org) throw new AppError('Business not found.', 404, 'NOT_FOUND');
  return withLock(organizationId, (t) => addLot(t, { organizationId: Number(organizationId), source, amount, expiresAt: expiresAt ? new Date(expiresAt) : null, idempotencyKey, note, createdBy }));
};

// Takes credits back by hand (a mistaken grant). Uses the same soonest-expiring-first rule; fails if the balance is lower than asked.
const debit = async ({ organizationId, amount, note, idempotencyKey, createdBy = null }) => {
  int(amount, 'amount');
  return withLock(organizationId, async (t, account) => {
    if (idempotencyKey) {
      const done = await CreditTransaction.findOne({ where: { organizationId: Number(organizationId), note: `debit:${idempotencyKey}` }, transaction: t });
      if (done) return { debited: false };
    }
    await refresh(Number(organizationId), account, t);
    const { allocations, available } = await take(t, Number(organizationId), amount, { type: 'adjust', note: idempotencyKey ? `debit:${idempotencyKey}` : note, createdBy });
    if (!allocations) throw new AppError('The balance is lower than that.', 409, 'INSUFFICIENT_CREDITS', { required: amount, available });
    return { debited: true };
  });
};

// A manual correction from the Admin panel: a new ledger entry, never an edit. `requestKey` makes a repeated submit harmless. `record` runs inside the same
// transaction (the audit entry), so a correction can never exist without one. The customer sees the note; the reason stays in the audit log.
const adjust = async ({ organizationId, direction, amount, expiresAt = null, requestKey, createdBy, record }) => {
  int(amount, 'amount');
  const orgId = int(Number(organizationId), 'organizationId');
  if (!(await Organization.findByPk(orgId, { attributes: ['id'] }))) throw new AppError('Business not found.', 404, 'NOT_FOUND');
  const ref = crypto.createHash('sha256').update(`${orgId}:${requestKey}`).digest('hex').slice(0, 12);
  const adding = direction === 'add';
  const note = `Credits ${adding ? 'added' : 'removed'} by our team (ref ${ref})`;
  return withLock(orgId, async (t, account) => {
    const done = await CreditTransaction.findAll({ where: { organizationId: orgId, note: { [Op.like]: `%(ref ${ref})` } }, attributes: ['amount'], transaction: t });
    if (done.length) {
      if (done.reduce((n, r) => n + r.amount, 0) !== (adding ? amount : -amount)) throw new AppError('This form was already used for a different adjustment. Reload and try again.', 409, 'IDEMPOTENCY_CONFLICT');
      return { applied: false };
    }
    const now = clock.now();
    // a business that is not charged gets no monthly grant from looking at it or correcting it
    if (resolveMode(account) === 'off') await expireLots(orgId, t, now);
    else await refresh(orgId, account, t, now);
    const before = (await spendable(orgId, t, now)).reduce((n, l) => n + l.remaining, 0);
    if (adding) {
      await addLot(t, { organizationId: orgId, source: 'adjustment', amount, expiresAt, idempotencyKey: `panel:${orgId}:${ref}`, note, createdBy });
    } else {
      const { allocations, available } = await take(t, orgId, amount, { type: 'adjust', note, createdBy });
      if (!allocations) throw new AppError(`The balance is ${available} credits, so ${amount} cannot be removed.`, 409, 'INSUFFICIENT_CREDITS', { required: amount, available });
    }
    const result = { applied: true, before, after: before + (adding ? amount : -amount) };
    if (record) await record(t, result);
    return result;
  });
};

const PLAN_CHANGED = 'plan changed';
const PLAN_BACK = 'back on this plan';
// A business that returns to a plan within the month gets back exactly what leaving it took away: no more, and never what it had already used. (This month's credits
// are granted once per plan, so without this it would have none until the 1st.)
const giveBackPlanCredits = async (organizationId, plan, t, now) => {
  if (!plan || plan.billingPeriod !== 'monthly') return;
  const lot = await CreditLot.findOne({ where: { organizationId, source: 'plan', idempotencyKey: `plan:${organizationId}:${monthKey(now)}:${plan.id}`, expiresAt: { [Op.gt]: now } }, transaction: t });
  if (!lot) return;
  const taken = -(Number(await CreditTransaction.sum('amount', { where: { lotId: lot.id, note: [PLAN_CHANGED, PLAN_BACK] }, transaction: t })) || 0);
  if (taken <= 0) return;
  await log(t, { organizationId, type: 'adjust', amount: taken, lotId: lot.id, note: PLAN_BACK });
  await lot.update({ remaining: lot.remaining + taken }, { transaction: t });
};

// Called by billing when a business's plan changes or lapses: plan credits that belong to any OTHER plan are removed (so an upgrade never leaves two plans' credits), and
// the current plan's credits for this period are granted if they are not there yet. Safe to repeat.
const syncPlanCredits = async (organizationId) => withLock(organizationId, async (t, account) => {
  const now = clock.now();
  const { plan } = await effectivePlan(Number(organizationId), account, t, now);
  const lots = await CreditLot.findAll({ where: { organizationId: Number(organizationId), source: 'plan', remaining: { [Op.gt]: 0 } }, transaction: t });
  for (const lot of lots) {
    if (plan && lot.idempotencyKey.endsWith(`:${plan.id}`)) continue;
    await log(t, { organizationId: Number(organizationId), type: 'expire', amount: -lot.remaining, lotId: lot.id, note: PLAN_CHANGED });
    await lot.update({ remaining: 0 }, { transaction: t });
  }
  await giveBackPlanCredits(Number(organizationId), plan, t, now);
  await ensurePeriodGrant(Number(organizationId), account, t, now);
});

// Takes back what is LEFT of one specific grant (a refunded top-up), not whatever expires soonest. Returns how many credits were taken. Safe to repeat.
const revokeLot = async (organizationId, idempotencyKey, note) => withLock(organizationId, async (t) => {
  const lot = await CreditLot.findOne({ where: { organizationId: Number(organizationId), idempotencyKey }, transaction: t });
  if (!lot) return 0;
  // Credits of this grant that were already used (or expired) cannot be taken back. That is a real loss, so it is written down once, as a zero-amount line, instead of
  // being forgotten or turned into a negative lot.
  const gone = lot.granted - lot.remaining;
  const noteKey = `unrecovered lot ${lot.id}`;
  if (gone > 0 && !(await CreditTransaction.findOne({ where: { organizationId: Number(organizationId), lotId: lot.id, amount: 0, note: { [Op.like]: `${noteKey}%` } }, transaction: t }))) {
    await log(t, { organizationId: Number(organizationId), type: 'adjust', amount: 0, lotId: lot.id, note: `${noteKey}: ${gone} of ${lot.granted} credits were already used or had expired, so they could not be taken back (${note})`.slice(0, 255) });
  }
  if (lot.remaining <= 0) return 0;
  const taken = lot.remaining;
  await log(t, { organizationId: Number(organizationId), type: 'adjust', amount: -taken, lotId: lot.id, note });
  await lot.update({ remaining: 0 }, { transaction: t });
  return taken;
});

const setMode = async (organizationId, mode) => {
  if (!MODES.includes(mode)) throw new AppError(`mode must be one of ${MODES.join(', ')}.`, 422, 'VALIDATION_ERROR');
  return withLock(organizationId, async (t, account) => { await account.update({ mode }, { transaction: t }); return mode; });
};

// A free plan with no payment (testing, partners). Grants the plan's credits straight away.
// `record(t, { before, after })` lets the Admin panel write its log entry in the same transaction. Not during a paid term: it would do nothing until that ends.
const freeAccessOf = async (account, t) => (account.compPlanId ? { plan: (await Plan.findByPk(account.compPlanId, { transaction: t }))?.slug || null, until: account.compUntil } : null);
const setComp = async (organizationId, { planSlug, until = null, note = null, record = null }) => {
  const plan = await Plan.findOne({ where: { slug: planSlug } });
  if (!plan) throw new AppError(`No plan with slug "${planSlug}".`, 404, 'NOT_FOUND');
  if (until && (Number.isNaN(new Date(until).getTime()) || new Date(until) <= clock.now())) throw new AppError('"until" must be a date in the future.', 422, 'VALIDATION_ERROR');
  const org = await Organization.findByPk(organizationId, { attributes: ['id'] });
  if (!org) throw new AppError('Business not found.', 404, 'NOT_FOUND');
  return withLock(organizationId, async (t, account) => {
    if (await paidUntil(organizationId, clock.now(), t)) throw new AppError('This business is in a paid term, which free access would not change. Add credits instead, or give free access when the term ends.', 409, 'PAID_TERM');
    const before = await freeAccessOf(account, t);
    await account.update({ compPlanId: plan.id, compUntil: until ? new Date(until) : null, compNote: note }, { transaction: t });
    await ensurePeriodGrant(Number(organizationId), account, t);
    if (record) await record(t, { before, after: await freeAccessOf(account, t) });
    return { plan: plan.slug, until: account.compUntil };
  });
};
const revokeComp = async (organizationId, { record = null } = {}) => withLock(organizationId, async (t, account) => {
  const before = await freeAccessOf(account, t);
  if (record && !before) throw new AppError('This business has no free access.', 409, 'NO_FREE_ACCESS');
  await account.update({ compPlanId: null, compUntil: null, compNote: null }, { transaction: t });
  if (record) await record(t, { before, after: null });
  return true;
});

// ---- housekeeping (run by the daily sweeper) ----------------------------------------------------------------------------------------------------------
// A hold left "held" long after its request must have ended means the process died before settling. The action's outcome is unknown, so the credits are given back.
const sweepStaleHolds = async () => {
  const cutoff = new Date(clock.now().getTime() - env.billing.staleHoldMinutes * 60000);
  // "stale" = no sign of life since the cutoff: a running request refreshes heartbeatAt (see touch), so a long job is never released under it
  const opCutoff = new Date(clock.now().getTime() - env.billing.operationMaxMinutes * 60000);
  // A hold tied to a provider job (operationRef) may legitimately outlive its request: it is left to the job recovery (recoverVideos) until the hard maximum.
  const stale = await CreditHold.findAll({ where: { status: 'held', createdAt: { [Op.lt]: cutoff }, [Op.and]: [{ [Op.or]: [{ heartbeatAt: null }, { heartbeatAt: { [Op.lt]: cutoff } }] }, { [Op.or]: [{ operationRef: null }, { createdAt: { [Op.lt]: opCutoff } }] }] }, attributes: ['id'], limit: 500 });
  let released = 0;
  for (const h of stale) if (await release(h.id, 'released: request never finished')) released += 1;
  return released;
};
// A zero-amount ledger line that records an administrative action (who/what), so a mode change or override is never silent. It never changes a balance.
const recordAdminEvent = (organizationId, note, actor = 'cli') => withLock(organizationId, (t) => log(t, { organizationId: Number(organizationId), type: 'adjust', amount: 0, note: `admin[${String(actor).slice(0, 30)}]: ${note}`.slice(0, 255) }));

// Marks a hold as still in use. Cheap and lock-free (one row, never changes the balance).
const touch = async (holdId) => { const [n] = await CreditHold.update({ heartbeatAt: clock.now() }, { where: { id: holdId, status: 'held' } }); return n > 0; };
// Ties a hold to a long-running provider job, so the cleanup job leaves it for the job's own recovery. Only a hold that is still held can be tied.
const attachOperation = async (holdId, ref) => { const [n] = await CreditHold.update({ operationRef: String(ref).slice(0, 80), heartbeatAt: clock.now() }, { where: { id: holdId, status: 'held' } }); return n > 0; };
const sweepExpired = async () => {
  const rows = await CreditLot.findAll({ where: { remaining: { [Op.gt]: 0 }, expiresAt: { [Op.lte]: clock.now() } }, attributes: ['organizationId'], group: ['organization_id'], limit: 1000 });
  let lots = 0;
  for (const r of rows) lots += await withLock(r.organizationId, (t) => expireLots(r.organizationId, t));
  return lots;
};

module.exports = {
  clock, MODES, getMode, resolveMode, withLock, planOf, freePlanId, priceOf, priceFor, prices, balance, history, adjust,
  reserve, commit, release, touch, attachOperation, recordAdminEvent, refund, grant, debit, setMode, setComp, revokeComp, ensurePeriodGrant, syncPlanCredits, revokeLot, sweepStaleHolds, sweepExpired,
};
