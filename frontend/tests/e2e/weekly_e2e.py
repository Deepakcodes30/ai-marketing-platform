# Browser checks for Weekly Reports inside Analytics → Reports (Step 15). Run against `next start -p 3100`; the API is mocked.
import sys, json, re
from playwright.sync_api import sync_playwright
src = open(__file__.replace('weekly_e2e.py', 'home_e2e.py')).read().split("with sync_playwright() as p:")[0]
sys.argv = sys.argv[:2] if len(sys.argv) > 1 else ['x']
exec(src)  # BASE, CORS, check, mock, noscroll, text, fails, checks

def rep(i, d, **kw): return {'id': i, 'periodStart': d[0], 'periodEnd': d[1], 'whatHappened': f'Reach grew {i}0%. Extra detail {i}.', 'why': f'Because of post {i}.', 'whatWeLearned': f'Carousels win {i}.', 'whatToDoNext': f'Post more {i}!', **kw}
R3 = [rep(3, ('2026-09-29', '2026-10-05')), rep(2, ('2026-09-22', '2026-09-28')), rep(1, ('2026-09-15', '2026-09-21'), why=None)]
def data(reports): return {'weekly-reports': {'reports': reports}, 'marketing-audit/reports': {'audits': [{'id': 1, 'createdAt': '2026-09-02', 'overallScore': 61}]}, 'marketing-audit': {'audits': [{'id': 1, 'createdAt': '2026-09-02', 'overallScore': 61}]}, 'marketing-dashboard': {'dashboard': {}}}

def new(b, d, vp=(1280, 900), fail=()):
    ctx = b.new_context(viewport={'width': vp[0], 'height': vp[1]}, bypass_csp=True); calls = mock(ctx, d, fail=fail)
    def gen(route):
        r = route.request
        if r.method == 'POST' and r.url.endswith('/weekly-reports/generate'):
            calls.append(('POST', re.sub(r'^.*?/api/v1', '', r.url)))
            if 'generate' in fail: return route.fulfill(status=500, content_type='application/json', body=json.dumps({'success': False, 'error': {'code': 'X', 'message': 'boom'}}), headers=CORS)
            d['weekly-reports'] = {'reports': [rep(4, ('2026-10-06', '2026-10-12'))] + d['weekly-reports']['reports']}
            return route.fulfill(status=200, content_type='application/json', body=json.dumps({'success': True, 'data': {'report': {}}}), headers=CORS)
        route.fallback()
    ctx.route('**/api/v1/**', gen); return ctx, calls

with sync_playwright() as p:
    b = p.chromium.launch()
    print('rich')
    ctx, calls = new(b, data(R3)); page = ctx.new_page(); errs = []; page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(BASE + '/analytics/reports'); page.wait_for_selector('#weekly-latest', timeout=8000)
    check(page.locator('main nav[aria-label="Analytics pages"] a[aria-current="page"]').inner_text() == 'Reports', 'Reports tab is current'); check(page.locator('aside nav a[aria-current="page"]').inner_text() == 'Analytics', 'sidebar highlights Analytics')
    l = text(page, '#weekly-latest'); check('Sep 29, 2026 to Oct 5, 2026' in l and 'Reach grew 30%. Extra detail 3.' in l and 'Because of post 3.' in l and 'Carousels win 3.' in l and 'Post more 3!' in l, f'latest in full {l[:80]!r}')
    check(page.locator('[data-weekly]').count() == 2 and 'Extra detail 2' not in text(page, '#weekly-earlier'), 'earlier reports listed closed')
    page.click('[data-weekly] >> nth=1 >> button'); page.wait_for_timeout(200); e = text(page, '#weekly-earlier'); check('Carousels win 1.' in e and "Here's why" not in e.split('Sep 15')[1] if 'Sep 15' in e else 'Carousels win 1.' in e, 'earlier report opens; empty part omitted')
    page.click('[data-weekly] >> nth=1 >> button'); check('Carousels win 1.' not in text(page, '#weekly-earlier'), 'and closes')
    check(page.locator('a[href="/weekly-reports"]').count() == 0, 'no link back out to the old page'); check(page.locator('main nav[aria-label="Analytics pages"] a').count() == 7, 'no new tab beyond Experiments')
    check(all(m == 'GET' for m, pth in calls if pth.startswith('/organizations')), 'only reads until Generate is pressed'); check(noscroll(page), 'no horizontal scroll'); page.screenshot(path='/tmp/claude-0/weekly.png', full_page=True)
    print('generate')
    page.click('#weekly-generate'); page.wait_for_selector('#weekly-latest >> text=Oct 6, 2026 to Oct 12, 2026', timeout=8000)
    posts = [c for c in calls if c[0] == 'POST' and c[1].endswith('/weekly-reports/generate')]; check(len(posts) == 1 and posts[0][1] == '/organizations/1/weekly-reports/generate', 'uses the existing generate endpoint for this business')
    check(page.locator('[data-weekly]').count() == 3, 'previous latest moved into earlier'); check(not errs, f'no page errors {errs[:2]}'); ctx.close()

    print('empty, failures, org switch')
    ctx, calls = new(b, data([])); page = ctx.new_page(); page.goto(BASE + '/analytics/reports'); page.wait_for_selector('#weekly:has-text("No weekly report yet")'); check(page.locator('#weekly-generate').count() == 1, 'can generate the first one'); page.wait_for_selector('[data-audit]'); check(page.locator('[data-audit]').count() == 1, 'audits unaffected')
    page.click('#weekly-generate'); page.wait_for_selector('#weekly-latest', timeout=8000); check(True, 'first report appears'); ctx.close()
    ctx, calls = new(b, data(R3), fail=('weekly-reports',)); page = ctx.new_page(); page.goto(BASE + '/analytics/reports'); page.wait_for_selector('#weekly:has-text("could not be loaded")', timeout=8000); page.wait_for_selector('[data-audit]'); check(page.locator('#weekly-generate').count() == 1, 'failed list: audits and Generate still there')
    n = len([c for c in calls if c[1].endswith('/weekly-reports')]); page.click('#weekly >> text=Try again'); page.wait_for_timeout(800); check(len([c for c in calls if c[1].endswith('/weekly-reports')]) > n, 'Try again re-requests'); ctx.close()
    ctx, calls = new(b, data(R3), fail=('generate',)); page = ctx.new_page(); page.goto(BASE + '/analytics/reports'); page.wait_for_selector('#weekly-latest'); page.click('#weekly-generate'); page.wait_for_selector('text=Could not generate a report', timeout=8000); check('Reach grew 30%' in text(page, '#weekly-latest'), 'failed generate keeps the existing report'); ctx.close()
    ctx, calls = new(b, data(R3)); page = ctx.new_page(); page.goto(BASE + '/analytics/reports'); page.wait_for_selector('#weekly-latest')
    sw = page.locator('aside button:has-text("Business 1")')
    if sw.count():
        sw.first.click(); page.click('[role=menuitem]:has-text("Business 2"), [role=option]:has-text("Business 2"), button:has-text("Business 2")'); page.wait_for_timeout(800)
        check(any(c[1].startswith('/organizations/2/weekly-reports') for c in calls), 'switching business reloads its reports')
    ctx.close()

    print('home link, old page, phone')
    ctx, calls = new(b, data(R3)); page = ctx.new_page(); page.goto(BASE + '/dashboard'); page.wait_for_selector('#report >> text=Reach grew 30%.')
    check('Reach grew 30%.' in text(page, '#report') and 'Extra detail' not in text(page, '#report'), 'Home still shows the latest summary'); page.click('#report a:has-text("Full report")'); page.wait_for_url('**/analytics/reports'); page.wait_for_selector('#weekly-latest'); check(True, 'Home link opens Analytics → Reports')
    pg = ctx.new_page(); resp = pg.goto(BASE + '/weekly-reports'); pg.wait_for_url('**/analytics/reports'); check(resp.status == 200, '/weekly-reports still resolves and redirects to Analytics → Reports'); pg.close(); ctx.close()
    ctx, calls = new(b, data(R3), vp=(375, 800)); page = ctx.new_page(); page.goto(BASE + '/analytics/reports'); page.wait_for_selector('#weekly-latest'); page.click('[data-weekly] >> nth=0 >> button'); check(noscroll(page), 'no horizontal scroll on a phone'); page.screenshot(path='/tmp/claude-0/weekly_m.png', full_page=True); ctx.close()
    b.close()
print(f'\n{checks} checks, {len(fails)} failed'); sys.exit(1 if fails else 0)
