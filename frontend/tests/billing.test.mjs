import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const storage = new Map();
globalThis.window = { localStorage: { getItem: (k) => (storage.has(k) ? storage.get(k) : null), setItem: (k, v) => storage.set(k, String(v)), removeItem: (k) => storage.delete(k) } };

const { store } = await import('../src/store/store.js');
const { baseApi } = await import('../src/store/api/baseApi.js');
const { billingApi } = await import('../src/store/api/billingApi.js');
const { creditsApi } = await import('../src/store/api/creditsApi.js');
const { setCredentials } = await import('../src/store/slices/authSlice.js');
const util = await import('../src/utils/billing.js');
const { runCheckout, errorText } = await import('../src/utils/checkoutFlow.js');
const { GST_STATES, stateName } = await import('../src/constants/gstStates.js');
const rz = await import('../src/utils/razorpay.js');

const read = (p) => fs.readFileSync(new URL(`../src/${p}`, import.meta.url), 'utf8');
const json = (data, status = 200, error) => new Response(JSON.stringify(status < 300 ? { success: true, data } : { success: false, error }), { status, headers: { 'content-type': 'application/json' } });

describe('money and tax (same rules and vectors as the server)', () => {
  test('rupees are shown in Indian format from whole paise', () => {
    assert.equal(util.formatInr(1061460).replace(/\s/g, ' '), '₹10,614.60');
    assert.equal(util.formatInrShort(99900), '₹999');
    assert.equal(util.formatInrShort(99950), '₹999.50');
    assert.equal(util.formatInr(undefined), '');
  });
  test('GST inside the seller state is CGST+SGST, outside is IGST, and the parts add up', () => {
    const intra = util.estimateGst({ subtotalPaise: 99900, buyerStateCode: '27', sellerStateCode: '27', ratePercent: 18 });
    assert.deepEqual([intra.cgstPaise, intra.sgstPaise, intra.igstPaise, intra.totalPaise, intra.split], [8991, 8991, 0, 117882, 'intra']);
    const inter = util.estimateGst({ subtotalPaise: 99900, buyerStateCode: '29', sellerStateCode: '27', ratePercent: 18 });
    assert.deepEqual([inter.cgstPaise, inter.igstPaise, inter.totalPaise, inter.split], [0, 17982, 117882, 'inter']);
    const odd = util.estimateGst({ subtotalPaise: 12345, buyerStateCode: '27', sellerStateCode: '27', ratePercent: 18 });
    assert.equal(odd.cgstPaise + odd.sgstPaise, odd.taxPaise);
  });
  test('an unknown state still gives a total but does not pretend to know the split; bad input gives nothing', () => {
    const e = util.estimateGst({ subtotalPaise: 10000, buyerStateCode: null, sellerStateCode: '27', ratePercent: 18 });
    assert.equal(e.split, 'unknown'); assert.equal(e.totalPaise, 11800);
    assert.equal(util.estimateGst({ subtotalPaise: 0, ratePercent: 18 }), null);
    assert.equal(util.estimateGst({ subtotalPaise: 100.5, ratePercent: 18 }), null);
  });
  test('state list: unique codes the server accepts', () => {
    const re = /^(0[1-9]|[12][0-9]|3[0-8]|97|99)$/;
    assert.equal(new Set(GST_STATES.map((s) => s.code)).size, GST_STATES.length);
    assert.ok(GST_STATES.every((s) => re.test(s.code)));
    assert.equal(stateName('27'), 'Maharashtra'); assert.equal(stateName('00'), null);
  });
});

describe('billing details form rules', () => {
  const ok = { legalName: 'Acme Co', gstin: '', stateCode: '27', address: '12 MG Road, Pune', email: 'a@example.com' };
  test('a complete form has no problems; GSTIN is optional', () => assert.deepEqual(util.profileProblems(ok), {}));
  test('each missing or wrong field is named', () => {
    const p = util.profileProblems({ legalName: ' ', gstin: '', stateCode: '', address: 'x', email: 'nope' });
    assert.deepEqual(Object.keys(p).sort(), ['address', 'email', 'legalName', 'stateCode']);
  });
  test('GSTIN must be well-formed and start with the chosen state', () => {
    assert.ok(util.profileProblems({ ...ok, gstin: '27AAAAA0000A1Z5' }).gstin === undefined);
    assert.ok(util.profileProblems({ ...ok, gstin: '27aaaaa0000a1z5' }).gstin === undefined, 'lower case is accepted');
    assert.ok(util.profileProblems({ ...ok, gstin: 'BAD' }).gstin);
    assert.ok(util.profileProblems({ ...ok, gstin: '29AAAAA0000A1Z5' }).gstin, 'state mismatch');
  });
  test('a missing profile starts blank with the account email; a saved one fills in', () => {
    assert.equal(util.profileToForm(null, 'me@example.com').email, 'me@example.com');
    assert.equal(util.profileToForm({ legalName: 'X', gstin: null, stateCode: '27', address: 'a', email: 'e' }).gstin, '');
  });
});

describe('who can buy and why not', () => {
  const base = { paymentsEnabled: true, profile: { stateCode: '27' } };
  test('closed payments, non-owner and missing details each explain themselves, in that order', () => {
    assert.equal(util.buyBlock({ billing: { ...base, paymentsEnabled: false }, role: 'owner' }).code, 'closed');
    assert.equal(util.buyBlock({ billing: base, role: 'editor' }).code, 'owner');
    assert.equal(util.buyBlock({ billing: { ...base, profile: null }, role: 'owner' }).code, 'details');
    assert.equal(util.buyBlock({ billing: base, role: 'owner' }), null);
    assert.equal(util.buyBlock({ billing: undefined, role: 'owner' }), null);
  });
  test('payment rows read sensibly', () => {
    const catalog = { plans: [{ slug: 'pro', name: 'Pro' }], packs: [{ slug: 'p500', credits: 500 }] };
    assert.equal(util.paymentTitle({ kind: 'plan', item: 'pro', months: 3 }, catalog), 'Pro plan, 3 months');
    assert.equal(util.paymentTitle({ kind: 'topup', item: 'p500', credits: 500 }, catalog), '500 credits');
    assert.equal(util.paymentStatus('paid').label, 'Paid'); assert.equal(util.paymentStatus('mystery').label, 'mystery');
  });
});

describe('the purchase flow', () => {
  const started = { paymentId: 7, checkout: { provider: 'razorpay', key: 'k', orderId: 'order_1', amount: 117882, currency: 'INR' }, amounts: { totalPaise: 117882 }, description: 'Starter plan - 1 month' };
  const paid = { orderId: 'order_1', paymentId: 'pay_1', signature: 'sig' };
  const run = async (o) => {
    const steps = []; let waits = 0;
    const result = await runCheckout({ start: async () => started, open: async () => paid, confirm: async () => ({ status: 'paid' }), wait: async () => { waits += 1; }, onStep: (s) => steps.push(s.step), ...o });
    return { result, steps, waits };
  };
  test('success walks creating, awaiting, confirming, success', async () => {
    const r = await run({});
    assert.equal(r.result, 'success'); assert.deepEqual(r.steps, ['creating', 'awaiting', 'confirming', 'success']);
  });
  test('the server is asked to verify exactly what the payment window returned', async () => {
    let sent; await run({ confirm: async (p) => { sent = p; return { status: 'paid' }; } });
    assert.deepEqual(sent, paid);
  });
  test('closing the window is a cancellation and never reaches confirm', async () => {
    let confirmed = false;
    const r = await run({ open: async () => { throw { cancelled: true }; }, confirm: async () => { confirmed = true; return { status: 'paid' }; } });
    assert.equal(r.result, 'cancelled'); assert.equal(confirmed, false);
  });
  test('a payment that fails inside the window says so, with the provider reason', async () => {
    const steps = [];
    const result = await runCheckout({ start: async () => started, open: async () => { throw { failed: true, message: 'Card declined' }; }, confirm: async () => ({}), wait: async () => {}, onStep: (s) => steps.push(s) });
    assert.equal(result, 'failed'); assert.equal(steps[steps.length - 1].detail, 'Card declined');
  });
  test('a payment still being applied ends as pending (not failed), after a few looks', async () => {
    let n = 0;
    const r = await run({ confirm: async () => { n += 1; return { status: 'created' }; }, tries: 3 });
    assert.equal(r.result, 'pending'); assert.equal(n, 3); assert.equal(r.waits, 2);
  });
  test('it succeeds if a later look finds the payment applied', async () => {
    let n = 0;
    const r = await run({ confirm: async () => ({ status: ++n < 3 ? 'created' : 'paid' }) });
    assert.equal(r.result, 'success');
  });
  test('a network blip is retried; a refusal is final', async () => {
    let n = 0;
    assert.equal((await run({ confirm: async () => { if (++n < 2) throw { status: 500 }; return { status: 'paid' }; } })).result, 'success');
    n = 0;
    assert.equal((await run({ confirm: async () => { n += 1; throw { status: 400, data: { message: 'Payment verification failed.' } }; } })).result, 'failed'); assert.equal(n, 1);
    assert.equal((await run({ confirm: async () => ({ status: 'mismatch' }) })).result, 'failed');
  });
  test('a refused start explains why and never opens the payment window', async () => {
    let opened = false; const steps = [];
    const result = await runCheckout({ start: async () => { throw { status: 409, data: { code: 'BILLING_PROFILE_REQUIRED' } }; }, open: async () => { opened = true; }, confirm: async () => ({}), wait: async () => {}, onStep: (s) => steps.push(s) });
    assert.equal(result, 'error'); assert.equal(opened, false); assert.match(steps[steps.length - 1].text, /billing details/);
    assert.match(errorText({ data: { code: 'PAYMENTS_NOT_CONFIGURED' } }), /not open yet/);
    assert.match(errorText(undefined), /not been charged|have not been charged/);
  });
});

describe('the payment window script', () => {
  test('it is loaded once, on demand, from Razorpay only, and a failed load can be retried', async () => {
    const added = [];
    globalThis.window = { ...globalThis.window };
    globalThis.document = { createElement: () => ({ remove() {} }), head: { appendChild: (s) => added.push(s) } };
    const p1 = rz.loadRazorpay(); const p2 = rz.loadRazorpay();
    assert.equal(added.length, 1, 'one script tag for two calls');
    assert.equal(added[0].src, 'https://checkout.razorpay.com/v1/checkout.js');
    added[0].onerror(); await assert.rejects(p1); await assert.rejects(p2);
    const p3 = rz.loadRazorpay(); assert.equal(added.length, 2, 'retry adds a fresh tag');
    globalThis.window.Razorpay = function Razorpay() {}; added[1].onload(); assert.equal(await p3, globalThis.window.Razorpay);
    delete globalThis.document;
  });
  test('it opens an order the server made and maps the result', async () => {
    let opts;
    globalThis.window.Razorpay = function Razorpay(o) { opts = o; this.on = () => {}; this.open = () => o.handler({ razorpay_order_id: 'o', razorpay_payment_id: 'p', razorpay_signature: 's' }); };
    const r = await rz.openCheckout({ checkout: { key: 'rzp_test_x', orderId: 'o', amount: 500, currency: 'INR' }, description: 'd' });
    assert.deepEqual(r, { orderId: 'o', paymentId: 'p', signature: 's' });
    assert.deepEqual([opts.key, opts.order_id, opts.amount], ['rzp_test_x', 'o', 500]);
    globalThis.window.Razorpay = function Razorpay(o) { this.on = () => {}; this.open = () => o.modal.ondismiss(); };
    await assert.rejects(rz.openCheckout({ checkout: { key: 'k', orderId: 'o', amount: 1 } }), (e) => e.cancelled === true);
    delete globalThis.window.Razorpay;
  });
});

describe('store wiring', () => {
  let calls;
  beforeEach(() => {
    calls = [];
    storage.clear();
    globalThis.fetch = async (req) => {
      const path = new URL(req.url).pathname.replace('/api/v1', '');
      calls.push(`${req.method} ${path}`);
      if (path === '/organizations/1/billing/confirm') return json({ status: 'paid' });
      if (/\/billing$/.test(path)) return json({ paymentsEnabled: true, catalog: { plans: [], packs: [] }, payments: [] });
      if (/\/credits$/.test(path)) return json({ mode: 'enforce', enabled: true, balance: 5 });
      if (/\/(invoices|credit-notes)\/\d+\/pdf$/.test(path)) return new Response(new Uint8Array([37, 80, 68, 70]), { status: 200, headers: { 'content-type': 'application/pdf' } });
      if (/\/(invoices|credit-notes)\/\d+\/html$/.test(path)) return new Response('<!doctype html><h1>Tax invoice</h1>', { status: 200, headers: { 'content-type': 'text/html' } });
      if (/\/invoices\/\d+\/pdf$/.test(path)) return json({});
      return json({});
    };
    store.dispatch(baseApi.util.resetApiState());
    store.dispatch(setCredentials({ accessToken: 'tok', user: { id: 1 } }));
  });
  test('a confirmed payment refreshes billing and credits (the balance and plan change at once)', async () => {
    await store.dispatch(billingApi.endpoints.getBilling.initiate(1)).unwrap();
    await store.dispatch(creditsApi.endpoints.getCredits.initiate(1)).unwrap();
    const before = calls.length;
    await store.dispatch(billingApi.endpoints.confirmCheckout.initiate({ organizationId: 1, orderId: 'o', paymentId: 'p', signature: 's' })).unwrap();
    await new Promise((r) => setTimeout(r, 100));
    const after = calls.slice(before);
    assert.ok(after.includes('GET /organizations/1/billing'), 'billing reloaded');
    assert.ok(after.includes('GET /organizations/1/credits'), 'credits reloaded');
  });
  test('a credit note downloads from its own endpoint, never the invoice one', async () => {
    URL.createObjectURL = () => 'blob:cn';
    await store.dispatch(billingApi.endpoints.downloadInvoice.initiate({ organizationId: 1, creditNoteId: 7 })).unwrap();
    assert.ok(calls.includes('GET /organizations/1/billing/credit-notes/7/pdf'), calls.join());
    assert.ok(!calls.some((c) => /invoices\/undefined/.test(c)));
  });
  test('an invoice or credit note can be read on screen, from its own web-page endpoint, as plain text', async () => {
    const a = await store.dispatch(billingApi.endpoints.viewInvoice.initiate({ organizationId: 1, invoiceId: 5 })).unwrap();
    assert.deepEqual(a, { html: '<!doctype html><h1>Tax invoice</h1>' }); assert.ok(calls.includes('GET /organizations/1/billing/invoices/5/html'), calls.join());
    await store.dispatch(billingApi.endpoints.viewInvoice.initiate({ organizationId: 1, creditNoteId: 7 })).unwrap();
    assert.ok(calls.includes('GET /organizations/1/billing/credit-notes/7/html'), calls.join()); assert.ok(!calls.some((c) => /invoices\/undefined/.test(c)));
  });
  test('the on-screen document sits in a locked frame - no scripts, no links out - and a PDF is one click away', () => {
    const src = fs.readFileSync(new URL('../src/components/billing/History.js', import.meta.url), 'utf8');
    assert.match(src, /<iframe[^>]*sandbox=""[^>]*srcDoc=/); assert.match(src, /data-view-invoice/); assert.match(src, /data-view-credit-note/); assert.match(src, /invoice-frame-pdf/);
  });
  test('an invoice comes back as a plain string URL, so nothing unserialisable enters the store', async () => {
    let made; URL.createObjectURL = (b) => { made = b; return 'blob:test'; };
    const r = await store.dispatch(billingApi.endpoints.downloadInvoice.initiate({ organizationId: 1, invoiceId: 5 })).unwrap();
    assert.deepEqual(r, { url: 'blob:test' }); assert.ok(made instanceof Blob);
  });
});

describe('the page itself', () => {
  const page = read('pages/settings/billing.js');
  test('the browser never sends an amount, price or tax figure: only what was chosen', () => {
    for (const f of ['components/billing/Offers.js', 'pages/settings/billing.js']) assert.ok(!/amountPaise|totalPaise\s*:|pricePaise\s*:/.test(read(f).replace(/\/\/.*$/gm, '').replace(/p\.pricePaise|k\.pricePaise/g, '')), f);
    assert.match(read('components/billing/Offers.js'), /onBuy\(\{ kind: 'plan', item: p\.slug, months \}\)/);
    assert.match(read('components/billing/Offers.js'), /onBuy\(\{ kind: 'topup', item: k\.slug \}\)/);
  });
  test('buying is blocked in the interface when payment is closed, the person is not an owner, or details are missing', () => {
    assert.match(page, /buyBlock/); assert.match(read('components/billing/Offers.js'), /disabled = !!blocked \|\| busy/);
  });
  test('a second purchase cannot start while one is in progress', () => assert.match(page, /BUSY\.includes/));
  test('the purchase message is tied to the business it was made for', () => { assert.match(page, /forOrg\.current === orgAtStart/); assert.match(page, /key=\{organizationId\}/); });
  test('no secret or key is in the browser code', () => {
    for (const f of ['utils/razorpay.js', 'utils/checkoutFlow.js', 'store/api/billingApi.js', 'pages/settings/billing.js']) assert.ok(!/key_secret|RAZORPAY_KEY|rzp_(live|test)_/.test(read(f)), f);
  });
  test('the Razorpay script is only ever loaded from the utility, on demand', () => {
    const hits = fs.readdirSync(new URL('../src/pages', import.meta.url), { recursive: true }).filter((f) => String(f).endsWith('.js')).filter((f) => /checkout\.razorpay\.com/.test(read(`pages/${f}`)));
    assert.deepEqual(hits, []);
    assert.match(read('utils/razorpay.js'), /https:\/\/checkout\.razorpay\.com\/v1\/checkout\.js/);
  });
  test('an empty or odd reply from the server cannot crash the page', () => {
    assert.match(page, /raw && raw\.catalog/); assert.match(read('components/billing/History.js'), /Array\.isArray\(q\.currentData\.transactions\)/);
  });
  test('Billing is a declared cache tag', () => assert.match(read('store/api/baseApi.js'), /'Billing'/));
});

test('switching plans mid-term asks first, and only then creates the order with the acknowledgement', async () => {
  const calls = []; const steps = [];
  const start = async (extra) => { calls.push(extra); if (!extra.acknowledgeForfeit) throw { status: 409, data: { code: 'PLAN_CHANGE_NEEDS_CONFIRMATION', message: 'Switching ends your term.', details: { daysRemaining: 20 } } }; return { checkout: {}, amounts: {}, description: 'x' }; };
  let asked = null;
  const r = await runCheckout({ start, ask: async (d, m) => { asked = [d, m]; return true; }, open: async () => ({ orderId: 'o', paymentId: 'p', signature: 's' }), confirm: async () => ({ status: 'paid' }), wait: async () => {}, onStep: (s) => steps.push(s) });
  assert.equal(r, 'success'); assert.deepEqual(calls, [{}, { acknowledgeForfeit: true }]); assert.equal(asked[0].daysRemaining, 20); assert.equal(asked[1], 'Switching ends your term.');
  // declining creates nothing and charges nothing
  let opened = false; calls.length = 0;
  const r2 = await runCheckout({ start, ask: async () => false, open: async () => { opened = true; }, confirm: async () => ({}), wait: async () => {}, onStep: () => {} });
  assert.equal(r2, 'cancelled'); assert.equal(opened, false); assert.deepEqual(calls, [{}]);
});
