// Credit Management: what each action costs, the credit packs and the credit rules. A published change is a new version with a date; nothing that exists is
// edited, paid terms keep what they were bought with, and every change asks for the password and a reason and is written to the audit log with it.
const m = require('../../models');
const env = require('../../config/env');
const AppError = require('../../errors/AppError');
const access = require('./access.service');
const { record, effectiveTime, wholeSecond, money } = require('./pricing.service');
const sync = require('../pricing/sync');
const publishing = require('../pricing/apply');
const kinds = require('../pricing/kinds');
const { CHARGE_UNIT } = require('../pricing/chargeUnit');
const resolver = require('../pricing/resolver');
const { MONTHS } = require('../pricing/terms');

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

// ---- how many people a change can reach ----------------------------------------------------------------------------------------------------------
const paidBusinesses = () => m.BillingSubscription.count({ where: { status: 'active', paidThrough: { [m.Sequelize.Op.gt]: new Date() } } });
const chargedBusinesses = async () => {
  if (env.billing.defaultMode !== 'enforce') return m.BillingAccount.count({ where: { mode: 'enforce' } });
  return (await m.Organization.count()) - (await m.BillingAccount.count({ where: { mode: ['off', 'shadow'] } }));
};

// ---- the three things, each with the same shape ---------------------------------------------------------------------------------------------------
const ITEMS = {
  action: {
    load: async (key) => {
      const row = await m.CreditAction.findByPk(String(key));
      if (!row) throw new AppError('Action not found.', 404, 'NOT_FOUND');
      return row;
    },
    id: (row) => row.actionKey,
    name: (row) => row.label,
    live: async (row) => ({ charged: !!row.isActive, credits: row.credits }),
    values: (v) => ({ charged: v.isActive !== false, credits: v.credits }),
    columns: (values, row) => ({ actionKey: row.actionKey, credits: values.credits, unit: CHARGE_UNIT, label: row.label, isActive: values.charged }),
    changes: (from, to) => {
      const cost = (v) => (v.charged ? plural(v.credits, 'credit', 'credits') : 'free');
      return cost(from) === cost(to) ? [] : [{ field: 'cost', label: 'Cost per request', from: cost(from), to: cost(to) }];
    },
    assess: async (from, to, { paid, charged }) => {
      const before = from.charged ? from.credits : 0;
      const after = to.charged ? to.credits : 0;
      const warnings = [];
      if (after > before && paid) warnings.push(`${plural(paid, 'business', 'businesses')} in a paid term ${paid === 1 ? 'keeps' : 'keep'} paying the cost they bought at, until their term ends.`);
      if (after < before) warnings.push('The lower cost applies to everyone at once, including businesses in a paid term.');
      if (!to.charged) warnings.push('No credits will be taken for this action.');
      if (!charged) warnings.push('No business is charged credits at the moment, so nobody pays differently until billing is switched to enforce.');
      return { warnings, reachesPaid: after > before };
    },
  },
  pack: {
    load: async (id) => {
      const row = await m.CreditPack.findByPk(Number(id));
      if (!row) throw new AppError('Credit pack not found.', 404, 'NOT_FOUND');
      return row;
    },
    id: (row) => row.id,
    name: (row) => row.slug,
    live: async (row) => ({ onSale: !!row.isActive, credits: row.credits, pricePaise: row.pricePaise }),
    values: (v) => ({ onSale: !!v.isActive, credits: v.credits, pricePaise: v.pricePaise }),
    columns: (values, row) => ({ packId: row.id, slug: row.slug, credits: values.credits, pricePaise: values.pricePaise, isActive: values.onSale }),
    changes: (from, to) => {
      const out = [];
      if (from.onSale !== to.onSale) out.push({ field: 'onSale', label: 'On sale', from: from.onSale ? 'yes' : 'no', to: to.onSale ? 'yes' : 'no' });
      if (from.credits !== to.credits) out.push({ field: 'credits', label: 'Credits in the pack', from: String(from.credits), to: String(to.credits) });
      if (from.pricePaise !== to.pricePaise) out.push({ field: 'pricePaise', label: 'Price, before GST', from: money(from.pricePaise), to: money(to.pricePaise) });
      return out;
    },
    assess: async (from, to) => {
      const warnings = [];
      if (from.credits !== to.credits || from.pricePaise !== to.pricePaise) warnings.push('This applies to checkouts started from then on. Credits already bought do not change.');
      if (from.onSale && !to.onSale) warnings.push('Nobody can buy this pack once it applies.');
      return { warnings, reachesPaid: false };
    },
  },
  policy: {
    load: async () => ({}),
    id: () => 'credit_rules',
    name: () => 'Credit rules',
    live: async () => { const { topupValidDays, refundValidDays, slideRegenerations } = await resolver.rulesAt(); return { topupValidDays, refundValidDays, slideRegenerations }; },
    values: (v) => { const all = { ...resolver.defaultRules(), ...v.policies }; return { topupValidDays: all.topupValidDays, refundValidDays: all.refundValidDays, slideRegenerations: all.slideRegenerations }; },
    columns: (values) => ({ policies: { monthlyExpiry: 'first_of_month_utc', termMonths: MONTHS, ...values } }),
    changes: (from, to) => Object.entries(RULE_LABELS).filter(([key]) => from[key] !== to[key]).map(([field, label]) => ({ field, label, from: String(from[field]), to: String(to[field]) })),
    assess: async (from, to, { paid }) => {
      const warnings = [];
      if (from.topupValidDays !== to.topupValidDays) warnings.push('The new validity applies to packs bought from then on. Credits already bought keep their expiry date.');
      const lowered = ['refundValidDays', 'slideRegenerations'].filter((k) => to[k] < from[k]);
      if (lowered.length && paid) warnings.push(`${plural(paid, 'business', 'businesses')} in a paid term ${paid === 1 ? 'keeps' : 'keep'} what applied when they bought, until their term ends.`);
      return { warnings, reachesPaid: lowered.length > 0 };
    },
  },
};
const RULE_LABELS = { topupValidDays: 'Days bought credits stay valid', refundValidDays: 'Days returned credits stay valid, if their own have expired', slideRegenerations: 'Free remakes of one carousel slide' };

// ---- reading -------------------------------------------------------------------------------------------------------------------------------------
const versionsWhere = async (kind, id) => ({ ...kinds.KINDS[kind].where(id), ...await kinds.live(kind) });


const entriesFor = (kind, id) => m.AdminAuditLog.findAll({ where: { entityType: kinds.KINDS[kind].entityType, entityId: String(id), action: ['pricing.published', 'pricing.publish_cancelled'] }, order: [['id', 'ASC']] });

// What the screen shows for each row of one kind: what applies now, the version it came from, and a change that is waiting. The versions are read once for
// the whole list, not once per row.
const describeAll = async (kind, rows) => {
  const item = ITEMS[kind];
  const { Model, keyOf } = kinds.KINDS[kind];
  const waiting = await kinds.pending(kind);
  const skip = new Set([...await kinds.cancelledIds(kind), ...waiting.map((v) => v.id)]);
  const applied = new Map(); // the newest version that is neither cancelled nor still waiting
  for (const v of await Model().findAll({ order: [['effectiveFrom', 'ASC'], ['id', 'ASC']] })) if (!skip.has(v.id)) applied.set(keyOf(v), v.id);
  return Promise.all(rows.map(async (row) => {
    const id = item.id(row);
    const current = await item.live(row);
    const next = waiting.find((v) => keyOf(v) === id);
    let scheduled = null;
    if (next) {
      const values = item.values(next);
      const entry = (await entriesFor(kind, id)).filter((e) => e.action === 'pricing.published').pop();
      scheduled = { versionId: next.id, effectiveAt: next.effectiveFrom, values, changes: item.changes(current, values), by: entry?.actorLabel || null, reason: entry?.reason || null };
    }
    return { id, name: item.name(row), current, versionId: applied.get(id) ?? null, scheduled };
  }));
};

// History is brought up to date first (sync.mirror): what is shown is then a recorded version, and changes made outside the panel are on record.
const catalog = async () => {
  await sync.mirror();
  const actions = await m.CreditAction.findAll({ order: [['label', 'ASC']] });
  const packs = await m.CreditPack.findAll({ order: [['credits', 'ASC'], ['id', 'ASC']] });
  return {
    actions: (await describeAll('action', actions)).map((a, i) => ({ ...a, provisional: !!actions[i].provisional })),
    packs: await describeAll('pack', packs),
    rules: (await describeAll('policy', [{}]))[0],
    ruleLabels: RULE_LABELS,
    chargeUnit: CHARGE_UNIT, // the only one billing supports
    paidBusinesses: await paidBusinesses(),
    chargedBusinesses: await chargedBusinesses(),
    defaultMode: env.billing.defaultMode,
    protection: env.pricing.termProtection,
  };
};

const history = async (kind, key) => {
  const item = ITEMS[kind];
  const row = await item.load(key);
  const id = item.id(row);
  const versions = await kinds.KINDS[kind].Model().findAll({ where: kinds.KINDS[kind].where(id), order: [['id', 'DESC']], limit: 100 });
  const events = await m.PriceVersionEvent.findAll({ where: { kind, versionId: versions.map((v) => v.id) } });
  const entries = await entriesFor(kind, id);
  const of = (versionId, action) => entries.find((e) => e.action === action && e.newValue?.versionId === versionId);
  return {
    name: item.name(row),
    versions: versions.map((v) => {
      const event = events.find((e) => e.versionId === v.id)?.event;
      const published = of(v.id, 'pricing.published');
      const cancelled = of(v.id, 'pricing.publish_cancelled');
      return {
        id: v.id, effectiveAt: v.effectiveFrom, createdAt: v.createdAt, source: v.source,
        state: event === 'cancelled' ? 'cancelled' : v.source === 'admin' && event !== 'applied' ? 'scheduled' : 'applied',
        values: item.values(v), by: published?.actorLabel || null, reason: published?.reason || null, cancelledBy: cancelled?.actorLabel || null, cancelReason: cancelled?.reason || null,
      };
    }),
  };
};

// ---- publishing ----------------------------------------------------------------------------------------------------------------------------------
const prepare = async (kind, key, input) => {
  const item = ITEMS[kind];
  const row = await item.load(key);
  const at = effectiveTime(input.effectiveAt);
  const live = await item.live(row);
  const changes = item.changes(live, input.values);
  if (!changes.length) throw new AppError('Nothing is different from what applies now.', 422, 'NO_CHANGE');
  const paid = await paidBusinesses();
  const { warnings, reachesPaid } = await item.assess(live, input.values, { paid, charged: await chargedBusinesses() });
  // With protection switched off, a dearer cost or a tighter rule would reach people in the middle of a term they paid for.
  if (!env.pricing.termProtection && paid && reachesPaid) throw new AppError('Paid-term protection is switched off (PRICING_TERM_PROTECTION), so this would change what businesses have already paid for. Switch it on first.', 409, 'PROTECTION_OFF');
  return { item, row, at, live, changes, warnings, impact: { paid } };
};

const preview = async (kind, key, input) => {
  await sync.mirror();
  const { changes, warnings, impact, at } = await prepare(kind, key, input);
  return { changes, warnings, impact, effectiveAt: at };
};

const publish = async (actor, kind, key, input) => {
  await access.assertPassword(actor.user.id, input.password);
  await sync.run(); // scheduled changes due by now are applied, and every paid business has its terms on record
  const { item, row, at, changes } = await prepare(kind, key, input);
  const { Model, where, entityType, liveRow } = kinds.KINDS[kind];
  const id = item.id(row);
  const versionId = await m.sequelize.transaction(async (transaction) => {
    // a lock makes two people publishing the same thing take turns (see liveRow in kinds.js for what is locked)
    const probe = kind === 'action' ? { actionKey: id } : { packId: id };
    const locked = await liveRow(probe, { transaction, lock: transaction.LOCK.UPDATE });
    const [waiting] = await kinds.pending(kind, where(id), { transaction });
    if (waiting) throw new AppError('A change is already scheduled. Cancel it before publishing another.', 409, 'ALREADY_SCHEDULED');
    const newest = await Model().findOne({ where: await versionsWhere(kind, id), order: [['effectiveFrom', 'DESC'], ['id', 'DESC']], transaction });
    if ((newest?.id ?? null) !== input.expectedVersionId) throw new AppError('This changed while you were editing it. Reload and try again.', 409, 'STALE');
    const live = await item.live(kind === 'policy' ? {} : locked);
    const columns = item.columns(input.values, kind === 'policy' ? {} : locked);
    const version = await Model().create({ ...columns, effectiveFrom: at || wholeSecond(new Date()), source: 'admin', createdBy: actor.user.id }, { transaction });
    await record(actor, {
      action: 'pricing.published', entityType, entityId: id, reason: input.reason,
      previous: live, next: { versionId: version.id, effectiveFrom: version.effectiveFrom, scheduled: !!at, ...input.values },
    }, { transaction });
    if (!at) await publishing.writeOther(kind, version, { transaction, actorUserId: actor.user.id, row: locked });
    return version.id;
  });
  return { versionId, effectiveAt: at, scheduled: !!at, changes };
};

// A new pack exists from now (on sale or not); later changes to it are published like any other.
const createPack = async (actor, { values, reason, password }) => {
  await access.assertPassword(actor.user.id, password);
  await sync.mirror();
  const add = () => m.sequelize.transaction(async (transaction) => {
    const taken = new Set((await m.CreditPack.findAll({ attributes: ['slug'], transaction })).map((p) => p.slug));
    let slug = `pack_${values.credits}`;
    for (let n = 2; taken.has(slug); n += 1) slug = `pack_${values.credits}_${n}`;
    const pack = await m.CreditPack.create({ slug, credits: values.credits, pricePaise: values.pricePaise, isActive: values.onSale }, { transaction });
    const version = await m.PackVersion.create({ packId: pack.id, slug, credits: pack.credits, pricePaise: pack.pricePaise, isActive: values.onSale, effectiveFrom: wholeSecond(new Date()), source: 'admin', createdBy: actor.user.id }, { transaction });
    await m.PriceVersionEvent.create({ kind: 'pack', versionId: version.id, event: 'applied', actorUserId: actor.user.id }, { transaction });
    await record(actor, { action: 'pricing.published', entityType: 'credit_pack', entityId: pack.id, reason, next: { versionId: version.id, slug, created: true, ...values } }, { transaction });
    return { packId: pack.id, slug };
  });
  for (let tries = 1; ; tries += 1) {
    try { return await add(); } catch (err) { if (err.name !== 'SequelizeUniqueConstraintError' || tries >= 5) throw err; } // somebody else took that name this very moment: take the next one
  }
};

const cancel = async (actor, kind, versionId, { reason, password }) => {
  await access.assertPassword(actor.user.id, password);
  await publishing.applyDue();
  const { Model, liveRow, keyOf, entityType } = kinds.KINDS[kind];
  const version = await Model().findByPk(versionId);
  if (!version || version.source !== 'admin') throw new AppError('Scheduled change not found.', 404, 'NOT_FOUND');
  await m.sequelize.transaction(async (transaction) => {
    await liveRow(version, { transaction, lock: transaction.LOCK.UPDATE });
    const done = await m.PriceVersionEvent.findOne({ where: { kind, versionId: version.id }, transaction });
    const tooLate = () => new AppError('That change has already taken effect. Publish a new one to change it.', 409, 'NOT_SCHEDULED');
    if (done) throw done.event === 'applied' ? tooLate() : new AppError('That change is already cancelled.', 409, 'NOT_SCHEDULED');
    // the rules are read from their versions, so one whose time has come is in force even before it is marked
    if (version.effectiveFrom <= new Date()) throw tooLate();
    await m.PriceVersionEvent.create({ kind, versionId: version.id, event: 'cancelled', actorUserId: actor.user.id }, { transaction });
    await record(actor, { action: 'pricing.publish_cancelled', entityType, entityId: keyOf(version), reason, next: { versionId: version.id, effectiveFrom: version.effectiveFrom } }, { transaction });
  });
};

module.exports = { catalog, history, preview, publish, createPack, cancel, RULE_LABELS };
