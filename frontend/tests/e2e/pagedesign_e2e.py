# Browser checks that the primary workspaces share one page design (Step 18). Run against `next start -p 3100`; the API is mocked.
import sys, json, re
from playwright.sync_api import sync_playwright
src = open(__file__.replace('pagedesign_e2e.py', 'home_e2e.py')).read().split("with sync_playwright() as p:")[0]
sys.argv = sys.argv[:2] if len(sys.argv) > 1 else ['x']
exec(src)  # BASE, CORS, check, mock, noscroll, text, fails, checks, RICH, EMPTY (home mocks)

ROUTES = ['/dashboard', '/content', '/content/strategy', '/content/create', '/content/drafts', '/ads', '/ads/campaigns', '/ads/creative', '/ads/insights', '/ads/experiments', '/analytics', '/analytics/content', '/analytics/ads', '/analytics/audience', '/analytics/reports', '/insights', '/inbox', '/settings']
def header(page):
    return page.evaluate("""() => { const hs = [...document.querySelectorAll('h1')]; const h = document.querySelector('header[data-page-header]'); if (!h) return null;
      const t = h.querySelector('h1'); const cs = getComputedStyle(t); const d = h.querySelector('[data-page-description]');
      return { h1s: hs.length, title: t.innerText, size: cs.fontSize, weight: cs.fontWeight, desc: d ? d.innerText : '', descSize: d ? getComputedStyle(d).fontSize : '', primaries: h.querySelectorAll('[data-primary-action]').length, menus: h.querySelectorAll('button[aria-label="More actions"]').length, tabsAbove: !!document.querySelector('nav[aria-label$="pages"]') && document.querySelector('nav[aria-label$="pages"]').compareDocumentPosition(h) & Node.DOCUMENT_POSITION_FOLLOWING ? true : false }; }""")

with sync_playwright() as p:
    b = p.chromium.launch()
    print('same header on every workspace page')
    ctx = b.new_context(viewport={'width': 1280, 'height': 900}, bypass_csp=True); mock(ctx, RICH); page = ctx.new_page(); errs = []; page.on('pageerror', lambda e: errs.append(f"{page.url}: {e}"))
    seen = {}
    for r in ROUTES:
        page.goto(BASE + r)
        try: page.wait_for_selector('header[data-page-header]', timeout=10000)
        except Exception: check(False, f'{r}: header never appeared'); continue
        page.wait_for_timeout(500); h = header(page); seen[r] = h
        check(h is not None and h['h1s'] == 1, f'{r}: one h1 inside the standard header ({h and h["h1s"]})')
        if h:
            check(h['weight'] == '700', f'{r}: title is bold'); check(h['desc'] != '', f'{r}: one line saying what the page is for ({h["desc"][:30]!r})')
            check(h['primaries'] <= 1, f'{r}: at most one primary action ({h["primaries"]})'); check(h['menus'] <= 1, f'{r}: at most one More menu')
        check(noscroll(page), f'{r}: no horizontal scroll')
    check(len({v['size'] for v in seen.values()}) == 1 and len({v['descSize'] for v in seen.values()}) == 1, f'every page uses the same title and description size {({v["size"] for v in seen.values()}, {v["descSize"] for v in seen.values()})}')
    check(not errs, f'no page errors {errs[:3]}')
    check(seen['/content']['primaries'] == 1 and seen['/ads']['primaries'] == 1 and seen['/inbox']['primaries'] == 1, 'Content, Ads and Inbox each lead with one primary action')
    check(seen['/ads/experiments']['primaries'] == 0 and seen['/analytics']['primaries'] == 0, 'pages with no obvious main action do not invent one')

    print('secondary actions live in the menu')
    page.goto(BASE + '/analytics/audience'); page.wait_for_selector('header[data-page-header]'); check(page.locator('[data-page-menu]').count() == 0, 'menu starts closed')
    page.click('button[aria-label="More actions"]'); page.wait_for_selector('[data-page-menu]'); check(page.locator('button[aria-label="More actions"]').get_attribute('aria-expanded') == 'true', 'menu reports it is open')
    check(page.locator('[data-page-menu] a').first.get_attribute('href') == '/settings?view=personas', 'Manage personas is in the menu'); page.keyboard.press('Escape'); check(page.locator('[data-page-menu]').count() == 0, 'Escape closes it')
    page.click('button[aria-label="More actions"]'); page.click('h1'); check(page.locator('[data-page-menu]').count() == 0, 'clicking elsewhere closes it')
    page.click('button[aria-label="More actions"]'); page.click('[data-page-menu] a'); page.wait_for_url('**/settings?view=personas'); check(True, 'a menu item goes to the real page')
    ctx2 = b.new_context(viewport={'width': 1280, 'height': 900}, bypass_csp=True); calls = mock(ctx2, RICH); pg = ctx2.new_page(); pg.goto(BASE + '/inbox'); pg.wait_for_selector('header[data-page-header]')
    check(pg.locator('[data-primary-action]').inner_text().startswith('Sync now'), 'Inbox: Sync now is the primary action'); check(pg.locator('button:has-text("Import to Customer Language Intelligence")').count() == 0, 'import is not shown until the menu opens')
    pg.click('button[aria-label="More actions"]'); check(pg.locator('[data-page-menu] >> text=Import to Customer Language Intelligence').count() == 1, 'import is in the menu')
    pg.click('[data-primary-action]'); pg.wait_for_timeout(600); check(any(m == 'POST' and 'sync' in pth for m, pth in calls), 'Sync now still calls the existing sync endpoint'); ctx2.close()

    print('shared empty / error states with a way forward')
    ctx3 = b.new_context(viewport={'width': 1280, 'height': 900}, bypass_csp=True); mock(ctx3, {**EMPTY}); pg = ctx3.new_page(); pg.goto(BASE + '/analytics'); pg.wait_for_selector('#health >> text=No score yet')
    check(pg.locator('#health [data-empty-action]').inner_text() == 'Calculate now', 'empty Health block offers Calculate now'); check(pg.locator('#performance [data-empty-action]').count() == 1 or pg.locator('#performance [data-state=empty]').count() == 0, 'empty results offer a next step')
    pg.goto(BASE + '/content/drafts'); pg.wait_for_selector('#content-list [data-state=empty]'); check(pg.locator('#content-list [data-empty-action]').get_attribute('href') == '/content/create', 'empty Drafts points to Create content'); ctx3.close()
    ctx4 = b.new_context(viewport={'width': 1280, 'height': 900}, bypass_csp=True); calls = mock(ctx4, RICH, fail=('health-scores', 'social-posts')); pg = ctx4.new_page()
    pg.goto(BASE + '/analytics'); pg.wait_for_selector('#health [data-state=error]', timeout=8000); check('Try again' in text(pg, '#health') and pg.locator('#overview-tiles [data-tile]').count() == 4, 'a failed block says so, offers Try again, and the rest works')
    pg.goto(BASE + '/content/drafts'); pg.wait_for_selector('#content-list [data-state=error]', timeout=8000); check('Try again' in text(pg, '#content-list'), 'a failed list offers Try again'); ctx4.close()
    ctx5 = b.new_context(viewport={'width': 1280, 'height': 900}, bypass_csp=True); mock(ctx5, RICH, delay=('health-scores', 3)); pg = ctx5.new_page(); pg.goto(BASE + '/analytics')
    try: pg.wait_for_selector('#health [role=status]', timeout=8000); sk = True
    except Exception: sk = False
    check(sk, 'a slow block shows the same skeleton'); ctx5.close(); ctx.close()

    print('phone')
    ctx = b.new_context(viewport={'width': 375, 'height': 800}, bypass_csp=True); mock(ctx, RICH); page = ctx.new_page()
    for r in ['/dashboard', '/content', '/ads', '/analytics', '/inbox', '/settings']:
        page.goto(BASE + r); page.wait_for_selector('header[data-page-header]'); page.wait_for_timeout(500); check(noscroll(page), f'{r}: no horizontal scroll on a phone')
    page.goto(BASE + '/inbox'); page.wait_for_selector('header[data-page-header]'); page.screenshot(path='/tmp/claude-0/pd_inbox_m.png'); ctx.close()
    b.close()
print(f'\n{checks} checks, {len(fails)} failed'); sys.exit(1 if fails else 0)
