# UX Step 29 quality checklist, in a real browser: every page in the navigation (and the old addresses) opens, has exactly one title drawn by the shared
# header, throws no errors, fits a phone, and every link on it goes to a page that exists. Run against `next start -p 3100`; the API is mocked.
import sys, json, re, os, time
from playwright.sync_api import sync_playwright
src = open(__file__.replace('checklist_e2e.py', 'home_e2e.py')).read().split("with sync_playwright() as p:")[0]
sys.argv = sys.argv[:2] if len(sys.argv) > 1 else ['x']
exec(src)  # BASE, CORS, check, mock, noscroll, text, RICH, fails, checks

ROOT = os.path.join(os.path.dirname(__file__), '..', '..', 'src')
nav = open(os.path.join(ROOT, 'constants', 'navigation.js')).read()
NAV = sorted(set(re.findall(r"href: '(/[a-z0-9\-/]*)'", nav)))
legacy = open(os.path.join(ROOT, 'constants', 'legacyRoutes.js')).read()
OLD = sorted(set(re.findall(r"from: '(/[a-z0-9\-/]*)'", legacy)))
EXTRA = ['/personas/new', '/products/new', '/content-pillars/new']
pages = []
for d, _, fs in os.walk(os.path.join(ROOT, 'pages')):
    for f in fs:
        r = '/' + os.path.relpath(os.path.join(d, f), os.path.join(ROOT, 'pages')).replace('.js', '')
        r = re.sub(r'/index$', '', r) or '/'
        if not r.startswith('/_'): pages.append(r)
def exists(h):
    h = h.split('#')[0].split('?')[0].rstrip('/') or '/'
    return h in pages or any('[' in p and re.fullmatch(re.sub(r'\[[^\]]+\]', '[^/]+', p), h) for p in pages)

# EMPTY plus the complete (empty) shapes the real API always returns for the few pages that read nested fields
M0 = {k: {'value': None} for k in ('revenue', 'spend', 'roas', 'cac', 'leads', 'conversionRate', 'organicGrowth', 'customers')}
DATA = {**EMPTY,
  'content-dna': {'headline': None, 'analysis': {'postsMeasured': 0, 'dimensions': {}}, 'recommendations': [], 'learnings': [], 'loop': None},
  'learning/scorecard': {'statements': [], 'campaigns': {'assessed': 0, 'better': 0, 'similar': 0, 'worse': 0, 'pending': 0, 'inconclusive': 0}, 'assessments': []},
  'marketing-dashboard': {'dashboard': {'daysCovered': 30, **M0}}}
def extras(ctx):
    OPT = {'/brand-profile/options': {'visualStyles': ['Minimal', 'Bold'], 'tones': ['Friendly']}, '/organizations/options': {'industries': ['Retail'], 'businessTypes': ['B2C'], 'countries': ['India'], 'currencies': ['INR'], 'businessStages': ['Startup']}}
    def h(route):
        path = re.sub(r'^.*?/api/v1', '', route.request.url.split('?')[0])
        if route.request.method != 'OPTIONS' and path in OPT: return route.fulfill(status=200, content_type='application/json', body=json.dumps({'success': True, 'data': OPT[path]}), headers=CORS)
        route.fallback()
    ctx.route('**/api/v1/**', h)
def open_page(ctx, route, errs):
    page = ctx.new_page(); page.on('pageerror', lambda e: errs.append(f'{route}: {e}'))
    resp = page.goto(BASE + route)
    try: page.wait_for_selector('h1', timeout=15000)
    except Exception: check(False, f'{route}: shows a title (stuck at {page.url}: {page.locator("body").inner_text()[:80]!r})')
    page.wait_for_timeout(400)
    return page, resp

with sync_playwright() as p:
    b = p.chromium.launch()
    print(f'{len(NAV)} navigation pages, {len(OLD)} old addresses')
    ctx = b.new_context(viewport={'width': 1280, 'height': 900}, bypass_csp=True); mock(ctx, DATA); extras(ctx); errs = []; bad_links = {}
    for route in NAV + OLD + EXTRA:
        page, resp = open_page(ctx, route, errs)
        body = page.locator('body').inner_text()
        check(resp.status == 200 and 'This page could not be found' not in body and 'Application error' not in body, f'{route}: opens')
        check(page.locator('h1').count() == 1, f'{route}: exactly one title ({page.locator("h1").count()})')
        check(page.locator('h1').count() > 0 and page.locator('h1').first.evaluate("el => !!el.closest('[data-page-header]')"), f'{route}: the title is drawn by the shared header')
        check(page.locator('[data-page-header] [data-primary-action]').count() <= 1, f'{route}: at most one main action')
        hrefs = set(page.eval_on_selector_all('a[href^="/"]', 'els => els.map(e => e.getAttribute("href"))'))
        miss = sorted(h for h in hrefs if not exists(h))
        if miss: bad_links[route] = miss
        page.close()
    check(not bad_links, f'every link on every page goes to a real page: {bad_links}')
    check(not errs, f'no page errors: {errs[:3]}')
    ctx.close()

    print('phone width')
    ctx = b.new_context(viewport={'width': 390, 'height': 800}, bypass_csp=True); mock(ctx, DATA); extras(ctx); errs = []
    for route in NAV + EXTRA:
        page, _ = open_page(ctx, route, errs); check(noscroll(page), f'{route}: fits a phone'); page.close()
    check(not errs, f'no page errors on a phone: {errs[:3]}'); ctx.close()
    b.close()
print(f'\n{checks} checks, {len(fails)} failed'); sys.exit(1 if fails else 0)
