# Browser checks for the credit price shown next to buttons that spend credits. Run against `next start -p 3100`; the API is mocked.
import sys, json, re
from playwright.sync_api import sync_playwright
_here = __file__; __file__ = _here.replace('creditcost_e2e.py', 'create_e2e.py')
src = open(__file__).read().split("\nwith sync_playwright() as p:\n")[0]
exec(src); __file__ = _here  # BASE, check, mock, noscroll, text, fails, checks, CORS

PRICES = [{'action': a, 'label': l, 'credits': n, 'provisional': True} for a, l, n in [('hook_generate', 'Generate hooks', 1), ('caption_generate', 'Generate captions', 1), ('creative_generate', 'Generate a creative', 8), ('content_batch_item', 'Content batch (per item)', 12), ('marketing_audit', 'Marketing audit', 10), ('opportunity_generate', 'Content opportunities', 3), ('campaign_review', 'AI campaign review', 2)]]

def setup(b, mode='enforce', balance=100, enabled=True):
    ctx = b.new_context(viewport={'width': 1280, 'height': 900}, bypass_csp=True); mock(ctx, {}); st = {'calls': []}
    def h(route):
        r = route.request; path = re.sub(r'^.*?/api/v1', '', r.url.split('?')[0])
        if r.method == 'OPTIONS': return route.fulfill(status=204, headers={**CORS, 'access-control-allow-headers': '*', 'access-control-allow-methods': '*'})
        def ok(d): route.fulfill(status=200, content_type='application/json', body=json.dumps({'success': True, 'data': d}), headers=CORS)
        if path == '/organizations/1/credits': return ok({'mode': mode, 'enabled': enabled, 'balance': balance, 'pending': 0, 'plan': {'name': 'Starter', 'monthlyCredits': 300, 'billingPeriod': 'monthly'}, 'lots': []})
        if path == '/organizations/1/credits/prices': st['calls'].append('prices'); return ok({'prices': PRICES})
        route.fallback()
    ctx.route('**/api/v1/**', h)
    return ctx, st

def costs(page): return [t.strip() for t in page.locator('[data-credit-cost]').all_inner_texts()]

with sync_playwright() as p:
    b = p.chromium.launch()
    print('charged: the price is shown where it is spent')
    ctx, st = setup(b); page = ctx.new_page(); errs = []; page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(BASE + '/content/library?type=posts'); page.wait_for_selector('#post-image'); page.wait_for_selector('[data-credit-cost]')
    c = costs(page); check(any('Uses 2 credits' in t and 'hooks 1' in t and 'caption 1' in t for t in c) or any('Uses 10 credits' in t for t in c), f'the Create post button shows what the whole post costs {c}')
    page.goto(BASE + '/content/library?type=hooks'); page.wait_for_selector('button:has-text("Generate hooks")'); page.wait_for_selector('[data-credit-cost="hook_generate"]'); check('Uses 1 credit' == costs(page)[0], 'a single credit is singular')
    page.goto(BASE + '/marketing-audit'); page.wait_for_selector('[data-credit-cost="marketing_audit"]'); check('Uses 10 credits' in text(page, '[data-credit-cost="marketing_audit"]') and page.locator('[data-primary-action]').count() == 1, 'the page header shows the price beside its one button')
    page.goto(BASE + '/content/library?type=batches'); page.wait_for_selector('[data-credit-cost="content_batch_item"]'); first = costs(page)[0]; check('Uses 84 credits' in first, f'a week of seven items is 7 x 12 {first}')
    page.locator('input[type=number]').first.fill('3'); page.wait_for_function("document.querySelector('[data-credit-cost=content_batch_item]').textContent.includes('36')"); check(True, 'changing how many items updates the price')
    page.locator('input[type=number]').first.fill('50'); page.wait_for_function("document.querySelector('[data-credit-cost=content_batch_item]').textContent.includes('240')"); check(True, 'and it is capped at the 20 the server will make')
    check(not errs, f'no page errors {errs[:2]}'); ctx.close()

    print('not enough credits')
    ctx, st = setup(b, balance=0); page = ctx.new_page(); page.goto(BASE + '/content/library?type=hooks'); page.wait_for_selector('[data-credit-cost="hook_generate"]')
    t = costs(page)[0]; check('You have 0' in t, f'it says what is missing: {t}'); ctx.close()

    print('not charged: nothing is shown')
    for mode, enabled in (('shadow', True), ('off', False)):
        ctx, st = setup(b, mode=mode, enabled=enabled); page = ctx.new_page()
        for url, sel in (('/content/library?type=hooks', 'button:has-text("Generate hooks")'), ('/marketing-audit', '[data-primary-action]'), ('/content/library?type=batches', 'button:has-text("Generate")')):
            page.goto(BASE + url); page.wait_for_selector(sel); page.wait_for_timeout(500)
            check(not costs(page), f'{mode}: no price on {url}')
        check('prices' not in st['calls'], f'{mode}: the price list is not even fetched'); ctx.close()
    b.close()
print(f'\n{checks} checks, {len(fails)} failed'); sys.exit(1 if fails else 0)
