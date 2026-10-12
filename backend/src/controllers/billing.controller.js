const catchAsync = require('../utils/catchAsync.util');
const { success } = require('../utils/apiResponse.util');
const billing = require('../services/billing.service');

const overview = catchAsync(async (req, res) => success(res, await billing.overview(req.params.organizationId, req.user.id)));
const saveProfile = catchAsync(async (req, res) => success(res, { profile: await billing.saveProfile(req.params.organizationId, req.user.id, req.body) }));
const checkout = catchAsync(async (req, res) => success(res, await billing.startCheckout(req.params.organizationId, req.user.id, req.body), null, 201));
const confirm = catchAsync(async (req, res) => success(res, await billing.confirmCheckout(req.params.organizationId, req.user.id, req.body)));
const invoices = catchAsync(async (req, res) => success(res, { invoices: await billing.listInvoices(req.params.organizationId, req.user.id) }));
const invoice = catchAsync(async (req, res) => success(res, { invoice: await billing.getInvoice(req.params.organizationId, req.user.id, req.params.invoiceId) }));

const invoiceFile = (format) => catchAsync(async (req, res) => {
  const r = await billing.getInvoiceRendered(req.params.organizationId, req.user.id, req.params.invoiceId, format);
  res.set('Content-Type', r.type);
  res.set('Cache-Control', 'private, no-store');
  if (r.filename) res.set('Content-Disposition', `attachment; filename="${r.filename}"`);
  else res.set('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; sandbox"); // a stored document must not be able to run anything
  return res.send(r.body);
});

const creditNotes = catchAsync(async (req, res) => success(res, { creditNotes: await billing.listCreditNotes(req.params.organizationId, req.user.id) }));
const creditNoteFile = (format) => catchAsync(async (req, res) => {
  const r = await billing.getCreditNoteRendered(req.params.organizationId, req.user.id, req.params.creditNoteId, format);
  res.set('Content-Type', r.type);
  res.set('Cache-Control', 'private, no-store');
  if (r.filename) res.set('Content-Disposition', `attachment; filename="${r.filename}"`);
  else res.set('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; sandbox");
  return res.send(r.body);
});

// Not authenticated by a user: the provider's signature is the credential. Answers 200 quickly when handled (or already handled), 400 for a bad signature, 5xx so the provider retries.
const webhook = catchAsync(async (req, res) => {
  await billing.handleWebhook(req.params.provider, req.body, req.headers);
  return res.status(200).json({ success: true });
});

module.exports = { creditNotes, creditNoteHtml: creditNoteFile('html'), creditNotePdf: creditNoteFile('pdf'), invoiceHtml: invoiceFile('html'), invoicePdf: invoiceFile('pdf'), overview, saveProfile, checkout, confirm, invoices, invoice, webhook };
