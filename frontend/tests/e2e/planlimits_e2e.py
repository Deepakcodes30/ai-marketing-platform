# Browser checks: coming back from Meta / Google with only some ad accounts connected (plan limit) shows the note. Run against `next start -p 3100`; the API is mocked.
import sys, json, re
from urllib.parse import quote
from playwright.sync_api import sync_playwright
_here = __file__; __file__ = _here.replace('planlimits_e2e.py', 'create_e2e.py')
src = open(__file__).read().split("\nwith sync_playwright() as p:\n")[0]
exec(src); __file__ = _here  # BASE, check, mock, noscroll, text, fails, checks, CORS

NOTICE = '2 more ad accounts were not connected: your plan allows 2 ad accounts. Remove one, or upgrade, to add them.'
def setup(b):
    ctx = b.new_context(viewport={'width': 1280, 'height': 900}, bypass_csp=True); mock(ctx, {})
    def ok(route, data): route.fulfill(status=200, content_type='application/json', body=json.dumps({'success': True, 'data': data}), headers=CORS)
    def h(route):
        r = route.request; path = re.sub(r'^.*?/api/v1', '', r.url.split('?')[0])
        if r.method == 'OPTIONS': return route.fulfill(status=204, headers={**CORS, 'access-control-allow-headers': '*', 'access-control-allow-methods': '*'})
        if path == '/organizations/1/meta-ads/ad-accounts': return ok(route, {'adAccounts': [{'id': 1, 'name': 'Acme Ads', 'metaAdAccountId': 'act_1', 'currency': 'INR', 'status': 'connected'}]})
        if path == '/organizations/1/google-ads/ad-accounts': return ok(route, {'adAccounts': [{'id': 2, 'name': 'G Acct', 'customerId': '1234567890', 'currencyCode': 'INR', 'status': 'connected'}]})
        if re.search(r'/(pixels|audiences|campaigns|anomalies)', path): return ok(route, {'pixels': [], 'audiences': [], 'campaigns': [], 'anomalies': []})
        route.fallback()
    ctx.route('**/api/v1/**', h); return ctx

with sync_playwright() as p:
    b = p.chromium.launch()
    for plat, label in (('meta', 'Ad account connected.'), ('google', 'Google Ads account connected.')):
        print(plat)
        ctx = setup(b); page = ctx.new_page(); errs = []; page.on('pageerror', lambda e: errs.append(str(e)))
        page.goto(BASE + f'/ads/campaigns?view=manage&platform={plat}&connected=1&notice=' + quote(NOTICE)); page.wait_for_selector(f'text={label}', timeout=12000)
        body = text(page, 'main') if page.locator('main').count() else text(page, 'body')
        check(NOTICE in body, f'{plat}: the banner says what was not connected and why')
        check('notice=' not in page.url and 'connected=1' not in page.url, f'{plat}: the address is cleaned afterwards: {page.url}')
        check(noscroll(page), f'{plat}: no horizontal scroll'); check(not errs, f'{plat}: no page errors {errs[:2]}'); ctx.close()
        ctx = setup(b); page = ctx.new_page(); page.goto(BASE + f'/ads/campaigns?view=manage&platform={plat}&connected=1'); page.wait_for_selector(f'text={label}', timeout=12000)
        check('were not connected' not in text(page, 'body'), f'{plat}: with no notice, nothing extra is shown'); ctx.close()
    b.close()
print(f'\n{checks} checks, {len(fails)} failed'); sys.exit(1 if fails else 0)
