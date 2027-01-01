// Payments and credit movements across every business, newest first. Read-only: these records are written by payments, refunds and the credit ledger.
const { Op } = require('sequelize');
const m = require('../../models');
const { like } = require('./adjustments.service');
const { can } = require('../../config/adminRoles');

const PAGE = 50;
const page = (rows, shape) => ({ items: rows.slice(0, PAGE).map(shape), nextBefore: rows.length > PAGE ? Number(rows[PAGE - 1].id) : null });
const namesOf = async (rows) => new Map((await m.Organization.findAll({ where: { id: [...new Set(rows.map((r) => r.organizationId))] }, attributes: ['id', 'name'] })).map((o) => [o.id, o.name]));
// by business name or number
const businessesLike = async (text) => {
  const found = await m.Organization.findAll({ where: { [Op.or]: [{ name: { [Op.like]: like(text) } }, ...(/^\d{1,9}$/.test(text) ? [{ id: Number(text) }] : [])] }, attributes: ['id'], limit: 500 });
  return found.map((o) => o.id);
};

// Also by invoice number, or the payment provider's own payment or order id.
const payments = async ({ search = '', status, before } = {}) => {
  const where = status ? { status } : { status: { [Op.ne]: 'created' } }; // a checkout that was opened and left is only listed when asked for
  if (before) where.id = { [Op.lt]: before };
  if (search) {
    const invoices = await m.BillingInvoice.findAll({ where: { number: { [Op.like]: like(search) } }, attributes: ['paymentId'], limit: 500 });
    where[Op.or] = [{ organizationId: await businessesLike(search) }, { id: invoices.map((i) => i.paymentId) }, { providerPaymentId: search }, { providerOrderId: search }];
  }
  const rows = await m.BillingPayment.findAll({ where, order: [['id', 'DESC']], limit: PAGE + 1 });
  const ids = rows.map((r) => r.id);
  const [names, invoices, notes] = [await namesOf(rows), await m.BillingInvoice.findAll({ where: { paymentId: ids }, attributes: ['paymentId', 'number'] }), await m.BillingCreditNote.findAll({ where: { paymentId: ids }, attributes: ['paymentId', 'number', 'totalPaise'] })];
  const invoiceOf = new Map(invoices.map((i) => [String(i.paymentId), i.number]));
  return page(rows, (r) => {
    const refunds = notes.filter((n) => String(n.paymentId) === String(r.id));
    return {
      id: Number(r.id), organizationId: r.organizationId, business: names.get(r.organizationId) || null, kind: r.kind, item: r.item, months: r.months, credits: r.credits, status: r.status,
      subtotalPaise: r.subtotalPaise, totalPaise: r.totalPaise, refundedPaise: refunds.reduce((n, x) => n + x.totalPaise, 0),
      provider: r.provider, providerPaymentId: r.providerPaymentId, invoice: invoiceOf.get(String(r.id)) || null, creditNotes: refunds.map((x) => x.number), createdAt: r.createdAt, paidAt: r.paidAt,
    };
  });
};

const creditMovements = async (actor, { search = '', type, before } = {}) => {
  const where = {};
  if (type) where.type = type;
  if (before) where.id = { [Op.lt]: before };
  if (search) where.organizationId = await businessesLike(search);
  const rows = await m.CreditTransaction.findAll({ where, order: [['id', 'DESC']], limit: PAGE + 1 });
  const names = await namesOf(rows);
  const named = can(actor.member.role, 'customers.pii.view'); // some notes were typed by the team and can name people
  const labels = new Map((await m.CreditAction.findAll({ attributes: ['actionKey', 'label'] })).map((a) => [a.actionKey, a.label]));
  return page(rows, (r) => ({ id: Number(r.id), organizationId: r.organizationId, business: names.get(r.organizationId) || null, type: r.type, amount: r.amount, action: r.actionKey ? labels.get(r.actionKey) || r.actionKey : null, note: named ? r.note : null, createdAt: r.createdAt }));
};

module.exports = { payments, creditMovements };
