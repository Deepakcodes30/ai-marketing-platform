# Browser checks for the Health history: it records itself, shows the change and a trend, and says how each score came about. Run against `next start -p 3100`; the API is mocked.
import sys, json, re, datetime
from playwright.sync_api import sync_playwright
_here = __file__; __file__ = _here.replace('healthtrend_e2e.py', 'create_e2e.py')
src = open(__file__).read().split("\nwith sync_playwright() as p:\n")[0]
exec(src); __file__ = _here  # BASE, check, mock, noscroll, text, fails, checks, CORS

def ago(d): return (datetime.datetime.utcnow() - datetime.timedelta(days=d)).strftime('%Y-%m-%dT%H:%M:%SZ')
def score(i, v, d, trig=None): return {'id': i, 'overallScore': v, 'createdAt': ago(d), 'contentScore': 50, 'adsScore': None, 'conversionScore': None, 'retentionScore': None, 'brandScore': 40, 'customerAcquisitionScore': None, 'supportingData': {'dimensionsIncludedInOverall': 2, **({'trigger': trig} if trig else {})}}

def setup(b, scores):
    ctx = b.new_context(viewport={'width': 1280, 'height': 900}, bypass_csp=True); mock(ctx, {})
    def h(route):
        r = route.request; path = re.sub(r'^.*?/api/v1', '', r.url.split('?')[0])
        if r.method == 'OPTIONS': return route.fulfill(status=204, headers={**CORS, 'access-control-allow-headers': '*', 'access-control-allow-methods': '*'})
        if path == '/organizations/1/health-scores' and r.method == 'GET': return route.fulfill(status=200, content_type='application/json', body=json.dumps({'success': True, 'data': {'scores': scores}}), headers=CORS)
        route.fallback()
    ctx.route('**/api/v1/**', h); return ctx

with sync_playwright() as p:
    b = p.chromium.launch()
    print('a history built up by itself')
    ctx = setup(b, [score(4, 76, 1, 'scheduled'), score(3, 68, 8, 'scheduled'), score(2, 70, 15, 'manual'), score(1, 61, 40)]); page = ctx.new_page(); errs = []; page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(BASE + '/analytics?view=health'); page.wait_for_selector('#health-auto'); page.wait_for_selector('#health-change')
    check('about once a week' in text(page, '#health-auto') and 'next score' in text(page, '#health-auto').lower(), f'it says the score records itself and when the next one is {text(page, "#health-auto")!r}')
    check(page.get_attribute('#health-change', 'data-direction') == 'up' and 'Up 8 since the last score' in text(page, '#health-change'), 'the change since last time is shown')
    check(page.locator('#health-trend').count() == 1 and 'from 61 to 76' in page.get_attribute('#health-trend', 'aria-label'), 'a trend line with a text description'); check(page.locator('#health-trend polyline').get_attribute('points').count(' ') == 3, 'one point for each of the four scores')
    tr = page.locator('[data-trigger]').all_inner_texts(); check(tr == ['Recorded automatically', 'Calculated by you'], f'each past score says how it came about (older ones say nothing) {tr}')
    check(noscroll(page), 'no horizontal scroll'); check(not errs, f'no page errors {errs[:2]}'); ctx.close()

    print('a falling score, a single score, and none')
    ctx = setup(b, [score(2, 50, 1, 'scheduled'), score(1, 66, 8, 'scheduled')]); page = ctx.new_page(); page.goto(BASE + '/analytics?view=health'); page.wait_for_selector('#health-change')
    check(page.get_attribute('#health-change', 'data-direction') == 'down' and 'Down 16' in text(page, '#health-change'), 'a fall is shown as a fall'); check(page.locator('#health-trend').count() == 0, 'two scores are not drawn as a trend yet'); ctx.close()
    ctx = setup(b, [score(1, 66, 1, 'scheduled')]); page = ctx.new_page(); page.goto(BASE + '/analytics?view=health'); page.wait_for_selector('#health-auto'); page.wait_for_timeout(400)
    check(page.locator('#health-change').count() == 0 and page.locator('#health-trend').count() == 0, 'one score has nothing to compare with'); ctx.close()
    ctx = setup(b, []); page = ctx.new_page(); page.goto(BASE + '/analytics?view=health'); page.wait_for_selector('#health-auto')
    check('recorded automatically within a day' in text(page, 'main') and 'Recalculate now' in text(page, 'main'), 'with no score yet it says the first one comes by itself'); ctx.close()
    b.close()
print(f'\n{checks} checks, {len(fails)} failed'); sys.exit(1 if fails else 0)
