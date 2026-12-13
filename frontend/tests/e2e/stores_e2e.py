# Browser checks for Settings > Connected accounts > Online store. Run against `next start -p 3100`; the API is mocked.
import sys, json, re
from playwright.sync_api import sync_playwright
_here = __file__; __file__ = _here.replace('stores_e2e.py', 'create_e2e.py')
src = open(__file__).read().split("\nwith sync_playwright() as p:\n")[0]
exec(src); __file__ = _here  # BASE, check, mock, noscroll, text, fails, checks, CORS

def conn(i=1, shop='mystore.myshopify.com', status='connected', send=True, **kw):
    d = {'id': i, 'provider': 'shopify', 'shopDomain': shop, 'shopName': shop, 'status': status, 'sendToMeta': send, 'lastOrderAt': '2026-12-12T11:00:00Z', 'lastError': None,
         'counts': {'pending': 1, 'waiting': 0, 'sent': 5, 'failed': 1, 'skipped': 0}, 'sendToGoogle': True, 'google': {'adAccountId': None, 'actionName': None, 'ready': False, 'primary': None},
         'googleCounts': {'pending': 0, 'waiting': 1, 'sent': 3, 'failed': 0, 'skipped': 2}, 'meta': {'adAccountId': 3, 'pixelId': '111111', 'pixelName': 'Shop pixel', 'ready': True}}; d.update(kw); return d
def order(i, status='sent', note=None): return {'id': i, 'storeConnectionId': 1, 'orderNumber': f'#10{i}', 'total': 1499, 'currency': 'INR', 'placedAt': '2026-12-12T10:00:00Z', 'metaStatus': status, 'metaNote': note, 'googleStatus': 'sent' if i == 1 else 'skipped', 'googleNote': None}
def stores_data(**kw):
    d = {'providers': [{'provider': 'shopify', 'label': 'Shopify', 'available': True}], 'connections': [conn()], 'recentOrders': [order(1), order(2, 'failed', 'Meta did not accept this order: Invalid parameter'), order(3, 'waiting', 'Waiting for a connected Meta ad account with a Pixel chosen.')],
         'meta': {'hasAdAccount': True, 'hasPixel': True}, 'metaAccounts': [{'id': 3, 'name': 'Brand A', 'metaAdAccountId': 'act_1'}, {'id': 4, 'name': 'Brand B', 'metaAdAccountId': 'act_2'}], 'googleAccounts': [{'id': 7, 'name': 'G Acct', 'customerId': '1234567890'}]}; d.update(kw); return d

def setup(b, state):
    ctx = b.new_context(viewport={'width': 1280, 'height': 900}, bypass_csp=True); mock(ctx, {}); state.setdefault('calls', [])
    def ok(route, data, status=200): route.fulfill(status=status, content_type='application/json', body=json.dumps({'success': True, 'data': data}), headers=CORS)
    def err(route, msg, status=422): route.fulfill(status=status, content_type='application/json', body=json.dumps({'success': False, 'error': {'code': 'VALIDATION_ERROR', 'message': msg}}), headers=CORS)
    def h(route):
        r = route.request; path = re.sub(r'^.*?/api/v1', '', r.url.split('?')[0]); m = r.method
        if m == 'OPTIONS': return route.fulfill(status=204, headers={**CORS, 'access-control-allow-headers': '*', 'access-control-allow-methods': '*'})
        if not path.startswith('/organizations/1'): return route.fallback()
        sub = path[len('/organizations/1'):]
        if m != 'GET' or 'connect-url' in sub: state['calls'].append((m, sub, json.loads(r.post_data) if r.post_data else None, r.url))
        if sub == '' and m == 'GET': return ok(route, {'organization': {'id': 1, 'name': 'Acme', 'role': state.get('role', 'owner'), 'website': 'https://brand.example.com'}})
        if sub == '/stores' and m == 'GET':
            if state.get('fail'): return err(route, 'Something went wrong.', 500)
            return ok(route, state['data'])
        if sub == '/stores/connect-url':
            if state.get('reject'): return err(route, state['reject'])
            return ok(route, {'url': BASE + '/settings/accounts?view=stores&connected=1&from=shopify'})
        mm = re.match(r'^/stores/(\d+)/sending$', sub)
        if mm and m == 'PATCH':
            body = json.loads(r.post_data)
            for c in state['data']['connections']:
                if str(c['id']) == mm.group(1):
                    if state.get('consent_refuse') and body['sendToMeta']: return err(route, 'Confirm that you have read what is sent, and that you may share it, to turn this on.')
                    c['sendToMeta'] = body['sendToMeta']
                    if body['sendToMeta']: c['consent'] = {**(c.get('consent') or {}), 'meta': {'at': '2026-12-13T10:00:00Z', 'byUserId': 1}}
            return ok(route, {'connection': {'id': int(mm.group(1))}})
        if sub == '/stores/privacy-requests' and m == 'GET': return ok(route, {'requests': state.get('privacy', [])})
        mm = re.match(r'^/stores/privacy-requests/(\d+)/data$', sub)
        if mm and m == 'GET':
            state['calls'].append(('GET', sub, None, r.url))
            for q in state.get('privacy', []):
                if str(q['id']) == mm.group(1): q['status'] = 'done'
            return ok(route, {'data': {'shop': 'mystore.myshopify.com', 'orders': [{'orderId': '1'}]}})
        mm = re.match(r'^/stores/(\d+)/meta-setup$', sub)
        if mm and m == 'POST':
            if state.get('meta_fail'): return err(route, 'That Pixel does not belong to this ad account. Choose one from the list Meta gives for it.', 400)
            body = json.loads(r.post_data)
            for c in state['data']['connections']:
                if str(c['id']) == mm.group(1): c['meta'] = {'adAccountId': body['adAccountId'], 'pixelId': body['pixelId'], 'pixelName': 'Shop pixel', 'ready': True}
            return ok(route, {'connection': {'id': int(mm.group(1))}})
        mm = re.match(r'^/stores/(\d+)/google-sending$', sub)
        if mm and m == 'PATCH':
            body = json.loads(r.post_data)
            for c in state['data']['connections']:
                if str(c['id']) == mm.group(1):
                    c['sendToGoogle'] = body['sendToGoogle']
                    if body['sendToGoogle']: c['consent'] = {**(c.get('consent') or {}), 'google': {'at': '2026-12-13T10:00:00Z', 'byUserId': 1}}
            return ok(route, {'connection': {'id': int(mm.group(1))}})
        mm = re.match(r'^/stores/(\d+)/google-setup$', sub)
        if mm and m == 'POST':
            if state.get('setup_fail'): return err(route, 'Google would not create the conversion action. Check that this login can change conversion settings, then try again.', 502)
            body = json.loads(r.post_data)
            for c in state['data']['connections']:
                if str(c['id']) == mm.group(1): c['google'] = {'adAccountId': body['adAccountId'] or 7, 'actionName': 'AI Marketing - Store purchases', 'ready': True, 'primary': body['makePrimary']}
            return ok(route, {'created': True, 'primary': body['makePrimary']})
        mm = re.match(r'^/stores/(\d+)$', sub)
        if mm and m == 'DELETE':
            for c in state['data']['connections']:
                if str(c['id']) == mm.group(1): c['status'] = 'revoked'
            return ok(route, {'connection': {'id': int(mm.group(1))}})
        if re.match(r'^/meta-ads/ad-accounts/\d+/pixels$', sub): return ok(route, {'pixels': [{'id': '111111', 'name': 'Shop pixel'}, {'id': '222222', 'name': 'Old pixel'}]})
        for pre in ('/meta-ads/ad-accounts', '/google-ads/ad-accounts', '/social-accounts'):
            if sub.startswith(pre): return ok(route, {'adAccounts': [], 'accounts': []})
        route.fallback()
    ctx.route('**/api/v1/**', h); return ctx

def calls(state, method, pattern): return [c for c in state['calls'] if c[0] == method and re.search(pattern, c[1])]

with sync_playwright() as p:
    b = p.chromium.launch()
    print('A connected store: status, switch, orders, and the two notices')
    st = {'data': stores_data()}; ctx = setup(b, st); page = ctx.new_page(); errs = []; page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(BASE + '/settings/accounts?view=stores'); page.wait_for_selector('[data-store="1"]', timeout=12000)
    check(page.locator('#accounts-view[data-view="stores"]').count() == 1, 'the Online store view opens')
    t = text(page, '[data-store="1"]')
    check('mystore.myshopify.com' in t and 'Connected' in t, f'the store and its state are shown {t[:80]!r}')
    check('5 sent to Meta' in text(page, '[data-counts]') and '1 need attention' in text(page, '[data-counts]') and '1 on the way' in text(page, '[data-counts]'), f'counts are in plain words {text(page, "[data-counts]")!r}')
    check(page.locator('#duplicate-warning').count() == 1 and 'turn that sharing off in Shopify' in text(page, '#duplicate-warning'), 'the warning about Shopify\'s own sharing is shown')
    check(page.locator('#meta-steps').count() == 0, 'no "waiting for Meta" box when Meta is ready')
    check(page.locator('[data-order]').count() == 3 and 'Sent to Meta' in text(page, '[data-order="1"]') and 'Needs attention' in text(page, '[data-order="2"]') and 'Invalid parameter' in text(page, '[data-order="2"]'), 'each order shows its Meta status, and a failure shows why')
    check('Waiting' in text(page, '[data-order="3"]') and 'Pixel' in text(page, '[data-order="3"]'), 'a waiting order says what it is waiting for')
    check('hashed' in text(page, '#stores-panel'), 'the privacy line is there')
    page.click('[data-store="1"] input[type=checkbox] >> nth=0'); page.wait_for_timeout(700)
    c = calls(st, 'PATCH', r'/stores/1/sending'); check(len(c) == 1 and c[0][2] == {'sendToMeta': False}, f'the switch sends the choice {c}')
    check(not page.locator('[data-store="1"] input[type=checkbox]').first.is_checked(), 'and stays off after the list reloads')
    page.click('[data-store="1"] button:has-text("Disconnect")'); check('Stop receiving orders' in text(page, '[data-store="1"]'), 'Disconnect asks first')
    page.click('[data-store="1"] button:has-text("Cancel")'); check(not calls(st, 'DELETE', r'/stores/1'), 'Cancel changes nothing')
    page.click('[data-store="1"] button:has-text("Disconnect")'); page.click('[data-store="1"] button:has-text("Yes, disconnect")'); page.wait_for_timeout(800)
    check(len(calls(st, 'DELETE', r'/stores/1$')) == 1, 'confirming disconnects')
    check(page.get_attribute('[data-store="1"]', 'data-status') == 'revoked' and 'Disconnected' in text(page, '[data-store="1"]'), 'and the card shows it is disconnected')
    check(page.locator('#duplicate-warning').count() == 0, 'the warning goes away when no store is live')
    check(noscroll(page), 'no horizontal scroll'); check(not errs, f'no page errors {errs[:2]}'); ctx.close()

    print('Connecting a store')
    st = {'data': stores_data(connections=[], recentOrders=[])}; ctx = setup(b, st); page = ctx.new_page()
    page.goto(BASE + '/settings/accounts?view=stores'); page.wait_for_selector('#connect-store', timeout=12000)
    check('No store is connected yet' in text(page, '#no-stores'), 'an empty list says so'); check(page.locator('#duplicate-warning').count() == 0 and page.locator('#recent-orders').count() == 0, 'no warning or orders box before a store exists')
    page.click('#connect-store button[type=submit]'); check('Enter your store address' in text(page, '#connect-store'), 'blank is refused in words'); check(not calls(st, 'GET', r'connect-url'), 'and nothing is requested')
    page.fill('#shop-address', 'www.mybrand.com'); page.click('#connect-store button[type=submit]'); check('mystore.myshopify.com' in text(page, '#connect-store') and not calls(st, 'GET', r'connect-url'), 'a web address that is not Shopify\'s is explained')
    st['reject'] = 'Enter your store\'s Shopify address, like mystore.myshopify.com.'
    page.fill('#shop-address', 'good-shop'); page.click('#connect-store button[type=submit]'); page.wait_for_timeout(700)
    check('Shopify address' in text(page, '#connect-store'), 'a server refusal is shown'); st['reject'] = None
    page.fill('#shop-address', 'https://admin.shopify.com/store/good-shop/orders'); page.click('#connect-store button[type=submit]'); page.wait_for_selector('#stores-banner', timeout=8000)
    c = [x for x in st['calls'] if 'connect-url' in x[1]][-1]; check('provider=shopify' in c[3] and 'shop=good-shop.myshopify.com' in c[3], f'the tidied address is sent {c[3][-80:]}')
    check(page.get_attribute('#stores-banner', 'data-error') == '0' and 'Store connected' in text(page, '#stores-banner'), 'coming back connected shows the good news')
    check('connected=1' not in page.url, 'and the address is cleaned up'); ctx.close()

    print('Google: set up, switch, primary, and who can do what')
    st = {'data': stores_data()}; ctx = setup(b, st); page = ctx.new_page(); errs = []; page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(BASE + '/settings/accounts?view=stores'); page.wait_for_selector('[data-google="1"]', timeout=12000)
    check('3 sent to Google' in text(page, '[data-google-counts]') and '2 not sent' in text(page, '[data-google-counts]'), f'Google counts are shown {text(page, "[data-google-counts]")!r}')
    check(page.locator('[data-google-step="google-setup"] button').count() == 1 and page.locator('[data-google-action]').count() == 0, 'before setup there is one button and nothing else')
    check('Google ad click' in text(page, '#google-explainer'), 'the page says Google only credits sales from a Google click')
    check('Sent to Google' in text(page, '[data-order="1"] [data-google-status]') and 'Not sent' in text(page, '[data-order="2"] [data-google-status]'), 'each order shows its Google status')
    st['setup_fail'] = True; page.click('[data-google-step="google-setup"] button'); page.wait_for_timeout(800)
    check('would not create the conversion action' in text(page, '[data-google="1"]') and page.locator('[data-google-action]').count() == 0, 'a Google failure is explained and nothing changes'); st['setup_fail'] = False
    page.click('[data-google-step="google-setup"] button'); page.wait_for_selector('[data-google-action]', timeout=8000)
    c = calls(st, 'POST', r'/stores/1/google-setup'); check(c[-1][2] == {'adAccountId': None, 'makePrimary': False}, f'setup asks for a secondary action on the first account {c[-1][2]}')
    check('AI Marketing - Store purchases' in text(page, '[data-google-action]') and 'secondary' in text(page, '[data-google="1"]').lower(), 'it says what it reports into and that it is secondary')
    check(not page.locator('[data-google-primary]').is_checked(), 'primary is off by default')
    check('twice' in text(page, '[data-google="1"]'), 'the double-counting warning sits next to the primary choice')
    page.click('[data-google="1"] input[type=checkbox] >> nth=0'); page.wait_for_timeout(700)
    c = calls(st, 'PATCH', r'/stores/1/google-sending'); check(len(c) == 1 and c[0][2] == {'sendToGoogle': False}, f'the Google switch sends the choice {c}')
    page.click('[data-google-primary]'); page.wait_for_timeout(800)
    c = calls(st, 'POST', r'/stores/1/google-setup'); check(c[-1][2]['makePrimary'] is True, 'making it primary is an explicit, separate choice')
    check('Google bids on it' in text(page, '[data-google-action]'), 'and is shown once it is on')
    check(noscroll(page), 'no horizontal scroll'); check(not errs, f'no page errors {errs[:2]}'); ctx.close()

    print('Turning reporting on needs a read-and-confirm step, per platform')
    off = conn(send=False, sendToGoogle=False, consent={'meta': None, 'google': None}, google={'adAccountId': 7, 'actionName': 'AI Marketing - Store purchases', 'ready': True, 'primary': False})
    st = {'data': stores_data(connections=[off])}; ctx = setup(b, st); page = ctx.new_page(); errs = []; page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(BASE + '/settings/accounts?view=stores'); page.wait_for_selector('[data-send-switch="meta"]', timeout=12000)
    check(not page.locator('[data-send-switch="meta"] input[type=checkbox]').is_checked() and not page.locator('[data-send-switch="google"] input[type=checkbox]').is_checked(), 'a new connection has both switches off')
    check(page.locator('[data-consent-box]').count() == 0, 'no consent box until someone tries to turn one on')
    page.click('[data-send-switch="meta"] input[type=checkbox]'); page.wait_for_selector('[data-consent-box="meta"]')
    box = text(page, '[data-consent-box="meta"]')
    check(all(w in box for w in ['IP address', 'user agent', 'fbc', 'order total and currency', 'product', 'page address', 'hashed', '30 days', 'lawful basis', 'privacy professional']), f'the box lists what is sent, how long it is kept and who is responsible {box[:90]!r}')
    check('anonymous' not in box.lower().replace('not anonymous', '') and 'only receives the scrambled' not in box, 'it does not claim the data is anonymous')
    check(not calls(st, 'PATCH', r'/stores/1/sending'), 'nothing is sent to the server yet'); check(page.locator('[data-consent-turn-on]').is_disabled(), 'Turn on is disabled until the confirmation is ticked')
    page.click('[data-consent-box="meta"] button:has-text("Cancel")'); check(page.locator('[data-consent-box]').count() == 0 and not calls(st, 'PATCH', r'/stores/1/sending'), 'Cancel changes nothing')
    page.click('[data-send-switch="meta"] input[type=checkbox]'); page.wait_for_selector('[data-consent-box="meta"]'); page.check('[data-consent-box="meta"] [data-consent-confirm]')
    st['consent_refuse'] = True; page.click('[data-consent-turn-on]'); page.wait_for_timeout(800)
    check(page.locator('[data-consent-box="meta"]').count() == 1 and 'Confirm that you have read' in text(page, '[data-store="1"]'), 'if the server refuses, the box stays open and says why'); st['consent_refuse'] = False
    page.click('[data-consent-turn-on]'); page.wait_for_selector('[data-consent-when]', timeout=8000)
    c = calls(st, 'PATCH', r'/stores/1/sending'); check(c[-1][2] == {'sendToMeta': True, 'confirmed': True}, f'turning on sends the confirmation {c[-1][2]}')
    check(page.locator('[data-consent-box]').count() == 0 and page.locator('[data-send-switch="meta"] input[type=checkbox]').is_checked(), 'the box closes and the switch is on')
    check('Turned on 13 Dec 2026' in text(page, '[data-send-switch="meta"]'), 'the date it was turned on is shown')
    n = len(calls(st, 'PATCH', r'/stores/1/sending')); page.click('[data-send-switch="meta"] input[type=checkbox]'); page.wait_for_timeout(700)
    c = calls(st, 'PATCH', r'/stores/1/sending'); check(len(c) == n + 1 and c[-1][2] == {'sendToMeta': False}, f'turning off is one click with no confirmation {c[-1][2]}')
    page.click('[data-send-switch="google"] input[type=checkbox]'); page.wait_for_selector('[data-consent-box="google"]')
    gbox = text(page, '[data-consent-box="google"]'); check(all(w in gbox for w in ['gclid', 'order total and currency', 'hashed', 'Only orders that came from a Google ad click']), 'the Google box lists what Google gets')
    check(page.locator('[data-consent-box="meta"]').count() == 0, 'each platform has its own box'); page.check('[data-consent-box="google"] [data-consent-confirm]'); page.click('[data-consent-turn-on]'); page.wait_for_timeout(800)
    c = calls(st, 'PATCH', r'/stores/1/google-sending'); check(c[-1][2] == {'sendToGoogle': True, 'confirmed': True}, f'Google turning on sends the confirmation {c[-1][2]}')
    sh = text(page, '#store-sharing'); check('What is shared' in text(page, '#stores-panel') and 'not anonymous' in sh and 'gclid' in sh and 'fbc' in sh and 'privacy policy' in sh, 'the notice at the bottom covers both platforms')
    check(noscroll(page), 'no horizontal scroll'); check(not errs, f'no page errors {errs[:2]}'); ctx.close()

    print('Google: not connected, several accounts, editor, viewer')
    st = {'data': stores_data(googleAccounts=[])}; ctx = setup(b, st); page = ctx.new_page(); page.goto(BASE + '/settings/accounts?view=stores'); page.wait_for_selector('[data-google-step="google-account"]', timeout=12000)
    check('Connect your Google Ads account' in text(page, '[data-google-step]') and 'platform=google' in page.get_attribute('[data-google-step] a', 'href'), 'no Google account: it says to connect one, with a link'); ctx.close()
    st = {'data': stores_data(googleAccounts=[{'id': 7, 'name': 'G Acct', 'customerId': '1'}, {'id': 8, 'name': 'Second account', 'customerId': '2'}])}; ctx = setup(b, st); page = ctx.new_page(); page.goto(BASE + '/settings/accounts?view=stores'); page.wait_for_selector('[data-google-step="google-setup"]', timeout=12000)
    page.select_option('[data-google-step] select', '8'); page.click('[data-google-step="google-setup"] button'); page.wait_for_selector('[data-google-action]', timeout=8000)
    check(calls(st, 'POST', r'google-setup')[-1][2]['adAccountId'] == 8, 'with several accounts the chosen one is used'); ctx.close()
    ready = {'adAccountId': 7, 'actionName': 'AI Marketing - Store purchases', 'ready': True, 'primary': False}
    st = {'data': stores_data(connections=[conn(google=ready)]), 'role': 'editor'}; ctx = setup(b, st); page = ctx.new_page(); page.goto(BASE + '/settings/accounts?view=stores'); page.wait_for_selector('[data-google-action]', timeout=12000)
    check(page.locator('[data-google="1"] input[type=checkbox]').count() == 1 and page.locator('[data-google-primary]').count() == 0, 'an editor can switch Google sending but not change what Google bids on'); ctx.close()
    st = {'data': stores_data(), 'role': 'editor'}; ctx = setup(b, st); page = ctx.new_page(); page.goto(BASE + '/settings/accounts?view=stores'); page.wait_for_selector('[data-google-step="google-setup"]', timeout=12000)
    check(page.locator('[data-google-step] button').count() == 0 and 'workspace owner' in text(page, '[data-google-step]'), 'an editor is told to ask the owner to set up Google'); ctx.close()
    st = {'data': stores_data(connections=[conn(google=ready)]), 'role': 'viewer'}; ctx = setup(b, st); page = ctx.new_page(); page.goto(BASE + '/settings/accounts?view=stores'); page.wait_for_selector('[data-google-action]', timeout=12000)
    check(page.locator('[data-google="1"] input[type=checkbox]').count() == 0, 'a viewer sees Google status but has no controls'); ctx.close()

    print('Coming back with a problem')
    st = {'data': stores_data(connections=[], recentOrders=[])}; ctx = setup(b, st); page = ctx.new_page()
    page.goto(BASE + '/settings/accounts?view=stores&error=' + 'This%20store%20is%20already%20connected%20to%20another%20workspace.'); page.wait_for_selector('#stores-banner', timeout=12000)
    check(page.get_attribute('#stores-banner', 'data-error') == '1' and 'another workspace' in text(page, '#stores-banner'), 'the reason is shown'); ctx.close()

    print('Meta is not ready yet')
    for meta, word in (({'hasAdAccount': False, 'hasPixel': False}, 'Connect your Meta ad account'), ({'hasAdAccount': True, 'hasPixel': False}, 'Choose the Pixel')):
        st = {'data': stores_data(meta=meta)}; ctx = setup(b, st); page = ctx.new_page(); page.goto(BASE + '/settings/accounts?view=stores'); page.wait_for_selector('#meta-steps', timeout=12000)
        check(word in text(page, '#meta-steps') and 'Nothing is lost' in text(page, '#meta-steps'), f'it says what to do: {word}'); check('/ads/campaigns' in page.get_attribute('#meta-steps a', 'href'), 'and links to where'); ctx.close()

    print('A viewer, a store type that is not switched on, and a load failure')
    st = {'data': stores_data(), 'role': 'viewer'}; ctx = setup(b, st); page = ctx.new_page(); page.goto(BASE + '/settings/accounts?view=stores'); page.wait_for_selector('[data-store="1"]', timeout=12000); page.wait_for_timeout(400)
    check(page.locator('#connect-store').count() == 0 and page.locator('[data-store="1"] input[type=checkbox]').count() == 0 and 'Disconnect' not in text(page, '[data-store="1"]') and page.locator('[data-google-step] button').count() == 0, 'a viewer can look but not change'); check('Only people who can edit' in text(page, '#stores-panel'), 'and is told why'); ctx.close()
    st = {'data': stores_data(providers=[{'provider': 'shopify', 'label': 'Shopify', 'available': False}], connections=[], recentOrders=[])}; ctx = setup(b, st); page = ctx.new_page(); page.goto(BASE + '/settings/accounts?view=stores'); page.wait_for_selector('#not-available', timeout=12000)
    check(page.locator('#connect-store').count() == 0, 'no connect box when the store type is not set up'); ctx.close()
    st = {'fail': True, 'data': stores_data()}; ctx = setup(b, st); page = ctx.new_page(); page.goto(BASE + '/settings/accounts?view=stores'); page.wait_for_selector('#your-stores', timeout=12000); page.wait_for_timeout(1500)
    check(page.locator('[data-store]').count() == 0 and page.locator('#stores-panel').count() == 1, 'a failure shows an error in its own block and the page still works'); ctx.close()

    print('The overview lists the store too')
    st = {'data': stores_data()}; ctx = setup(b, st); page = ctx.new_page(); page.goto(BASE + '/settings/accounts'); page.wait_for_selector('#store-accounts [data-account^="store:"]', timeout=12000)
    check('mystore.myshopify.com' in text(page, '#store-accounts') and 'Sending purchases to Meta' in text(page, '#store-accounts'), 'a connected store appears on the overview and says where its sales go')
    check('view=stores' in page.get_attribute('#store-accounts a', 'href'), 'and opens the store view'); ctx.close()
    st = {'data': stores_data(connections=[], recentOrders=[])}; ctx = setup(b, st); page = ctx.new_page(); page.goto(BASE + '/settings/accounts'); page.wait_for_selector('#store-accounts [data-account="store"]', timeout=12000)
    check('Connect' in text(page, '#store-accounts'), 'no store offers Connect'); ctx.close()

    print('Which Meta ad account and Pixel a store reports to')
    st = {'data': stores_data()}; ctx = setup(b, st); page = ctx.new_page(); page.goto(BASE + '/settings/accounts?view=stores'); page.wait_for_selector('[data-meta-block="1"]', timeout=12000)
    check(page.get_attribute('[data-meta-block="1"]', 'data-meta-status') == 'ready' and 'Shop pixel' in text(page, '[data-meta-line]') and 'Brand A' in text(page, '[data-meta-line]'), f'a set-up store says where it reports ({text(page, "[data-meta-line]")!r})')
    check(page.locator('[data-meta-block="1"] select').count() == 0, 'no pickers while it is set up')
    page.locator('[data-meta-block="1"] button:has-text("Change")').click(); page.wait_for_timeout(300)
    check(page.locator('[data-meta-block="1"] select').count() == 2, 'Change opens the account and Pixel pickers'); ctx.close()
    unset = stores_data(connections=[conn(meta={'adAccountId': None, 'pixelId': None, 'pixelName': None, 'ready': False})])
    st = {'data': unset}; ctx = setup(b, st); page = ctx.new_page(); page.goto(BASE + '/settings/accounts?view=stores'); page.wait_for_selector('[data-meta-block="1"]', timeout=12000)
    check(page.get_attribute('[data-meta-block="1"]', 'data-meta-status') == 'choose' and 'Not set up' in text(page, '[data-meta-line]') and 'orders wait' in text(page, '[data-meta-line]'), 'an unset store says it is not set up and that orders wait')
    check(page.locator('[data-meta-block="1"] button:has-text("Save")').is_disabled(), 'Save is off until an account and a Pixel are chosen')
    page.locator('select[aria-label="Meta ad account"]').select_option('4'); page.wait_for_timeout(700)
    check(page.locator('select[aria-label="Meta Pixel"] option').count() == 3, 'the Pixels Meta lists for the chosen account appear')
    page.locator('select[aria-label="Meta Pixel"]').select_option('111111'); page.locator('[data-meta-block="1"] button:has-text("Save")').click(); page.wait_for_timeout(800)
    hit = calls(st, 'POST', r'/stores/1/meta-setup$')
    check(len(hit) == 1 and hit[0][2] == {'adAccountId': 4, 'pixelId': '111111'}, f'the choice goes to the store\'s endpoint {hit[:1]}')
    check(page.get_attribute('[data-meta-block="1"]', 'data-meta-status') == 'ready', 'after saving it shows as set up'); ctx.close()
    st = {'data': unset, 'meta_fail': True}; unset['connections'][0]['meta'] = {'adAccountId': None, 'pixelId': None, 'pixelName': None, 'ready': False}
    ctx = setup(b, st); page = ctx.new_page(); page.goto(BASE + '/settings/accounts?view=stores'); page.wait_for_selector('[data-meta-block="1"]', timeout=12000)
    page.locator('select[aria-label="Meta ad account"]').select_option('3'); page.wait_for_timeout(600); page.locator('select[aria-label="Meta Pixel"]').select_option('222222'); page.locator('[data-meta-block="1"] button:has-text("Save")').click(); page.wait_for_timeout(700)
    check('does not belong' in text(page, '[data-meta-block="1"]'), 'a refusal is shown in words'); ctx.close()
    gone = stores_data(connections=[conn(meta={'adAccountId': 9, 'pixelId': '111111', 'pixelName': 'Shop pixel', 'ready': False})])
    st = {'data': gone}; ctx = setup(b, st); page = ctx.new_page(); page.goto(BASE + '/settings/accounts?view=stores'); page.wait_for_selector('[data-meta-block="1"]', timeout=12000)
    check(page.get_attribute('[data-meta-block="1"]', 'data-meta-status') == 'account-gone' and 'no longer connected' in text(page, '[data-meta-line]'), 'a store whose chosen account was disconnected says so'); ctx.close()
    st = {'data': stores_data(connections=[conn(meta={'adAccountId': None, 'pixelId': None, 'pixelName': None, 'ready': False})]), 'role': 'viewer'}; ctx = setup(b, st); page = ctx.new_page(); page.goto(BASE + '/settings/accounts?view=stores'); page.wait_for_selector('[data-meta-block="1"]', timeout=12000)
    check(page.locator('[data-meta-block="1"] select').count() == 0 and 'Ask someone who can edit' in text(page, '[data-meta-block="1"]'), 'a viewer sees it but cannot choose'); ctx.close()
    st = {'data': stores_data(connections=[conn(meta={'adAccountId': None, 'pixelId': None, 'pixelName': None, 'ready': False})], metaAccounts=[])}; ctx = setup(b, st); page = ctx.new_page(); page.goto(BASE + '/settings/accounts?view=stores'); page.wait_for_selector('[data-meta-block="1"]', timeout=12000)
    check(page.get_attribute('[data-meta-block="1"]', 'data-meta-status') == 'no-account' and 'Connect your Meta ad account' in text(page, '[data-meta-block="1"]'), 'with no ad account it points to connecting one'); ctx.close()
    print('Privacy requests passed on by the store platform')
    PRIV = [{'id': 5, 'kind': 'data_request', 'shopDomain': 'mystore.myshopify.com', 'status': 'open', 'orderCount': 2, 'summary': 'Data held for 2 orders.', 'receivedAt': '2026-12-10T00:00:00Z', 'dueAt': '2027-01-09T00:00:00Z', 'completedAt': None, 'hasData': True},
            {'id': 4, 'kind': 'customer_redact', 'shopDomain': 'mystore.myshopify.com', 'status': 'done', 'orderCount': 1, 'summary': 'Erased the personal details of 1 order.', 'receivedAt': '2026-12-08T00:00:00Z', 'dueAt': '2027-01-07T00:00:00Z', 'completedAt': '2026-12-08T00:00:00Z', 'hasData': False}]
    st = {'data': stores_data(), 'privacy': PRIV}; ctx = setup(b, st); page = ctx.new_page(); page.goto(BASE + '/settings/accounts?view=stores'); page.wait_for_selector('#privacy-requests', timeout=12000)
    t = text(page, '#privacy-requests')
    check('A shopper asked for their data' in t and 'asked for their data to be erased' in t, 'both requests are listed in plain words')
    check('Download what we hold' in text(page, '[data-privacy="5"]') and 'within' in text(page, '[data-privacy="5"]'), 'an open data request tells the owner what to do and by when')
    check('Done.' in text(page, '[data-privacy="4"]') and page.locator('[data-privacy="4"] button').count() == 0, 'an erasure is reported done, with nothing to do')
    with page.expect_download() as dl: page.locator('[data-privacy="5"] button:has-text("Download the data")').click()
    check(dl.value.suggested_filename == 'shopper-data-5.json', f'the data is saved as a file ({dl.value.suggested_filename})')
    check(len(calls(st, 'GET', r'/stores/privacy-requests/5/data$')) == 1, 'it asks the data endpoint of that request'); page.wait_for_timeout(500)
    check(noscroll(page), 'no horizontal scroll'); ctx.close()
    st = {'data': stores_data(), 'privacy': PRIV, 'role': 'admin'}; ctx = setup(b, st); page = ctx.new_page(); page.goto(BASE + '/settings/accounts?view=stores'); page.wait_for_selector('#stores-panel', timeout=12000); page.wait_for_timeout(800)
    check(page.locator('#privacy-requests').count() == 0, 'only the owner sees the privacy requests'); ctx.close()
    st = {'data': stores_data(), 'privacy': []}; ctx = setup(b, st); page = ctx.new_page(); page.goto(BASE + '/settings/accounts?view=stores'); page.wait_for_selector('#stores-panel', timeout=12000); page.wait_for_timeout(800)
    check(page.locator('#privacy-requests').count() == 0, 'nothing is shown when there are no requests'); ctx.close()
    print('What is promised, and why an order was not sent')
    NOCLICK = 'No Google ad click came with this order, so Google cannot credit an ad for it.'
    reasons = [{'target': 'google', 'status': 'skipped', 'count': 12, 'note': NOCLICK}, {'target': 'meta', 'status': 'waiting', 'count': 1, 'note': 'Waiting for a connected Meta ad account with a Pixel chosen.'}]
    o2 = order(2, 'sent'); o2['googleNote'] = NOCLICK
    st = {'data': stores_data(connections=[conn(reasons=reasons)], recentOrders=[order(1), o2])}; ctx = setup(b, st); page = ctx.new_page(); errs = []; page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(BASE + '/settings/accounts?view=stores'); page.wait_for_selector('#stores-panel', timeout=12000); page.wait_for_selector('[data-store="1"]')
    intro = text(page, '#stores-intro'); check('every real sale' not in intro and 'every sale' not in intro, 'it no longer says every sale is reported')
    check('Meta needs a Pixel' in intro and 'came from a Google ad click' in intro and 'other sales are not sent to Google' in intro, f'it says what each platform needs ({intro[:90]!r})')
    check('12 orders not sent for Google: No Google ad click came with this order' in text(page, '[data-reasons]'), f'the store lists why orders were not sent ({text(page, "[data-reasons]")[:140]!r})')
    check('1 order waiting for Meta: Waiting for a connected Meta ad account' in text(page, '[data-reasons]'), 'a waiting reason is listed too')
    check(NOCLICK in text(page, '[data-order="2"] [data-google-status]'), 'the order row shows why Google did not get it (it used to be hidden)')
    check('click id' in text(page, '#google-explainer'), 'the Google note says the click id and conversion action are needed')
    check(not errs, f'no page errors {errs[:2]}'); ctx.close()
    st = {'data': stores_data(connections=[conn(reasons=[])], recentOrders=[order(1)])}; ctx = setup(b, st); page = ctx.new_page(); page.goto(BASE + '/settings/accounts?view=stores'); page.wait_for_selector('[data-store="1"]')
    check(page.locator('[data-reasons]').count() == 0, 'a store with nothing wrong shows no reasons box'); ctx.close()
    b.close()
print(f'\n{checks} checks, {len(fails)} failed')
