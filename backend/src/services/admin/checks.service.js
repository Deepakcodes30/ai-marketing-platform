// Checks: is the system set up to take money, do its records add up, and does what is charged match the recorded prices? Read-only, apart from confirming
// prices. Nothing here switches billing on: that stays a setting on the server.
const { QueryTypes } = require('sequelize');
const m = require('../../models');
const AppError = require('../../errors/AppError');
const access = require('./access.service');
const { record } = require('./pricing.service');
const readiness = require('../billingReadiness.service');
const billingAudit = require('../billingAudit.service');
const sync = require('../pricing/sync');
const resolver = require('../pricing/resolver');

const DAY = 86400000;

// The last run of each background job. Every job runs at least once a day.
const jobs = async (now = new Date()) => {
  const rows = await m.sequelize.query('SELECT name, last_status AS status, last_finished_at AS finishedAt, last_started_at AS startedAt FROM scheduler_leases ORDER BY name', { type: QueryTypes.SELECT });
  return rows.map((r) => {
    const last = r.finishedAt || r.startedAt;
    const silent = !last || now - new Date(last) > 2 * DAY;
    return { name: r.name, lastRun: last, state: silent ? 'silent' : r.status === 'failed' ? 'failed' : 'ok' };
  });
};

// Settings on the server that used to decide something and no longer do.
const retiredSettings = async () => {
  const out = [];
  const days = Number(process.env.TOPUP_VALID_DAYS);
  const rule = (await resolver.rulesAt()).topupValidDays;
  if (days > 0 && Math.floor(days) !== rule) out.push(`TOPUP_VALID_DAYS is ${days} on the server, but bought credits last ${rule} days: that is set in Credit Management now.`);
  if (process.env.AI_RATE_CARD_PATH) out.push('AI_RATE_CARD_PATH is set on the server but no longer read. Enter those prices in AI Provider & Cost.');
  return out;
};

const all = async () => {
  const setup = await readiness.preflight();
  const records = await billingAudit.audit();
  const unconfirmed = await readiness.unconfirmedPrices();
  return {
    checkedAt: new Date(),
    setup: { ok: setup.ok, failures: setup.failures, warnings: setup.warnings, items: setup.items },
    records: { ok: records.ok, errors: records.errors, warnings: records.warnings, findings: records.findings.slice(0, 100) },
    priceDifferences: (await sync.differences()).length,
    unconfirmed: {
      actions: unconfirmed.actions.map((a) => ({ key: a.actionKey, label: a.label, credits: a.credits })),
      plans: unconfirmed.plans.map((p) => ({ slug: p.slug, name: p.name, pricePaise: p.pricePaise })),
    },
    jobs: await jobs(),
    retired: await retiredSettings(),
    modes: await readiness.rolloutStatus().then((r) => ({ defaultMode: r.defaultMode, ...r.byMode })),
  };
};

// "These prices are right as they are." `actions` and `plans` are what the administrator saw: { key: credits }, { slug: paise }. Changes no price.
const confirmPrices = async (actor, { actions, plans, reason, password }) => {
  await access.assertPassword(actor.user.id, password);
  return m.sequelize.transaction(async (transaction) => {
    const stale = () => new AppError('A price changed while you were looking at it. Reload and check it again.', 409, 'STALE');
    const rows = await m.CreditAction.findAll({ where: { actionKey: Object.keys(actions) }, transaction, lock: transaction.LOCK.UPDATE });
    if (rows.length !== Object.keys(actions).length || rows.some((r) => r.credits !== actions[r.actionKey])) throw stale();
    const sold = await m.Plan.findAll({ where: { slug: Object.keys(plans) }, transaction, lock: transaction.LOCK.UPDATE });
    if (sold.length !== Object.keys(plans).length || sold.some((p) => p.pricePaise !== plans[p.slug])) throw stale();
    if (!rows.length && !sold.length) throw new AppError('There is nothing to confirm.', 422, 'NO_CHANGE');
    for (const r of rows) await r.update({ provisional: false }, { transaction });
    // plans confirmed earlier stay confirmed: the newest entry carries them all
    const before = await m.AdminAuditLog.findOne({ where: { action: 'pricing.prices_confirmed' }, order: [['id', 'DESC']], transaction });
    await record(actor, { action: 'pricing.prices_confirmed', entityType: 'prices', reason, next: { actions: rows.length, plans: { ...(before?.newValue?.plans || {}), ...plans } } }, { transaction });
    return { actions: rows.length, plans: sold.length };
  });
};

module.exports = { all, jobs, confirmPrices };
