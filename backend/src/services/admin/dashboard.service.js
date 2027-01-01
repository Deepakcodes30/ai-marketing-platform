// The Overview page: where the business stands, as far as the administrator's role may see, and what needs someone's attention. Read-only.
const { Op, QueryTypes } = require('sequelize');
const m = require('../../models');
const { can } = require('../../config/adminRoles');
const providers = require('./providers.service');
const checks = require('./checks.service');
const readiness = require('../billingReadiness.service');
const billingAudit = require('../billingAudit.service');
const publishing = require('../pricing/apply');
const kinds = require('../pricing/kinds');

const DAY = 86400000;
const TREND = 6; // months
const SOON = 14 * DAY;
const two = (n) => Math.round(n * 100) / 100;
const monthKey = (d) => d.toISOString().slice(0, 7);

// This month, and the months before it, the same way the AI Provider & Cost page works them out.
const money = async (now) => {
  const first = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const months = [];
  for (let i = TREND - 1; i >= 0; i -= 1) {
    const o = await providers.overview({ month: monthKey(providers.addMonths(first, -i)) });
    months.push({ month: o.month, earned: o.revenue.spread, received: o.revenue.net, cost: o.cost, left: two(o.revenue.spread - o.cost), unknownCalls: o.unknownCalls });
  }
  return { current: months[months.length - 1], trend: months };
};

const named = async (rows) => {
  const names = new Map((await m.Organization.findAll({ where: { id: rows.map((r) => r.organizationId) }, attributes: ['id', 'name'] })).map((o) => [o.id, o.name]));
  return rows.map((r) => ({ ...r, name: names.get(r.organizationId) || null })).filter((r) => r.name !== null);
};
const customers = async (now) => {
  const since = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const plans = new Map((await m.Plan.findAll({ attributes: ['id', 'name'] })).map((p) => [p.id, p.name]));
  const paid = await m.BillingSubscription.findAll({ where: { status: 'active', paidThrough: { [Op.gt]: now } }, attributes: ['organizationId', 'planId', 'paidThrough'], order: [['paidThrough', 'ASC']], raw: true });
  const free = (await m.BillingAccount.findAll({ where: { compPlanId: { [Op.ne]: null }, [Op.or]: [{ compUntil: null }, { compUntil: { [Op.gt]: now } }] }, attributes: ['organizationId', 'compPlanId', 'compUntil'], order: [['compUntil', 'ASC']], raw: true }))
    .filter((a) => !paid.some((p) => p.organizationId === a.organizationId)); // what was paid for comes first
  const byPlan = new Map();
  for (const p of paid) byPlan.set(p.planId, (byPlan.get(p.planId) || 0) + 1);
  const soon = (d) => d && new Date(d) - now <= SOON;
  return {
    people: await m.User.count(),
    businesses: await m.Organization.count(),
    newBusinesses: await m.Organization.count({ where: { createdAt: { [Op.gte]: since } } }),
    suspended: await m.Organization.count({ where: { status: 'suspended' } }),
    paying: paid.length,
    payingByPlan: [...byPlan].map(([id, n]) => ({ plan: plans.get(id) || 'Unknown', businesses: n })).sort((a, b) => b.businesses - a.businesses),
    freeAccess: free.length,
    endingSoon: (await named([
      ...paid.filter((p) => soon(p.paidThrough)).map((p) => ({ organizationId: p.organizationId, kind: 'paid', plan: plans.get(p.planId) || null, until: p.paidThrough })),
      ...free.filter((a) => soon(a.compUntil)).map((a) => ({ organizationId: a.organizationId, kind: 'free', plan: plans.get(a.compPlanId) || null, until: a.compUntil })),
    ])).sort((a, b) => new Date(a.until) - new Date(b.until)).slice(0, 10),
  };
};

const credits = async (now) => {
  const since = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const rows = await m.sequelize.query(`SELECT type, SUM(amount) AS amount FROM credit_transactions WHERE created_at >= :since GROUP BY type`, { replacements: { since }, type: QueryTypes.SELECT });
  const sum = (type) => Number(rows.find((r) => r.type === type)?.amount) || 0;
  // an action that failed gave its credits back: what it used is the two together, per hold
  const actions = await m.sequelize.query(`
    SELECT h.action_key AS actionKey, COUNT(*) AS times, SUM(h.amount) AS credits FROM credit_holds h
    WHERE h.status = 'committed' AND h.created_at >= :since GROUP BY h.action_key ORDER BY credits DESC LIMIT 5`, { replacements: { since }, type: QueryTypes.SELECT });
  const labels = new Map((await m.CreditAction.findAll({ attributes: ['actionKey', 'label'] })).map((a) => [a.actionKey, a.label]));
  return {
    given: sum('grant'),
    used: -(sum('spend') + sum('refund')) || 0,
    top: actions.map((a) => ({ action: labels.get(a.actionKey) || a.actionKey, times: Number(a.times), credits: Number(a.credits) })),
    modes: await readiness.rolloutStatus().then((r) => ({ defaultMode: r.defaultMode, ...r.byMode })),
  };
};

// Things somebody should do something about, each shown only to a role that can. `level`: problem | todo | info
const attention = async (role, now) => {
  const out = [];
  const add = (permission, level, text, href) => { if (can(role, permission)) out.push({ level, text, href }); };
  const some = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  if (can(role, 'transactions.view')) {
    const [payments, notices] = [await billingAudit.payments(null), await billingAudit.webhooks()];
    const errors = payments.filter((f) => f.severity === 'error').length;
    if (errors) add('transactions.view', 'problem', `${some(errors, 'payment needs', 'payments need')} attention.`, can(role, 'system.check') ? '/admin/checks' : '/admin/transactions');
    for (const f of notices) add('transactions.view', 'problem', f.text, '/admin/transactions');
  }
  if (can(role, 'system.check')) {
    const failed = (await checks.jobs(now)).filter((j) => j.state !== 'ok').length;
    if (failed) add('system.check', 'problem', `${some(failed, 'background job', 'background jobs')} failed or stopped running.`, '/admin/checks');
  }
  if (can(role, 'admins.manage') && !(await require('./team.service').hasOwner())) add('admins.manage', 'problem', 'No primary owner is set, so one Super Admin can remove any other. Set it on the server: npm run admin -- set-owner <email> --reason "why".', '/admin/administrators');
  if (can(role, 'pricing.view')) {
    const empty = (await m.Plan.findAll({ where: { isActive: true }, include: [{ model: m.Feature, as: 'features', attributes: ['id'] }] })).filter((p) => !p.features.length);
    if (empty.length) add('pricing.view', 'problem', `${empty.map((p) => p.name).join(' and ')} ${empty.length === 1 ? 'includes' : 'include'} no features, so businesses on ${empty.length === 1 ? 'it' : 'them'} can use nothing a plan unlocks.`, '/admin/pricing');
    const waiting = (await publishing.pending()).length;
    const others = [await kinds.pending('action'), await kinds.pending('pack'), await kinds.pending('policy')].flat().length;
    if (waiting) add('pricing.view', 'info', `${some(waiting, 'plan change is', 'plan changes are')} scheduled.`, '/admin/pricing');
    if (others) add('credits.view', 'info', `${some(others, 'credit change is', 'credit changes are')} scheduled.`, '/admin/credits');
  }
  if (can(role, 'pricing.publish')) {
    const u = await readiness.unconfirmedPrices();
    const n = u.actions.length + u.plans.length;
    if (n) add('pricing.publish', 'todo', `${some(n, 'price has', 'prices have')} not been confirmed.`, '/admin/checks');
  }
  if (can(role, 'providers.view')) {
    const { models, fx } = await providers.prices();
    const bare = models.filter((x) => x.recentCalls && !x.current).length;
    if (bare) add('providers.view', 'todo', `${some(bare, 'AI model in use has', 'AI models in use have')} no price, so some AI costs are unknown.`, '/admin/providers');
    if (!fx.current) add('providers.view', 'todo', 'There is no dollar exchange rate, so dollar costs cannot be shown in rupees.', '/admin/providers');
  }
  const rank = { problem: 0, todo: 1, info: 2 };
  return out.sort((a, b) => rank[a.level] - rank[b.level]);
};

const dashboard = async (actor) => {
  const { role } = actor.member;
  const now = new Date();
  return {
    at: now,
    month: monthKey(now),
    attention: await attention(role, now),
    money: can(role, 'providers.view') && can(role, 'transactions.view') ? await money(now) : null,
    customers: can(role, 'customers.view') ? await customers(now) : null,
    credits: can(role, 'credits.view') ? await credits(now) : null,
  };
};

module.exports = { dashboard };
