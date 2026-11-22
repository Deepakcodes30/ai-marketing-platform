# Browser checks for Settings > Brand & Business (Step 8). Run against `next start -p 3100`; the API is mocked.
import sys, json, re, time
from playwright.sync_api import sync_playwright
src = open(__file__.replace('brand_e2e.py', 'home_e2e.py')).read().split("with sync_playwright() as p:")[0]
sys.argv = sys.argv[:2] if len(sys.argv) > 1 else ['x']
exec(src)

RICH = {
  'brand-setup': {'items': [
    {'key': 'brandProfile', 'complete': True, 'href': '/brand'}, {'key': 'brandVoice', 'complete': False, 'href': '/brand-voice'}, {'key': 'products', 'complete': True, 'count': 3, 'href': '/products'},
    {'key': 'contentPillars', 'complete': True, 'count': 4, 'href': '/content-pillars'}, {'key': 'personas', 'complete': True, 'count': 2, 'href': '/personas'}, {'key': 'customerLanguage', 'complete': False, 'href': '/customer-language'},
    {'key': 'competitors', 'complete': False, 'count': 0, 'href': '/competitors'}, {'key': 'contentStrategy', 'complete': True, 'href': '/strategy'}]},
  'business-brain/versions': {'versions': [{'id': 1, 'version': 4}], 'latestVersion': 4, 'hasUnsavedChanges': True},
  'home-summary': {'summary': {'needsAttention': {}, 'goals': [], 'upcomingPosts': [], 'ads': None}},
}
PROFILE = {'brandProfile': {'name': 'Acme Bags', 'website': 'https://www.acme.com/shop', 'logoUrl': '/logo.png', 'brandColors': ['#111111', '#eeeeee'], 'headingFont': 'Inter'}}
def new(b, data, vp=(1280, 900), fail=(), profile=PROFILE):
    ctx = b.new_context(viewport={'width': vp[0], 'height': vp[1]}, bypass_csp=True)
    calls = mock(ctx, data, fail=fail)
    def prof(route):  # the brand profile is not under /organizations/<id>/
        if '/brand-profile/' in route.request.url and not route.request.url.endswith('/options') and route.request.method == 'GET':
            calls.append(('GET', re.sub(r'^.*?/api/v1', '', route.request.url.split('?')[0])))
            if 'brand-profile' in fail: return route.fulfill(status=500, content_type='application/json', body='{"success":false,"error":{"message":"boom"}}', headers=CORS)
            return route.fulfill(status=200, content_type='application/json', body=json.dumps({'success': True, 'data': profile}), headers=CORS)
        route.fallback()
    ctx.route('**/api/v1/brand-profile/**', prof)
    return ctx, calls
def row(page, k): return page.locator(f'[data-row="{k}"]')

with sync_playwright() as p:
    b = p.chromium.launch()
    print('rich business')
    ctx, calls = new(b, RICH); page = ctx.new_page(); page.goto(BASE + '/settings'); page.wait_for_selector('#progress'); page.wait_for_timeout(500)
    check(text(page, 'h1') == 'Brand & Business', 'page title')
    check('5 of 8 set up' in text(page, '#progress'), f'progress: {text(page, "#progress")}')
    check([page.locator(f'#{g} h2').inner_text() for g in ('business', 'brand', 'audience', 'market', 'knowledge')] == ['Your business', 'Your brand', 'Your audience', 'Your market', 'What the AI knows'], 'five groups')
    want = {'info': ('set', 'Acme Bags', '/settings?view=brand'), 'website': ('set', 'acme.com', '/settings?view=brand'), 'products': ('set', '3 products', '/settings?view=products'), 'voice': ('empty', 'How your brand sounds', '/brand-voice'), 'assets': ('set', 'Logo, 2 colors, Fonts', '/settings?view=brand'),
            'personas': ('set', '2 personas', '/settings?view=personas'), 'language': ('empty', 'Real phrases', '/settings?view=language'), 'competitors': ('empty', "Who you're up against", '/settings?view=competitors'), 'brain': ('info', 'Saved as version 4 - your information has changed since', '/settings?view=brain')}
    for k, (st, detail, href) in want.items():
        r = row(page, k); check(r.get_attribute('data-state') == st and detail in r.inner_text() and r.locator('a').get_attribute('href') == href, f'{k}: {st} / {detail} / {href}')
    check(row(page, 'voice').locator('a').inner_text().strip().endswith('Set') and row(page, 'competitors').locator('a').inner_text().strip().endswith('Add'), 'empty rows offer a first step')
    check(page.locator('aside nav a[aria-current="page"]').inner_text().strip().endswith('Settings'), 'sidebar highlights Settings')
    check(page.locator('main nav[aria-label="Settings pages"] a[aria-current="page"]').inner_text() == 'Brand & Business', 'its tab is current')
    check([a.inner_text() for a in page.locator('main nav[aria-label="Settings pages"] a').all()] == ['Brand & Business', 'Connected accounts', 'Workspace', 'Billing', 'Preferences'], 'Settings tabs')
    check(not any(m not in ('GET', 'OPTIONS') and ('/organizations/' in pth or 'brand-profile' in pth) for m, pth in calls), 'the page only reads')
    check(noscroll(page), 'no horizontal scroll'); page.screenshot(path='/tmp/claude-0/brand_desktop.png', full_page=True)
    page.click('[data-row="personas"] a'); page.wait_for_selector('#brand-view[data-view="personas"]', timeout=10000); check(page.locator('main nav[aria-label="Settings pages"] a[aria-current="page"]').inner_text() == 'Brand & Business', 'a row opens its view, still inside Brand & Business')
    ctx.close()

    print('sidebar')
    ctx, calls = new(b, RICH); page = ctx.new_page(); page.goto(BASE + '/dashboard'); page.wait_for_selector('aside nav[aria-label="Main"]')
    page.click('aside nav[aria-label="Main"] a:has-text("Settings")'); page.wait_for_url('**/settings'); page.wait_for_selector('#progress'); check(True, 'the Settings row opens Brand & Business')
    check(len(page.locator('aside nav[aria-label="Main"] a').all()) == 6, 'sidebar still six rows')
    page.click('nav[aria-label="Brand views"] a:has-text("Brand profile")'); page.wait_for_selector('#brand-view[data-view="brand"]'); check('view=brand' in page.url, 'Brand profile opens as a view inside Settings')
    page.goto(BASE + '/settings'); page.wait_for_selector('main nav[aria-label="Settings pages"]'); page.click('main nav[aria-label="Settings pages"] button:has-text("More")'); more = page.locator('[role=menu] a').all_inner_texts()
    check(not any(x in more for x in ['Business Brain', 'Personas', 'Competitors', 'Customer Language', 'Brand profile']) and 'Advanced tools' in more, f'the brand pages are views now, not under More: {more}'); ctx.close()

    print('empty business')
    EMPTY = {'brand-setup': {'items': [{'key': k, 'complete': False, 'count': 0} for k in ('brandProfile', 'brandVoice', 'products', 'personas', 'customerLanguage', 'competitors')]}, 'business-brain/versions': {'versions': [], 'latestVersion': None, 'hasUnsavedChanges': True}, 'home-summary': RICH['home-summary']}
    ctx, calls = new(b, EMPTY, profile={'brandProfile': None}); page = ctx.new_page(); page.goto(BASE + '/settings'); page.wait_for_selector('#progress'); page.wait_for_timeout(500)
    check('0 of 8 set up' in text(page, '#progress'), 'progress 0 of 8')
    check(all(row(page, k).get_attribute('data-state') == 'empty' for k in ('info', 'website', 'products', 'voice', 'assets', 'personas', 'language', 'competitors')), 'all eight are empty')
    check(row(page, 'website').locator('a').inner_text().strip().endswith('Import'), 'website offers Import'); check('Built automatically' in row(page, 'brain').inner_text(), 'business knowledge explains itself'); ctx.close()

    print('failures stay local')
    ctx, calls = new(b, RICH, fail=('brand-setup',)); page = ctx.new_page(); page.goto(BASE + '/settings'); page.wait_for_selector('#load-error', timeout=20000)
    check(page.locator('#progress').count() == 0, 'no progress claim while a source is missing')
    check(row(page, 'website').get_attribute('data-state') == 'set' and row(page, 'assets').get_attribute('data-state') == 'set' and row(page, 'brain').get_attribute('data-state') == 'info', 'rows with data still show')
    check(row(page, 'products').get_attribute('data-state') == 'unknown' and row(page, 'voice').get_attribute('data-state') == 'unknown', 'rows without data are unknown, not "empty"')
    n = len([c for c in calls if c[1].endswith('/brand-setup')]); page.click('#load-error >> text=Try again'); page.wait_for_timeout(800); check(len([c for c in calls if c[1].endswith('/brand-setup')]) > n, '"Try again" re-requests'); ctx.close()
    ctx, calls = new(b, RICH, fail=('brand-profile', 'business-brain/versions')); page = ctx.new_page(); page.goto(BASE + '/settings'); page.wait_for_selector('#load-error', timeout=20000); page.wait_for_timeout(500)
    check(row(page, 'products').get_attribute('data-state') == 'set' and row(page, 'website').get_attribute('data-state') == 'unknown', 'the other way round: setup rows show, profile rows unknown'); ctx.close()

    print('organization switch')
    ctx, calls = new(b, RICH); page = ctx.new_page(); page.goto(BASE + '/settings'); page.wait_for_selector('#progress'); calls.clear()
    page.click('aside button:has-text("Business 1")'); page.click('aside button:has-text("Business 2")'); page.wait_for_timeout(2000); after = [c[1] for c in calls]
    for k in ('brand-setup', 'business-brain/versions'): check(f'/organizations/2/{k}' in after, f'after switching, {k} is read for organization 2')
    check('/brand-profile/2' in after, 'after switching, the brand profile is read for organization 2'); ctx.close()

    print('old pages open their own page')
    ctx, calls = new(b, RICH); page = ctx.new_page()
    for route in ('/brand', '/business-brain', '/personas', '/competitors', '/customer-language', '/products', '/brand-voice'):
        resp = page.goto(BASE + route); page.wait_for_timeout(1200); check(resp.status == 200 and 'This page could not be found' not in page.locator('body').inner_text(), f'{route} still resolves')
    ctx.close()

    print('mobile')
    ctx, calls = new(b, RICH, vp=(390, 800)); page = ctx.new_page(); page.goto(BASE + '/settings'); page.wait_for_selector('#progress'); page.wait_for_timeout(500); check(noscroll(page), 'no horizontal scroll at 390px'); page.screenshot(path='/tmp/claude-0/brand_mobile.png', full_page=True); ctx.close()
    b.close()
print(f'\n{checks} checks, {len(fails)} failed'); sys.exit(1 if fails else 0)
