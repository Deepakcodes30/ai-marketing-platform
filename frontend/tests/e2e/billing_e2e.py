"""
Real-browser check of the billing screens and the purchase flow (Chromium, API mocked, Razorpay's checkout.js replaced by a stub). The browser's own
Content-Security-Policy is ENFORCED here (no bypass), so this also proves the real policy lets the payment script load. NOT part of `npm test`:

  npx next build && npx next start -p 3100 &        # from frontend/
  python3 tests/e2e/billing_e2e.py http://localhost:3100
"""
import json, re, sys
from playwright.sync_api import sync_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:3100'
CORS = {'access-control-allow-origin': BASE, 'access-control-allow-credentials': 'true'}
fails, checks = [], 0
def check(cond, msg):
    global checks
    checks += 1
    if not cond: fails.append(msg); print('  FAIL:', msg)

CATALOG = {'currency': 'INR', 'gstPercent': 18, 'months': [1, 3, 6, 12],
           'plans': [{'slug': 'starter', 'name': 'Starter', 'pricePaise': 99900, 'monthlyCredits': 300}, {'slug': 'pro', 'name': 'Pro', 'pricePaise': 299900, 'monthlyCredits': 1200}],
           'packs': [{'slug': 'pack_100', 'credits': 100, 'pricePaise': 39900}]}
PROFILE = {'legalName': 'Acme Co', 'gstin': '27AAAAA0000A1Z5', 'stateCode': '27', 'address': '12 MG Road, Pune', 'email': 'billing@example.com'}

# Stands in for https://checkout.razorpay.com/v1/checkout.js. window.__rzMode: 'pay' | 'dismiss'
STUB = """
window.Razorpay = function (o) { window.__rzOptions = o; this.on = function () {}; this.open = function () {
  if (window.__rzMode === 'dismiss') return o.modal.ondismiss();
  o.handler({ razorpay_order_id: o.order_id, razorpay_payment_id: 'pay_E2E1', razorpay_signature: 'sig_E2E1' }); }; };
"""

class Api:
    def __init__(self, ctx, role='owner', enabled=True, profile=PROFILE):
        self.role, self.enabled, self.profile = role, enabled, profile
        self.paid = False; self.log = []; self.confirm_status = 'paid'; self.pdf_hits = 0; self.saved = None; self.script_loads = 0
        ctx.route('**/api/v1/**', self.handle)
        ctx.route('https://checkout.razorpay.com/**', self.script)
    def script(self, route):
        self.script_loads += 1
        route.fulfill(status=200, content_type='application/javascript', body=STUB)
    def reply(self, route, d, status=200, error=None):
        body = {'success': True, 'data': d} if status < 300 else {'success': False, 'error': error or {'code': 'X', 'message': 'boom'}}
        route.fulfill(status=status, content_type='application/json', body=json.dumps(body), headers=CORS)
    def overview(self):
        pays = [{'id': 5, 'kind': 'plan', 'item': 'starter', 'months': 1, 'credits': None, 'status': 'paid', 'totalPaise': 117882, 'createdAt': '2026-09-01T10:00:00Z', 'paidAt': '2026-09-01T10:01:00Z', 'invoiceId': 9, 'invoiceNumber': 'INV/26-27/000009'}]
        pays.append({'id': 4, 'kind': 'topup', 'item': 'pack_100', 'months': None, 'credits': 100, 'status': 'refunded', 'totalPaise': 47082, 'createdAt': '2026-08-01T10:00:00Z', 'paidAt': '2026-08-01T10:01:00Z', 'invoiceId': 8, 'invoiceNumber': 'INV/26-27/000008', 'creditNoteId': 3, 'creditNoteNumber': 'CN/26-27/000003'})
        if self.paid: pays.insert(0, {'id': 6, 'kind': 'topup', 'item': 'pack_100', 'months': None, 'credits': 100, 'status': 'paid', 'totalPaise': 47082, 'createdAt': '2026-10-12T10:00:00Z', 'paidAt': '2026-10-12T10:01:00Z', 'invoiceId': 10, 'invoiceNumber': 'INV/26-27/000010'})
        return {'profile': self.profile, 'plan': {'slug': 'starter', 'name': 'Starter'}, 'subscription': {'plan': 'starter', 'status': 'active', 'paidThrough': '2026-11-30T00:00:00.000Z'},
                'paymentsEnabled': self.enabled, 'sellerStateCode': '27', 'payments': pays, 'catalog': CATALOG}
    def handle(self, route):
        req = route.request; path = re.sub(r'^.*?/api/v1', '', req.url.split('?')[0]); m = req.method
        if m == 'OPTIONS': return route.fulfill(status=204, headers={**CORS, 'access-control-allow-headers': '*', 'access-control-allow-methods': '*'})
        if path == '/auth/refresh-token': return self.reply(route, {'accessToken': 't', 'user': {'id': 1, 'email': 'me@example.com', 'name': 'Dee Kumar'}})
        if path == '/users/me': return self.reply(route, {'user': {'id': 1, 'email': 'me@example.com', 'name': 'Dee Kumar', 'lastActiveOrganizationId': 1}})
        if path == '/users/me/active-organization': return self.reply(route, {})
        if path == '/organizations': return self.reply(route, {'organizations': [{'id': 1, 'name': 'Acme Co'}]})
        if path == '/organizations/1': return self.reply(route, {'organization': {'id': 1, 'name': 'Acme Co', 'role': self.role, 'planId': 2}})
        if path == '/organizations/1/credits': return self.reply(route, {'mode': 'enforce', 'enabled': True, 'balance': 220 + (100 if self.paid else 0), 'pending': 0, 'plan': {'name': 'Starter', 'slug': 'starter', 'monthlyCredits': 300, 'billingPeriod': 'monthly'}, 'nextReset': '2026-11-01T00:00:00.000Z', 'lots': []})
        if path == '/organizations/1/credits/transactions':
            return self.reply(route, {'transactions': [{'id': 3, 'type': 'spend', 'amount': -2, 'action': 'hook.generate', 'note': None, 'createdAt': '2026-10-11T10:00:00Z'}, {'id': 2, 'type': 'grant', 'amount': 300, 'action': None, 'note': 'Starter monthly credits', 'createdAt': '2026-10-01T10:00:00Z'}]})
        if path == '/organizations/1/billing': return self.reply(route, self.overview())
        if path == '/organizations/1/billing/profile' and m == 'PUT':
            self.saved = json.loads(req.post_data); self.profile = {**self.saved, 'gstin': self.saved.get('gstin')}; self.log.append(('profile', self.saved)); return self.reply(route, {'profile': self.profile})
        if path == '/organizations/1/billing/checkout' and m == 'POST':
            body = json.loads(req.post_data); self.log.append(('checkout', body))
            if getattr(self, 'needs_ack', False) and not body.get('acknowledgeForfeit'):
                return self.reply(route, None, 409, {'code': 'PLAN_CHANGE_NEEDS_CONFIRMATION', 'message': 'Switching from starter to pro starts a new term today. The 19 day(s) left on your current term and 220 unspent plan credit(s) are not carried over. Confirm to continue.', 'details': {'currentPlan': 'starter', 'newPlan': 'pro', 'daysRemaining': 19, 'planCreditsRemaining': 220}})
            return self.reply(route, {'paymentId': 6, 'checkout': {'provider': 'razorpay', 'key': 'rzp_test_stub', 'orderId': 'order_E2E1', 'amount': 47082, 'currency': 'INR'}, 'amounts': {'totalPaise': 47082}, 'description': '100 credits'}, 201)
        if path == '/organizations/1/billing/confirm' and m == 'POST':
            body = json.loads(req.post_data); self.log.append(('confirm', body))
            if self.confirm_status == 'paid': self.paid = True
            return self.reply(route, {'status': self.confirm_status})
        mh = re.match(r'^/organizations/1/billing/(invoices|credit-notes)/(\d+)/html$', path)
        if mh:
            self.html_hits = getattr(self, 'html_hits', 0) + 1
            if getattr(self, 'html_fail', False): return self.reply(route, None, 500)
            return route.fulfill(status=200, content_type='text/html; charset=utf-8', body=f'<!doctype html><html><body><h1>{"Credit note" if mh.group(1) == "credit-notes" else "Tax invoice"} {mh.group(2)}</h1><script>window.parent.document.title = "pwned"</script></body></html>', headers=CORS)
        if re.match(r'^/organizations/1/billing/(invoices|credit-notes)/\d+/pdf$', path):
            self.pdf_hits += 1
            return route.fulfill(status=200, content_type='application/pdf', body=b'%PDF-1.3\n%%EOF', headers={**CORS, 'content-disposition': 'attachment; filename="x.pdf"'})
        return self.reply(route, {})

def body(page): return page.locator('body').inner_text()
def calls(api, kind): return [b for k, b in api.log if k == kind]

def new(b, width=1280, **kw):
    ctx = b.new_context(viewport={'width': width, 'height': 900}, accept_downloads=True)  # CSP is enforced
    api = Api(ctx, **kw); page = ctx.new_page(); errs, csp = [], []
    page.on('pageerror', lambda e: errs.append(str(e)))
    page.on('console', lambda m: csp.append(m.text) if 'Content Security Policy' in m.text or 'Content-Security-Policy' in m.text else None)
    return ctx, api, page, errs, csp

def run(b):
    # 1. owner: the screen, estimates, a successful purchase --------------------------------------------------------
    ctx, api, page, errs, csp = new(b)
    page.goto(BASE + '/settings/billing'); page.wait_for_selector('#plans'); page.wait_for_timeout(500)
    t = body(page)
    check('Starter' in page.locator('#plan-detail').inner_text() and 'Paid until' in page.locator('#paid-through').inner_text(), 'plan and paid-through date')
    check('220 credits left' in page.locator('#credit-balance').inner_text(), 'credit balance')
    check(page.locator('[data-plan]').count() == 2 and page.locator('[data-pack]').count() == 1, 'plans and packs are listed')
    tot = page.locator('[data-plan=starter] [data-total]').inner_text()
    check('₹1,178.82' in tot and 'CGST ₹89.91' in tot and 'SGST ₹89.91' in tot, f'same-state estimate uses CGST+SGST ({tot!r})')
    page.click('[data-term="3"]')
    tot3 = page.locator('[data-plan=starter] [data-total]').inner_text()
    check('₹3,536.46' in tot3 and '3 months' in tot3, f'a longer term updates the total ({tot3!r})')
    check(page.locator('#buy-block').count() == 0, 'nothing blocks an owner with details and open payments')
    check('Invoice PDF' in page.locator('[data-payment="5"]').inner_text() and 'INV/26-27/000009' in page.locator('[data-payment="5"]').inner_text(), 'payment with invoice number')
    check('starter monthly credits' in page.locator('#activity').inner_text().lower() and 'hook generate' in page.locator('#activity').inner_text().lower(), 'credit activity')
    check(api.script_loads == 0, 'the payment script is NOT loaded just by viewing the page')
    # buy a pack
    page.evaluate("window.__rzMode = 'pay'")
    page.click('[data-buy="topup:pack_100"]'); page.wait_for_selector('#checkout-status[data-step=success]', timeout=10000)
    ck, cf = calls(api, 'checkout'), calls(api, 'confirm')
    check(ck == [{'kind': 'topup', 'item': 'pack_100', 'months': 1}] or ck == [{'kind': 'topup', 'item': 'pack_100'}], f'only the choice is sent, never an amount ({ck})')
    check(len(cf) == 1 and cf[0] == {'orderId': 'order_E2E1', 'paymentId': 'pay_E2E1', 'signature': 'sig_E2E1'}, f'what the payment window returned is passed back to be verified ({cf})')
    check(api.script_loads == 1, 'the payment script loaded once, under the real CSP')
    opts = page.evaluate('window.__rzOptions')
    check(opts and opts['order_id'] == 'order_E2E1' and opts['amount'] == 47082 and opts['key'] == 'rzp_test_stub', 'the window was opened with the server-made order')
    page.wait_for_timeout(1200)
    check('320 credits left' in page.locator('#credit-balance').inner_text(), 'balance refreshed after paying')
    check(page.locator('[data-payment="6"]').count() == 1, 'new payment appears in the list')
    # invoice download
    with page.expect_download() as dl: page.click('[data-invoice="10"]')
    check(dl.value.suggested_filename == 'INV-26-27-000010.pdf' and api.pdf_hits == 1, f'invoice downloads as a PDF ({dl.value.suggested_filename})')
    check('Refunded' in page.locator('[data-payment="4"]').inner_text() and 'CN/26-27/000003' in page.locator('[data-payment="4"]').inner_text(), 'refunded payment shows its credit note number')
    n0 = api.pdf_hits
    with page.expect_download() as dl2: page.click('[data-credit-note="3"]')
    check(dl2.value.suggested_filename == 'CN-26-27-000003.pdf' and api.pdf_hits == n0 + 1, f'credit note downloads ({dl2.value.suggested_filename})')
    # reading on screen
    page.click('[data-view-invoice="10"]'); page.wait_for_selector('#invoice-frame')
    fr = page.frame_locator('#invoice-frame'); check('Tax invoice 10' in fr.locator('h1').inner_text(), 'the invoice opens on screen')
    check(page.get_attribute('#invoice-frame', 'sandbox') == '' and 'Invoice' in page.locator('[data-modal-panel] h2').inner_text(), 'it sits in a locked frame, titled with its number')
    check(page.title() != 'pwned', 'a script inside the document cannot reach the app')
    n1 = api.pdf_hits
    with page.expect_download() as dl3: page.click('#invoice-frame-pdf')
    check(api.pdf_hits == n1 + 1 and dl3.value.suggested_filename == 'INV-26-27-000010.pdf', 'Download PDF from the window gets the same document')
    page.keyboard.press('Escape'); page.wait_for_timeout(200); check(page.locator('#invoice-frame').count() == 0, 'closes with Escape')
    page.click('[data-view-credit-note="3"]'); page.wait_for_selector('#invoice-frame'); check('Credit note 3' in page.frame_locator('#invoice-frame').locator('h1').inner_text(), 'a credit note opens from its own link'); page.keyboard.press('Escape')
    api.html_fail = True; page.click('[data-view-invoice="10"]'); page.wait_for_timeout(700)
    check(page.locator('#invoice-frame').count() == 0 and page.locator('[data-view-invoice="10"]').inner_text() == 'Try again', 'a failed load says Try again instead of an empty window'); api.html_fail = False
    # cancelled, then pending
    page.evaluate("window.__rzMode = 'dismiss'"); n = len(api.log)
    page.click('[data-buy="topup:pack_100"]'); page.wait_for_selector('#checkout-status[data-step=cancelled]', timeout=8000)
    check('not been charged' in page.locator('#checkout-status').inner_text(), 'cancel says nothing was charged')
    check(not any(k == 'confirm' for k, _ in api.log[n:]), 'a closed window never asks the server to confirm')
    check(not csp, f'no CSP violations {csp[:2]}'); check(not errs, f'no page errors {errs[:2]}')
    ctx.close()

    # 2. a payment the server has not applied yet is "pending", not "failed" --------------------------------------
    ctx, api, page, errs, csp = new(b)
    api.confirm_status = 'created'
    page.goto(BASE + '/settings/billing'); page.wait_for_selector('#plans'); page.evaluate("window.__rzMode = 'pay'")
    page.click('[data-buy="plan:pro"]'); page.wait_for_selector('#checkout-status[data-step=pending]', timeout=20000)
    check('do not need to pay again' in page.locator('#checkout-status').inner_text(), 'pending tells the person not to pay twice')
    check(len(calls(api, 'confirm')) >= 2, 'it looked more than once')
    pc = calls(api, 'checkout')[0]; check(pc == {'kind': 'plan', 'item': 'pro', 'months': 1}, f'plan choice sent as chosen ({pc})')
    ctx.close()

    # 2b. changing plan mid-term: the person is told exactly what is given up, and nothing is created until they agree ---------------
    ctx, api, page, errs, csp = new(b)
    api.needs_ack = True; msgs = []
    page.on('dialog', lambda d: (msgs.append(d.message), d.dismiss()))
    page.goto(BASE + '/settings/billing'); page.wait_for_selector('#plans'); page.evaluate("window.__rzMode = 'pay'")
    page.click('[data-buy="plan:pro"]'); page.wait_for_selector('#checkout-status[data-step=cancelled]', timeout=10000)
    check(len(msgs) == 1 and '19 day(s)' in msgs[0] and '220 unspent' in msgs[0], f'the exact effect is shown before anything is bought ({msgs})')
    check(len(calls(api, 'checkout')) == 1 and not calls(api, 'confirm') and api.script_loads == 0, 'declining creates no order and never opens the payment window')
    ctx.close()
    ctx, api, page, errs, csp = new(b)
    api.needs_ack = True
    page.on('dialog', lambda d: d.accept())
    page.goto(BASE + '/settings/billing'); page.wait_for_selector('#plans'); page.evaluate("window.__rzMode = 'pay'")
    page.click('[data-buy="plan:pro"]'); page.wait_for_selector('#checkout-status[data-step=success]', timeout=10000)
    ck = calls(api, 'checkout')
    check(len(ck) == 2 and ck[1].get('acknowledgeForfeit') is True, f'after agreeing, the order is created with the acknowledgement ({ck})')
    ctx.close()

    # 3. not an owner / payments closed / no details --------------------------------------------------------------------
    ctx, api, page, errs, csp = new(b, role='editor')
    page.goto(BASE + '/settings/billing'); page.wait_for_selector('#plans')
    check(page.locator('#buy-block[data-block=owner]').count() == 1 and all(page.locator('[data-buy]').nth(i).is_disabled() for i in range(page.locator('[data-buy]').count())), 'non-owner: explained and every buy button disabled')
    check(page.locator('#details-edit').count() == 0 and 'Acme Co' in page.locator('#details').inner_text(), 'non-owner reads details but cannot edit')
    ctx.close()
    ctx, api, page, errs, csp = new(b, enabled=False)
    page.goto(BASE + '/settings/billing'); page.wait_for_selector('#plans')
    check(page.locator('#buy-block[data-block=closed]').count() == 1 and page.locator('[data-buy]').first.is_disabled(), 'payments closed: explained and disabled')
    ctx.close()

    # 4. billing details: validation then save ---------------------------------------------------------------------------
    ctx, api, page, errs, csp = new(b, profile=None)
    page.goto(BASE + '/settings/billing'); page.wait_for_selector('#details-form')
    check(page.locator('#buy-block[data-block=details]').count() == 1 and page.locator('[data-buy]').first.is_disabled(), 'no details: buying waits for them')
    page.click('#details-save'); page.wait_for_timeout(300)
    check(page.locator('[name=email]').input_value() == 'me@example.com', 'the invoice email starts as the account email')
    check(page.locator('[data-error]').count() == 3 and not calls(api, 'profile'), 'empty form shows what is missing and sends nothing')
    page.fill('[name=legalName]', 'Acme Co'); page.select_option('[name=stateCode]', '27'); page.fill('[name=address]', '12 MG Road, Pune'); page.fill('[name=email]', 'billing@example.com'); page.fill('[name=gstin]', '29AAAAA0000A1Z5')
    page.click('#details-save'); page.wait_for_timeout(300)
    check(page.locator('[data-error=gstin]').count() == 1 and not calls(api, 'profile'), 'a GSTIN from another state is caught before sending')
    page.fill('[name=gstin]', '27aaaaa0000a1z5'); page.click('#details-save'); page.wait_for_selector('#details-view', timeout=5000)
    sv = calls(api, 'profile')[0]
    check(sv['gstin'] == '27AAAAA0000A1Z5' and sv['stateCode'] == '27', f'GSTIN is saved in upper case ({sv})')
    page.wait_for_timeout(500)
    check(page.locator('#buy-block').count() == 0 and not page.locator('[data-buy]').first.is_disabled(), 'saving details opens buying')
    ctx.close()

    # 5. phone ---------------------------------------------------------------------------------------------------------------------
    ctx, api, page, errs, csp = new(b, width=390)
    page.goto(BASE + '/settings/billing'); page.wait_for_selector('#plans'); page.wait_for_timeout(500)
    check(not page.evaluate('document.documentElement.scrollWidth > document.documentElement.clientWidth'), 'phone: no horizontal scroll')
    check(not errs, f'no page errors {errs[:2]}'); ctx.close()

with sync_playwright() as p:
    b = p.chromium.launch()
    try: run(b)
    finally: b.close()
print(f'\n{checks - len(fails)}/{checks} checks passed'); sys.exit(1 if fails else 0)
