# Browser checks for the experiment form's "When the test ends" settings (C-9). Run against `next start -p 3100`; the API is mocked.
import sys, json, re
from playwright.sync_api import sync_playwright
_here = __file__; __file__ = _here.replace('experimentrules_e2e.py', 'create_e2e.py')
src = open(__file__).read().split("\nwith sync_playwright() as p:\n")[0]
exec(src); __file__ = _here  # BASE, check, mock, noscroll, text, fails, checks, CORS

DEFAULTS = {'ctr': {'minDays': 7, 'maxDays': 28, 'minImpressions': 2000, 'minEvents': 30}, 'cvr': {'minDays': 7, 'maxDays': 28, 'minImpressions': 2000, 'minEvents': 20}, 'cpa': {'minDays': 7, 'maxDays': 28, 'minImpressions': 2000, 'minEvents': 20}}
METRICS = {'ctr': {'eventLabel': 'clicks'}, 'cvr': {'eventLabel': 'conversions'}, 'cpa': {'eventLabel': 'conversions'}}
LIMITS = {'minDaysFloor': 3, 'maxDaysCeiling': 60, 'minImpressionsFloor': 500, 'minEventsFloor': 10}
EXP = {'id': 1, 'name': 'Question hook test', 'platform': 'meta', 'dimension': 'hook', 'metric': 'ctr', 'status': 'running', 'hypothesis': 'Question hooks get more clicks.', 'minDays': 10, 'maxDays': 40, 'minImpressions': 5000, 'minEvents': 80, 'variants': []}
CAMP = {'campaign': {'id': 5, 'name': 'Spring', 'adSets': [{'id': 8, 'name': 'Set A', 'ads': [{'id': 31, 'name': 'Ad one'}, {'id': 32, 'name': 'Ad two'}]}]}}

def setup(b):
    ctx = b.new_context(viewport={'width': 1280, 'height': 900}, bypass_csp=True); mock(ctx, {}); posts = []
    def ok(route, data): route.fulfill(status=200, content_type='application/json', body=json.dumps({'success': True, 'data': data}), headers=CORS)
    def h(route):
        r = route.request; path = re.sub(r'^.*?/api/v1', '', r.url.split('?')[0])
        if r.method == 'OPTIONS': return route.fulfill(status=204, headers={**CORS, 'access-control-allow-headers': '*', 'access-control-allow-methods': '*'})
        if path == '/organizations/1/experiments' and r.method == 'GET': return ok(route, {'experiments': [EXP], 'defaults': DEFAULTS, 'metrics': METRICS, 'limits': LIMITS})
        if path == '/organizations/1/experiments' and r.method == 'POST': posts.append(json.loads(r.post_data)); return ok(route, {**EXP, 'id': 2, 'status': 'draft'})
        if path == '/organizations/1/experiments/suggestions': return ok(route, {'suggestions': []})
        if path == '/organizations/1/meta-ads/campaigns': return ok(route, {'campaigns': [{'id': 5, 'name': 'Spring'}]})
        if path == '/organizations/1/meta-ads/campaigns/5': return ok(route, CAMP)
        route.fallback()
    ctx.route('**/api/v1/**', h); return ctx, posts

def fill_form(page):
    page.click('#experiment-new'); page.wait_for_selector('form >> text=New experiment')
    page.fill('form input >> nth=0', 'Rules test'); page.fill('form textarea', 'A question hook wins.'); page.fill('form input[list=dims]', 'hook')
    page.select_option('form select >> nth=1', '5') if False else None
    page.locator('form select').nth(2).select_option('5'); page.wait_for_selector('form select option:has-text("Set A")', state='attached')
    page.locator('form select').nth(3).select_option('8'); page.wait_for_selector('form input[type=checkbox]')
    cbs = page.locator('form input[type=checkbox]'); cbs.nth(0).check(); cbs.nth(1).check()
    vals = page.locator('form input[placeholder*="this ad"]'); vals.nth(0).fill('statement'); vals.nth(1).fill('question')

with sync_playwright() as p:
    b = p.chromium.launch()
    print('the settings are tucked away, with the usual values as hints')
    ctx, posts = setup(b); page = ctx.new_page(); errs = []; page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(BASE + '/analytics/experiments'); page.wait_for_selector('#experiment-open [class*=rounded-2xl]')
    check('at least 10 days' in text(page, '[data-experiment-rules]') and '5,000 impressions' in text(page, '[data-experiment-rules]') and '80 clicks' in text(page, '[data-experiment-rules]') and 'after 40 days' in text(page, '[data-experiment-rules]'), f'the card says what the test needs {text(page, "[data-experiment-rules]")!r}')
    fill_form(page)
    check(page.locator('#experiment-rules-fields').count() == 0, 'closed until asked for'); page.click('[data-disclosure=experiment-rules] button'); page.wait_for_selector('#experiment-rules-fields')
    ph = {k: page.get_attribute(f'[data-rule={k}]', 'placeholder') for k in ['minDays', 'maxDays', 'minImpressions', 'minEvents']}
    check(ph == {'minDays': '7 (usual)', 'maxDays': '28 (usual)', 'minImpressions': '2000 (usual)', 'minEvents': '30 (usual)'}, f'the usual values are shown {ph}')
    check('Least clicks per ad' in text(page, '#experiment-rules-fields'), 'the events box is worded for the metric (clicks)')
    page.locator('form select').nth(0).select_option('cvr'); page.wait_for_timeout(200)
    check('Least conversions per ad' in text(page, '#experiment-rules-fields') and page.get_attribute('[data-rule=minEvents]', 'placeholder') == '20 (usual)', 'changing the metric changes the wording and the usual value')
    page.locator('form select').nth(0).select_option('ctr')
    print('nothing typed sends nothing extra')
    page.click('form button[type=submit]'); page.wait_for_timeout(700)
    check(len(posts) == 1 and not any(k in posts[0] for k in ['minDays', 'maxDays', 'minImpressions', 'minEvents']), f'defaults left to the server {posts[:1]}'); ctx.close()

    print('typed values are sent, and a problem is said in words')
    ctx, posts = setup(b); page = ctx.new_page(); page.goto(BASE + '/analytics/experiments'); page.wait_for_selector('#experiment-open [class*=rounded-2xl]'); fill_form(page)
    page.click('[data-disclosure=experiment-rules] button'); page.wait_for_selector('#experiment-rules-fields')
    page.fill('[data-rule=minDays]', '10'); page.fill('[data-rule=maxDays]', '8'); page.wait_for_timeout(200)
    check('cannot be fewer days' in text(page, '#experiment-rules-problem') and page.locator('form button[type=submit]').is_disabled(), 'an end before the minimum is explained and blocks Create')
    page.fill('[data-rule=maxDays]', '5000'); page.wait_for_timeout(100); check('at most 60 days' in text(page, '#experiment-rules-problem'), 'a wait above the ceiling is explained')
    page.fill('[data-rule=maxDays]', '30'); page.fill('[data-rule=minEvents]', '3'); page.wait_for_timeout(100); check('at least 10 clicks' in text(page, '#experiment-rules-problem') and page.locator('form button[type=submit]').is_disabled(), 'too few events is explained')
    page.fill('[data-rule=minEvents]', '60'); page.fill('[data-rule=minImpressions]', '4000'); page.wait_for_timeout(100)
    check(page.locator('#experiment-rules-problem').count() == 0 and page.locator('form button[type=submit]').is_enabled(), 'a fixed value clears the message')
    page.click('[data-disclosure=experiment-rules] button'); page.wait_for_timeout(100); check('3 changed' in text(page, '[data-disclosure=experiment-rules]') or '4 changed' in text(page, '[data-disclosure=experiment-rules]') or 'changed' in text(page, '[data-disclosure=experiment-rules]'), 'closed again, it says something was changed')
    page.click('form button[type=submit]'); page.wait_for_timeout(700)
    check(len(posts) == 1 and (posts[0].get('minDays'), posts[0].get('maxDays'), posts[0].get('minImpressions'), posts[0].get('minEvents')) == (10, 30, 4000, 60), f'only the typed values are sent, as numbers {posts[:1]}')
    check(noscroll(page), 'no horizontal scroll'); check(not errs, f'no page errors {errs[:2]}'); ctx.close()

    print('a phone')
    ctx, posts = setup(b); ctx.close(); ctx = b.new_context(viewport={'width': 375, 'height': 800}, bypass_csp=True); mock(ctx, {})
    ctx.close(); ctx, posts = setup(b); page = ctx.new_page(); page.set_viewport_size({'width': 375, 'height': 800}); page.goto(BASE + '/analytics/experiments'); page.wait_for_selector('#experiment-open [class*=rounded-2xl]'); fill_form(page); page.click('[data-disclosure=experiment-rules] button'); page.wait_for_selector('#experiment-rules-fields'); check(noscroll(page), 'no horizontal scroll on a phone'); ctx.close()
    b.close()
print(f'\n{checks} checks, {len(fails)} failed'); sys.exit(1 if fails else 0)
