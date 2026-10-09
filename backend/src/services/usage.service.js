const { Op, fn, col, literal } = require('sequelize');
const { UsageEvent } = require('../models');
const { assertMembership } = require('./organizationAccess.service');

// Observation before deletion (UX consolidation, Step 25). Evidence only: nothing here removes or hides anything.
const KINDS = ['route', 'action'];
const MAX_BATCH = 50;
const ROUTE = /^\/[A-Za-z0-9/_\-.[\]]{0,118}$/; // a route pattern, never a query string
const ACTION = /^[A-Za-z][A-Za-z0-9_]{0,99}$/; // an API endpoint name
const ADMIN_ROLES = ['owner', 'admin'];

// Keep only well-formed events; anything else is dropped silently (observation must never get in the way of the product).
const clean = (events) => (Array.isArray(events) ? events : []).slice(0, MAX_BATCH).flatMap((e) => {
  if (!e || !KINDS.includes(e.kind) || typeof e.name !== 'string') return [];
  if (!(e.kind === 'route' ? ROUTE : ACTION).test(e.name)) return [];
  const status = e.status === 'ok' || e.status === 'error' ? e.status : null;
  return [{ kind: e.kind, name: e.name, status }];
});

// Any member may record their own use.
const record = async (organizationId, userId, events) => {
  await assertMembership(organizationId, userId);
  const rows = clean(events).map((e) => ({ ...e, organizationId, userId }));
  if (rows.length) await UsageEvent.bulkCreate(rows);
  return { accepted: rows.length };
};

// Only owners and admins see how the workspace is used. One row per route or action: how often, by how many people, how many errors, last seen.
const summary = async (organizationId, userId, days = 30) => {
  await assertMembership(organizationId, userId, ADMIN_ROLES);
  const window = Math.min(Math.max(parseInt(days, 10) || 30, 1), 180);
  const since = new Date(Date.now() - window * 24 * 60 * 60 * 1000);
  const rows = await UsageEvent.findAll({
    attributes: ['kind', 'name', [fn('COUNT', col('id')), 'total'], [fn('SUM', literal("CASE WHEN status = 'error' THEN 1 ELSE 0 END")), 'errors'], [fn('COUNT', fn('DISTINCT', col('user_id'))), 'people'], [fn('MAX', col('created_at')), 'lastAt']],
    where: { organizationId, createdAt: { [Op.gte]: since } },
    group: ['kind', 'name'],
    raw: true,
  });
  return { days: window, since, items: rows.map((r) => ({ kind: r.kind, name: r.name, total: Number(r.total), errors: Number(r.errors || 0), people: Number(r.people), lastAt: r.lastAt })) };
};

module.exports = { record, summary, clean, MAX_BATCH };
