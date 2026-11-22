"""
Real-browser check of the credits meter and the "not enough credits" banner (Chromium, API mocked). NOT part of `npm test` (needs Python Playwright):

  npx next build && npx next start -p 3100 &        # from frontend/
  python3 tests/e2e/credits_e2e.py http://localhost:3100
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

NAMES = {1: 'Alpha Bags', 2: 'Beta Tea'}

class Api:
    def __init__(self, ctx):
        self.credits = {
            1: {'mode': 'enforce', 'enabled': True, 'balance': 120, 'pending': 0, 'plan': {'name': 'Starter', 'slug': 'starter', 'monthlyCredits': 300, 'billingPeriod': 'monthly'}, 'nextReset': '2026-11-01T00:00:00.000Z', 'lots': []},
            2: {'mode': 'off', 'enabled': False},
        }
        self.hold_credits = set(); self.held = []; self.refuse = False; self.credit_gets = 0
        ctx.route('**/api/v1/**', self.handle)
    def reply(self, route, d, status=200, error=None):
        body = {'success': True, 'data': d} if status < 300 else {'success': False, 'error': error or {'code': 'X', 'message': 'boom'}}
        route.fulfill(status=status, content_type='application/json', body=json.dumps(body), headers=CORS)
    def handle(self, route):
        req = route.request; path = re.sub(r'^.*?/api/v1', '', req.url.split('?')[0])
        if req.method == 'OPTIONS': return route.fulfill(status=204, headers={**CORS, 'access-control-allow-headers': '*', 'access-control-allow-methods': '*'})
        if path == '/auth/refresh-token': return self.reply(route, {'accessToken': 't', 'user': {'id': 1, 'email': 'me@example.com', 'name': 'Dee Kumar'}})
        if path == '/users/me': return self.reply(route, {'user': {'id': 1, 'email': 'me@example.com', 'name': 'Dee Kumar', 'lastActiveOrganizationId': 1}})
        if path == '/users/me/active-organization': return self.reply(route, {})
        if path == '/organizations': return self.reply(route, {'organizations': [{'id': 1, 'name': NAMES[1]}, {'id': 2, 'name': NAMES[2]}]})
        m = re.match(r'^/organizations/(\d+)/credits$', path)
        if m:
            oid = int(m.group(1)); self.credit_gets += 1
            if oid in self.hold_credits: self.held.append((route, oid)); return
            return self.reply(route, self.credits[oid])
        if re.match(r'^/organizations/\d+/hooks/generate$', path):
            if self.refuse:
                self.credits[1]['balance'] = 0
                return self.reply(route, None, 402, {'code': 'INSUFFICIENT_CREDITS', 'message': 'You do not have enough credits for this.', 'details': {'required': 1, 'available': 0, 'action': 'hook_generate'}})
            return self.reply(route, {'hooks': []})
        m = re.match(r'^/organizations/(\d+)$', path)
        if m: return self.reply(route, {'organization': {'id': int(m.group(1)), 'name': NAMES[int(m.group(1))]}})
        return self.reply(route, {})
    def release(self):
        held, self.held = self.held, []
        for r, oid in held:
            try: self.reply(r, self.credits[oid])
            except Exception: pass

def body(page): return page.locator('body').inner_text()
def switch_to(page, name):
    page.locator('aside button:has-text("Alpha Bags"), aside button:has-text("Beta Tea")').first.click()
    page.locator(f'div.absolute button:has-text("{name}")').first.click()
def meter(page): return page.locator('[data-testid=credits-meter]:visible')

def run(b):
    # 1. the meter shows this workspace's credits, and only while credits are in use --------------------------------
    ctx = b.new_context(viewport={'width': 1280, 'height': 900}, bypass_csp=True); api = Api(ctx); page = ctx.new_page(); errs = []; page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(BASE + '/dashboard'); page.wait_for_selector('h1'); page.wait_for_timeout(2500)
    check(meter(page).count() == 1, 'meter is shown for a workspace whose credits are in use')
    t = meter(page).inner_text() if meter(page).count() else ''
    check('120' in t and 'Starter' in t and 'Renews Nov 1' in t, f'meter shows balance, plan and renewal date ({t!r})')
    check(page.locator('[role=progressbar][aria-valuenow="40"]').count() >= 1, 'bar shows 40% (120 of 300)')
    # switch to B (credits off): nothing shown; back to A with A held: the old number must not appear, no B number either
    switch_to(page, 'Beta Tea'); page.wait_for_timeout(1500)
    check(meter(page).count() == 0, 'no meter for a workspace with credits off')
    api.hold_credits = {1}; switch_to(page, 'Alpha Bags'); page.wait_for_timeout(1200)
    check(meter(page).count() == 0, 'no stale meter while the balance reloads after switching back')
    api.hold_credits = set(); api.release(); page.wait_for_timeout(1200)
    check(meter(page).count() == 1 and '120' in meter(page).inner_text(), 'meter returns with the right number')
    check(not errs, f'no page errors {errs[:2]}'); ctx.close()

    # 2. running out: a clear banner, the meter goes to zero, dismissing works ------------------------------------------
    ctx = b.new_context(viewport={'width': 1280, 'height': 900}, bypass_csp=True); api = Api(ctx); page = ctx.new_page(); errs = []; page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(BASE + '/content/library?type=hooks'); page.wait_for_selector('#library-panel'); page.wait_for_timeout(2500)
    check(page.locator('[data-testid=credits-notice]').count() == 0, 'no banner before anything is refused')
    api.refuse = True
    page.fill('#topic', 'summer sale on new bags'); page.locator('button[type=submit]').first.click(); page.wait_for_timeout(1800)
    n = page.locator('[data-testid=credits-notice]')
    check(n.count() == 1, 'banner appears when an action is refused for lack of credits')
    nt = n.inner_text() if n.count() else ''
    check('Not enough credits' in nt and 'needs 1 credit' in nt and 'you have 0' in nt and 'renew on Nov 1' in nt, f'banner says what was needed, what there is and when it renews ({nt!r})')
    check(meter(page).count() == 1 and meter(page).locator('[data-testid=credits-balance]').inner_text().strip() == '0', 'the meter reloads and shows 0')
    check('text-red-300' in (meter(page).locator('[data-testid=credits-balance]').get_attribute('class') or ''), 'an empty balance is shown in the warning colour')
    page.locator('[data-testid=credits-notice] button[aria-label=Dismiss]').click(); page.wait_for_timeout(300)
    check(page.locator('[data-testid=credits-notice]').count() == 0, 'banner can be dismissed')
    # banner does not follow into another workspace
    page.locator('button[type=submit]').first.click(); page.wait_for_timeout(1500)
    check(page.locator('[data-testid=credits-notice]').count() == 1, 'it comes back on the next refusal')
    switch_to(page, 'Beta Tea'); page.wait_for_timeout(1200)
    check(page.locator('[data-testid=credits-notice]').count() == 0, 'banner does not follow into another workspace')
    check(not errs, f'no page errors {errs[:2]}'); ctx.close()

    # 3. phone: the meter is in the navigation drawer --------------------------------------------------------------------
    ctx = b.new_context(viewport={'width': 390, 'height': 800}, bypass_csp=True); api = Api(ctx); page = ctx.new_page()
    page.goto(BASE + '/dashboard'); page.wait_for_selector('h1'); page.wait_for_timeout(2500)
    check(meter(page).count() == 0, 'phone: not in the page until the drawer is opened')
    page.locator('button[aria-label="Open navigation"]').click(); page.wait_for_timeout(500)
    check(meter(page).count() == 1 and '120' in meter(page).inner_text(), 'phone: the drawer shows the meter')
    ov = page.evaluate('document.documentElement.scrollWidth > document.documentElement.clientWidth')
    check(not ov, 'phone: no horizontal scroll'); ctx.close()

with sync_playwright() as p:
    b = p.chromium.launch()
    try: run(b)
    finally: b.close()
print(f'\n{checks - len(fails)}/{checks} checks passed'); sys.exit(1 if fails else 0)
