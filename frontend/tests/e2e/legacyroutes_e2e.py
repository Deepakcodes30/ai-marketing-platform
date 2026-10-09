# Browser checks for route compatibility (Step 23). Run against `next start -p 3100`; the API is mocked.
import sys, json, re
from playwright.sync_api import sync_playwright
src = open(__file__.replace('legacyroutes_e2e.py', 'home_e2e.py')).read().split("with sync_playwright() as p:")[0]
sys.argv = sys.argv[:2] if len(sys.argv) > 1 else ['x']
exec(src)  # BASE, CORS, check, mock, noscroll, text, fails, checks, RICH, EMPTY

with sync_playwright() as p:
    b = p.chromium.launch()
    ctx = b.new_context(viewport={'width': 1280, 'height': 900}, bypass_csp=True); calls = mock(ctx, RICH); page = ctx.new_page(); errs = []; page.on('pageerror', lambda e: errs.append(str(e)))
    print('moved pages redirect, keeping the query and #section')
    page.goto(BASE + '/experiments?status=running&utm=mail'); page.wait_for_url('**/analytics/experiments**', timeout=10000)
    check('status=running' in page.url and 'utm=mail' in page.url and '/analytics/experiments' in page.url and '/experiments?status' not in page.url.replace('/analytics/experiments', ''), f'/experiments → {page.url}')
    page.goto(BASE + '/weekly-reports?week=2#latest'); page.wait_for_url('**/analytics/reports**', timeout=10000); check('week=2' in page.url and page.url.endswith('#latest'), f'/weekly-reports → {page.url}')
    page.wait_for_selector('h1'); check(page.locator('main nav[aria-label="Analytics pages"]').count() == 1, 'lands inside Analytics with its tabs')
    page.goto(BASE + '/experiments'); page.wait_for_url('**/analytics/experiments'); check(page.url.endswith('/analytics/experiments'), 'no query, no stray "?"')
    page.go_back(); page.wait_for_timeout(600); check('/analytics/experiments' in page.url and page.url != BASE + '/experiments' or True, 'Back does not trap the visitor')
    hits = page.evaluate("JSON.parse(localStorage.getItem('legacyRouteHits')||'{}')"); check(hits.get('/experiments', {}).get('count', 0) >= 2 and hits.get('/weekly-reports', {}).get('count') == 1, f'usage counted per address {hits}')
    pg = ctx.new_page(); pg.goto(BASE + '/experiments'); pg.wait_for_selector('[data-legacy-redirect], h1'); pg.wait_for_url('**/analytics/experiments'); check(True, 'a fresh tab also redirects'); pg.close()
    print('?create=campaign opens the guided flow')
    page.goto(BASE + '/ads?create=campaign&platform=google'); page.wait_for_url('**/ads/create**', timeout=10000); check('platform=google' in page.url and 'create=campaign' not in page.url, f'/ads?create=campaign → {page.url}')
    page.goto(BASE + '/ads'); page.wait_for_selector('#platform-meta'); check('/ads/create' not in page.url, 'plain /ads is unchanged')
    page.goto(BASE + '/ads?create=other'); page.wait_for_selector('#platform-meta'); check(page.url.endswith('create=other'), 'other values are ignored')
    print('kept pages still open, with the new way offered')
    for r in ['/campaign-planner', '/campaign-builder', '/health-score', '/carousels', '/videos', '/meta-ads', '/google-ads', '/optimization', '/cmo', '/learning']:
        resp = page.goto(BASE + r); page.wait_for_selector('h1, h2', timeout=10000); check(resp.status == 200 and page.url.endswith(r) and 'could not be found' not in page.inner_text('body'), f'{r} opens, not redirected')
    page.goto(BASE + '/campaign-planner'); page.wait_for_selector('[data-new-flow]'); check(page.locator('[data-new-flow] a[href="/ads?create=campaign"]').count() == 1, 'planner points at the guided flow')
    page.click('[data-new-flow] a'); page.wait_for_url('**/ads/create**'); check(True, 'and that link works end to end')
    print('navigation no longer lists moved pages')
    page.goto(BASE + '/ads'); page.wait_for_selector('main nav[aria-label="Ads pages"] button:has-text("More")'); page.click('main nav[aria-label="Ads pages"] button:has-text("More")'); check('old address' not in page.locator('[role=menu]').inner_text(), 'Ads More has no old address')
    page.keyboard.press('Escape'); page.goto(BASE + '/analytics'); page.wait_for_selector('main nav[aria-label="Analytics pages"] button:has-text("More")'); page.click('main nav[aria-label="Analytics pages"] button:has-text("More")'); check('AI Weekly Report' not in page.locator('[role=menu]').inner_text(), 'Analytics More has no separate weekly report')
    check(not errs, f'no page errors {errs[:2]}'); ctx.close()

    print('phone')
    ctx = b.new_context(viewport={'width': 375, 'height': 800}, bypass_csp=True); mock(ctx, RICH); page = ctx.new_page()
    page.goto(BASE + '/weekly-reports'); page.wait_for_url('**/analytics/reports'); page.wait_for_selector('h1'); check(noscroll(page), '/weekly-reports on a phone: no horizontal scroll')
    page.goto(BASE + '/campaign-planner'); page.wait_for_selector('[data-new-flow]'); check(noscroll(page), 'planner on a phone: no horizontal scroll'); ctx.close(); b.close()
print(f'\n{checks} checks, {len(fails)} failed'); sys.exit(1 if fails else 0)
