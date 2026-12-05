# Browser checks for the unified "Needs attention" bell (Step 21). Run against `next start -p 3100`; the API is mocked.
import sys, json, re
from playwright.sync_api import sync_playwright
src = open(__file__.replace('attention_e2e.py', 'home_e2e.py')).read().split("with sync_playwright() as p:")[0]
sys.argv = sys.argv[:2] if len(sys.argv) > 1 else ['x']
exec(src)  # BASE, CORS, check, mock, noscroll, text, fails, checks, RICH, EMPTY

DATA = {**RICH, 'social-accounts': {'accounts': [{'id': 5, 'platform': 'instagram', 'accountName': 'brandig', 'status': 'expired'}]}, 'meta-ads/ad-accounts': {'adAccounts': [{'id': 2, 'status': 'revoked'}]}, 'google-ads/ad-accounts': {'adAccounts': []}}
bell = lambda page, scope='aside': page.locator(f'{scope} [data-attention] button')

with sync_playwright() as p:
    b = p.chromium.launch()
    ctx = b.new_context(viewport={'width': 1280, 'height': 900}, bypass_csp=True); calls = mock(ctx, DATA); page = ctx.new_page(); errs = []; page.on('pageerror', lambda e: errs.append(str(e)))
    print('the same count everywhere')
    page.goto(BASE + '/dashboard'); page.wait_for_selector('#needs-attention li', timeout=8000); n = page.locator('#needs-attention li').count(); head = text(page, '#needs-attention p')
    page.wait_for_selector('aside [data-attention-count]'); c = int(text(page, 'aside [data-attention-count]'))
    check(n > 3 and f'{n} things need your attention' in head, f'Home lists {n}: {head!r}'); check(c == min(n, 9) or (n > 9 and text(page, 'aside [data-attention-count]') == '9+'), f'bell badge {c} agrees with Home {n}')
    check(f'Needs attention: {n}' in bell(page).get_attribute('aria-label'), 'the bell is labelled with the count')
    for r in ['/content', '/ads', '/analytics', '/inbox', '/settings', '/insights', '/analytics/experiments']:
        page.goto(BASE + r); page.wait_for_selector('aside [data-attention] button'); page.wait_for_selector('aside [data-attention-count]', timeout=8000); check(page.locator('aside [data-attention-count]').count() == 1, f'{r}: bell with a count')
    print('the list')
    page.goto(BASE + '/analytics'); page.wait_for_selector('aside [data-attention-count]'); check(page.locator('[data-attention-panel]').count() == 0, 'closed to begin with')
    bell(page).click(); page.wait_for_selector('[data-attention-panel]'); check(bell(page).get_attribute('aria-expanded') == 'true', 'reports it is open')
    keys = [x.get_attribute('data-attention-item') for x in page.locator('[data-attention-item]').all()]; check(len(keys) == n, f'the panel lists the same {n} things as Home')
    check(keys[0] == 'social:5' and keys[1] == 'meta:2', f'broken connections come first {keys[:3]}'); pt = text(page, '[data-attention-panel]'); check('Instagram connection needs reconnecting' in pt and 'Post(s) awaiting approval' in pt, 'wording matches Home')
    check(page.locator('[data-attention-panel] a[href="/dashboard#needs-attention"]').count() == 1, 'link to Home')
    page.keyboard.press('Escape'); check(page.locator('[data-attention-panel]').count() == 0, 'Escape closes it')
    bell(page).click(); page.wait_for_selector('[data-attention-panel]'); page.mouse.click(1000, 700); check(page.locator('[data-attention-panel]').count() == 0, 'clicking elsewhere closes it')
    bell(page).click(); page.click('[data-attention-item="pendingApprovalCount"]'); page.wait_for_url('**/content/library?type=posts'); check(True, 'a row opens the page where it is dealt with'); page.wait_for_timeout(600); check(page.locator('[data-attention-panel]').count() == 0, 'and the panel closes')
    check(all(m == 'GET' for m, pth in calls if pth.startswith('/organizations') and not pth.endswith('/usage-events')), 'only reads (page-usage telemetry aside)'); check(not errs, f'no page errors {errs[:2]}'); ctx.close()

    print('all clear, failure, business switch')
    ctx = b.new_context(viewport={'width': 1280, 'height': 900}, bypass_csp=True); mock(ctx, {**EMPTY, 'home-summary': {'summary': {'needsAttention': {}}}}); page = ctx.new_page(); page.goto(BASE + '/analytics'); page.wait_for_selector('aside [data-attention] button'); page.wait_for_timeout(800)
    check(page.locator('aside [data-attention-count]').count() == 0, 'no badge when nothing waits'); bell(page).click(); page.wait_for_selector('[data-attention-panel]'); check('Nothing needs your attention right now.' in text(page, '[data-attention-panel]'), 'honest all-clear'); ctx.close()
    ctx = b.new_context(viewport={'width': 1280, 'height': 900}, bypass_csp=True); calls = mock(ctx, DATA, fail=('home-summary',)); page = ctx.new_page(); page.goto(BASE + '/analytics'); page.wait_for_selector('aside [data-attention] button'); page.wait_for_timeout(1500)
    check('could not be loaded' in bell(page).get_attribute('aria-label'), 'a failed load is not shown as "nothing waiting"'); bell(page).click(); page.wait_for_selector('[data-attention-panel]'); check('could not be loaded' in text(page, '[data-attention-panel]') and 'Try again' in text(page, '[data-attention-panel]'), 'panel says so and offers Try again')
    n0 = len([c for c in calls if c[1].endswith('/home-summary')]); page.click('[data-attention-panel] >> text=Try again'); page.wait_for_timeout(900); check(len([c for c in calls if c[1].endswith('/home-summary')]) > n0, 'Try again re-requests'); check(page.locator('#performance').count() == 1, 'the page itself still works'); ctx.close()
    ctx = b.new_context(viewport={'width': 1280, 'height': 900}, bypass_csp=True); calls = mock(ctx, DATA); page = ctx.new_page(); page.goto(BASE + '/analytics'); page.wait_for_selector('aside [data-attention-count]'); sw = page.locator('aside button:has-text("Business 1")')
    if sw.count():
        sw.first.click(); page.click('[role=menuitem]:has-text("Business 2"), [role=option]:has-text("Business 2"), button:has-text("Business 2")'); page.wait_for_timeout(900)
        check(any(c[1].startswith('/organizations/2/home-summary') for c in calls), 'switching business reloads what is waiting')
    ctx.close()

    print('the bell stays inside the sidebar')
    for w in (1280, 1024):
        ctx = b.new_context(viewport={'width': w, 'height': 900}, bypass_csp=True); mock(ctx, DATA); page = ctx.new_page(); page.goto(BASE + '/dashboard'); page.wait_for_selector('aside [data-attention-count]')
        side = page.locator('aside').first.bounding_box(); bb = bell(page).bounding_box()
        check(bb['x'] >= side['x'] and bb['x'] + bb['width'] <= side['x'] + side['width'], f'{w}px: the bell is inside the sidebar ({round(bb["x"] + bb["width"])} <= {round(side["x"] + side["width"])})')
        bell(page).click(); page.wait_for_selector('[data-attention-panel]'); pb = page.locator('[data-attention-panel]').bounding_box()
        check(pb['x'] >= side['x'] and pb['x'] + pb['width'] <= side['x'] + side['width'], f'{w}px: the pop-up opens inside the sidebar, not over the page'); check(noscroll(page), f'{w}px: no horizontal scroll')
        ctx.close()

    print('phone')
    ctx = b.new_context(viewport={'width': 375, 'height': 800}, bypass_csp=True); mock(ctx, DATA); page = ctx.new_page()
    for r in ['/dashboard', '/content', '/analytics', '/inbox']:
        page.goto(BASE + r); page.wait_for_selector('header [data-attention] button'); page.wait_for_selector('header [data-attention-count]', timeout=8000); page.wait_for_timeout(500); check(noscroll(page), f'{r}: no horizontal scroll'); check(page.locator('header [data-attention-count]').count() == 1, f'{r}: bell with a count in the top bar')
    page.goto(BASE + '/dashboard'); page.wait_for_selector('header [data-attention-count]'); bell(page, 'header').click(); page.wait_for_selector('[data-attention-panel]'); box = page.locator('[data-attention-panel]').bounding_box()
    check(box['x'] >= 0 and box['x'] + box['width'] <= 376, f'panel stays on screen {box}'); check(noscroll(page), 'no horizontal scroll with it open')
    page.screenshot(path='/tmp/claude-0/attention_m.png'); page.keyboard.press('Escape'); page.locator('header [data-quick-create] button').click(); page.wait_for_selector('[data-create-menu]'); check(page.locator('[data-attention-panel]').count() == 0, 'bell and Create menus do not overlap')
    ctx.close(); b.close()
print(f'\n{checks} checks, {len(fails)} failed'); sys.exit(1 if fails else 0)
