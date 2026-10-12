// Draws an invoice from its frozen document (billing_invoices.document). Nothing here reads the database, so an invoice always prints exactly as issued.
// Money is whole paise; the PDF uses "INR" because the standard PDF fonts have no rupee sign (the HTML version uses the sign).
const PDFDocument = require('pdfkit');

const rupees = (paise) => (paise / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const dateOf = (iso) => new Date(iso).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });

const taxRows = (d) => (d.tax.intraState
  ? [[`CGST @ ${d.tax.ratePercent / 2}%`, d.tax.cgstPaise], [`SGST @ ${d.tax.ratePercent / 2}%`, d.tax.sgstPaise]]
  : [[`IGST @ ${d.tax.ratePercent}%`, d.tax.igstPaise]]);

const isNote = (d) => d.type === 'credit_note';
const titleOf = (d) => (isNote(d) ? 'Credit note' : 'Tax invoice');
const noteLine = (d) => (isNote(d) ? `Issued against invoice ${d.against.number} dated ${dateOf(d.against.issuedAt)}. Reason: ${d.reason}. This reduces the amount payable by the buyer.` : '');

const html = (d) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${titleOf(d)} ${esc(d.number)}</title>
<style>body{font:14px/1.5 system-ui,sans-serif;color:#1a1a2e;max-width:720px;margin:32px auto;padding:0 20px}h1{font-size:22px;margin:0}table{width:100%;border-collapse:collapse;margin-top:20px}th,td{padding:8px 6px;border-bottom:1px solid #e5e5ee;text-align:left}td.n,th.n{text-align:right}.cols{display:flex;gap:32px;margin-top:24px}.cols>div{flex:1}.muted{color:#6b6b80;font-size:12px}tfoot td{font-weight:600;border-bottom:0}@media print{body{margin:0}}</style></head><body>
<h1>${titleOf(d)}</h1><p class="muted">No. ${esc(d.number)} &middot; ${esc(dateOf(d.issuedAt))}</p>
<div class="cols"><div><strong>${esc(d.seller.name)}</strong><br>${esc(d.seller.address)}<br>GSTIN ${esc(d.seller.gstin)}<br>${esc(d.seller.email)}</div>
<div><strong>Billed to</strong><br>${esc(d.buyer.name)}<br>${esc(d.buyer.address)}<br>${d.buyer.gstin ? `GSTIN ${esc(d.buyer.gstin)}<br>` : ''}Place of supply: state code ${esc(d.placeOfSupply)}</div></div>
<table><thead><tr><th>Description</th><th>SAC</th><th class="n">Taxable value</th></tr></thead><tbody><tr><td>${esc(d.line.description)}</td><td>${esc(d.line.sac)}</td><td class="n">&#8377;${rupees(d.line.taxableValuePaise)}</td></tr></tbody>
<tfoot>${taxRows(d).map(([l, v]) => `<tr><td colspan="2" class="n">${esc(l)}</td><td class="n">&#8377;${rupees(v)}</td></tr>`).join('')}<tr><td colspan="2" class="n">Total</td><td class="n">&#8377;${rupees(d.totalPaise)}</td></tr></tfoot></table>
${isNote(d) ? `<p>${esc(noteLine(d))}</p>` : ''}<p class="muted">Payment ${esc(d.payment.provider)} ${esc(d.payment.paymentId || '')} &middot; Order ${esc(d.payment.orderId)}. This is a computer-generated ${isNote(d) ? 'credit note' : 'invoice'}.</p></body></html>`;

// Returns a Promise<Buffer>. `compress: false` keeps the text readable in the raw bytes (tests).
const pdf = (d, { compress = true } = {}) => new Promise((resolve, reject) => {
  const doc = new PDFDocument({ size: 'A4', margin: 50, compress, info: { Title: `${titleOf(d)} ${d.number}`, Author: d.seller.name } });
  const chunks = [];
  doc.on('data', (c) => chunks.push(c)); doc.on('end', () => resolve(Buffer.concat(chunks))); doc.on('error', reject);
  const money = (p) => `INR ${rupees(p)}`;
  doc.font('Helvetica-Bold').fontSize(20).text(titleOf(d));
  doc.font('Helvetica').fontSize(10).fillColor('#555').text(`No. ${d.number}   Date ${dateOf(d.issuedAt)}`).fillColor('#000').moveDown();
  const top = doc.y;
  doc.font('Helvetica-Bold').fontSize(11).text(d.seller.name, 50, top, { width: 240 });
  doc.font('Helvetica').fontSize(10).text(`${d.seller.address}\nGSTIN ${d.seller.gstin}\n${d.seller.email}`, 50, doc.y, { width: 240 });
  doc.font('Helvetica-Bold').fontSize(11).text('Billed to', 310, top, { width: 235 });
  doc.font('Helvetica').fontSize(10).text(`${d.buyer.name}\n${d.buyer.address}\n${d.buyer.gstin ? `GSTIN ${d.buyer.gstin}\n` : ''}Place of supply: state code ${d.placeOfSupply}`, 310, doc.y, { width: 235 });
  doc.moveDown(3);
  const y0 = Math.max(doc.y, top + 110);
  doc.moveTo(50, y0).lineTo(545, y0).stroke('#ccc');
  doc.font('Helvetica-Bold').fontSize(10).text('Description', 50, y0 + 8).text('SAC', 340, y0 + 8).text('Taxable value', 430, y0 + 8, { width: 115, align: 'right' });
  doc.font('Helvetica').text(d.line.description, 50, y0 + 28, { width: 280 }).text(d.line.sac, 340, y0 + 28).text(money(d.line.taxableValuePaise), 430, y0 + 28, { width: 115, align: 'right' });
  let y = y0 + 60;
  doc.moveTo(50, y - 6).lineTo(545, y - 6).stroke('#ccc');
  for (const [label, v] of taxRows(d)) { doc.text(label, 300, y, { width: 125, align: 'right' }).text(money(v), 430, y, { width: 115, align: 'right' }); y += 18; }
  doc.font('Helvetica-Bold').text('Total', 300, y + 4, { width: 125, align: 'right' }).text(money(d.totalPaise), 430, y + 4, { width: 115, align: 'right' });
  if (isNote(d)) doc.font('Helvetica').fontSize(10).fillColor('#000').text(noteLine(d), 50, y + 36, { width: 495 });
  doc.font('Helvetica').fontSize(8).fillColor('#666').text(`Payment ${d.payment.provider} ${d.payment.paymentId || ''}   Order ${d.payment.orderId}\nThis is a computer-generated ${isNote(d) ? 'credit note' : 'invoice'}.`, 50, y + (isNote(d) ? 80 : 50));
  doc.end();
});

module.exports = { html, pdf, rupees };
