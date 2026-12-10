# Browser checks for the final target navigation (Step 27). Run against `next start -p 3100`; the API is mocked.
import sys, json, re
from playwright.sync_api import sync_playwright
src = open(__file__.replace('finalnav_e2e.py', 'home_e2e.py')).read().split("with sync_playwright() as p:")[0]
sys.argv = sys.argv[:2] if len(sys.argv) > 1 else ['x']
exec(src)  # BASE, CORS, check, mock, noscroll, text, fails, checks, RICH, EMPTY

POSTS = {'posts': [
    {'id': 1, 'status': 'published', 'publishedAt': '2026-10-05T10:00:00Z', 'platform': 'instagram', 'socialAccount': {'accountName': 'brandig'}, 'caption': 'Our spring range is here'},
    {'id': 2, 'status': 'published', 'publishedAt': '2026-10-07T10:00:00Z', 'platform': 'linkedin', 'caption': 'We are hiring'},
    {'id': 3, 'status': 'draft', 'caption': 'Not out yet'}, {'id': 4, 'status': 'scheduled', 'scheduledAt': '2026-10-12T10:00:00Z', 'caption': 'Later'}]}
TABS = {'Home': ['Overview', 'Marketing & content strategy', 'Goals', 'Marketing Audit'], 'Content': ['Overview', 'Calendar', 'Drafts', 'Scheduled', 'Published', 'Library', 'Content Pillars'], 'Ads': ['Overview', 'Campaigns', 'Creative', 'Insights'],
        'Analytics': ['Overview', 'Content', 'Ads', 'Audience', 'AI Insights', 'Reports', 'Experiments'], 'Settings': ['Your profile', 'Brand & Business', 'Connected accounts', 'Workspace', 'Billing', 'Page usage']}
START = {'Home': '/dashboard', 'Content': '/content', 'Ads': '/ads', 'Analytics': '/analytics', 'Settings': '/settings'}

with sync_playwright() as p:
    b = p.chromium.launch()
    ctx = b.new_context(viewport={'width': 1280, 'height': 900}, bypass_csp=True); calls = mock(ctx, {**RICH, 'social-posts': POSTS, 'marketing-audit/reports': {'audits': [{**RICH['marketing-audit/reports']['audits'][0], 'dimensions': {**{k: {'available': False, 'reason': 'x'} for k in ['brand', 'website', 'competitor', 'content', 'social', 'advertising', 'conversion']}, **RICH['marketing-audit/reports']['audits'][0]['dimensions']}}]}}); page = ctx.new_page(); errs = []; page.on('pageerror', lambda e: errs.append(str(e)))
    print('the sidebar and each second-level bar')
    page.goto(BASE + '/dashboard'); page.wait_for_selector('aside nav[aria-label="Main"]')
    side = [x.split('\n')[0] for x in page.locator('aside nav[aria-label="Main"] a').all_inner_texts()]; check(side == ['Home', 'Content', 'Ads', 'Inbox', 'Analytics', 'Settings'], f'sidebar {side}')
    for name, tabs in TABS.items():
        page.goto(BASE + START[name]); page.wait_for_selector(f'main nav[aria-label="{name} pages"]')
        got = [x.inner_text() for x in page.locator(f'main nav[aria-label="{name} pages"] a').all()]; check(got == tabs, f'{name} tabs {got}')
    page.goto(BASE + '/inbox'); page.wait_for_selector('h1'); check(page.locator('main nav[aria-label="Inbox pages"]').count() == 0, 'Inbox is one page, no bar')
    print('every tab opens and highlights its own section')
    for name, tabs in TABS.items():
        hrefs = None
        page.goto(BASE + START[name]); page.wait_for_selector(f'main nav[aria-label="{name} pages"] a'); hrefs = [x.get_attribute('href') for x in page.locator(f'main nav[aria-label="{name} pages"] a').all()]
        for h in hrefs:
            resp = page.goto(BASE + h); page.wait_for_selector('h1', timeout=10000)
            check(resp.status == 200 and page.url.endswith(h) and page.locator('aside nav a[aria-current="page"]').first.inner_text() == name, f'{h} → {name}')
    print('home: the five parts')
    page.goto(BASE + '/dashboard'); page.wait_for_selector('#needs-attention li')
    for sel, what in [('section[aria-label="Marketing overview"]', 'overview'), ('#plan', 'the AI CMO plan'), ('#needs-attention', 'needs attention'), ('#health', 'marketing health'), ('#recent-activity', 'recent activity')]:
        page.wait_for_selector(sel, timeout=8000); check(page.locator(sel).count() == 1, f'Home has {what}')
    page.wait_for_selector('#recent-activity li'); ra = text(page, '#recent-activity'); items = page.locator('#recent-activity [data-activity]')
    check(items.count() == 2 and items.nth(0).get_attribute('data-activity') == '2', 'only published posts, newest first'); check('Published to brandig' in ra and 'Published to linkedin' in ra and 'Not out yet' not in ra and 'Later' not in ra, f'recent activity {ra!r}')
    check(page.locator('#recent-activity a[href="/content/published"]').count() >= 2, 'rows and the header link open Published'); check(noscroll(page), 'no horizontal scroll')
    print('billing and settings')
    ctx.route(re.compile(r'.*/api/v1/organizations/\d+/billing$'), lambda route: route.fulfill(status=204, headers={**CORS, 'access-control-allow-headers': '*', 'access-control-allow-methods': '*'}) if route.request.method == 'OPTIONS' else route.fulfill(status=200, content_type='application/json', body=json.dumps({'success': True, 'data': {'profile': None, 'plan': {'slug': 'growth', 'name': 'Growth'}, 'subscription': None, 'paymentsEnabled': False, 'sellerStateCode': '27', 'payments': [], 'catalog': {'currency': 'INR', 'gstPercent': 18, 'months': [1, 3, 6, 12], 'plans': [], 'packs': []}}}), headers=CORS))
    page.goto(BASE + '/settings/billing'); page.wait_for_selector('#plan-detail'); check(page.locator('#billing-note').count() == 0 and 'Usage, credits and invoices are not available yet' not in page.content(), 'old placeholder note is gone'); check(page.locator('text=/Invoice #|Download invoice/').count() == 0, 'no invented billing data')
    page.goto(BASE + '/settings'); page.wait_for_selector('main nav[aria-label="Settings pages"]'); more = page.locator('main nav[aria-label="Settings pages"] a').all_inner_texts(); check(page.locator('main nav[aria-label="Settings pages"] button:has-text("More")').count() == 0 and 'Page usage' in more and 'Advanced tools' not in more and 'Switch business' not in more, f'Page usage is a tab, no More dropdown, Advanced tools and Switch business are gone {more}')
    print('experiments moved')
    for old in ['/experiments', '/ads/experiments']:
        page.goto(BASE + old + '?x=1'); page.wait_for_url('**/analytics/experiments?x=1', timeout=10000); check(True, f'{old} → Analytics → Experiments, query kept')
    check(not errs, f'no page errors {errs[:2]}'); ctx.close()

    print('recent activity: empty and failed')
    ctx = b.new_context(viewport={'width': 1280, 'height': 900}, bypass_csp=True); mock(ctx, {**RICH, 'social-posts': {'posts': []}}); page = ctx.new_page(); page.goto(BASE + '/dashboard'); page.wait_for_selector('#recent-activity'); page.wait_for_timeout(800)
    check('Nothing has been published yet.' in text(page, '#recent-activity'), 'honest empty'); ctx.close()
    ctx = b.new_context(viewport={'width': 1280, 'height': 900}, bypass_csp=True); calls = mock(ctx, RICH, fail=('social-posts',)); page = ctx.new_page(); page.goto(BASE + '/dashboard'); page.wait_for_selector('#recent-activity >> text=Try again', timeout=10000); check('could not be loaded' in text(page, '#recent-activity'), 'failure said plainly')
    n = len([c for c in calls if c[1].endswith('/social-posts')]); page.click('#recent-activity >> text=Try again'); page.wait_for_timeout(900); check(len([c for c in calls if c[1].endswith('/social-posts')]) > n, 'Try again re-requests'); check(page.locator('#needs-attention').count() == 1, 'the rest of Home still works'); ctx.close()

    print('phone')
    ctx = b.new_context(viewport={'width': 375, 'height': 800}, bypass_csp=True); mock(ctx, {**RICH, 'social-posts': POSTS}); page = ctx.new_page()
    for r in ['/dashboard', '/analytics/experiments', '/settings/billing', '/analytics']:
        page.goto(BASE + r); page.wait_for_selector('h1'); page.wait_for_timeout(700); check(noscroll(page), f'{r}: no horizontal scroll')
    ctx.close(); b.close()
print(f'\n{checks} checks, {len(fails)} failed'); sys.exit(1 if fails else 0)
