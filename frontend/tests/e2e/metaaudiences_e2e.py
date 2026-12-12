# Browser checks for the Meta audiences list on each ad account (C-11). Run against `next start -p 3100`; the API is mocked.
import sys, json, re
from playwright.sync_api import sync_playwright
_here = __file__; __file__ = _here.replace('metaaudiences_e2e.py', 'create_e2e.py')
src = open(__file__).read().split("\nwith sync_playwright() as p:\n")[0]
exec(src); __file__ = _here  # BASE, check, mock, noscroll, text, fails, checks, CORS

ACC = [{'id': 1, 'name': 'Acme Ads', 'metaAdAccountId': 'act_1', 'currency': 'INR', 'status': 'connected'}, {'id': 2, 'name': 'Second', 'metaAdAccountId': 'act_2', 'currency': 'INR', 'status': 'connected'}]
AUD = [
  {'id': 1, 'adAccountId': 1, 'metaAudienceId': 'a1', 'name': 'Website visitors (last 180 days) - auto-managed', 'subtype': 'WEBSITE', 'approximateCount': 12400, 'adAccount': {'id': 1, 'name': 'Acme Ads'}},
  {'id': 2, 'adAccountId': 1, 'metaAudienceId': 'a2', 'name': 'Customers lookalike 1%', 'subtype': 'LOOKALIKE', 'approximateCount': None, 'adAccount': {'id': 1, 'name': 'Acme Ads'}},
  {'id': 3, 'adAccountId': 2, 'metaAudienceId': 'a3', 'name': 'Other account list', 'subtype': 'CUSTOM', 'approximateCount': 800, 'adAccount': {'id': 2, 'name': 'Second'}},
]

def setup(b, audiences, fail=False, accounts=ACC):
    ctx = b.new_context(viewport={'width': 1280, 'height': 900}, bypass_csp=True); mock(ctx, {}); st = {'fail': fail, 'hits': 0}
    def ok(route, data): route.fulfill(status=200, content_type='application/json', body=json.dumps({'success': True, 'data': data}), headers=CORS)
    def h(route):
        r = route.request; path = re.sub(r'^.*?/api/v1', '', r.url.split('?')[0])
        if r.method == 'OPTIONS': return route.fulfill(status=204, headers={**CORS, 'access-control-allow-headers': '*', 'access-control-allow-methods': '*'})
        if path == '/organizations/1/meta-ads/ad-accounts': return ok(route, {'adAccounts': accounts})
        if path == '/organizations/1/meta-ads/audiences':
            st['hits'] += 1
            if st['fail']: return route.fulfill(status=500, content_type='application/json', body=json.dumps({'success': False, 'error': {'code': 'X', 'message': 'boom'}}), headers=CORS)
            return ok(route, {'audiences': audiences})
        if re.match(r'^/organizations/1/meta-ads/(pixels|ad-accounts/\d+/pixels)', path): return ok(route, {'pixels': []})
        if path in ('/organizations/1/meta-ads/campaigns', '/organizations/1/anomalies'): return ok(route, {'campaigns': [], 'anomalies': []})
        route.fallback()
    ctx.route('**/api/v1/**', h); return ctx, st

with sync_playwright() as p:
    b = p.chromium.launch()
    print('each account lists its own audiences, in words')
    ctx, st = setup(b, AUD); page = ctx.new_page(); errs = []; page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(BASE + '/ads/campaigns?view=manage&platform=meta'); page.wait_for_selector('[data-audiences="1"]')
    check('Audiences (2)' in text(page, '[data-audiences="1"]') and 'Audiences (1)' in text(page, '[data-audiences="2"]'), f'closed, each account says how many {text(page, "[data-audiences=\"1\"]")!r}')
    check(page.locator('[data-audience]').count() == 0, 'the list stays closed until asked for')
    page.click('[data-audiences="1"] button'); page.wait_for_selector('[data-audience="1"]')
    t = text(page, '[data-audiences="1"]')
    check(page.locator('[data-audiences="1"] [data-audience]').count() == 2 and 'Other account list' not in t, 'only this account\'s audiences')
    check('Website visitors · about 12,400 people' in text(page, '[data-audience="1"]') and 'made by the campaign builder' in text(page, '[data-audience="1"]'), f'kind, size and where it came from {text(page, "[data-audience=\"1\"]")!r}')
    check('Lookalike · Size not reported' in text(page, '[data-audience="2"]'), 'a missing size is said, not shown as zero')
    check('read from Meta at each sync' in t, 'it says these are read-only and how they arrive')
    check(page.locator('[data-audiences] button', has_text='Delete').count() == 0 and page.locator('[data-audience] button').count() == 0, 'read-only: nothing to change')
    page.click('[data-audiences="1"] button:has-text("Hide audiences")'); page.wait_for_timeout(100); check(page.locator('[data-audiences="1"] [data-audience]').count() == 0, 'Hide closes it')
    check(noscroll(page), 'no horizontal scroll'); check(not errs, f'no page errors {errs[:2]}'); ctx.close()

    print('none, failure, phone')
    ctx, st = setup(b, []); page = ctx.new_page(); page.goto(BASE + '/ads/campaigns?view=manage&platform=meta'); page.wait_for_selector('[data-audiences="1"]'); page.click('[data-audiences="1"] button')
    page.wait_for_selector('[data-audiences-empty]'); check('after a sync' in text(page, '[data-audiences-empty]'), 'an account with none says when they appear'); ctx.close()
    ctx, st = setup(b, AUD, fail=True); page = ctx.new_page(); page.goto(BASE + '/ads/campaigns?view=manage&platform=meta'); page.wait_for_selector('[data-audiences="1"]'); page.click('[data-audiences="1"] button')
    page.wait_for_selector('text=could not be loaded', timeout=8000); st['fail'] = False; n = st['hits']; page.click('[data-audiences="1"] >> text=Try again'); page.wait_for_selector('[data-audience="1"]', timeout=8000)
    check(st['hits'] > n, 'Try again asks again and the list appears'); ctx.close()
    ctx, st = setup(b, AUD, accounts=[{**ACC[0], 'status': 'revoked'}]); page = ctx.new_page(); page.goto(BASE + '/ads/campaigns?view=manage&platform=meta'); page.wait_for_selector('text=Acme Ads'); page.wait_for_timeout(500)
    check(page.locator('[data-audiences]').count() == 0, 'a disconnected account shows no audiences'); ctx.close()
    ctx, st = setup(b, AUD); page = ctx.new_page(); page.set_viewport_size({'width': 375, 'height': 800}); page.goto(BASE + '/ads/campaigns?view=manage&platform=meta'); page.wait_for_selector('[data-audiences="1"]'); page.click('[data-audiences="1"] button'); page.wait_for_selector('[data-audience="1"]')
    check(noscroll(page), 'no horizontal scroll on a phone'); ctx.close()
    b.close()
print(f'\n{checks} checks, {len(fails)} failed'); sys.exit(1 if fails else 0)
