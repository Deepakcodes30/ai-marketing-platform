# Browser check for Settings > Connected accounts > Social accounts after the connect options became server-driven (Facebook Pages and
# Instagram directly, each its own card). Run against `next start -p 3100`; the API is mocked.
#   python3 tests/e2e/socialconnect_e2e.py http://localhost:3100
import sys, json, re
from urllib.parse import quote
from playwright.sync_api import sync_playwright
_here = __file__; __file__ = _here.replace('socialconnect_e2e.py', 'home_e2e.py')
src = open(__file__).read().split("\nwith sync_playwright() as p:\n")[0]
exec(src); __file__ = _here  # BASE, CORS, check, mock, noscroll, text, fails, checks, EMPTY

META = {'id': 'meta', 'label': 'Facebook Pages', 'description': 'Connect your Facebook Pages. An Instagram account linked to a Page comes along automatically.', 'requirements': 'You need to manage a Facebook Page.', 'platforms': [{'id': 'facebook', 'label': 'Facebook'}, {'id': 'instagram', 'label': 'Instagram'}], 'configured': True}
IG = {'id': 'instagram', 'label': 'Instagram', 'description': 'Connect an Instagram Business or Creator account directly. No Facebook Page needed.', 'requirements': 'The account must be a Business or Creator account (a personal profile cannot be connected).', 'platforms': [{'id': 'instagram', 'label': 'Instagram'}], 'configured': True}
ACCOUNTS = [
  {'id': 1, 'platform': 'facebook', 'accountName': 'Acme Bags', 'status': 'connected', 'connectionMethod': 'facebook_login', 'providerId': 'meta', 'followerCount': 1200},
  {'id': 2, 'platform': 'facebook', 'accountName': 'Acme Outlet', 'status': 'connected', 'connectionMethod': 'facebook_login', 'providerId': 'meta'},
  {'id': 3, 'platform': 'instagram', 'accountName': 'acme_direct', 'status': 'connected', 'connectionMethod': 'instagram_login', 'providerId': 'instagram', 'followerCount': 5400},
  {'id': 4, 'platform': 'instagram', 'accountName': 'acme_old', 'status': 'expired', 'connectionMethod': 'instagram_login', 'providerId': 'instagram'},
  {'id': 5, 'platform': 'linkedin', 'accountName': 'Acme Co', 'status': 'paused', 'connectionMethod': 'linkedin_login', 'providerId': 'meta'},
]

def screen(b, providers, accounts, viewport=(1280, 1000), providers_status=200, connect_to=None):
    ctx = b.new_context(viewport={'width': viewport[0], 'height': viewport[1]}, bypass_csp=True)
    calls = mock(ctx, {**EMPTY, 'social-accounts': {'accounts': accounts}}, orgs=1)
    connect = []
    def h(route):
        req = route.request; path = re.sub(r'^.*?/api/v1', '', req.url.split('?')[0])
        if req.method == 'OPTIONS': return route.fallback()
        if path.endswith('/social-accounts/providers'):
            if providers_status != 200: return route.fulfill(status=providers_status, content_type='application/json', body=json.dumps({'success': False, 'error': {'code': 'X', 'message': 'nope'}}), headers=CORS)
            return route.fulfill(status=200, content_type='application/json', body=json.dumps({'success': True, 'data': {'providers': providers}}), headers=CORS)
        if path.endswith('/social-accounts/connect-url'):
            connect.append(req.url.split('?', 1)[1] if '?' in req.url else '')
            return route.fulfill(status=200, content_type='application/json', body=json.dumps({'success': True, 'data': {'url': connect_to or (BASE + '/settings/accounts?view=social&connected=1')}}), headers=CORS)
        return route.fallback()
    ctx.route('**/api/v1/organizations/*/social-accounts/**', h)
    return ctx, calls, connect

with sync_playwright() as p:
    b = p.chromium.launch()

    print('desktop: two cards, five accounts')
    ctx, calls, connect = screen(b, [META, IG], ACCOUNTS); page = ctx.new_page()
    page.goto(BASE + '/settings/accounts?view=social'); page.wait_for_selector('text=Connected accounts >> nth=-1'); page.wait_for_selector('button:has-text("Connect Instagram")')
    main = text(page, 'main')
    check('Connect Facebook Pages' in main and 'Connect Instagram' in main, 'a card for each way of connecting')
    check('Connect an Instagram Business or Creator account directly. No Facebook Page needed.' in main and 'cannot be connected' in main, 'each card says what it is and what it needs')
    for name in ['Acme Bags', 'Acme Outlet', 'acme_direct', 'acme_old', 'Acme Co']: check(name in main, f'account listed: {name}')
    check(main.count('Connected through Facebook') == 2 and main.count('Connected directly with Instagram') == 2, 'each account says how it was connected')
    check('1,200 followers' in main and '5,400 followers' in main, 'follower counts shown')
    check('login expired' in main and 'paused' in main, 'expired and paused are said in words')
    check('Linkedin' in main, 'an account of a platform the screen has never heard of is still listed (with a plain label)')
    check(page.locator('button:has-text("Pause connection")').count() == 3 and page.locator('button:has-text("Resume connection")').count() == 1 and page.locator('button:has-text("Reconnect")').count() == 1, 'pause x3 (connected), resume x1 (paused), reconnect x1 (expired)')
    check(page.locator('button:has-text("Permanently delete")').count() == 5, 'every account can be removed')
    check(noscroll(page), 'desktop: no sideways scroll')
    page.screenshot(path='/tmp/social_desktop.png', full_page=True)

    print('connect buttons ask for the right provider')
    page.click('button:has-text("Connect Instagram")'); page.wait_for_url('**/settings/accounts?view=social*', timeout=15000); page.wait_for_timeout(500)
    check(connect and connect[-1] == 'provider=instagram', f'Instagram card asks for provider=instagram: {connect}')
    page.goto(BASE + '/settings/accounts?view=social'); page.wait_for_selector('button:has-text("Connect Facebook Pages")')
    page.click('button:has-text("Connect Facebook Pages")'); page.wait_for_timeout(800)
    check(connect[-1] == 'provider=meta', f'Facebook card asks for provider=meta: {connect}')
    page.goto(BASE + '/settings/accounts?view=social'); page.wait_for_selector('button:has-text("Reconnect")')
    page.click('button:has-text("Reconnect")'); page.wait_for_timeout(800)
    check(connect[-1] == 'provider=instagram', f'reconnecting the expired direct Instagram account uses Instagram: {connect}')
    ctx.close()

    print('coming back from Meta: success banner and the notice')
    notice = 'Your Facebook Page was connected, but no Instagram account is linked to it, so Instagram was not added. Link it (Instagram: Settings > Account > Linked accounts) or use "Connect Instagram" to add it directly.'
    ctx, calls, connect = screen(b, [META, IG], ACCOUNTS[:1]); page = ctx.new_page()
    page.goto(BASE + '/settings/accounts?view=social&connected=1&org=1&notice=' + quote(notice)); page.wait_for_selector('text=Account connected successfully.')
    main = text(page, 'main')
    check('Account connected successfully.' in main and 'no Instagram account is linked to it' in main and 'use "Connect Instagram"' in main, 'the success banner AND the explanation are on screen')
    check('notice=' not in page.url and 'connected=1' not in page.url, f'the address is cleaned afterwards: {page.url}')
    page.screenshot(path='/tmp/social_notice.png', full_page=True)
    ctx.close()

    print('a failed connect is shown as an error, including a message with a literal %')
    ctx, calls, connect = screen(b, [META, IG], []); page = ctx.new_page()
    page.goto(BASE + '/settings/accounts?view=social&error=' + quote('This authorization code has expired')); page.wait_for_selector('text=This authorization code has expired')
    check('Account connected successfully.' not in text(page, 'main'), 'no success banner on an error')
    page.goto(BASE + '/settings/accounts?view=social&error=' + quote('Only 100% of Pages can connect')); page.wait_for_selector('text=Only 100% of Pages can connect')
    check('No accounts connected yet.' in text(page, 'main'), 'empty list says so')
    ctx.close()

    print('an option the server has no keys for')
    ctx, calls, connect = screen(b, [META, {**IG, 'configured': False}], []); page = ctx.new_page()
    page.goto(BASE + '/settings/accounts?view=social'); page.wait_for_selector('button:has-text("Connect Facebook Pages")')
    check(page.locator('button:has-text("Connect Instagram")').count() == 0 and 'Not set up on this server yet.' in text(page, 'main'), 'no button, and it says why')
    ctx.close()

    print('the list of options fails to load: the original Facebook option is still there')
    ctx, calls, connect = screen(b, [], [], providers_status=500); page = ctx.new_page()
    page.goto(BASE + '/settings/accounts?view=social'); page.wait_for_selector('button:has-text("Connect Facebook Pages")', timeout=15000)
    page.click('button:has-text("Connect Facebook Pages")'); page.wait_for_timeout(800)
    check(connect and connect[-1] == 'provider=meta', f'it can still connect: {connect}')
    ctx.close()

    print('phone')
    ctx, calls, connect = screen(b, [META, IG], ACCOUNTS, viewport=(390, 844)); page = ctx.new_page()
    page.goto(BASE + '/settings/accounts?view=social'); page.wait_for_selector('button:has-text("Connect Instagram")'); page.wait_for_timeout(300)
    check(noscroll(page), 'phone: no sideways scroll')
    check(page.locator('button:has-text("Connect Instagram")').is_visible(), 'phone: the card button is visible')
    page.screenshot(path='/tmp/social_phone.png', full_page=True)
    ctx.close()
    b.close()

print(f'\n{checks} checks, {len(fails)} failed')
sys.exit(1 if fails else 0)
