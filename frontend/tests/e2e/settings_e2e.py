# Browser checks for Settings consolidation (Step 22). Run against `next start -p 3100`; the API is mocked.
import sys, json, re
from playwright.sync_api import sync_playwright
src = open(__file__.replace('settings_e2e.py', 'home_e2e.py')).read().split("with sync_playwright() as p:")[0]
sys.argv = sys.argv[:2] if len(sys.argv) > 1 else ['x']
exec(src)  # BASE, CORS, check, mock, noscroll, text, fails, checks, RICH, EMPTY

DATA = {**RICH, 'social-accounts': {'accounts': [{'id': 5, 'platform': 'instagram', 'accountName': 'brandig', 'status': 'expired'}, {'id': 6, 'platform': 'linkedin', 'accountName': 'Acme', 'status': 'connected'}, {'id': 7, 'platform': 'tiktok', 'accountName': 'acme_tt', 'status': 'paused'}]},
        'meta-ads/ad-accounts': {'adAccounts': [{'id': 2, 'status': 'connected'}]}, 'google-ads/ad-accounts': {'adAccounts': [{'id': 3, 'status': 'revoked'}]},
        'optimization/settings': {'settings': [{'actionType': 'pause_ad', 'approvalLevel': 'manual'}, {'actionType': 'budget', 'approvalLevel': 'ai_recommends'}, {'actionType': 'bid', 'approvalLevel': 'ai_executes'}]}}

def orgroutes(ctx, org, plan=None, plan_fail=False):
    def o(route):
        if route.request.method == 'OPTIONS': return route.fulfill(status=204, headers={**CORS, 'access-control-allow-headers': '*', 'access-control-allow-methods': '*'})
        route.fulfill(status=200, content_type='application/json', body=json.dumps({'success': True, 'data': {'organization': org}}), headers=CORS)
    def pl(route):
        if route.request.method == 'OPTIONS': return route.fulfill(status=204, headers={**CORS, 'access-control-allow-headers': '*', 'access-control-allow-methods': '*'})
        if plan_fail: return route.fulfill(status=500, content_type='application/json', body=json.dumps({'success': False, 'error': {'code': 'X', 'message': 'boom'}}), headers=CORS)
        route.fulfill(status=200, content_type='application/json', body=json.dumps({'success': True, 'data': {'plan': plan}}), headers=CORS)
    ctx.route(re.compile(r'.*/api/v1/organizations/\d+$'), o); ctx.route(re.compile(r'.*/api/v1/plans/\d+$'), pl); billing_routes(ctx, plan=plan is not None, fail=plan_fail)


BILLING = {'profile': None, 'plan': {'slug': 'growth', 'name': 'Growth'}, 'subscription': None, 'paymentsEnabled': False, 'sellerStateCode': '27', 'payments': [], 'catalog': {'currency': 'INR', 'gstPercent': 18, 'months': [1, 3, 6, 12], 'plans': [], 'packs': []}}
def billing_routes(ctx, plan=True, fail=False):
    def h(route):
        if route.request.method == 'OPTIONS': return route.fulfill(status=204, headers={**CORS, 'access-control-allow-headers': '*', 'access-control-allow-methods': '*'})
        if fail: return route.fulfill(status=500, content_type='application/json', body=json.dumps({'success': False, 'error': {'code': 'X', 'message': 'boom'}}), headers=CORS)
        route.fulfill(status=200, content_type='application/json', body=json.dumps({'success': True, 'data': {**BILLING, 'plan': BILLING['plan'] if plan else None}}), headers=CORS)
    def c(route):
        if route.request.method == 'OPTIONS': return route.fulfill(status=204, headers={**CORS, 'access-control-allow-headers': '*', 'access-control-allow-methods': '*'})
        route.fulfill(status=200, content_type='application/json', body=json.dumps({'success': True, 'data': {'enabled': False, 'mode': 'off'}}), headers=CORS)
    def t(route):
        if route.request.method == 'OPTIONS': return route.fulfill(status=204, headers={**CORS, 'access-control-allow-headers': '*', 'access-control-allow-methods': '*'})
        route.fulfill(status=200, content_type='application/json', body=json.dumps({'success': True, 'data': {'transactions': []}}), headers=CORS)
    ctx.route(re.compile(r'.*/api/v1/organizations/\d+/billing$'), h); ctx.route(re.compile(r'.*/api/v1/organizations/\d+/credits$'), c); ctx.route(re.compile(r'.*/api/v1/organizations/\d+/credits/transactions.*'), t)

ORG = {'id': 1, 'name': 'Acme Co', 'industry': 'Retail', 'country': 'India', 'role': 'owner', 'planId': 4}
PLAN = {'id': 4, 'name': 'Growth', 'description': 'For growing teams', 'features': [{'name': 'Ads'}, {'name': 'Reports'}]}

with sync_playwright() as p:
    b = p.chromium.launch()
    ctx = b.new_context(viewport={'width': 1280, 'height': 900}, bypass_csp=True); calls = mock(ctx, DATA); orgroutes(ctx, ORG, PLAN); page = ctx.new_page(); errs = []; page.on('pageerror', lambda e: errs.append(str(e)))
    print('tabs and More')
    page.goto(BASE + '/settings'); page.wait_for_selector('h1')
    tabs = [t.inner_text().strip() for t in page.locator('nav[aria-label="Settings"] a, nav[aria-label="Section"] a').all()] or [t.inner_text().strip() for t in page.locator('main a[href^="/settings"], header a[href^="/settings"]').all()]
    for want in ['Your profile', 'Brand & Business', 'Connected accounts', 'Workspace', 'Billing', 'Page usage']: check(any(want in t for t in tabs) or page.locator(f'a:has-text("{want}")').count() > 0, f'tab {want}')
    check(page.locator('text=/Invoices|Credits|Notifications|Team members/').count() == 0, 'no page for things the product does not have')
    page.click('a[href="/settings/accounts"]'); page.wait_for_url('**/settings/accounts'); page.wait_for_selector('h1:has-text("Connected accounts")'); check(text(page, 'h1') == 'Connected accounts', 'tab opens Connected accounts')
    print('connected accounts')
    page.wait_for_selector('[data-account="social:5"]')
    st = lambda k: page.locator(f'[data-account="{k}"]').get_attribute('data-state')
    check(st('meta') == 'connected' and st('google') == 'reconnect', f'ads states {st("meta")}/{st("google")}')
    check(st('social:5') == 'reconnect' and st('social:6') == 'connected' and st('social:7') == 'paused', 'social states')
    check('2 connections need reconnecting.' in text(page, '#reconnect-note'), 'reconnect note counts them')
    check(page.locator('[data-account="google"] a[href="/ads/campaigns?view=manage&platform=google"]').count() == 1 and page.locator('[data-account="meta"] a[href="/ads/campaigns?view=manage&platform=meta"]').count() == 1 and page.locator('[data-account="social:6"] a[href="/settings/accounts?view=social"]').count() == 1, 'rows open the existing connect pages')
    check('Reconnect' in text(page, '[data-account="google"]') and 'Manage' in text(page, '[data-account="meta"]'), 'actions match states')
    check('Instagram' in text(page, '[data-account="social:5"]') and 'brandig' in text(page, '[data-account="social:5"]'), 'social row names platform and account')
    check(all(m == 'GET' for m, pth in calls if pth.startswith('/organizations')), 'only reads'); check(noscroll(page), 'no horizontal scroll')
    page.click('[data-account="google"] a'); page.wait_for_url(lambda u: 'view=manage' in u and 'platform=google' in u); check(True, 'Google row opens its management view')
    print('workspace')
    page.goto(BASE + '/settings/workspace'); page.wait_for_selector('#org-name')
    check(text(page, '#org-name') == 'Acme Co' and text(page, '#org-role') == 'Owner', 'business and role'); check('Retail' in text(page, '#business') and 'India' in text(page, '#business'), 'industry and country')
    check(page.locator('#plan').count() == 0, 'the plan is no longer repeated on Workspace')
    page.goto(BASE + '/settings/billing'); page.wait_for_selector('#plan-detail'); pd = text(page, '#plan-detail'); check('Growth' in pd, f'plan: {pd!r}'); check('Nothing is on sale yet' in text(page, '#buy') and page.locator('#buy-block[data-block=closed]').count() == 1, 'honest that payment is not open'); check('Usage, credits and invoices are not available yet' not in page.content(), 'old note is gone')
    page.goto(BASE + '/settings/workspace'); page.wait_for_selector('#org-name')
    check('not available yet' in text(page, '#business'), 'honest about teammates and permissions'); check(page.locator('a[href="/workspace/new"]').count() >= 1, 'a way to create a business')
    print('workspace: the businesses are listed and switched on this page')
    page.wait_for_selector('#businesses li[data-business]')
    rows = page.locator('#businesses li[data-business]'); check(rows.count() == 2, f'both businesses are listed: {rows.count()}')
    check(page.locator('#businesses li[data-current="true"]').count() == 1 and 'Current' in text(page, '#businesses li[data-current="true"]'), 'the current business is marked')
    check(page.locator('#businesses li[data-current="false"] button:has-text("Switch to this business")').count() == 1, 'the other business has a Switch button')
    check('Business 1' in text(page, '#businesses') and 'Business 2' in text(page, '#businesses'), 'names are shown')
    page.click('#businesses li[data-current="false"] button'); page.wait_for_timeout(900)
    check(page.url.endswith('/settings/workspace'), 'switching keeps you on the Workspace page'); check('Business 2' in text(page, '#businesses li[data-current="true"]'), 'the switched-to business is now current')
    check(any(c[1].startswith('/organizations/2/') for c in calls), 'the page now loads the second business')
    page.click('aside button:has-text("Business 2")'); page.click('a:has-text("Manage workspaces")'); page.wait_for_url('**/settings/workspace'); check(True, 'Manage workspaces opens the Workspace page, not a switch-business page')
    page.goto(BASE + '/workspace'); page.wait_for_url('**/settings/workspace'); check(True, 'the old /workspace address opens the Workspace page')
    print('profile page replaces preferences')
    page.goto(BASE + '/settings/profile'); page.wait_for_selector('#profile-view:has-text("Change password")', timeout=15000)
    check(page.locator('#autonomy').count() == 0, 'no AI autonomy block on Settings any more')
    page.goto(BASE + '/settings/preferences'); page.wait_for_url('**/settings/profile'); check(page.url.endswith('/settings/profile'), 'the old Preferences address opens Your profile')
    check(not errs, f'no page errors {errs[:2]}'); ctx.close()

    print('no plan, all manual, empty')
    ctx = b.new_context(viewport={'width': 1280, 'height': 900}, bypass_csp=True); mock(ctx, {**EMPTY, 'optimization/settings': {'settings': [{'actionType': 'a', 'approvalLevel': 'manual'}]}, 'social-accounts': {'accounts': []}, 'meta-ads/ad-accounts': {'adAccounts': []}, 'google-ads/ad-accounts': {'adAccounts': []}}); orgroutes(ctx, {**ORG, 'planId': None, 'role': 'member'}); page = ctx.new_page()
    page.goto(BASE + '/settings/billing'); page.wait_for_selector('#plan-detail'); check('No plan' in text(page, '#plan-detail'), 'no plan says so'); page.goto(BASE + '/settings/workspace'); page.wait_for_selector('#org-role'); check(text(page, '#org-role') == 'Member', 'member role')
    page.goto(BASE + '/settings/accounts'); page.wait_for_selector('[data-account="social"]'); check(st('social') == 'none' and 'Connect' in text(page, '[data-account="social"]') and st('meta') == 'none', 'nothing connected offers Connect'); check(page.locator('#reconnect-note').count() == 0, 'no reconnect note'); ctx.close()

    print('failures and retry')
    ctx = b.new_context(viewport={'width': 1280, 'height': 900}, bypass_csp=True); calls = mock(ctx, DATA, fail=('social-accounts', 'optimization/settings')); orgroutes(ctx, ORG, PLAN, plan_fail=True); page = ctx.new_page()
    page.goto(BASE + '/settings/accounts'); page.wait_for_selector('#social-accounts >> text=Try again'); check('could not be loaded' in text(page, '#social-accounts'), 'social failure said plainly'); check(page.locator('#ads-accounts [data-account]').count() == 2, 'ad accounts still shown')
    n0 = len([c for c in calls if c[1].endswith('/social-accounts')]); page.click('#social-accounts >> text=Try again'); page.wait_for_timeout(900); check(len([c for c in calls if c[1].endswith('/social-accounts')]) > n0, 'Try again re-requests')
    page.goto(BASE + '/settings/billing'); page.wait_for_selector('#plan >> text=Try again'); page.goto(BASE + '/settings/workspace'); page.wait_for_selector('#org-name'); check(text(page, '#org-name') == 'Acme Co', 'business still shown when the plan fails'); ctx.close()

    print('business switch')
    ctx = b.new_context(viewport={'width': 1280, 'height': 900}, bypass_csp=True); calls = mock(ctx, DATA); orgroutes(ctx, ORG, PLAN); page = ctx.new_page(); page.goto(BASE + '/settings/accounts'); page.wait_for_selector('[data-account="social"], [data-account="meta"]'); sw = page.locator('aside button:has-text("Business 1")')
    if sw.count():
        sw.first.click(); page.click('[role=menuitem]:has-text("Business 2"), [role=option]:has-text("Business 2"), button:has-text("Business 2")'); page.wait_for_timeout(900)
        check(any(c[1].startswith('/organizations/2/social-accounts') for c in calls), 'switching business reloads the settings')
    ctx.close()

    print('old addresses still work')
    ctx = b.new_context(viewport={'width': 1280, 'height': 900}, bypass_csp=True); mock(ctx, DATA); orgroutes(ctx, ORG, PLAN); page = ctx.new_page()
    for r, to in [('/social-accounts', '/settings/accounts?view=social'), ('/brand', '/settings?view=brand'), ('/products', '/settings?view=products'), ('/business-brain', '/settings'), ('/brand-voice', '/settings?view=voice'), ('/personas', '/settings?view=personas'), ('/competitors', '/settings?view=competitors'), ('/customer-language', '/settings?view=language'), ('/workspace', '/workspace'), ('/profile', '/settings/profile'), ('/settings/preferences', '/settings/profile')]:
        resp = page.goto(BASE + r); page.wait_for_selector('h1, h2'); page.wait_for_url('**' + to); check(resp.status == 200 and page.url.endswith(to), f'{r} opens {to}')
    page.goto(BASE + '/settings'); page.wait_for_selector('main nav[aria-label="Settings pages"]')
    check(page.locator('main nav[aria-label="Settings pages"] button:has-text("More")').count() == 0, 'no More dropdown')
    check(page.locator('main nav[aria-label="Settings pages"] a[href="/settings/usage"]').count() == 1 and page.locator('main nav[aria-label="Settings pages"] a[href="/workspace"]').count() == 0 and page.locator('main nav[aria-label="Settings pages"] a[href="/settings/advanced"]').count() == 0, 'Page usage is a tab; Switch business and Advanced tools are gone')
    tabs_ = page.locator('main nav[aria-label="Settings pages"] a').all_inner_texts(); check(tabs_.index('Page usage') == tabs_.index('Billing') + 1, f'Page usage sits right after Billing: {tabs_}')
    check(page.locator('[role=menu] a[href="/business-brain"]').count() == 0 and page.locator('nav[aria-label="Main"] a[href="/business-brain"]').count() == 0, 'Business Brain is not a More entry, tab or sidebar row'); ctx.close()

    print('phone')
    ctx = b.new_context(viewport={'width': 375, 'height': 800}, bypass_csp=True); mock(ctx, DATA); orgroutes(ctx, ORG, PLAN); page = ctx.new_page()
    for r in ['/settings/accounts', '/settings/workspace', '/settings/billing', '/settings/profile']:
        page.goto(BASE + r); page.wait_for_selector('h1'); page.wait_for_timeout(900); check(noscroll(page), f'{r}: no horizontal scroll')
    ctx.close(); b.close()
print(f'\n{checks} checks, {len(fails)} failed'); sys.exit(1 if fails else 0)
