"""
Real-browser check that switching business never shows the previous business's data (Chromium, API mocked with DIFFERENT data per business).
NOT part of `npm test` (needs Python Playwright):

  npx next build && npx next start -p 3100 &        # from frontend/
  python3 tests/e2e/workspace_isolation_e2e.py http://localhost:3100

Requests for the business being switched TO are held until the test releases them, so "while loading" can be inspected.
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

def org_data(n):
    name = {1: 'Alpha Bags', 2: 'Beta Tea'}[n]
    rev = {1: 31111, 2: 2222}[n]
    return {
        'home-summary': {'summary': {'needsAttention': {'pendingApprovalCount': n}, 'goals': [], 'upcomingPosts': [], 'ads': None}},
        'brand-setup': {'items': [{'key': 'a', 'label': f'{name} setup step', 'description': 'd', 'complete': False, 'href': '/brand'}]},
        'cmo/plan': {'plan': {'checkedAt': '2026-10-07T08:00:00Z', 'readiness': [], 'briefing': f'{name} briefing sentence.', 'items': []}},
        'marketing-dashboard': {'dashboard': {'daysCovered': 30, 'roas': {'value': 2.4}, 'spend': {'value': 12500}, 'revenue': {'value': rev}, 'conversionRate': {'value': 3.2}, 'organicGrowth': {'value': 10}, 'leads': {'value': 7}}},
        'content-dna': {'headline': f'{name} content headline.', 'analysis': {'postsMeasured': 0}, 'recommendations': []},
        'learning/ledger': {'learnings': [{'id': 1, 'claim': f'{name} learning', 'status': 'confirmed', 'lastObservedAt': '2026-09-20'}]},
        'learning/scorecard': {'statements': [f'{name} scorecard statement.'], 'campaigns': {'assessed': 0, 'pending': 0, 'inconclusive': 0, 'better': 0, 'similar': 0, 'worse': 0, 'n': 0}, 'withLearnings': {'n': 0}, 'withoutLearnings': {'n': 0}, 'ledger': {}, 'assessments': [], 'provenanceUnresolved': 0},
        'health-scores': {'scores': []}, 'weekly-reports': {'reports': []}, 'marketing-audit/reports': {'audits': []},
        'social-accounts': {'accounts': []}, 'meta-ads/ad-accounts': {'adAccounts': []}, 'google-ads/ad-accounts': {'adAccounts': []},
        'products': {'products': [{'id': n * 10, 'name': f'{name} product'}]},
        'personas': {'personas': [{'id': n * 10, 'name': f'{name} persona'}]},
        'meta-ads/campaigns': {'campaigns': [{'id': n * 10, 'name': f'{name} campaign', 'status': 'ACTIVE'}]},
        'social-posts': {'posts': []},
    }, name

DATA = {1: org_data(1)[0], 2: org_data(2)[0]}; NAMES = {1: 'Alpha Bags', 2: 'Beta Tea'}

class Api:
    def __init__(self, ctx):
        self.hold = set(); self.held = []; self.fail = set(); self.calls = []
        ctx.route('**/api/v1/**', self.handle)
    def reply(self, route, d, status=200):
        body = {'success': True, 'data': d} if status == 200 else {'success': False, 'error': {'code': 'X', 'message': 'boom'}}
        route.fulfill(status=status, content_type='application/json', body=json.dumps(body), headers=CORS)
    def handle(self, route):
        req = route.request; path = re.sub(r'^.*?/api/v1', '', req.url.split('?')[0]); self.calls.append((req.method, path))
        if req.method == 'OPTIONS': return route.fulfill(status=204, headers={**CORS, 'access-control-allow-headers': '*', 'access-control-allow-methods': '*'})
        if path == '/auth/refresh-token': return self.reply(route, {'accessToken': 't', 'user': {'id': 1, 'email': 'me@example.com', 'name': 'Dee Kumar'}})
        if path == '/users/me': return self.reply(route, {'user': {'id': 1, 'email': 'me@example.com', 'name': 'Dee Kumar', 'lastActiveOrganizationId': 1}})
        if path == '/users/me/active-organization': return self.reply(route, {})
        if path == '/organizations': return self.reply(route, {'organizations': [{'id': 1, 'name': NAMES[1]}, {'id': 2, 'name': NAMES[2]}]})
        m = re.match(r'^/organizations/(\d+)(?:/(.+))?$', path)
        if not m: return self.reply(route, {})
        oid, key = int(m.group(1)), m.group(2)
        if oid in self.hold: self.held.append((route, oid, key)); return
        self.answer(route, oid, key)
    def answer(self, route, oid, key):
        if oid in self.fail: return self.reply(route, None, 500)
        if key is None: return self.reply(route, {'organization': {'id': oid, 'name': NAMES[oid]}})
        return self.reply(route, DATA[oid].get(key, {}))
    def release(self, oid=None):
        keep = []
        for r, o, k in self.held:
            if oid is None or o == oid:
                try: self.answer(r, o, k)
                except Exception: pass
            else: keep.append((r, o, k))
        self.held = keep

def body(page): return page.locator('body').inner_text()
def switch_to(page, name):
    page.locator('aside button:has-text("Alpha Bags"), aside button:has-text("Beta Tea")').first.click()
    page.locator(f'div.absolute button:has-text("{name}")').first.click()

def run(b):
    # 1. Home: A -> B (B held) -> release -> A (A held, late B answers arrive) ----------------------------------------
    ctx = b.new_context(viewport={'width': 1280, 'height': 900}, bypass_csp=True); api = Api(ctx); page = ctx.new_page(); errs = []; page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(BASE + '/dashboard'); page.wait_for_selector('h1'); page.wait_for_function('document.body.innerText.includes("31K") || document.body.innerText.includes("31,1")', timeout=10000) if False else page.wait_for_timeout(2500)
    t = body(page); check('Alpha Bags' in t and 'Alpha Bags setup step' in t, 'Alpha is shown on Home before the switch')
    api.hold = {2}; switch_to(page, 'Beta Tea'); page.wait_for_timeout(1200)
    t = body(page); print('  while Beta loads:', [w for w in ('Alpha Bags setup step', 'Alpha Bags briefing', 'Alpha Bags learning', 'Alpha Bags content headline', '31K', '31,111') if w in t])
    check('Alpha Bags setup step' not in t and 'Alpha Bags briefing' not in t and 'Alpha Bags content headline' not in t and 'Alpha Bags learning' not in t, 'no Alpha data is shown while Beta loads')
    check('31K' not in t and '31,111' not in t and 'Alpha Bags needs' not in t, 'no Alpha figures or name shown while Beta loads')
    api.hold = set(); api.release(2); page.wait_for_timeout(1500); t = body(page)
    check('Beta Tea setup step' in t, 'Beta data appears once it arrives'); check('Alpha Bags setup step' not in t, 'and Alpha data is gone')
    # back to A with A held, and B's late answers (held earlier then released) must not matter
    api.hold = {1}; switch_to(page, 'Alpha Bags'); page.wait_for_timeout(1200); t = body(page)
    check('Beta Tea setup step' not in t and 'Beta Tea briefing' not in t and 'Beta Tea content headline' not in t, 'no Beta data is shown while Alpha reloads after switching back')
    api.hold = set(); api.release(1); page.wait_for_timeout(1500); check('Alpha Bags setup step' in body(page), 'Alpha data appears again after switching back')
    check(not errs, f'no page errors {errs[:2]}'); ctx.close()

    # 2. Rapid A -> B -> A while B is held: B's answers arriving late never replace A ---------------------------------
    ctx = b.new_context(viewport={'width': 1280, 'height': 900}, bypass_csp=True); api = Api(ctx); page = ctx.new_page()
    page.goto(BASE + '/dashboard'); page.wait_for_selector('h1'); page.wait_for_timeout(2500)
    api.hold = {2}; switch_to(page, 'Beta Tea'); page.wait_for_timeout(500)
    api.hold = set(); switch_to(page, 'Alpha Bags'); page.wait_for_timeout(1500)
    api.release(2); page.wait_for_timeout(1500); t = body(page)
    check('Alpha Bags setup step' in t and 'Beta Tea setup step' not in t, 'late answers for the business you left do not replace the current one')
    ctx.close()

    # 3. Error for the new business: Alpha's data must not stand in for Beta's ---------------------------------------
    ctx = b.new_context(viewport={'width': 1280, 'height': 900}, bypass_csp=True); api = Api(ctx); page = ctx.new_page()
    page.goto(BASE + '/dashboard'); page.wait_for_selector('h1'); page.wait_for_timeout(2500)
    api.fail = {2}; switch_to(page, 'Beta Tea'); page.wait_for_timeout(2500); t = body(page)
    check('Alpha Bags setup step' not in t and 'Alpha Bags briefing' not in t and 'Alpha Bags content headline' not in t and '31K' not in t, 'after an error loading Beta, Alpha data is not shown in its place')
    ctx.close()

    # 4. Other pages (page opened after the switch) show only the active business ------------------------------------
    ctx = b.new_context(viewport={'width': 1280, 'height': 900}, bypass_csp=True); api = Api(ctx); page = ctx.new_page()
    for route, key, a, bb in [('/products', 'product', 'Alpha Bags product', 'Beta Tea product'), ('/personas', 'persona', 'Alpha Bags persona', 'Beta Tea persona'), ('/meta-ads', 'campaign', 'Alpha Bags campaign', 'Beta Tea campaign'), ('/learning', 'scorecard', 'Alpha Bags scorecard statement', 'Beta Tea scorecard statement')]:
        page.goto(BASE + route); page.wait_for_timeout(2500); check(a in body(page), f'{route}: Alpha shown for Alpha')
        api.hold = {2}; switch_to(page, 'Beta Tea'); page.wait_for_timeout(500); page.goto(BASE + route); page.wait_for_timeout(1200)
        check(a not in body(page), f'{route}: no Alpha data while Beta loads'); api.hold = set(); api.release(2); page.wait_for_timeout(1500)
        check(bb in body(page) and a not in body(page), f'{route}: Beta data after load')
        switch_to(page, 'Alpha Bags'); page.wait_for_timeout(1500)
    ctx.close()

with sync_playwright() as p:
    b = p.chromium.launch(); run(b); b.close()
print(f'{checks} checks, {len(fails)} failed'); sys.exit(1 if fails else 0)
