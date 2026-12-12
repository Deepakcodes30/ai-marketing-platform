# Browser checks for the destination link on Meta and Google ads (generate forms and every ad in review). Run against `next start -p 3100`; the API is mocked.
import sys, json, re
from playwright.sync_api import sync_playwright
_here = __file__; __file__ = _here.replace('destinationlink_e2e.py', 'create_e2e.py')
src = open(__file__).read().split("\nwith sync_playwright() as p:\n")[0]
exec(src); __file__ = _here  # BASE, check, mock, noscroll, text, fails, checks, CORS

IMG = 'data:image/gif;base64,R0lGODlhAQABAIAAAAUEBAAAACwAAAAAAQABAAACAkQBADs='
PRODUCTS = {'products': [{'id': 1, 'name': 'Blue bag', 'url': 'https://brand.example.com/products/blue-bag', 'images': ['x']}, {'id': 2, 'name': 'No page', 'images': ['y']}]}
def ad(i, url=None): return {'id': i, 'name': f'A{i}', 'headline': f'Head {i}', 'primaryText': 'p', 'description': 'd', 'ctaType': 'LEARN_MORE', 'creativeSourceType': 'creative', 'creativeSourceId': 2, 'creativeImageUrl': IMG, 'creativeSelection': None, 'destinationUrl': url}
def meta_draft(status='draft', urls=(None, 'https://brand.example.com/products/blue-bag')):
    return {'id': 77, 'name': 'Meta draft', 'status': status, 'objective': 'OUTCOME_TRAFFIC', 'adAccount': {'name': 'Acct'}, 'page': {'accountName': 'Pg'}, 'budgetType': 'DAILY', 'budgetAmount': 20, 'budgetStrategy': 'ABO', 'currency': 'USD', 'endDate': '2030-01-01',
            'adSets': [{'id': 5, 'name': 'Cold', 'budgetAmount': 20, 'allocationPercent': 100, 'targeting': {}, 'placement': 'AUTOMATIC', 'ads': [ad(9, urls[0]), ad(10, urls[1])]}]}
def google_draft(channel='SEARCH'):
    d = {'id': 88, 'name': 'Google draft', 'status': 'draft', 'advertisingChannelType': channel, 'adAccount': {'name': 'G Acct'}, 'dailyBudget': 500, 'currency': 'INR', 'endDate': '2030-01-01', 'containsEuPoliticalAdvertising': False, 'adGroups': [], 'assetGroups': []}
    if channel == 'SEARCH': d['adGroups'] = [{'id': 3, 'name': 'Bags', 'keywords': [{'text': 'blue bag', 'matchType': 'PHRASE'}], 'landingPageReason': 'Matched the page to the search.', 'ads': [{'id': 31, 'headlines': ['H1', 'H2', 'H3'], 'descriptions': ['D1 here', 'D2 here'], 'finalUrl': 'https://brand.example.com/', 'path1': None}]}]
    else: d['assetGroups'] = [{'id': 41, 'name': 'PMax group', 'finalUrl': 'https://brand.example.com/', 'businessName': 'Brand', 'headlines': ['a', 'b', 'c'], 'longHeadlines': ['long one'], 'descriptions': ['d1', 'd2'], 'landscapeImages': [], 'squareImages': []}]
    return d

def setup(b, state):
    ctx = b.new_context(viewport={'width': 1280, 'height': 900}, bypass_csp=True); mock(ctx, {}); state.setdefault('calls', [])
    def ok(route, data, status=200): route.fulfill(status=status, content_type='application/json', body=json.dumps({'success': True, 'data': data}), headers=CORS)
    def err(route, msg): route.fulfill(status=400, content_type='application/json', body=json.dumps({'success': False, 'error': {'code': 'VALIDATION_ERROR', 'message': msg}}), headers=CORS)
    def h(route):
        r = route.request; path = re.sub(r'^.*?/api/v1', '', r.url.split('?')[0]); m = r.method
        if m == 'OPTIONS': return route.fulfill(status=204, headers={**CORS, 'access-control-allow-headers': '*', 'access-control-allow-methods': '*'})
        if not path.startswith('/organizations/1'): return route.fallback()
        sub = path[len('/organizations/1'):]
        if m != 'GET': state['calls'].append((m, sub, json.loads(r.post_data) if r.post_data else None))
        if sub == '' and m == 'GET': return ok(route, {'organization': {'id': 1, 'name': 'Acme', 'role': state.get('role', 'owner'), 'website': 'https://brand.example.com'}})
        if sub == '/products': return ok(route, PRODUCTS)
        if sub == '/brand-profile' or sub.startswith('/brand-profile'): return ok(route, {'brandProfile': {'website': 'https://brand.example.com'}})
        if sub == '/campaign-drafts' and m == 'GET': return ok(route, {'drafts': [state['meta']]})
        if sub == '/google-campaign-drafts' and m == 'GET': return ok(route, {'drafts': [state['google']]})
        mm = re.match(r'^/campaign-drafts/ads/(\d+)/destination$', sub)
        if mm and m == 'PATCH':
            body = json.loads(r.post_data)
            if state.get('reject'): return err(route, 'That address only works on your own computer, so people could not open it. Use your live website address.')
            for s in state['meta']['adSets']:
                for a in s['ads']:
                    if str(a['id']) == mm.group(1): a['destinationUrl'] = body['destinationUrl'] or None
            return ok(route, {'ad': {'id': int(mm.group(1))}})
        mm = re.match(r'^/google-campaign-drafts/ads/(\d+)/final-url$', sub)
        if mm and m == 'PATCH':
            body = json.loads(r.post_data); state['google']['adGroups'][0]['ads'][0]['finalUrl'] = body['finalUrl'] or 'https://brand.example.com/'
            return ok(route, {'draft': state['google']})
        mm = re.match(r'^/google-campaign-drafts/asset-groups/(\d+)$', sub)
        if mm and m == 'PATCH':
            body = json.loads(r.post_data)
            if 'finalUrl' in body: state['google']['assetGroups'][0]['finalUrl'] = body['finalUrl'] or 'https://brand.example.com/'
            return ok(route, {'draft': state['google']})
        if sub in ('/campaign-drafts/generate', '/google-campaign-drafts/generate') and m == 'POST': return ok(route, {'draft': state['meta'] if 'google' not in sub else state['google']}, 201)
        route.fallback()
    ctx.route('**/api/v1/**', h); return ctx

def sent(state, method, pattern):
    return [c for c in state['calls'] if c[0] == method and re.search(pattern, c[1])]

with sync_playwright() as p:
    b = p.chromium.launch()
    print('Meta: every ad shows where it goes, and can be changed')
    st = {'meta': meta_draft(), 'google': google_draft()}; ctx = setup(b, st); page = ctx.new_page(); errs = []; page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(BASE + '/ads/campaigns?view=drafts&platform=meta'); page.wait_for_selector('[data-ad-link="meta-9"]', timeout=12000)
    t9 = text(page, '[data-ad-link="meta-9"]'); t10 = text(page, '[data-ad-link="meta-10"]')
    check('brand.example.com' in t9 and 'your business website' in t9, f'an ad with no link says it uses the business website {t9!r}')
    check('brand.example.com/products/blue-bag' in t10 and 'your business website' not in t10, f'an ad with its own link shows it {t10!r}')
    page.click('[data-ad-link="meta-9"] [data-ad-link-change]'); page.wait_for_selector('[data-ad-link="meta-9"] [data-ad-link-input]')
    check(page.locator('[data-ad-link="meta-9"] [data-ad-link-reset]').count() == 0, 'no "use website" button when it already uses the website')
    page.fill('[data-ad-link="meta-9"] [data-ad-link-input]', 'javascript:alert(1)'); page.wait_for_timeout(150)
    check('http' in text(page, '[data-ad-link="meta-9"] [data-link-problem]') and page.locator('[data-ad-link="meta-9"] [data-ad-link-save]').is_disabled(), 'a bad link is explained as you type and cannot be saved')
    page.fill('[data-ad-link="meta-9"] [data-ad-link-input]', 'brand.example.com/products/green-hat'); page.wait_for_timeout(150)
    check(page.locator('[data-ad-link="meta-9"] [data-link-problem]').count() == 0, 'a good link clears the message')
    page.click('[data-ad-link="meta-9"] [data-ad-link-save]'); page.wait_for_timeout(900)
    c = sent(st, 'PATCH', r'/campaign-drafts/ads/9/destination')
    check(len(c) == 1 and c[0][2] == {'destinationUrl': 'https://brand.example.com/products/green-hat'}, f'the cleaned link is sent for that one ad {c}')
    check('green-hat' in text(page, '[data-ad-link="meta-9"]') and 'your business website' not in text(page, '[data-ad-link="meta-9"]'), 'the ad now shows its own link')
    check('blue-bag' in text(page, '[data-ad-link="meta-10"]') and not sent(st, 'PATCH', r'/ads/10/'), 'the other ad is untouched')
    page.click('[data-ad-link="meta-10"] [data-ad-link-change]'); page.click('[data-ad-link="meta-10"] [data-ad-link-reset]'); page.wait_for_timeout(900)
    c = sent(st, 'PATCH', r'/ads/10/destination'); check(len(c) == 1 and c[0][2] == {'destinationUrl': ''}, f'"Use your business website" sends a blank, which the server reads as the default {c}')
    check('your business website' in text(page, '[data-ad-link="meta-10"]'), 'and the ad goes back to the website')
    st['reject'] = True; page.click('[data-ad-link="meta-9"] [data-ad-link-change]'); page.fill('[data-ad-link="meta-9"] [data-ad-link-input]', 'brand.example.com/x'); page.click('[data-ad-link="meta-9"] [data-ad-link-save]'); page.wait_for_timeout(800)
    check('only works on your own computer' in text(page, '[data-ad-link="meta-9"]') and page.locator('[data-ad-link="meta-9"] [data-ad-link-input]').count() == 1, 'a server refusal is shown and the box stays open'); st['reject'] = False
    check(noscroll(page), 'no horizontal scroll'); check(not errs, f'no page errors {errs[:2]}'); ctx.close()

    print('Meta: nothing to change once approved, or for a viewer')
    st = {'meta': meta_draft('created'), 'google': google_draft()}; ctx = setup(b, st); page = ctx.new_page(); page.goto(BASE + '/ads/campaigns?view=drafts&platform=meta'); page.wait_for_selector('[data-ad-link="meta-9"]', timeout=12000)
    check(page.locator('[data-ad-link-change]').count() == 0 and 'brand.example.com' in text(page, '[data-ad-link="meta-9"]'), 'an approved campaign shows the link but cannot change it'); ctx.close()

    st = {'meta': meta_draft(), 'google': google_draft('SEARCH'), 'role': 'viewer'}; ctx = setup(b, st); page = ctx.new_page(); page.goto(BASE + '/ads/campaigns?view=drafts&platform=meta'); page.wait_for_selector('[data-ad-link="meta-9"]', timeout=12000); page.wait_for_timeout(500)
    check(page.locator('[data-ad-link-change]').count() == 0 and 'brand.example.com' in text(page, '[data-ad-link="meta-9"]'), 'a viewer sees where each ad goes but has no Change link (Meta)')
    page.goto(BASE + '/ads/campaigns?view=drafts&platform=google'); page.wait_for_selector('[data-ad-link="google-31"]', timeout=12000); page.wait_for_timeout(500)
    check(page.locator('[data-ad-link-change]').count() == 0, 'nor on a Google ad'); ctx.close()

    print('Meta: the generate form')
    st = {'meta': meta_draft(), 'google': google_draft()}; ctx = setup(b, st); page = ctx.new_page(); page.goto(BASE + '/ads/campaigns?view=drafts&platform=meta'); page.wait_for_selector('#metaDestinationUrl', timeout=12000)
    check('brand.example.com' in page.get_attribute('#metaDestinationUrl', 'placeholder'), 'the box says what happens when it is left empty')
    check(page.locator('#metaDestinationUrl-products option').count() == 1, 'the person\'s product pages are offered (only the one that has a page)')
    page.fill('#metaDestinationUrl', 'http://localhost:3000/x'); page.wait_for_timeout(150)
    check('own computer' in text(page, '[data-link-problem]'), 'a bad link is explained in the form'); check(page.locator('form button[type=submit]').first.is_disabled(), 'and Generate stays off')
    ctx.close()

    print('Google: Search ad groups and Performance Max asset groups')
    st = {'meta': meta_draft(), 'google': google_draft('SEARCH')}; ctx = setup(b, st); page = ctx.new_page(); errs = []; page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(BASE + '/ads/campaigns?view=drafts&platform=google'); page.wait_for_selector('[data-ad-link="google-31"]', timeout=12000)
    check('Matched the page to the search.' in text(page, 'main'), 'why that page was picked is still shown')
    page.click('[data-ad-link="google-31"] [data-ad-link-change]'); page.fill('[data-ad-link="google-31"] [data-ad-link-input]', 'brand.example.com/products/blue-bag'); page.click('[data-ad-link="google-31"] [data-ad-link-save]'); page.wait_for_timeout(900)
    c = sent(st, 'PATCH', r'/google-campaign-drafts/ads/31/final-url'); check(len(c) == 1 and c[0][2] == {'finalUrl': 'https://brand.example.com/products/blue-bag'}, f'the Search ad\'s link is sent {c}')
    check('blue-bag' in text(page, '[data-ad-link="google-31"]'), 'and shown')
    check(noscroll(page), 'no horizontal scroll'); check(not errs, f'no page errors {errs[:2]}'); ctx.close()
    st = {'meta': meta_draft(), 'google': google_draft('PERFORMANCE_MAX')}; ctx = setup(b, st); page = ctx.new_page(); page.goto(BASE + '/ads/campaigns?view=drafts&platform=google'); page.wait_for_selector('[data-ad-link="pmax-41"]', timeout=12000)
    page.click('[data-ad-link="pmax-41"] [data-ad-link-change]'); page.fill('[data-ad-link="pmax-41"] [data-ad-link-input]', 'brand.example.com/collections/bags'); page.click('[data-ad-link="pmax-41"] [data-ad-link-save]'); page.wait_for_timeout(900)
    c = sent(st, 'PATCH', r'/asset-groups/41$'); check(len(c) == 1 and c[0][2] == {'finalUrl': 'https://brand.example.com/collections/bags'}, f'only the link is sent for the asset group {c}'); check('collections/bags' in text(page, '[data-ad-link="pmax-41"]'), 'and shown'); ctx.close()

    print('Google: the generate form')
    st = {'meta': meta_draft(), 'google': google_draft()}; ctx = setup(b, st); page = ctx.new_page(); page.goto(BASE + '/ads/campaigns?view=drafts&platform=google'); page.wait_for_selector('#finalUrl', timeout=12000)
    check('best page of your website' in text(page, 'form'), 'the form says what an empty box does'); page.fill('#finalUrl', 'ftp://x.com'); page.wait_for_timeout(150)
    check('http' in text(page, '[data-link-problem]') and page.locator('form button[type=submit]').first.is_disabled(), 'a bad link is explained and blocks Generate')
    page.fill('#finalUrl', 'brand.example.com/products/blue-bag'); page.wait_for_timeout(150); check(page.locator('[data-link-problem]').count() == 0, 'a good link clears it')
    check(noscroll(page), 'no horizontal scroll'); ctx.close()

    print('a phone')
    st = {'meta': meta_draft(), 'google': google_draft()}; ctx = setup(b, st); page = ctx.new_page(); page.set_viewport_size({'width': 375, 'height': 800}); page.goto(BASE + '/ads/campaigns?view=drafts&platform=meta'); page.wait_for_selector('[data-ad-link="meta-9"]', timeout=12000)
    page.click('[data-ad-link="meta-10"] [data-ad-link-change]'); check(noscroll(page), 'no horizontal scroll on a phone, with the editor open'); ctx.close()
    b.close()
print(f'\n{checks} checks, {len(fails)} failed'); sys.exit(1 if fails else 0)
