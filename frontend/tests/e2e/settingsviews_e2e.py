# Browser checks for the Settings views: Brand & Business (Overview, Brand profile, Brand voice, Products, Personas, Competitors, Customer language),
# Connected accounts (Overview, Social accounts) and the Your profile page. Run against `next start -p 3100`; the API is mocked.
import sys, json, re, time
from playwright.sync_api import sync_playwright
_here = __file__; __file__ = _here.replace('settingsviews_e2e.py', 'brand_e2e.py')
src = open(__file__).read().split("\nwith sync_playwright() as p:\n")[0]
exec(src); __file__ = _here  # BASE, check, mock, noscroll, text, fails, checks, new, RICH, EMPTY, PROFILE

DATA = {**RICH,
  'personas': {'personas': [{'id': 11, 'name': 'Busy founder', 'description': 'Time poor'}, {'id': 12, 'name': 'Gift buyer'}]},
  'products': {'products': [{'id': 21, 'name': 'Canvas tote', 'price': 1200}]},
  'competitors': {'competitors': [{'id': 31, 'name': 'RivalBags', 'website': 'https://rival.example'}]},
  'customer-language/entries': {'entries': [{'id': 41, 'text': 'Strap broke in a week', 'source': 'review'}]}, 'customer-language/reports': {'reports': []},
  'business-brain/context': {'context': 'Acme sells bags.'},
  'social-accounts': {'accounts': [{'id': 5, 'platform': 'instagram', 'accountName': 'brandig', 'status': 'expired'}, {'id': 6, 'platform': 'linkedin', 'accountName': 'Acme', 'status': 'connected'}]},
  'meta-ads/ad-accounts': {'adAccounts': [{'id': 2, 'status': 'connected'}]}, 'google-ads/ad-accounts': {'adAccounts': []},
  'optimization/settings': {'settings': [{'actionType': 'pause_ad', 'approvalLevel': 'manual'}]}}

_new = new
def new(b, data, **kw):  # the brand profile options need a list of visual styles, or the form cannot draw its select
    ctx, calls = _new(b, data, **kw)
    ctx.route('**/api/v1/brand-profile/options', lambda r: r.fulfill(status=204, headers={**CORS, 'access-control-allow-headers': '*', 'access-control-allow-methods': '*'}) if r.request.method == 'OPTIONS' else r.fulfill(status=200, content_type='application/json', body=json.dumps({'success': True, 'data': {'visualStyles': ['Minimal', 'Bold'], 'tones': [], 'industries': []}}), headers=CORS))
    return ctx, calls

def chips(page, label): return [x.inner_text() for x in page.locator(f'nav[aria-label="{label}"] a').all()]
def current(page, label): return page.locator(f'nav[aria-label="{label}"] a[aria-current="page"]').inner_text()
def tab(page): return page.locator('main nav[aria-label="Settings pages"] a[aria-current="page"]').inner_text()

with sync_playwright() as p:
    b = p.chromium.launch()
    ctx, calls = new(b, DATA); page = ctx.new_page(); errs = []; page.on('pageerror', lambda e: errs.append(str(e)))

    print('brand & business: seven views (the Business Brain is not one of them)')
    page.goto(BASE + '/settings'); page.wait_for_selector('#brand-view[data-view="overview"] #progress')
    check(chips(page, 'Brand views') == ['Overview', 'Brand profile', 'Brand voice', 'Products', 'Personas', 'Competitors', 'Customer language'] and current(page, 'Brand views') == 'Overview', 'seven chips, Overview open')
    check(tab(page) == 'Brand & Business' and page.locator('main nav[aria-label="Settings pages"] button:has-text("More")').count() == 0, 'Brand & Business is the open tab, and there is no More dropdown')
    for view, label, sel in [('brand', 'Brand profile', ':has-text("Identity")'), ('products', 'Products', ':has-text("Canvas tote")'), ('personas', 'Personas', ':has-text("Busy founder")'), ('competitors', 'Competitors', ':has-text("RivalBags")'),
                             ('language', 'Customer language', ':has-text("Add entries")'), ('voice', 'Brand voice', ':has-text("Create my brand voice")')]:
        page.click(f'nav[aria-label="Brand views"] a:text-is("{label}")'); page.wait_for_selector(f'#brand-view[data-view="{view}"]{sel}', timeout=15000)
        check(current(page, 'Brand views') == label and f'view={view}' in page.url and tab(page) == 'Brand & Business', f'{label} opens, is marked, and the tab stays'); check(noscroll(page), f'{label}: no horizontal scroll')
    page.goto(BASE + '/settings?view=personas'); page.wait_for_selector('#brand-view[data-view="personas"]:has-text("Busy founder")')
    check(page.locator('#brand-view a:has-text("Add persona")').get_attribute('href') == '/personas/new', 'Personas keeps its Add persona action')
    page.click('#brand-view a:has-text("Busy founder")'); page.wait_for_url('**/personas/11*'); page.wait_for_selector('main nav[aria-label="Settings pages"] a[aria-current="page"]:text-is("Brand & Business")'); check(True, 'a persona opens its own page, still inside Brand & Business')
    page.goto(BASE + '/settings?view=products'); page.wait_for_selector('#brand-view[data-view="products"]:has-text("Canvas tote")'); page.reload(); page.wait_for_selector('#brand-view[data-view="products"]'); check(current(page, 'Brand views') == 'Products', 'a refresh keeps the view')
    page.goto(BASE + '/settings?view=nonsense'); page.wait_for_selector('#brand-view[data-view="overview"]'); check(True, 'an unknown view opens the overview')
    check(not errs, f'no page errors {errs[:2]}')

    print('overview rows lead to the views')
    page.goto(BASE + '/settings'); page.wait_for_selector('#progress')
    want = {'info': '/settings?view=brand', 'website': '/settings?view=brand', 'products': '/settings?view=products', 'personas': '/settings?view=personas', 'language': '/settings?view=language', 'competitors': '/settings?view=competitors', 'voice': '/settings?view=voice'}
    for k, href in want.items(): check(page.locator(f'[data-row="{k}"] a').get_attribute('href') == href, f'{k} row -> {href}')
    page.click('[data-row="competitors"] a'); page.wait_for_selector('#brand-view[data-view="competitors"]'); check(True, 'a row opens its view in place')

    print('connected accounts: two views')
    page.goto(BASE + '/settings/accounts'); page.wait_for_selector('#accounts-view[data-view="overview"]')
    check(chips(page, 'Account views') == ['Overview', 'Social accounts', 'Online store'] and current(page, 'Account views') == 'Overview', 'three chips, Overview open')
    page.click('nav[aria-label="Account views"] a:has-text("Social accounts")'); page.wait_for_selector('#accounts-view[data-view="social"]:has-text("brandig")', timeout=15000)
    check(current(page, 'Account views') == 'Social accounts' and 'view=social' in page.url and tab(page) == 'Connected accounts', 'Social accounts opens and is marked'); check(noscroll(page), 'Social accounts: no horizontal scroll')

    print('profile is its own page, first in the Settings menu')
    page.goto(BASE + '/settings/profile'); page.wait_for_selector('#profile-view:has-text("Change password")', timeout=15000)
    check(page.locator('nav[aria-label="Preference views"]').count() == 0 and tab(page) == 'Your profile', 'Your profile is marked as the open Settings page, with no view chips'); check(noscroll(page), 'Your profile: no horizontal scroll')
    labels = [a.inner_text().strip() for a in page.locator('main nav[aria-label="Settings pages"] a').all()]
    check(labels[:2] == ['Your profile', 'Brand & Business'] and 'Preferences' not in labels, f'Your profile comes before Brand & Business, no Preferences: {labels}')
    check(not errs, f'no page errors {errs[:2]}'); ctx.close()

    print('old addresses and saved links')
    ctx, calls = new(b, DATA); page = ctx.new_page()
    for old, sel in [('/brand', '#brand-view[data-view="brand"]'), ('/products', '#brand-view[data-view="products"]'), ('/business-brain', '#brand-view[data-view="overview"]'), ('/brand-voice', '#brand-view[data-view="voice"]'), ('/personas', '#brand-view[data-view="personas"]'), ('/competitors', '#brand-view[data-view="competitors"]'),
                     ('/customer-language', '#brand-view[data-view="language"]'), ('/social-accounts', '#accounts-view[data-view="social"]'), ('/profile', '#profile-view'), ('/settings/preferences', '#profile-view'), ('/settings/preferences?view=profile', '#profile-view')]:
        page.goto(BASE + old); page.wait_for_selector(sel, timeout=20000); check(True, f'{old} -> {page.url.split("3100")[1]}')
    ctx.close()

    print('empty business')
    ctx, calls = new(b, {**RICH, 'brand-setup': {'items': []}, 'personas': {'personas': []}, 'products': {'products': []}, 'competitors': {'competitors': []}, 'customer-language/entries': {'entries': []}, 'customer-language/reports': {'reports': []}}, profile={'brandProfile': None}); page = ctx.new_page(); errs = []; page.on('pageerror', lambda e: errs.append(str(e)))
    for view in ('personas', 'products', 'competitors', 'language'):
        page.goto(BASE + f'/settings?view={view}'); page.wait_for_selector(f'#brand-view[data-view="{view}"]'); page.wait_for_timeout(500); check(len(page.locator('#brand-view').inner_text().strip()) > 20, f'{view} with nothing saved says something')
    check(not errs, f'no page errors {errs[:2]}'); ctx.close()

    print('phone')
    ctx, calls = new(b, DATA, vp=(375, 800)); page = ctx.new_page()
    for url, sel in [('/settings', '#brand-view'), ('/settings?view=brand', '#brand-view[data-view="brand"]'), ('/settings?view=products', '#brand-view[data-view="products"]'), ('/settings?view=personas', '#brand-view[data-view="personas"]'), ('/settings?view=competitors', '#brand-view[data-view="competitors"]'),
                     ('/settings?view=language', '#brand-view[data-view="language"]'), ('/settings?view=voice', '#brand-view[data-view="voice"]'), ('/settings/accounts?view=social', '#accounts-view[data-view="social"]'), ('/settings/profile', '#profile-view')]:
        page.goto(BASE + url); page.wait_for_selector(sel); page.wait_for_timeout(500); check(noscroll(page), f'{url}: no horizontal scroll on a phone')
    ctx.close(); b.close()

print(f'\n{checks} checks, {len(fails)} failed'); sys.exit(1 if fails else 0)
