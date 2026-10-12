// GST for an Indian sale, in whole paise. A sale within the seller's own state is split into CGST + SGST (half each); a sale to another state is IGST.
// The rate is applied once to the whole taxable value (never per line, never to already-rounded parts), and the two halves always add up to the tax exactly.
const AppError = require('../errors/AppError');

const STATE_CODE = /^(0[1-9]|[12][0-9]|3[0-8]|97|99)$/;
const GSTIN = /^(0[1-9]|[12][0-9]|3[0-8]|97|99)[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

const validateGstin = (gstin, stateCode) => {
  if (!gstin) return null;
  const g = String(gstin).trim().toUpperCase();
  if (!GSTIN.test(g)) throw new AppError('That GSTIN is not valid.', 422, 'VALIDATION_ERROR');
  if (stateCode && g.slice(0, 2) !== stateCode) throw new AppError('The GSTIN does not match the state you selected.', 422, 'VALIDATION_ERROR');
  return g;
};

const computeGst = ({ subtotalPaise, buyerStateCode, sellerStateCode, ratePercent }) => {
  if (!Number.isInteger(subtotalPaise) || subtotalPaise <= 0) throw new AppError('Amount must be a positive whole number of paise.', 422, 'VALIDATION_ERROR');
  if (!STATE_CODE.test(String(buyerStateCode)) || !STATE_CODE.test(String(sellerStateCode))) throw new AppError('A valid GST state code is required.', 422, 'VALIDATION_ERROR');
  const tax = Math.round((subtotalPaise * ratePercent) / 100);
  const intra = String(buyerStateCode) === String(sellerStateCode);
  const cgst = intra ? Math.floor(tax / 2) : 0;
  const sgst = intra ? tax - cgst : 0;
  const igst = intra ? 0 : tax;
  return { subtotalPaise, cgstPaise: cgst, sgstPaise: sgst, igstPaise: igst, taxPaise: tax, totalPaise: subtotalPaise + tax, intraState: intra, ratePercent };
};

// Indian financial year (1 April - 31 March) of an instant, in IST: 2026-10-12 -> "26-27", 2027-03-31 -> "26-27", 2027-04-01 -> "27-28".
const financialYear = (date) => {
  const ist = new Date(date.getTime() + 330 * 60000);
  const y = ist.getUTCFullYear();
  const start = ist.getUTCMonth() >= 3 ? y : y - 1;
  return `${String(start).slice(2)}-${String(start + 1).slice(2)}`;
};

module.exports = { STATE_CODE, GSTIN, validateGstin, computeGst, financialYear };
