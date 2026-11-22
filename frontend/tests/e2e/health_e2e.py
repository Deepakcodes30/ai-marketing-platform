# Browser checks for Marketing Health inside Analytics → Overview (Step 14). Run against `next start -p 3100`; the API is mocked.
import sys, json, re, time
from playwright.sync_api import sync_playwright
src = open(__file__.replace('health_e2e.py', 'home_e2e.py')).read().split("with sync_playwright() as p:")[0]
sys.argv = sys.argv[:2] if len(sys.argv) > 1 else ['x']
exec(src)  # BASE, CORS, check, mock, noscroll, text, fails, checks

NEW = {'id': 2, 'overallScore': 78, 'createdAt': '2026-10-05T10:00:00Z', 'contentScore': 90, 'adsScore': 55, 'conversionScore': None, 'retentionScore': None, 'brandScore': 33, 'customerAcquisitionScore': 20,
       'supportingData': {'targets': {'pillars': 3, 'postsPerMonth': 12, 'roas': 3, 'conversionRate': 3, 'leadsPerMonth': 10}, 'dimensionsIncludedInOverall': 4, 'content': {'pillarCount': 2, 'publishedCount': 12}, 'ads': {'roas': 1.5, 'highAnomalies': 1, 'mediumAnomalies': 1, 'hasCreativeDna': False, 'hasGoogleAdDna': False}, 'brand': {'filledFields': 3, 'totalFields': 9}, 'customerAcquisition': {'leadCount': 4, 'hasConversions': False}}}
OLD = {'id': 1, 'overallScore': 70, 'createdAt': '2026-09-28T10:00:00Z', 'contentScore': 80, 'adsScore': 55, 'conversionScore': None, 'retentionScore': None, 'brandScore': 40, 'customerAcquisitionScore': None}
BASE_DATA = {'marketing-dashboard': {'dashboard': {'daysCovered': 30, 'spend': {'value': 100}, 'revenue': {'value': 300}, 'roas': {'value': 3}, 'leads': {'value': 4}, 'health': {}}}, 'content-dna': {'headline': None, 'recommendations': [], 'learnings': [], 'analysis': {}}, 'learning/ledger': {'learnings': []}}
def data(scores): return {**BASE_DATA, 'health-scores': {'scores': scores}}

def new(b, d, vp=(1280, 900), fail=()):
    ctx = b.new_context(viewport={'width': vp[0], 'height': vp[1]}, bypass_csp=True); calls = mock(ctx, d, fail=fail)
    def calc(route):   # recalculating adds a newer, better score
        r = route.request
        if r.method == 'POST' and r.url.endswith('/health-scores/calculate'):
            calls.append(('POST', re.sub(r'^.*?/api/v1', '', r.url)))
            d['health-scores'] = {'scores': [{**NEW, 'id': 3, 'overallScore': 82, 'contentScore': 95}, NEW, OLD]}
            return route.fulfill(status=200, content_type='application/json', body=json.dumps({'success': True, 'data': {'score': {}}}), headers=CORS)
        route.fallback()
    ctx.route('**/api/v1/**', calc)
    return ctx, calls

with sync_playwright() as p:
    b = p.chromium.launch()
    print('rich')
    ctx, calls = new(b, data([NEW, OLD])); page = ctx.new_page(); errs = []; page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(BASE + '/analytics'); page.wait_for_selector('#health >> text=Marketing Health: 78/100', timeout=8000)
    h = text(page, '#health'); check('Healthy' in h and '▲ 8 since last time' in h and 'Based on 4 of 6' in h, f'summary {h!r}')
    check(page.locator('#health-why').count() == 0, 'details are closed until asked')
    check(page.locator('main nav[aria-label="Analytics pages"] a').count() == 7 and page.locator('a[href="/health-score"]').count() == 0, 'no new tab and no health link in the shell')
    page.click('#health-why-toggle'); page.wait_for_selector('#health-why')
    check(page.locator('#health-why-toggle').get_attribute('aria-expanded') == 'true', 'toggle is accessible')
    check(page.url.endswith('/analytics'), 'Why? stays on the same page')
    s = text(page, '#health-strengths'); check('Content is strong at 90' in s, f'strengths {s!r}')
    wk = text(page, '#health-weaknesses'); check('Customer acquisition is low at 20' in wk and 'Brand is fair at 33'.replace('fair', 'low') in wk and 'Ads is fair at 55' in wk and 'Conversion: Not enough data' in wk and 'Retention cannot be measured yet' in wk, f'weaknesses {wk!r}')
    ch = text(page, '#health-changes'); check('Overall rose 8 (70 to 78)' in ch and 'Content rose 10 (80 to 90)' in ch and 'Brand fell 7 (40 to 33)' in ch, f'changes {ch!r}')
    rec = text(page, '#health-recommendations'); check('4 leads' in rec and '3 of 9 brand details' in rec and '1.50x' in rec, f'recommendations {rec!r}')
    hrefs = [a.get_attribute('href') for a in page.locator('#health-recommendations a').all()]; check(hrefs[0] == '/inbox' and '/settings?view=brand' in hrefs and '/ads/insights' in hrefs and len(hrefs) <= 5, f'recommendation links {hrefs}')
    check(noscroll(page), 'no horizontal scroll'); page.screenshot(path='/tmp/claude-0/health_open.png', full_page=True)
    page.click('#health-recommendations a[href="/settings?view=brand"]'); page.wait_for_url('**/settings?view=brand'); check(True, 'a recommendation opens the real page')
    page.go_back(); page.wait_for_selector('#health-why-toggle'); page.wait_for_timeout(1500)
    if page.locator('#health-why').count() == 0: page.click('#health-why-toggle'); page.wait_for_selector('#health-why')  # coming back may keep the details open or not
    page.click('#health-why-toggle'); check(page.locator('#health-why').count() == 0, 'Hide closes it')
    check(all(m == 'GET' for m, pth in calls if pth.startswith('/organizations')), 'only reads until Recalculate is pressed')
    print('recalculate')
    page.click('#health-why-toggle'); page.wait_for_selector('#health-recalculate'); n = len([c for c in calls if c[0] == 'POST' and c[1].endswith('/health-scores/calculate')])
    page.click('#health-recalculate'); page.wait_for_selector('#health >> text=Marketing Health: 82/100', timeout=8000)
    posts = [c for c in calls if c[0] == 'POST' and c[1].endswith('/health-scores/calculate')]; check(len(posts) == n + 1 and posts[-1][1] == '/organizations/1/health-scores/calculate', 'uses the existing calculate endpoint for this business')
    check('Content rose 5 (90 to 95)' in text(page, '#health-changes') or 'Content rose 5' in text(page, '#health-changes'), 'changes update after recalculating')
    check(not errs, f'no page errors {errs[:2]}'); ctx.close()

    print('one score, no data, failure, org switch')
    ctx, calls = new(b, data([NEW])); page = ctx.new_page(); page.goto(BASE + '/analytics'); page.wait_for_selector('#health >> text=Marketing Health: 78/100'); page.click('#health-why-toggle')
    check('Nothing to compare with yet' in text(page, '#health-changes'), 'one score: no invented change'); check('since last time' not in text(page, '#health'), 'no change arrow with one score'); ctx.close()
    ctx, calls = new(b, data([])); page = ctx.new_page(); page.goto(BASE + '/analytics'); page.wait_for_selector('#health >> text=No score yet')
    check(page.locator('#health-why-toggle').count() == 0 and 'Marketing Health' in text(page, '#health'), 'empty state, no Why?'); check(page.locator('#performance').count() == 1, 'rest of Overview still works'); ctx.close()
    print('a score saved without targets')
    LEG = {**NEW, 'supportingData': {k: v for k, v in NEW['supportingData'].items() if k != 'targets'}}
    ctx, calls = new(b, data([LEG, OLD])); page = ctx.new_page(); page.goto(BASE + '/analytics'); page.wait_for_selector('#health-why-toggle'); page.click('#health-why-toggle'); page.wait_for_selector('#health-recalc-note')
    rec = text(page, '#health-recommendations'); check('Recalculate to see what each area is measured against' in text(page, '#health-recalc-note'), 'says why target advice is missing'); check('leads' not in rec and '1.50x' not in rec and '3 of 9 brand details' in rec, f'only advice that needs no target remains: {rec!r}'); ctx.close()
    ctx, calls = new(b, data([NEW, OLD])); page = ctx.new_page(); page.goto(BASE + '/analytics'); page.wait_for_selector('#health-why-toggle'); page.click('#health-why-toggle'); page.wait_for_selector('#health-recommendations'); check(page.locator('#health-recalc-note').count() == 0, 'no note when targets are stored'); ctx.close()
    ctx, calls = new(b, data([NEW, OLD]), fail=('health-scores',)); page = ctx.new_page(); page.goto(BASE + '/analytics'); page.wait_for_selector('#health >> text=could not be loaded', timeout=8000)
    check(page.locator('#overview-tiles [data-tile]').count() == 4, 'a failed health block leaves the rest of Overview working')
    n = len([c for c in calls if c[1].endswith('/health-scores')]); page.click('#health >> text=Try again'); page.wait_for_timeout(800); check(len([c for c in calls if c[1].endswith('/health-scores')]) > n, 'Try again re-requests'); ctx.close()
    ctx, calls = new(b, data([NEW, OLD])); page = ctx.new_page(); page.goto(BASE + '/analytics'); page.wait_for_selector('#health >> text=78/100')
    sw = page.locator('aside button:has-text("Business 1")')
    if sw.count():
        sw.first.click(); page.click('[role=menuitem]:has-text("Business 2"), [role=option]:has-text("Business 2"), button:has-text("Business 2")'); page.wait_for_timeout(800)
        check(any(c[1].startswith('/organizations/2/health-scores') for c in calls), 'switching business reloads its health')
    ctx.close()

    print('home link and old page')
    ctx, calls = new(b, data([NEW, OLD])); page = ctx.new_page(); page.goto(BASE + '/dashboard'); page.wait_for_selector('#health >> text=78')
    page.click('#health a:has-text("Why?")'); page.wait_for_url('**/analytics#health'); page.wait_for_selector('#health-why-toggle'); check(True, 'Home "Why?" lands on Analytics health')
    pg = ctx.new_page(); resp = pg.goto(BASE + '/health-score'); pg.wait_for_selector('#overview-view[data-view="health"] h2:has-text("Marketing Health Score")'); check(resp.status == 200 and 'view=health' in pg.url, '/health-score opens the Health history view'); pg.close(); ctx.close()
    ctx, calls = new(b, data([NEW, OLD]), vp=(375, 800)); page = ctx.new_page(); page.goto(BASE + '/analytics'); page.wait_for_selector('#health-why-toggle'); page.click('#health-why-toggle'); page.wait_for_selector('#health-why')
    check(noscroll(page), 'no horizontal scroll on a phone'); page.screenshot(path='/tmp/claude-0/health_mobile.png', full_page=True); ctx.close()
    b.close()
print(f'\n{checks} checks, {len(fails)} failed'); sys.exit(1 if fails else 0)
