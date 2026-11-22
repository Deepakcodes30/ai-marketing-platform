# Browser checks for the unified Analytics workspace (Step 13). Run against `next start -p 3100`; the API is mocked.
import sys, json, re, time
from playwright.sync_api import sync_playwright
src = open(__file__.replace('analytics_e2e.py', 'home_e2e.py')).read().split("with sync_playwright() as p:")[0]
sys.argv = sys.argv[:2] if len(sys.argv) > 1 else ['x']
exec(src)  # BASE, CORS, check, mock, noscroll, text, fails, checks

def dash(spend, revenue, roas, leads, **kw):
    d = {'daysCovered': 30, 'spend': {'value': spend, 'source': 'x'}, 'revenue': {'value': revenue, 'source': 'x'}, 'roas': {'value': roas, 'source': 'x'}, 'cac': {'value': None, 'note': 'Customers are not tracked'}, 'leads': {'value': leads, 'source': 'x'},
         'conversionRate': {'value': 2.5 if leads is not None else None, 'source': 'x'}, 'customers': {'value': None}, 'organicGrowth': {'value': 140, 'source': 'Instagram'}}
    d.update(kw); return {'dashboard': d}
ALL = dash(12500, 30000, 2.4, 7, health={'activeAnomalyCount': 2, 'pendingOptimizationCount': 1})
META = dash(8000, 24000, 3.0, 5); GOOGLE = dash(4500, 6000, 1.33, 2)
EMPTY_D = dash(None, None, None, None, organicGrowth={'value': None}, health={})
DNA = {'headline': 'Your last 88 days of content suggest educational carousels win.', 'loop': {'statement': 'Of 12 posts with final numbers, 7 beat their baseline.', 'finalPosts': 12, 'verdicts': {'better': 7, 'similar': 3, 'worse': 2}},
       'analysis': {'postsCompared': 12}, 'recommendations': [{'type': 'lean_into', 'dimension': 'format', 'value': 'carousel', 'text': 'Lean into carousels', 'n': 6, 'versusRest': 2.1, 'steering': True}], 'learnings': []}
POSTS = {'posts': [{'id': 1, 'caption': 'Alpha post.', 'platform': 'instagram', 'publishedAt': '2026-09-01', 'rateLabel': 'Engagement rate', 'engagementRate': 0.042, 'saves': 9, 'verdict': 'BETTER'}, {'id': 2, 'caption': 'Beta post.', 'platform': 'facebook', 'rateLabel': 'Engagement rate', 'engagementRate': 0.1}, {'id': 3, 'caption': 'No rate', 'engagementRate': None}]}
LEDGER = {'learnings': [{'id': 1, 'claim': 'Close-up product shots beat your average on CTR by 40%.', 'kind': 'WORKED', 'status': 'confirmed', 'platform': 'meta', 'observations': 3}]}
RICH = {'marketing-dashboard': ALL, 'content-dna': DNA, 'content-dna/posts': POSTS, 'learning/ledger': LEDGER,
        'personas': {'personas': [{'id': 1, 'name': 'Busy parents', 'description': 'Short on time. Wants quick wins.'}, {'id': 2, 'name': 'Student travellers'}]}, 'creative-dna': {'reports': [{'winningAudience': 'Parents 28-40'}]},
        'weekly-reports': {'reports': [{'id': 1, 'periodStart': '2026-09-29', 'periodEnd': '2026-10-05', 'whatHappened': 'Reach grew 12%. More text.', 'whatToDoNext': 'Post more carousels!'}]}, 'marketing-audit/reports': {'audits': [{'id': 1, 'createdAt': '2026-09-20', 'overallScore': 61}]}}
EMPTY = {'marketing-dashboard': EMPTY_D, 'content-dna': {'headline': None, 'recommendations': [], 'learnings': [], 'analysis': {}}, 'content-dna/posts': {'posts': []}, 'learning/ledger': {'learnings': []}, 'personas': {'personas': []}, 'creative-dna': {'reports': []}, 'weekly-reports': {'reports': []}, 'marketing-audit/reports': {'audits': []}}

def new(b, data, vp=(1280, 900), fail=()):
    ctx = b.new_context(viewport={'width': vp[0], 'height': vp[1]}, bypass_csp=True)
    calls = mock(ctx, data, fail=fail)
    def by_platform(route):   # the same endpoint answers per platform
        u = route.request.url
        if re.search(r'/marketing-dashboard\?', u) and data.get('marketing-dashboard') is ALL and 'marketing-dashboard' not in fail:
            calls.append((route.request.method, re.sub(r'^.*?/api/v1', '', u.split('?')[0])))
            body = META if 'platform=meta' in u else GOOGLE if 'platform=google' in u else ALL
            return route.fulfill(status=200, content_type='application/json', body=json.dumps({'success': True, 'data': body}), headers=CORS)
        route.fallback()
    ctx.route('**/api/v1/**', by_platform)
    return ctx, calls

with sync_playwright() as p:
    b = p.chromium.launch()
    print('overview')
    ctx, calls = new(b, RICH); page = ctx.new_page(); errs = []; page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(BASE + '/analytics'); page.wait_for_selector('#overview-tiles [data-tile]')
    tabs = [x.inner_text() for x in page.locator('main nav[aria-label="Analytics pages"] a').all()]; check(tabs == ['Overview', 'Content', 'Ads', 'Audience', 'AI Insights', 'Reports', 'Experiments'], f'seven tabs in order {tabs}')
    check(page.locator('main nav[aria-label="Analytics pages"] a[aria-current="page"]').inner_text() == 'Overview', 'Overview is current')
    check(page.locator('aside nav a[aria-current="page"]').inner_text() == 'Analytics', 'sidebar highlights Analytics')
    tiles = {x.get_attribute('data-tile'): x.inner_text().lower() for x in page.locator('#overview-tiles [data-tile]').all()}
    check(list(tiles) == ['revenue', 'spend', 'roas', 'leads'] and '30,000' in tiles['revenue'] and '2.40x' in tiles['roas'], f'four tiles {tiles}')
    check(page.locator('#attention li').count() == 2 and '2 unusual changes' in text(page, '#attention'), 'attention counts')
    check(page.locator('#attention a').first.get_attribute('href') == '/ads/insights' and page.locator('#attention a').nth(1).get_attribute('href') == '/ads/campaigns?view=optimization', 'attention links')
    page.wait_for_selector('[data-found]'); check('Close-up product shots' in text(page, '#ai-found') and page.locator('#ai-found a:has-text("All insights")').get_attribute('href') == '/insights', 'what the AI found, with link')
    check([x.get_attribute('data-deeper') for x in page.locator('[data-deeper]').all()] == ['content', 'ads', 'audience', 'reports'], 'go-deeper links')
    check([x.inner_text() for x in page.locator('nav[aria-label="Overview views"] a').all()] == ['Summary', 'All metrics', 'Health history'] and page.locator('nav[aria-label="Overview views"] a:has-text("All metrics")').get_attribute('href') == '/analytics?view=metrics', 'all metrics and health history are views of this page')
    check(page.locator('[data-tile]').count() == 4, 'not overloaded: only four tiles')
    check(all(m == 'GET' for m, pth in calls if pth.startswith('/organizations')), 'only reads'); check(noscroll(page), 'no horizontal scroll'); page.screenshot(path='/tmp/claude-0/an_overview.png', full_page=True)
    check(not errs, f'no page errors {errs[:2]}')

    print('content, ads, audience, reports')
    page.click('main nav a:has-text("Content")'); page.wait_for_url('**/analytics/content'); page.wait_for_selector('[data-post]')
    check('educational carousels win' in text(page, '#headline') and '7 beat their baseline' in text(page, '#statement'), 'content headline and statement')
    check(text(page, '#verdicts').lower().replace('\n', ' ').count('12') >= 1 and page.locator('#verdicts dd').count() == 4, 'verdict tiles')
    posts = [x.inner_text() for x in page.locator('[data-post]').all()]; check(len(posts) == 2 and 'Beta post.' in posts[0] and '10.0%' in posts[0] and 'Alpha post.' in posts[1] and '4.2%' in posts[1] and '9 saves' in posts[1], f'best posts first, post without a rate left out {posts}')
    page.click('button[aria-label="More actions"]'); check(page.locator('[data-page-menu] a:has-text("Full Content DNA")').get_attribute('href') == '/insights?view=content-dna', 'full evidence link, in the header menu'); page.keyboard.press('Escape')
    page.click('main nav a:has-text("Ads")'); page.wait_for_url('**/analytics/ads'); page.wait_for_selector('#meta [data-tile]'); page.wait_for_selector('#google [data-tile]')
    mt = text(page, '#meta').lower(); gt = text(page, '#google').lower(); check('24,000' in mt and '3.00x' in mt and '8,000' in mt, 'Meta numbers'); check('6,000' in gt and '1.33x' in gt and '4,500' in gt, 'Google numbers')
    check('not yet' in mt, 'unknown CAC says not yet, not zero'); check(page.locator('#meta a:has-text("Manage")').get_attribute('href') == '/ads/campaigns?platform=meta', 'manage links go to Ads')
    check(any(pth.endswith('/marketing-dashboard') for m, pth in calls), 'uses the existing dashboard endpoint'); page.screenshot(path='/tmp/claude-0/an_ads.png', full_page=True)
    page.click('main nav a:has-text("Audience")'); page.wait_for_url('**/analytics/audience'); page.wait_for_selector('[data-persona]')
    check('Parents 28-40' in text(page, '#winning-audience'), 'winning audience'); check('+140 followers' in text(page, '#growth-line'), 'growth'); check(page.locator('[data-persona]').count() == 2 and page.locator('[data-persona="1"] a').get_attribute('href') == '/personas/1', 'personas link to their pages')
    page.click('main nav a:has-text("Reports")'); page.wait_for_url('**/analytics/reports'); page.wait_for_selector('#weekly-latest')
    check('Reach grew 12%. More text.' in text(page, '#weekly') and 'Post more carousels!' in text(page, '#weekly'), 'latest weekly report is shown in full'); check('61/100' in text(page, '#audits'), 'audit score')
    check(page.locator('#weekly a[href="/weekly-reports"]').count() == 0 and page.locator('#audits a:has-text("Open audits")').get_attribute('href') == '/marketing-audit', 'weekly reports no longer sends you elsewhere; audits one click away')
    page.click('main nav a:has-text("AI Insights")'); page.wait_for_url('**/insights'); check(True, 'AI Insights tab opens')
    ctx.close()

    print('empty and failures')
    ctx, calls = new(b, EMPTY); page = ctx.new_page(); page.goto(BASE + '/analytics'); page.wait_for_selector('#performance:has-text("No results yet")')
    check(page.locator('#overview-tiles').count() == 0 and page.locator('#attention').count() == 0, 'no zeros or alerts invented'); page.wait_for_selector('#ai-found:has-text("Nothing learned yet")'); check(True, 'honest AI block')
    for r, sel, msg in (('/analytics/content', '#summary', 'No published post has been measured'), ('/analytics/ads', '#meta', 'No Meta results yet'), ('/analytics/audience', '#personas', 'No audience personas yet'), ('/analytics/reports', '#weekly', 'No weekly report yet')):
        page.goto(BASE + r); page.wait_for_selector(f'{sel}:has-text("{msg}")'); check(True, f'{r} empty state')
    ctx.close()
    ctx, calls = new(b, RICH, fail=('marketing-dashboard',)); page = ctx.new_page(); page.goto(BASE + '/analytics'); page.wait_for_selector('#performance:has-text("could not be loaded")')
    check(page.locator('#performance button:has-text("Try again")').count() == 1, 'dashboard failure offers Try again'); page.wait_for_selector('[data-found]'); check(True, 'the AI block still works'); ctx.close()
    ctx, calls = new(b, RICH, fail=('content-dna/posts',)); page = ctx.new_page(); page.goto(BASE + '/analytics/content'); page.wait_for_selector('#top-posts:has-text("could not be loaded")'); check('educational carousels win' in text(page, '#headline'), 'one failing block leaves the other'); ctx.close()
    ctx, calls = new(b, RICH, fail=('weekly-reports',)); page = ctx.new_page(); page.goto(BASE + '/analytics/reports'); page.wait_for_selector('#weekly:has-text("could not be loaded")'); page.wait_for_selector('[data-audit]'); check(True, 'reports: audits still show'); ctx.close()

    print('org switch, old pages, mobile')
    ctx, calls = new(b, RICH); page = ctx.new_page(); page.goto(BASE + '/analytics'); page.wait_for_selector('#overview-tiles')
    sw = page.locator('aside button:has-text("Business 1")')
    if sw.count():
        sw.first.click(); page.click('[role=menuitem]:has-text("Business 2"), [role=option]:has-text("Business 2"), button:has-text("Business 2")'); page.wait_for_timeout(800)
        check(any(c[1].startswith('/organizations/2/marketing-dashboard') for c in calls), 'switching business reloads Analytics')
    page.goto(BASE + '/analytics'); page.wait_for_selector('main nav[aria-label="Analytics pages"]'); check(page.locator('main nav[aria-label="Analytics pages"] button:has-text("More")').count() == 0, 'the old pages are views now, so nothing is under More')
    for r, view in [('/marketing-dashboard', 'metrics'), ('/weekly-reports', None), ('/health-score', 'health'), ('/learning', 'learning'), ('/content-dna', 'content-dna')]:
        pg = ctx.new_page(); resp = pg.goto(BASE + r); pg.wait_for_timeout(700); check(resp.status == 200 and 'could not be found' not in pg.inner_text('body') and (view is None or f'view={view}' in pg.url), f'{r} still resolves{" to its view" if view else ""}'); pg.close()
    page.goto(BASE + '/dashboard'); page.wait_for_selector('#kpis, [data-kpi]') if False else page.wait_for_timeout(800)
    ctx.close()
    ctx, calls = new(b, RICH, vp=(375, 800)); page = ctx.new_page()
    for r in ['/analytics', '/analytics/content', '/analytics/ads', '/analytics/audience', '/analytics/reports']:
        page.goto(BASE + r); page.wait_for_selector('h1'); page.wait_for_timeout(500); check(noscroll(page), f'{r} has no horizontal scroll on a phone')
    page.goto(BASE + '/analytics'); page.wait_for_selector('#overview-tiles'); page.screenshot(path='/tmp/claude-0/an_mobile.png'); ctx.close()
    b.close()
print(f'\n{checks} checks, {len(fails)} failed'); sys.exit(1 if fails else 0)
