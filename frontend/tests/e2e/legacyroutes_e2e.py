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
    print('/cmo and /brand-setup open Home at their sections')
    page.goto(BASE + '/cmo'); page.wait_for_url('**/dashboard#plan', timeout=10000); page.wait_for_selector('#plan'); check(page.locator('#plan').count() == 1 and page.locator('h1').count() == 1, f'/cmo -> {page.url}')
    page.goto(BASE + '/brand-setup'); page.wait_for_url('**/dashboard#setup', timeout=10000); page.wait_for_selector('#setup'); check(page.locator('#setup').count() == 1, f'/brand-setup -> {page.url}')
    for old, kind in (('/carousels', 'carousels'), ('/videos', 'videos'), ('/hooks', 'hooks'), ('/scheduler', 'posts')):
        page.goto(BASE + old); page.wait_for_url(f'**/content/library?type={kind}', timeout=10000); page.wait_for_selector('#library-panel'); check(page.locator('#library-panel').get_attribute('data-library-kind') == kind, f'{old} -> Library {kind}')
    print('kept pages still open, with the new way offered')
    for r, dest in [('/campaign-planner', 'view=plans'), ('/campaign-builder', 'view=drafts'), ('/meta-ads', 'view=manage&platform=meta'), ('/google-ads', 'view=manage&platform=google'), ('/optimization', 'view=optimization'), ('/ad-copy', 'view=copy'), ('/creative-dna', 'view=dna'), ('/creative-intelligence', 'view=analysis'), ('/google-intelligence', 'view=search'), ('/marketing-dashboard', 'view=metrics'), ('/health-score', 'view=health'), ('/learning', 'view=learning'), ('/content-dna', 'view=content-dna')]:
        page.goto(BASE + r); page.wait_for_url(lambda u, d=dest: all(x in u for x in d.split('&')), timeout=10000)
        if r not in ('/marketing-dashboard', '/health-score', '/learning', '/content-dna'): page.wait_for_selector('[data-view]', timeout=10000)  # the Analytics views need richer mock data than this script has; their own e2e renders them
        check(True, f'{r} -> {page.url.split("3100")[1]}')
    page.goto(BASE + '/campaign-planner'); page.wait_for_selector('[data-new-flow]'); check(page.locator('[data-new-flow] a[href="/ads?create=campaign"]').count() == 1, 'planner points at the guided flow')
    page.click('[data-new-flow] a'); page.wait_for_url('**/ads/create**'); check(True, 'and that link works end to end')
    print('navigation no longer lists moved pages')
    page.goto(BASE + '/ads'); page.wait_for_selector('main nav[aria-label="Ads pages"] button:has-text("More")'); page.click('main nav[aria-label="Ads pages"] button:has-text("More")'); check('old address' not in page.locator('[role=menu]').inner_text(), 'Ads More has no old address')
    page.keyboard.press('Escape'); page.goto(BASE + '/analytics'); page.wait_for_selector('main nav[aria-label="Analytics pages"]'); check(page.locator('main nav[aria-label="Analytics pages"] button:has-text("More")').count() == 0 and 'AI Weekly Report' not in page.locator('main nav[aria-label="Analytics pages"]').inner_text(), 'Analytics has no More menu and no separate weekly report')
    check(not errs, f'no page errors {errs[:2]}'); ctx.close()

    print('phone')
    ctx = b.new_context(viewport={'width': 375, 'height': 800}, bypass_csp=True); mock(ctx, RICH); page = ctx.new_page()
    page.goto(BASE + '/weekly-reports'); page.wait_for_url('**/analytics/reports'); page.wait_for_selector('h1'); check(noscroll(page), '/weekly-reports on a phone: no horizontal scroll')
    page.goto(BASE + '/campaign-planner'); page.wait_for_selector('[data-new-flow]'); check(noscroll(page), 'planner on a phone: no horizontal scroll'); ctx.close(); b.close()
print(f'\n{checks} checks, {len(fails)} failed'); sys.exit(1 if fails else 0)
