# Browser checks for the global Create menu (Step 20). Run against `next start -p 3100`; the API is mocked.
import sys, json, re
from playwright.sync_api import sync_playwright
src = open(__file__.replace('quickcreate_e2e.py', 'home_e2e.py')).read().split("with sync_playwright() as p:")[0]
sys.argv = sys.argv[:2] if len(sys.argv) > 1 else ['x']
exec(src)  # BASE, CORS, check, mock, noscroll, text, fails, checks, RICH

DATA = {**RICH, 'personas': {'personas': [{'id': 1, 'name': 'Busy Parents'}]}, 'content-pillars': {'pillars': [{'id': 1, 'name': 'Education'}]}, 'products': {'products': []},
        'social-accounts': {'accounts': [{'id': 11, 'platform': 'facebook', 'accountName': 'My Page', 'status': 'connected'}]}}
def menu(page, scope='aside'): return page.locator(f'{scope} [data-quick-create] button')

with sync_playwright() as p:
    b = p.chromium.launch()
    ctx = b.new_context(viewport={'width': 1280, 'height': 900}, bypass_csp=True); calls = mock(ctx, DATA); page = ctx.new_page(); errs = []; page.on('pageerror', lambda e: errs.append(str(e)))
    print('where it shows')
    for r, want in [('/dashboard', 1), ('/content', 1), ('/strategy', 1), ('/ads', 1), ('/ads/campaigns', 1), ('/analytics', 1), ('/inbox', 1), ('/settings', 1), ('/insights', 1)]:
        page.goto(BASE + r); page.wait_for_selector('header[data-page-header]'); page.wait_for_timeout(300); check(page.locator('aside [data-quick-create]').count() == want, f'{r}: Create menu {"shown" if want else "not shown"}')
    check(page.locator('aside nav[aria-label="Main"] a').count() == 6, 'sidebar still has six rows')
    print('the menu')
    page.goto(BASE + '/dashboard'); page.wait_for_selector('aside [data-quick-create]'); check(page.locator('[data-create-menu]').count() == 0, 'closed to begin with')
    menu(page).click(); page.wait_for_selector('[data-create-menu]'); check(menu(page).get_attribute('aria-expanded') == 'true', 'reports it is open')
    items = [x.get_attribute('data-create') for x in page.locator('[data-create-menu] a').all()]; labels = [x.inner_text().split('\n')[0] for x in page.locator('[data-create-menu] a').all()]
    check(items == ['content', 'carousel', 'video', 'campaign'] and labels == ['Content', 'Carousel', 'Video', 'Ad campaign'], f'four doors {labels}')
    check('hook' not in page.locator('[data-create-menu]').inner_text().lower() and 'caption' not in page.locator('[data-create-menu]').inner_text().lower(), 'no generator buttons')
    page.keyboard.press('Escape'); check(page.locator('[data-create-menu]').count() == 0, 'Escape closes it')
    menu(page).click(); page.click('h1'); check(page.locator('[data-create-menu]').count() == 0, 'clicking elsewhere closes it')
    print('each door')
    for key, label, url, expect in [('content', 'Social post', '**/content/library?type=posts', 'Social post'), ('carousel', 'Carousel', '**/content/library?type=carousels', 'Carousel'), ('video', 'Video', '**/content/library?type=videos', 'Video')]:
        page.goto(BASE + '/content'); page.wait_for_selector('aside [data-quick-create]'); menu(page).click(); page.click(f'[data-create="{key}"]'); page.wait_for_url(url)
        page.wait_for_selector('#promo', timeout=10000); check(page.locator('h2').filter(has_text=expect).count() >= 1 and page.locator('[data-type]').count() == 0, f'{label}: opens the Library tab with the form, past the first question')
        check(page.locator('nav[aria-label="Library types"] [aria-current]').count() >= 1 and page.locator(f'#library-panel[data-library-kind]').count() == 1, f'{label}: it is the Library page')
        if key == 'content':
            page.click('button:has-text("Advanced settings")'); check([t.lower() for t in page.locator('#advanced button[aria-pressed="true"]').all_inner_texts()] == ['facebook'], 'a post starts with the connected platform already chosen')
    page.goto(BASE + '/ads'); page.wait_for_selector('aside [data-quick-create]'); menu(page).click(); page.click('[data-create="campaign"]'); page.wait_for_url('**/ads/campaigns?view=drafts'); page.wait_for_selector('#goalDescription'); check(True, 'Ad campaign opens the campaign flow')
    check(page.locator('aside [data-quick-create]').count() == 1, 'the menu is available on the page it leads to')
    print('safe and unchanged')
    page.goto(BASE + '/content/create?type=ad'); page.wait_for_selector('[data-type]'); check(page.locator('[data-type]').count() == 4, 'an unknown type is ignored: the normal first question shows')
    page.goto(BASE + '/content/create?type=%3Cscript%3E'); page.wait_for_selector('[data-type]'); check(page.locator('[data-type]').count() == 4, 'junk in the address is ignored')
    page.goto(BASE + '/content/create'); page.wait_for_selector('[data-type]'); check(page.locator('[data-type]').count() == 4, 'plain /content/create is unchanged')
    page.click('[data-type="carousel"]'); page.wait_for_selector('#promo'); page.click('text=Change what to create'); page.wait_for_selector('[data-type]'); check(page.locator('[data-type]').count() == 4, 'going back works and is not overridden')
    check(all(m == 'GET' for m, pth in calls if pth.startswith('/organizations') and not pth.endswith('/usage-events')), 'opening the menu and the pages only reads'); check(not errs, f'no page errors {errs[:2]}'); ctx.close()

    print('phone')
    ctx = b.new_context(viewport={'width': 375, 'height': 800}, bypass_csp=True); mock(ctx, DATA); page = ctx.new_page()
    page.goto(BASE + '/dashboard'); page.wait_for_selector('header [data-quick-create]'); check(page.locator('aside [data-quick-create]').count() == 0 or not page.locator('aside [data-quick-create]').first.is_visible(), 'phone: the sidebar copy is hidden')
    page.locator('header [data-quick-create] button').click(); page.wait_for_selector('[data-create-menu]'); check(noscroll(page), 'phone: no horizontal scroll with the menu open')
    box = page.locator('[data-create-menu]').bounding_box(); check(box['x'] >= 0 and box['x'] + box['width'] <= 376, f'phone: menu stays on screen {box}')
    page.click('[data-create="video"]'); page.wait_for_url('**/content/library?type=videos'); page.wait_for_selector('#promo'); check(True, 'phone: a door works')
    page.goto(BASE + '/analytics'); page.wait_for_selector('header[data-page-header]'); check(page.locator('header [data-quick-create]').count() == 1, 'phone: shown on Analytics too'); ctx.close()
    b.close()
print(f'\n{checks} checks, {len(fails)} failed'); sys.exit(1 if fails else 0)
