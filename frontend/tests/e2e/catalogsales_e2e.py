# Browser checks for catalog sales: the Meta catalog panel on a sales draft and the Google product-feed panel on a Performance Max draft. Run against `next start -p 3100`; the API is mocked.
import sys, json, re
from playwright.sync_api import sync_playwright
_here = __file__; __file__ = _here.replace('catalogsales_e2e.py', 'create_e2e.py')
src = open(__file__).read().split("\nwith sync_playwright() as p:\n")[0]
exec(src); __file__ = _here  # BASE, check, mock, noscroll, text, fails, checks, CORS

IMG = 'data:image/gif;base64,R0lGODlhAQABAIAAAAUEBAAAACwAAAAAAQABAAACAkQBADs='
CATALOGS = [{'id': 'cat1', 'name': 'Shop catalog', 'productCount': 40, 'productSets': [{'id': 'set_all', 'name': 'All products', 'productCount': 40}, {'id': 'set_bags', 'name': 'Bags', 'productCount': 12}]},
            {'id': 'cat2', 'name': 'Outlet', 'productCount': 5, 'productSets': [{'id': 'set_out', 'name': 'Outlet items', 'productCount': 5}]}]
REASON = {'source': 'ai', 'lines': ['Promoting products from the catalog "Shop catalog" (40 products).', 'The AI chose the product set "Bags" (12 products) for this goal.'], 'aiWhy': 'The goal is backpacks.'}
def ad(i): return {'id': i, 'name': f'A{i}', 'headline': f'Head {i}', 'primaryText': 'p', 'description': 'd', 'ctaType': 'SHOP_NOW', 'creativeSourceType': 'creative', 'creativeSourceId': 2, 'creativeImageUrl': IMG, 'creativeSelection': None, 'destinationUrl': None}
def meta_draft(objective='OUTCOME_SALES', status='draft', catalog=True, special='NONE'):
    d = {'id': 77, 'name': 'Meta draft', 'status': status, 'objective': objective, 'adAccountId': 3, 'adAccount': {'name': 'Acct'}, 'page': {'accountName': 'Pg'}, 'budgetType': 'DAILY', 'budgetAmount': 20, 'budgetStrategy': 'ABO', 'currency': 'INR', 'endDate': '2030-01-01', 'specialAdCategory': special,
         'bidStrategy': 'HIGHEST_VOLUME', 'languages': None, 'catalogId': None, 'catalogName': None, 'productSetId': None, 'productSetName': None, 'catalogReason': None,
         'adSets': [{'id': 5, 'name': 'Cold', 'budgetAmount': 20, 'allocationPercent': 100, 'targeting': {}, 'placement': 'AUTOMATIC', 'optimizationGoal': 'OFFSITE_CONVERSIONS', 'ads': [ad(9)]}]}
    if catalog: d.update({'catalogId': 'cat1', 'catalogName': 'Shop catalog', 'productSetId': 'set_bags', 'productSetName': 'Bags', 'catalogReason': REASON})
    return d
def google_draft(merchant=True, channel='PERFORMANCE_MAX'):
    d = {'id': 88, 'name': 'Google draft', 'status': 'draft', 'advertisingChannelType': channel, 'adAccountId': 4, 'adAccount': {'name': 'G Acct'}, 'dailyBudget': 500, 'currency': 'INR', 'endDate': '2030-01-01', 'containsEuPoliticalAdvertising': False, 'adGroups': [], 'merchantId': None, 'merchantName': None, 'feedLabel': None, 'retailReason': None,
         'assetGroups': [{'id': 41, 'name': 'PMax group', 'finalUrl': 'https://brand.example.com/', 'businessName': 'Brand', 'headlines': ['a', 'b', 'c'], 'longHeadlines': ['long one'], 'descriptions': ['d1', 'd2'], 'landscapeImages': [], 'squareImages': []}]}
    if merchant: d.update({'merchantId': '5551234', 'feedLabel': 'IN', 'retailReason': {'source': 'rules', 'lines': ['The campaign advertises the products of the Merchant Center (account 5551234).', 'It is the only Merchant Center linked to this Google Ads account.']}})
    return d

def setup(b, state, vp=(1280, 900)):
    ctx = b.new_context(viewport={'width': vp[0], 'height': vp[1]}, bypass_csp=True); mock(ctx, {}); state.setdefault('calls', [])
    def ok(route, data, status=200): route.fulfill(status=status, content_type='application/json', body=json.dumps({'success': True, 'data': data}), headers=CORS)
    def err(route, msg, status=400): route.fulfill(status=status, content_type='application/json', body=json.dumps({'success': False, 'error': {'code': 'VALIDATION_ERROR', 'message': msg}}), headers=CORS)
    def h(route):
        r = route.request; path = re.sub(r'^.*?/api/v1', '', r.url.split('?')[0]); m = r.method
        if m == 'OPTIONS': return route.fulfill(status=204, headers={**CORS, 'access-control-allow-headers': '*', 'access-control-allow-methods': '*'})
        if not path.startswith('/organizations/1'): return route.fallback()
        sub = path[len('/organizations/1'):]
        if m != 'GET': state['calls'].append((m, sub, json.loads(r.post_data) if r.post_data else None))
        if sub == '' and m == 'GET': return ok(route, {'organization': {'id': 1, 'name': 'Acme', 'role': state.get('role', 'owner'), 'website': 'https://brand.example.com'}})
        if sub == '/products': return ok(route, {'products': []})
        if sub.startswith('/brand-profile'): return ok(route, {'brandProfile': {'website': 'https://brand.example.com'}})
        if sub == '/campaign-drafts' and m == 'GET': return ok(route, {'drafts': [state['meta']]})
        if sub == '/google-campaign-drafts' and m == 'GET': return ok(route, {'drafts': [state['google']]})
        if sub == '/campaign-drafts-catalogs': return err(route, 'Could not read your product catalogs from Meta right now. Try again in a moment.', 502) if state.get('catalogs_fail') else ok(route, {'catalogs': state.get('catalogs', CATALOGS)})
        if sub == '/google-campaign-drafts-merchants': return err(route, 'Could not read the Merchant Center accounts linked to your Google Ads account right now. Try again in a moment.', 502) if state.get('merchants_fail') else ok(route, {'merchants': state.get('merchants', [{'id': '5551234', 'name': ''}, {'id': '777', 'name': ''}])})
        if sub == '/campaign-drafts/77/catalog' and m == 'PATCH':
            if state.get('reject'): return err(route, state['reject'])
            body = json.loads(r.post_data); d = state['meta']
            if body.get('useCatalog') is False: d.update({'catalogId': None, 'catalogName': None, 'productSetId': None, 'productSetName': None, 'catalogReason': None})
            else:
                c = next(x for x in CATALOGS if x['id'] == body['catalogId']); s = next(x for x in c['productSets'] if x['id'] == body['productSetId'])
                d.update({'catalogId': c['id'], 'catalogName': c['name'], 'productSetId': s['id'], 'productSetName': s['name'], 'catalogReason': {'source': 'person', 'lines': [f'You chose the product set "{s["name"]}".'], 'aiWhy': None}})
            return ok(route, {'draft': d})
        if sub == '/google-campaign-drafts/88/retail' and m == 'PATCH':
            if state.get('reject'): return err(route, state['reject'])
            body = json.loads(r.post_data); d = state['google']
            if body.get('useMerchant') is False: d.update({'merchantId': None, 'feedLabel': None, 'retailReason': None})
            else: d.update({'merchantId': body['merchantId'], 'feedLabel': body.get('feedLabel') or None, 'retailReason': {'source': 'person', 'lines': [f'You chose the Merchant Center (account {body["merchantId"]}).']}})
            return ok(route, {'draft': d})
        route.fallback()
    ctx.route('**/api/v1/**', h); return ctx

def sent(state, method, pattern): return [c for c in state['calls'] if c[0] == method and re.search(pattern, c[1])]
def open_meta(ctx): page = ctx.new_page(); page.goto(BASE + '/ads/campaigns?view=drafts&platform=meta'); page.wait_for_selector('[data-bidding]', timeout=12000); page.wait_for_timeout(400); return page
def open_google(ctx): page = ctx.new_page(); page.goto(BASE + '/ads/campaigns?view=drafts&platform=google'); page.wait_for_selector('[data-retail]', timeout=12000); page.wait_for_timeout(400); return page

with sync_playwright() as p:
    b = p.chromium.launch()
    print('Meta: what the sales campaign promotes, with the reasons')
    st = {'meta': meta_draft()}; ctx = setup(b, st); errs = []; page = open_meta(ctx); page.on('pageerror', lambda e: errs.append(str(e)))
    t = text(page, '[data-catalog]')
    check('Catalog ads: shows people products from "Bags" in your catalog "Shop catalog".' in t and 'Chosen by the AI' in t, f'what is promoted and who chose it {t[:200]!r}')
    check('The AI chose the product set "Bags"' in t and 'The AI said: The goal is backpacks.' in t, 'the reasons and the AI\'s own words are shown')
    ctx.close()

    print('Meta: not a sales campaign, a special category, no catalog')
    st = {'meta': meta_draft('OUTCOME_TRAFFIC', catalog=False)}; ctx = setup(b, st); page = ctx.new_page(); page.goto(BASE + '/ads/campaigns?view=drafts&platform=meta'); page.wait_for_selector('[data-bidding]', timeout=12000)
    check(page.locator('[data-catalog]').count() == 0, 'a traffic campaign has no catalog panel'); ctx.close()
    st = {'meta': meta_draft(special='HOUSING', catalog=False)}; ctx = setup(b, st); page = ctx.new_page(); page.goto(BASE + '/ads/campaigns?view=drafts&platform=meta'); page.wait_for_selector('[data-bidding]', timeout=12000)
    check(page.locator('[data-catalog]').count() == 0, 'a Special Ad Category campaign has none'); ctx.close()
    st = {'meta': meta_draft(catalog=False)}; ctx = setup(b, st); page = open_meta(ctx)
    check('your own pictures, not a product catalog' in text(page, '[data-catalog-summary]'), 'a sales campaign without a catalog says so and can switch one on'); ctx.close()

    print('Meta: choosing another product set')
    st = {'meta': meta_draft()}; ctx = setup(b, st); page = open_meta(ctx)
    page.click('[data-catalog-edit]'); page.wait_for_selector('[data-catalog-form] [data-catalog-set]')
    check(page.locator('[data-catalog-select]').count() == 1 and page.locator('[data-catalog-set]').count() == 2, 'two catalogs: a picker, and the sets of the chosen one')
    check(page.locator('[data-catalog-set="set_bags"]').is_checked(), 'the current set is selected')
    page.select_option('[data-catalog-select]', 'cat2'); page.wait_for_selector('[data-catalog-set="set_out"]')
    check(page.locator('[data-catalog-set="set_out"]').is_checked() and page.locator('[data-catalog-set="set_bags"]').count() == 0, 'choosing another catalog shows its sets and selects the first')
    page.select_option('[data-catalog-select]', 'cat1'); page.click('[data-catalog-set="set_all"]'); page.click('[data-catalog-save]'); page.wait_for_timeout(900)
    c = sent(st, 'PATCH', r'/campaign-drafts/77/catalog')
    check(len(c) == 1 and c[0][2] == {'catalogId': 'cat1', 'productSetId': 'set_all'}, f'the choice is sent {c}')
    t = text(page, '[data-catalog]'); check('"All products"' in t and 'Set by you' in t and page.locator('[data-catalog-form]').count() == 0, f'the editor closed and the choice is shown {t[:160]!r}')
    check(noscroll(page), 'no horizontal scroll'); check(not errs, f'no page errors {errs}'); ctx.close()

    print('Meta: turning catalog ads off, errors, loading problems')
    st = {'meta': meta_draft()}; ctx = setup(b, st); page = open_meta(ctx)
    page.click('[data-catalog-edit]'); page.wait_for_selector('[data-catalog-off]'); page.click('[data-catalog-off]'); page.click('[data-catalog-save]'); page.wait_for_timeout(900)
    c = sent(st, 'PATCH', r'/catalog'); check(len(c) == 1 and c[0][2] == {'useCatalog': False}, f'off is sent as off {c}')
    check('your own pictures' in text(page, '[data-catalog-summary]'), 'the draft now says it uses its own pictures'); ctx.close()
    st = {'meta': meta_draft(), 'reject': 'That product set is not in the chosen catalog. Pick one from the list.'}; ctx = setup(b, st); page = open_meta(ctx)
    page.click('[data-catalog-edit]'); page.wait_for_selector('[data-catalog-set]'); page.click('[data-catalog-set="set_all"]'); page.click('[data-catalog-save]'); page.wait_for_timeout(900)
    check('not in the chosen catalog' in text(page, '[data-catalog-form]'), "the server's words are shown and the editor stays open"); page.click('[data-catalog-cancel]')
    check(page.locator('[data-catalog-form]').count() == 0, 'cancel closes it'); ctx.close()
    st = {'meta': meta_draft(), 'catalogs_fail': True}; ctx = setup(b, st); page = open_meta(ctx); page.click('[data-catalog-edit]'); page.wait_for_selector('[data-catalog-load-error]', timeout=8000)
    check('Could not read your product catalogs' in text(page, '[data-catalog-load-error]') and page.locator('[data-catalog-none]').count() == 0, 'a failed read says so, and does not claim there are no catalogs'); ctx.close()
    st = {'meta': meta_draft(catalog=False), 'catalogs': []}; ctx = setup(b, st); page = open_meta(ctx); page.click('[data-catalog-edit]'); page.wait_for_selector('[data-catalog-none]', timeout=8000)
    check('Facebook & Instagram app' in text(page, '[data-catalog-none]'), 'no catalogs: how to get one'); ctx.close()

    print('Meta: viewer and approved')
    st = {'meta': meta_draft(), 'role': 'viewer'}; ctx = setup(b, st); page = open_meta(ctx); check(page.locator('[data-catalog-edit]').count() == 0 and 'Bags' in text(page, '[data-catalog]'), 'a viewer reads it and cannot change it'); ctx.close()
    st = {'meta': meta_draft(status='created')}; ctx = setup(b, st); page = open_meta(ctx); check(page.locator('[data-catalog-edit]').count() == 0, 'an approved campaign cannot be changed'); ctx.close()

    print('Google: the product feed on a Performance Max draft')
    st = {'google': google_draft(), 'meta': meta_draft()}; ctx = setup(b, st); errs = []; page = open_google(ctx); page.on('pageerror', lambda e: errs.append(str(e)))
    t = text(page, '[data-retail]')
    check('Product ads: advertises the products of your Merchant Center (account 5551234), feed IN.' in t and 'Set by the platform' in t and 'only Merchant Center linked' in t, f'{t[:220]!r}')
    page.click('[data-retail-edit]'); page.wait_for_selector('[data-retail-merchant]')
    check(page.locator('[data-retail-merchant]').count() == 2 and page.locator('[data-retail-merchant="5551234"]').is_checked() and page.locator('[data-retail-label]').input_value() == 'IN', 'the linked Merchant Centers, the current one selected, the feed label filled in')
    page.fill('[data-retail-label]', 'has space'); page.wait_for_timeout(150)
    check('letters, numbers, hyphens and underscores only' in text(page, '[data-retail-problem]') and page.locator('[data-retail-save]').is_disabled(), 'a bad feed label is explained as you type and cannot be saved')
    page.fill('[data-retail-label]', ''); page.click('[data-retail-merchant="777"]'); page.click('[data-retail-save]'); page.wait_for_timeout(900)
    c = sent(st, 'PATCH', r'/retail'); check(len(c) == 1 and c[0][2] == {'merchantId': '777', 'feedLabel': ''}, f'the choice is sent {c}')
    t = text(page, '[data-retail]'); check('account 777)' in t and 'feed' not in t.split('account 777)')[1][:8] and 'Set by you' in t, f'the new choice is shown {t[:160]!r}')
    check(noscroll(page), 'no horizontal scroll'); check(not errs, f'no page errors {errs}'); ctx.close()

    print('Google: off, none linked, errors, Search, viewer')
    st = {'google': google_draft(), 'meta': meta_draft()}; ctx = setup(b, st); page = open_google(ctx); page.click('[data-retail-edit]'); page.wait_for_selector('[data-retail-off]'); page.click('[data-retail-off]'); page.click('[data-retail-save]'); page.wait_for_timeout(900)
    c = sent(st, 'PATCH', r'/retail'); check(len(c) == 1 and c[0][2] == {'useMerchant': False}, f'off is sent as off {c}')
    check('Not connected to a product feed.' in text(page, '[data-retail-summary]') and page.locator('[data-retail-hint]').count() == 1, 'it says so, with how to add one'); ctx.close()
    st = {'google': google_draft(merchant=False), 'meta': meta_draft(), 'merchants': []}; ctx = setup(b, st); page = open_google(ctx); page.click('[data-retail-edit]'); page.wait_for_selector('[data-retail-none]', timeout=8000)
    check('Link one in Google Ads' in text(page, '[data-retail-none]'), 'none linked: how to link one'); ctx.close()
    st = {'google': google_draft(), 'meta': meta_draft(), 'merchants_fail': True}; ctx = setup(b, st); page = open_google(ctx); page.click('[data-retail-edit]'); page.wait_for_selector('[data-retail-load-error]', timeout=8000)
    check('Could not read the Merchant Center' in text(page, '[data-retail-load-error]') and page.locator('[data-retail-none]').count() == 0, 'a failed read says so'); ctx.close()
    st = {'google': google_draft(), 'meta': meta_draft(), 'reject': 'That Merchant Center is not linked to this Google Ads account.'}; ctx = setup(b, st); page = open_google(ctx); page.click('[data-retail-edit]'); page.wait_for_selector('[data-retail-merchant]'); page.click('[data-retail-save]'); page.wait_for_timeout(900)
    check('not linked to this Google Ads account' in text(page, '[data-retail-form]'), "the server's words are shown and the editor stays open"); ctx.close()
    st = {'google': google_draft(merchant=False, channel='SEARCH'), 'meta': meta_draft()}; ctx = setup(b, st); page = ctx.new_page(); page.goto(BASE + '/ads/campaigns?view=drafts&platform=google'); page.get_by_text('Google draft').first.wait_for(timeout=12000); page.wait_for_timeout(500)
    check(page.locator('[data-retail]').count() == 0, 'a Search campaign has no product feed panel'); ctx.close()
    st = {'google': google_draft(), 'meta': meta_draft(), 'role': 'viewer'}; ctx = setup(b, st); page = open_google(ctx); check(page.locator('[data-retail-edit]').count() == 0 and 'Merchant Center' in text(page, '[data-retail]'), 'a viewer reads it and cannot change it'); ctx.close()

    print('a phone')
    st = {'google': google_draft(), 'meta': meta_draft()}; ctx = setup(b, st, vp=(375, 800)); page = open_google(ctx); check(noscroll(page), 'no horizontal scroll (Google)')
    page.click('[data-retail-edit]'); page.wait_for_selector('[data-retail-form]'); page.wait_for_timeout(300); check(noscroll(page), 'no horizontal scroll with the feed editor open'); ctx.close()
    st = {'meta': meta_draft()}; ctx = setup(b, st, vp=(375, 800)); page = open_meta(ctx); page.click('[data-catalog-edit]'); page.wait_for_selector('[data-catalog-set]'); page.wait_for_timeout(300); check(noscroll(page), 'no horizontal scroll with the catalog editor open'); ctx.close()
    b.close()
print(f'\n{checks} checks, {len(fails)} failed'); sys.exit(1 if fails else 0)
