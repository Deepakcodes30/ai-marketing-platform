"""
Real-browser check of the Step 2 navigation (desktop + mobile). NOT part of `npm test`: it needs Python Playwright + Chromium, which are not project dependencies.

  npx next build && npx next start -p 3100 &        # from frontend/
  python3 tests/e2e/navigation_e2e.py http://localhost:3100

The backend API is mocked in the browser (no server needed); the checks are about the shell, not the pages' data.
"""
import json, re, sys
from playwright.sync_api import sync_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:3100'
SIDEBAR = ['Home', 'Content', 'Ads', 'Inbox', 'Analytics', 'Settings']
# every route that uses the app shell, with the sidebar row that must be highlighted
ROUTES = {
  '/dashboard': 'Home', '/cmo': 'Home', '/brand-setup': 'Home', '/marketing-goals': 'Home', '/marketing-goals/5': 'Home', '/marketing-strategy': 'Home', '/marketing-audit': 'Home',
  '/content': 'Content', '/content/drafts': 'Content', '/content/scheduled': 'Content', '/content/published': 'Content', '/content/create': 'Content', '/content/strategy': 'Content', '/content-calendar': 'Content', '/content-batches': 'Content', '/scheduler': 'Content', '/past-posts': 'Content', '/creatives': 'Content', '/hooks': 'Content', '/captions': 'Content', '/scripts': 'Content', '/carousels': 'Content', '/videos': 'Content',
  '/ads': 'Ads', '/ads/campaigns': 'Ads', '/ads/creative': 'Ads', '/ads/insights': 'Ads', '/ads/create': 'Ads', '/meta-ads': 'Ads', '/google-ads': 'Ads', '/campaign-planner': 'Ads', '/campaign-builder': 'Ads', '/campaign-builder?platform=google': 'Ads', '/optimization': 'Ads', '/ad-copy': 'Ads', '/creative-intelligence': 'Ads', '/creative-dna': 'Ads', '/google-creative-intelligence': 'Ads', '/google-intelligence': 'Ads',
  '/inbox': 'Inbox',
  '/analytics': 'Analytics', '/analytics/content': 'Analytics', '/analytics/ads': 'Analytics', '/analytics/audience': 'Analytics', '/analytics/reports': 'Analytics', '/marketing-dashboard': 'Analytics', '/weekly-reports': 'Analytics', '/health-score': 'Analytics', '/experiments': 'Analytics', '/ads/experiments': 'Analytics', '/analytics/experiments': 'Analytics', '/settings/billing': 'Settings', '/settings/advanced': 'Settings', '/settings/usage': 'Settings', '/learning': 'Analytics', '/insights': 'Analytics', '/content-dna': 'Analytics',
  '/settings': 'Settings', '/settings/accounts': 'Settings', '/settings/workspace': 'Settings', '/settings/preferences': 'Settings', '/brand': 'Settings', '/products': 'Settings', '/products/new': 'Settings', '/products/3/edit': 'Settings', '/social-accounts': 'Settings', '/profile': 'Settings', '/brand-voice': 'Content', '/business-brain': 'Settings',
  '/personas': 'Settings', '/personas/new': 'Settings', '/personas/9': 'Settings', '/competitors': 'Settings', '/competitors/4': 'Settings', '/customer-language': 'Settings', '/content-strategy': 'Content',
  '/content-pillars': 'Content', '/content-pillars/new': 'Content', '/content-pillars/2': 'Content', '/workspace': 'Settings',
}
fails, checks = [], 0
def check(cond, msg):
    global checks
    checks += 1
    if not cond: fails.append(msg); print('  FAIL:', msg)

def mock(ctx, orgs=2, unread=3, signed_in=True):
    api_calls = []
    def handler(route):
        req = route.request; path = re.sub(r'^.*?/api/v1', '', req.url.split('?')[0]); api_calls.append((req.method, path, req.headers.get('authorization')))
        def ok(data, status=200): route.fulfill(status=status, content_type='application/json', body=json.dumps({'success': True, 'data': data}), headers={'access-control-allow-origin': BASE, 'access-control-allow-credentials': 'true'})
        if route.request.method == 'OPTIONS': return route.fulfill(status=204, headers={'access-control-allow-origin': BASE, 'access-control-allow-credentials': 'true', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*'})
        if path == '/auth/refresh-token':
            if not signed_in: return route.fulfill(status=401, content_type='application/json', body=json.dumps({'success': False, 'error': {'code': 'UNAUTHORIZED', 'message': 'no'}}), headers={'access-control-allow-origin': BASE, 'access-control-allow-credentials': 'true'})
            return ok({'accessToken': 'tok', 'user': {'id': 1, 'email': 'me@example.com', 'name': 'Me'}})
        if path == '/users/me': return ok({'user': {'id': 1, 'email': 'me@example.com', 'name': 'Me', 'lastActiveOrganizationId': 1}})
        if path == '/organizations': return ok({'organizations': [{'id': i + 1, 'name': f'Business {i + 1}'} for i in range(orgs)]})
        if path.endswith('/home-summary'): return ok({'summary': {'needsAttention': {'escalatedComplaintCount': 1, 'unreadInboxCount': max(unread - 1, 0)}}})
        # just enough data that destination pages (which assume a record exists once a request succeeds) can draw; the checks are about the shell
        if re.search(r'/personas/\d+$', path): return ok({'persona': {'id': 9, 'name': 'P'}})
        if re.search(r'/marketing-goals/\d+$', path): return ok({'goal': {'id': 5, 'metric': 'leads', 'checkins': []}, 'checkins': []})
        if re.search(r'/products/\d+$', path): return ok({'product': {'id': 3, 'name': 'Pack', 'images': []}})
        if re.search(r'/competitors/\d+$', path): return ok({'competitor': {'id': 4, 'name': 'C', 'reports': []}})
        if re.search(r'/content-pillars/\d+$', path): return ok({'pillar': {'id': 2, 'name': 'Pillar'}})
        if path.endswith('/learning/scorecard'): return ok({'statements': [], 'campaigns': {'assessed': 0, 'better': 0, 'similar': 0, 'worse': 0, 'pending': 0, 'inconclusive': 0}, 'assessments': []})
        if path == '/brand-profile/options': return ok({'visualStyles': [], 'tones': [], 'industries': []})
        return ok({})
    ctx.route('**/api/v1/**', handler)
    return api_calls

def vis(loc, want=True, timeout=3000):
    # the page re-renders a few times while it loads (auth, workspace), so a state is polled for rather than read once
    import time; end = time.time() + timeout / 1000
    while time.time() < end:
        try:
            if loc.first.is_visible() == want: return True
        except Exception: pass
        time.sleep(0.1)
    return False

def sidebar_labels(page, scope='aside'):
    return [a.inner_text().split('\n')[0].strip() for a in page.locator(f'{scope} nav[aria-label="Main"] a').all()]

def active_row(page, scope):
    cur = page.locator(f'{scope} nav[aria-label="Main"] a[aria-current="page"]')
    return cur.first.inner_text().split('\n')[0].strip() if cur.count() == 1 else f'<{cur.count()} active>'

with sync_playwright() as p:
    b = p.chromium.launch()
    # ------------------------------------------------------------------ desktop
    ctx = b.new_context(viewport={'width': 1280, 'height': 800}, bypass_csp=True); calls = mock(ctx); page = ctx.new_page()
    errors = []; page.on('pageerror', lambda e: errors.append(str(e)))
    print('desktop: sidebar')
    page.goto(BASE + '/dashboard'); page.wait_for_selector('aside nav[aria-label="Main"]')
    check(vis(page.locator('aside')), 'desktop sidebar is visible')
    check(sidebar_labels(page) == SIDEBAR, f'sidebar rows are exactly {SIDEBAR}, got {sidebar_labels(page)}')
    check(vis(page.locator('header'), False), 'the mobile top bar is hidden on desktop')
    check(page.locator('aside').first.bounding_box()['width'] <= 240, 'sidebar is compact (<= 240px)')
    check(page.locator('aside nav[aria-label="Main"] div.border-t').count() == 1, 'one divider, before Settings')
    labels_in_dom = page.locator('aside nav[aria-label="Main"] a, aside nav[aria-label="Main"] div.border-t').evaluate_all('els => els.map(e => e.tagName === "A" ? e.innerText.split("\\n")[0].trim() : "|")')
    check(labels_in_dom == SIDEBAR[:5] + ['|', 'Settings'], f'divider sits between Analytics and Settings: {labels_in_dom}')
    check(page.locator('aside >> text=Business 1').count() == 1, 'the workspace switcher is in the sidebar')
    check('Log out' in page.locator('aside').inner_text(), 'log out is in the sidebar')
    inbox_badge = page.locator('aside nav[aria-label="Main"] a:has-text("Inbox") span[aria-label]')
    check(inbox_badge.count() == 1 and inbox_badge.inner_text() == '3', 'Inbox shows the unread + escalated count from the active organization')
    check(any(c[1] == '/organizations/1/home-summary' for c in calls), 'the badge is read for the active organization')

    print('desktop: every existing route opens directly, in the right section')
    for route, section in ROUTES.items():
        page.goto(BASE + route)
        try: page.wait_for_selector('aside nav[aria-label="Main"]', timeout=15000)
        except Exception: check(False, f'{route}: the app shell never appeared (url now {page.url})'); continue
        body = page.inner_text('body')
        check('This page could not be found' not in body and '404' not in page.title(), f'{route} is not a 404')
        check(vis(page.locator('aside')), f'{route} keeps the sidebar')
        check(active_row(page, 'aside') == section, f'{route} highlights {section}, got {active_row(page, "aside")}')
        sub = page.locator(f'main nav[aria-label="{section} pages"]')
        if section != 'Inbox': check(sub.count() == 1 and sub.locator('a[aria-current="page"]').count() == 1, f'{route} shows its section bar with one current page')
        else: check(page.locator('main nav[aria-label$="pages"]').count() == 0, 'Inbox has no second-level bar')
    # the section bar links go where they say
    print('desktop: section bar, More, click-through, back/forward, refresh')
    page.goto(BASE + '/content-calendar'); page.wait_for_selector('main nav[aria-label="Content pages"]')
    tabs = [a.inner_text() for a in page.locator('main nav[aria-label="Content pages"] a').all()]
    check(tabs == ['Overview', 'Calendar', 'Create', 'Drafts', 'Scheduled', 'Published'], f'Content tabs: {tabs}')
    page.click('main nav[aria-label="Content pages"] button:has-text("More")'); check(page.locator('[role=menu] a').count() == 13, 'More lists Strategy & voice, Strategy, Pillars, Voice, Content Batches, Scheduler, Past posts and the six creative tools')
    page.keyboard.press('Escape'); check(page.locator('[role=menu]').count() == 0, 'Escape closes More')
    page.click('main nav button:has-text("More")'); page.mouse.click(600, 500); check(page.locator('[role=menu]').count() == 0, 'clicking elsewhere closes More')
    page.click('main nav button:has-text("More")'); page.click('[role=menu] a:has-text("Hooks")'); page.wait_for_url('**/hooks')
    page.wait_for_selector('main nav[aria-label="Content pages"] a[aria-current="page"]:has-text("Hooks")', timeout=5000)
    check(page.locator('main nav[aria-label="Content pages"] a[aria-current="page"]').inner_text() == 'Hooks', 'a page opened from More is shown as the current tab')
    check(page.locator('[role=menu]').count() == 0, 'More closes after navigating')
    page.go_back(); page.wait_for_url('**/content-calendar'); check(active_row(page, 'aside') == 'Content', 'back works and keeps the highlight')
    page.go_forward(); page.wait_for_url('**/hooks'); check(active_row(page, 'aside') == 'Content', 'forward works')
    page.reload(); page.wait_for_selector('aside nav[aria-label="Main"]'); check(page.url.endswith('/hooks') and active_row(page, 'aside') == 'Content', 'refresh keeps the page and the highlight')
    page.click('aside nav[aria-label="Main"] a:has-text("Ads")'); page.wait_for_url('**/ads'); page.wait_for_selector('aside nav a[aria-current="page"]:has-text("Ads")'); check(active_row(page, 'aside') == 'Ads', 'Ads row opens the Ads overview and highlights')
    page.click('main nav[aria-label="Ads pages"] button:has-text("More")'); page.click('[role=menu] a:has-text("Google Campaigns")'); page.wait_for_url('**/google-ads')
    page.click('aside nav[aria-label="Main"] a:has-text("Analytics")'); page.wait_for_url('**/analytics')
    check('Experiments' not in sidebar_labels(page), 'Experiments are not a top-level item')
    page.click('main nav[aria-label="Analytics pages"] button:has-text("More")'); check('Experiments' not in page.locator('[role=menu]').inner_text(), 'Experiments are no longer under Analytics'); page.keyboard.press('Escape')
    page.click('aside nav[aria-label="Main"] a:has-text("Settings")'); page.wait_for_url('**/settings')
    page.goto(BASE + '/personas/9'); page.wait_for_selector('aside nav'); check(active_row(page, 'aside') == 'Settings' and page.locator('main nav[aria-label="Settings pages"] a[aria-current="page"]').inner_text() == 'Personas', 'a nested page highlights its section and its parent page')
    print('desktop: organization switching')
    page.goto(BASE + '/hooks'); page.wait_for_selector('aside nav'); page.click('aside button:has-text("Business 1")'); page.click('aside button:has-text("Business 2")'); page.wait_for_url('**/dashboard')
    page.wait_for_timeout(400)
    check(any(c[1] == '/organizations/2/home-summary' for c in calls), 'after switching, the badge is read for the new organization')
    check(page.locator('aside >> text=Business 2').count() >= 1, 'the sidebar shows the new workspace')
    check(not errors, f'no uncaught page errors: {errors[:2]}')
    ctx.close()

    # signed-out
    ctx = b.new_context(viewport={'width': 1280, 'height': 800}, bypass_csp=True); mock(ctx, signed_in=False); page = ctx.new_page()
    page.goto(BASE + '/campaign-builder'); page.wait_for_url('**/login', timeout=15000); check(page.locator('aside nav[aria-label="Main"]').count() == 0, 'signed out: redirected to login, no app navigation shown')
    ctx.close()
    # no unread
    ctx = b.new_context(viewport={'width': 1280, 'height': 800}, bypass_csp=True); mock(ctx, unread=0); mock_calls = None; page = ctx.new_page()
    page.goto(BASE + '/dashboard'); page.wait_for_selector('aside nav'); page.wait_for_timeout(300)
    check(page.locator('aside nav a:has-text("Inbox") span[aria-label]').count() == 1, 'escalated complaint alone still shows a badge (1)')
    ctx.close()

    # ------------------------------------------------------------------ mobile
    ctx = b.new_context(viewport={'width': 390, 'height': 844}, bypass_csp=True, has_touch=True, is_mobile=True); calls = mock(ctx); page = ctx.new_page()
    errors = []; page.on('pageerror', lambda e: errors.append(str(e)))
    print('mobile: top bar and drawer')
    page.goto(BASE + '/content-calendar'); page.wait_for_selector('header button[aria-label="Open navigation"]')
    check(vis(page.locator('aside'), False), 'the sidebar does not take width on mobile')
    check(vis(page.locator('header')), 'the top bar is shown')
    check(page.evaluate('document.documentElement.scrollWidth <= window.innerWidth'), 'no horizontal page scroll at 390px')
    page.wait_for_selector('header button[aria-label="Open navigation"] span', timeout=5000)
    check(page.locator('header button[aria-label="Open navigation"] span').count() == 1, 'the menu button flags unread items')
    main_w = page.locator('main').bounding_box()['width']; check(main_w >= 385, f'content uses the full width ({main_w}px)')
    page.click('header button[aria-label="Open navigation"]')
    dlg = page.locator('[role=dialog][aria-label="Navigation"]'); dlg.wait_for()
    check(dlg.is_visible() and page.locator('header button[aria-label="Open navigation"]').get_attribute('aria-expanded') == 'true', 'the drawer opens')
    check(sidebar_labels(page, '[role=dialog]') == SIDEBAR, 'the drawer lists the same six rows')
    check(active_row(page, '[role=dialog]') == 'Content', 'the drawer highlights the current section')
    check(dlg.bounding_box()['width'] <= 340 and dlg.bounding_box()['width'] < 390, 'the drawer is a slide-over, not full width')
    check(page.evaluate('document.body.style.overflow') == 'hidden', 'the page behind does not scroll while open')
    check(page.evaluate('document.activeElement && document.activeElement.getAttribute("aria-label")') == 'Close navigation', 'focus moves into the drawer')
    check('Business 1' in dlg.inner_text() and 'Log out' in dlg.inner_text(), 'workspace switcher and log out are in the drawer')
    page.keyboard.press('Escape'); check(page.locator('[role=dialog]').count() == 0, 'Escape closes the drawer')
    check(page.evaluate('document.body.style.overflow') != 'hidden', 'scrolling is restored')
    check(page.evaluate('document.activeElement.getAttribute("aria-label")') == 'Open navigation', 'focus returns to the menu button')
    page.click('header button[aria-label="Open navigation"]'); page.mouse.click(380, 400); page.wait_for_timeout(150); check(page.locator('[role=dialog]').count() == 0, 'tapping the backdrop closes it')
    page.click('header button[aria-label="Open navigation"]'); page.click('[role=dialog] button[aria-label="Close navigation"]'); check(page.locator('[role=dialog]').count() == 0, 'the close button closes it')
    page.click('header button[aria-label="Open navigation"]'); page.click('[role=dialog] nav a:has-text("Ads")'); page.wait_for_url('**/ads'); page.wait_for_timeout(150)
    check(page.locator('[role=dialog]').count() == 0, 'choosing a row navigates and closes the drawer'); check(page.evaluate('document.body.style.overflow') != 'hidden', 'scroll unlocked after navigating')
    page.click('header button[aria-label="Open navigation"]'); page.go_back(); page.wait_for_url('**/content-calendar'); page.wait_for_timeout(150)
    check(page.locator('[role=dialog]').count() == 0, 'browser back closes an open drawer')
    check(page.evaluate('document.documentElement.scrollWidth <= window.innerWidth'), 'still no horizontal scroll')
    print('mobile: section bar and every route')
    page.goto(BASE + '/ads'.replace('/ads', '/meta-ads')); page.wait_for_selector('main nav[aria-label="Ads pages"]')
    check(page.locator('main nav[aria-label="Ads pages"] >> div.overflow-x-auto').count() == 1, 'the section bar scrolls sideways instead of breaking the layout')
    check(page.evaluate('document.documentElement.scrollWidth <= window.innerWidth'), 'the Ads section bar does not widen the page')
    for route, section in list(ROUTES.items())[::3]:
        page.goto(BASE + route); page.wait_for_selector('header button[aria-label="Open navigation"]', timeout=15000)
        check('This page could not be found' not in page.inner_text('body'), f'mobile {route} is not a 404')
        page.click('header button[aria-label="Open navigation"]'); check(active_row(page, '[role=dialog]') == section, f'mobile {route} highlights {section} in the drawer'); page.keyboard.press('Escape')
    check(not errors, f'no uncaught page errors on mobile: {errors[:2]}')
    ctx.close()
    # tablet / breakpoint edge
    for w, expect_sidebar in ((767, False), (768, True)):
        ctx = b.new_context(viewport={'width': w, 'height': 800}, bypass_csp=True); mock(ctx); page = ctx.new_page(); page.goto(BASE + '/dashboard'); page.wait_for_selector('main')
        check(vis(page.locator('aside'), expect_sidebar), f'{w}px: sidebar visible = {expect_sidebar}'); ctx.close()
    b.close()

print(f'\n{checks} checks, {len(fails)} failed')
sys.exit(1 if fails else 0)
