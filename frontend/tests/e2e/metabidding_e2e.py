# Browser checks for Meta bidding (how the campaign bids, the conversion window, languages) and per-card carousel links on a Meta draft. Run against `next start -p 3100`; the API is mocked.
import sys, json, re
from playwright.sync_api import sync_playwright
_here = __file__; __file__ = _here.replace('metabidding_e2e.py', 'create_e2e.py')
src = open(__file__).read().split("\nwith sync_playwright() as p:\n")[0]
exec(src); __file__ = _here  # BASE, check, mock, noscroll, text, fails, checks, CORS

IMG = 'data:image/gif;base64,R0lGODlhAQABAIAAAAUEBAAAACwAAAAAAQABAAACAkQBADs='
PRODUCTS = {'products': [{'id': 1, 'name': 'Commuter Backpack', 'url': 'https://brand.example.com/products/commuter', 'images': ['x']}]}
CARDS = [{'heading': 'Rain-proof Commuter Backpack', 'body': 'Stays dry', 'imageUrl': IMG, 'link': 'https://brand.example.com/products/commuter', 'source': 'products'},
         {'heading': 'Our story', 'body': None, 'imageUrl': IMG, 'link': None, 'source': None},
         {'heading': 'Weekend Duffel Bag', 'body': None, 'imageUrl': IMG, 'link': 'https://brand.example.com/products/duffel', 'source': 'person'}]
def ad(i, carousel=False):
    return {'id': i, 'name': f'A{i}', 'headline': f'Head {i}', 'primaryText': 'p', 'description': 'd', 'ctaType': 'LEARN_MORE', 'creativeSourceType': 'carousel' if carousel else 'creative', 'creativeSourceId': 2, 'creativeImageUrl': IMG, 'creativeSelection': None,
            'destinationUrl': None, 'cards': CARDS if carousel else None}
def draft(objective='OUTCOME_TRAFFIC', status='draft', reason=None, **over):
    d = {'id': 77, 'name': 'Meta draft', 'status': status, 'objective': objective, 'adAccount': {'name': 'Acct'}, 'page': {'accountName': 'Pg'}, 'budgetType': 'DAILY', 'budgetAmount': 20, 'budgetStrategy': 'ABO', 'currency': 'INR', 'endDate': '2030-01-01', 'specialAdCategory': 'NONE',
         'bidStrategy': 'HIGHEST_VOLUME', 'bidAmount': None, 'roasFloor': None, 'attributionWindow': None, 'languages': None,
         'biddingReason': reason or {'source': 'rules', 'lines': ['A cost target needs about 15 results in the last 30 days to base it on, and this ad account has 0. Bidding stays on Highest volume.'], 'aiWhy': 'The shop is new.'},
         'adSets': [{'id': 5, 'name': 'Cold', 'budgetAmount': 20, 'allocationPercent': 100, 'targeting': {}, 'placement': 'AUTOMATIC', 'optimizationGoal': 'LINK_CLICKS', 'ads': [ad(9, True), ad(10)]}]}
    d.update(over); return d

def setup(b, state, vp=(1280, 900)):
    ctx = b.new_context(viewport={'width': vp[0], 'height': vp[1]}, bypass_csp=True); mock(ctx, {}); state.setdefault('calls', [])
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
        if sub.startswith('/brand-profile'): return ok(route, {'brandProfile': {'website': 'https://brand.example.com'}})
        if sub == '/campaign-drafts' and m == 'GET': return ok(route, {'drafts': [state['meta']]})
        if sub == '/campaign-drafts/77/bidding' and m == 'PATCH':
            if state.get('reject'): return err(route, state['reject'])
            body = json.loads(r.post_data); d = state['meta']
            if 'bidStrategy' in body:
                d['bidStrategy'] = body['bidStrategy']; d['bidAmount'] = body.get('bidAmount'); d['roasFloor'] = body.get('roasFloor')
            if 'attributionWindow' in body: d['attributionWindow'] = None if body['attributionWindow'] == 'DEFAULT' else body['attributionWindow']
            if 'languages' in body: d['languages'] = [{'name': n, 'ids': [1]} for n in body['languages']] or None
            d['biddingReason'] = {'source': 'person', 'lines': ['You set this yourself.'], 'aiWhy': None}
            return ok(route, {'draft': d})
        mm = re.match(r'^/campaign-drafts/ads/(\d+)/card-links$', sub)
        if mm and m == 'PATCH':
            if state.get('reject_cards'): return err(route, state['reject_cards'])
            body = json.loads(r.post_data)
            for i, link in enumerate(body['links']):
                state['meta']['adSets'][0]['ads'][0]['cards'][i]['link'] = link or None
                state['meta']['adSets'][0]['ads'][0]['cards'][i]['source'] = 'person' if link else None
            return ok(route, {'draft': state['meta']})
        route.fallback()
    ctx.route('**/api/v1/**', h); return ctx

def sent(state, method, pattern): return [c for c in state['calls'] if c[0] == method and re.search(pattern, c[1])]
def open_draft(ctx): page = ctx.new_page(); page.goto(BASE + '/ads/campaigns?view=drafts&platform=meta'); page.wait_for_selector('[data-bidding]', timeout=12000); page.wait_for_timeout(400); return page

with sync_playwright() as p:
    b = p.chromium.launch()
    print('the bidding is shown with its reasons')
    st = {'meta': draft()}; ctx = setup(b, st); errs = []; page = open_draft(ctx); page.on('pageerror', lambda e: errs.append(str(e)))
    t = text(page, '[data-bidding]')
    check('Highest volume' in t and 'Set by the platform' in t, f'summary and who chose it {t[:120]!r}')
    check('Bidding stays on Highest volume' in t and 'The AI said: The shop is new.' in t, 'the reason and the AI\'s own words are shown')
    check('Shown regardless of language' in t and 'credited' not in t, 'no language limit is said; no conversion window line for a traffic campaign')
    ctx.close()

    print('a sales campaign shows its conversion window')
    st = {'meta': draft('OUTCOME_SALES', attributionWindow='ONE_DAY_CLICK', languages=[{'name': 'Hindi', 'ids': [46]}], bidStrategy='COST_TARGET', bidAmount='2.20',
                        reason={'source': 'ai', 'lines': ['Cost target of 2.2 INR per result.'], 'aiWhy': None})}
    ctx = setup(b, st); page = open_draft(ctx); t = text(page, '[data-bidding]')
    check('Cost target: about 2.2 INR per result' in t and 'Chosen by the AI' in t, f'a cost target is summarised {t[:140]!r}')
    check('1 day after a click' in t and 'speak Hindi' in t, 'the window and the languages are stated')
    ctx.close()

    print('editing: choose, check, save')
    st = {'meta': draft()}; ctx = setup(b, st); page = open_draft(ctx)
    page.click('[data-bidding-edit]'); page.wait_for_selector('[data-bidding-form]')
    check(page.locator('[data-bidding-strategy]').count() == 3 and page.locator('[data-bidding-strategy="RETURN_TARGET"]').count() == 0, 'a traffic campaign offers three ways to bid, not a return target')
    check(page.locator('[data-bidding-window-select]').count() == 0, 'no conversion window for a traffic campaign')
    page.click('[data-bidding-strategy="COST_TARGET"]'); page.wait_for_selector('[data-bidding-amount]')
    check(page.locator('[data-bidding-save]').is_disabled() and 'cost per result you are aiming for, in INR' in text(page, '[data-bidding-problem]'), 'a cost target with no amount cannot be saved, and says what to enter')
    page.fill('[data-bidding-amount]', '3.5'); page.wait_for_timeout(150)
    check(page.locator('[data-bidding-save]').is_enabled() and page.locator('[data-bidding-problem]').count() == 0, 'an amount enables saving')
    page.click('[data-bidding-language="Hindi"]'); page.click('[data-bidding-language="Tamil"]')
    for n in ['English', 'Spanish', 'French']: page.click(f'[data-bidding-language="{n}"]')
    check(page.locator('[data-bidding-language="German"]').is_disabled() and page.locator('[data-bidding-language="Hindi"]').is_enabled(), 'after five languages the others are switched off, and a chosen one can still be unticked')
    page.click('[data-bidding-language="French"]')
    page.click('[data-bidding-save]'); page.wait_for_timeout(900)
    c = sent(st, 'PATCH', r'/campaign-drafts/77/bidding')
    check(len(c) == 1 and c[0][2] == {'bidStrategy': 'COST_TARGET', 'bidAmount': 3.5, 'languages': ['Hindi', 'Tamil', 'English', 'Spanish']}, f'one request with what was chosen (no window for traffic) {c}')
    t = text(page, '[data-bidding]')
    check(page.locator('[data-bidding-form]').count() == 0 and 'Cost target: about 3.5 INR per result' in t and 'Set by you' in t and 'Hindi, Tamil, English, Spanish' in t, f'the editor closed and the new choice is shown {t[:200]!r}')
    check(noscroll(page), 'no horizontal scroll'); check(not errs, f'no page errors {errs}')
    ctx.close()

    print('a sales campaign: return target and window')
    st = {'meta': draft('OUTCOME_SALES')}; ctx = setup(b, st); page = open_draft(ctx)
    page.click('[data-bidding-edit]'); page.wait_for_selector('[data-bidding-form]')
    check(page.locator('[data-bidding-strategy]').count() == 4 and page.locator('[data-bidding-window-select]').count() == 1, 'four ways to bid and a conversion window')
    page.click('[data-bidding-strategy="RETURN_TARGET"]'); page.fill('[data-bidding-floor]', '0'); page.wait_for_timeout(150)
    check('between 0.1 and 100' in text(page, '[data-bidding-problem]') and page.locator('[data-bidding-save]').is_disabled(), 'a floor of 0 is refused in words')
    page.fill('[data-bidding-floor]', '2.5'); page.select_option('[data-bidding-window-select]', 'SEVEN_DAY_CLICK'); page.wait_for_timeout(150)
    check('Counts people who clicked and bought within a week' in text(page, '[data-bidding-form]'), 'the window explains itself')
    page.click('[data-bidding-save]'); page.wait_for_timeout(900)
    c = sent(st, 'PATCH', r'/bidding')
    check(len(c) == 1 and c[0][2] == {'bidStrategy': 'RETURN_TARGET', 'roasFloor': 2.5, 'attributionWindow': 'SEVEN_DAY_CLICK', 'languages': []}, f'the return and the window are sent {c}')
    check('Return target: at least 2.5x' in text(page, '[data-bidding]') and '7 days after a click' in text(page, '[data-bidding]'), 'both are shown after saving')
    ctx.close()

    print('the server refuses')
    st = {'meta': draft(), 'reject': 'A single result costing up to 999 INR is more than the whole daily budget of an ad set (20 INR). Lower it, or raise the budget.'}; ctx = setup(b, st); page = open_draft(ctx)
    page.click('[data-bidding-edit]'); page.click('[data-bidding-strategy="BID_CAP"]'); page.fill('[data-bidding-amount]', '999'); page.click('[data-bidding-save]'); page.wait_for_timeout(900)
    check('more than the whole daily budget' in text(page, '[data-bidding-form]') and page.locator('[data-bidding-form]').count() == 1, "the server's words are shown and the editor stays open")
    page.click('[data-bidding-cancel]'); check(page.locator('[data-bidding-form]').count() == 0 and 'Highest volume' in text(page, '[data-bidding-summary]'), 'cancel changes nothing')
    ctx.close()

    print('special category, viewer, approved')
    st = {'meta': draft(specialAdCategory='HOUSING')}; ctx = setup(b, st); page = open_draft(ctx); page.click('[data-bidding-edit]'); page.wait_for_selector('[data-bidding-form]')
    check(page.locator('[data-bidding-language]').count() == 0 and 'Special Ad Category' in text(page, '[data-bidding-form]'), 'language choice is replaced by the reason it is unavailable'); ctx.close()
    st = {'meta': draft(), 'role': 'viewer'}; ctx = setup(b, st); page = open_draft(ctx); check(page.locator('[data-bidding-edit]').count() == 0 and page.locator('[data-card-links-edit]').count() == 0 and 'Highest volume' in text(page, '[data-bidding]'), 'a viewer reads it and cannot change it'); ctx.close()
    st = {'meta': draft(status='created')}; ctx = setup(b, st); page = open_draft(ctx); check(page.locator('[data-bidding-edit]').count() == 0 and page.locator('[data-card-links-edit]').count() == 0, 'a campaign already created cannot be changed'); ctx.close()

    print('carousel cards')
    st = {'meta': draft()}; ctx = setup(b, st); page = open_draft(ctx)
    check(page.locator('[data-card-links]').count() == 1, 'only the carousel ad lists its cards (the single image ad does not)')
    t = text(page, '[data-card-links]')
    check('Rain-proof Commuter Backpack' in t and 'brand.example.com/products/commuter' in t and 'matched to your product' in t, f'a matched card shows its page and where that came from {t[:160]!r}')
    check('Our story' in t and "the ad's link (brand.example.com)" in t, 'a card with no page says it uses the ad\'s link'); check('set by you' in t, 'a card the person set says so')
    page.click('[data-card-links-edit]'); page.wait_for_selector('[data-card-links-form]')
    check(page.locator('[data-card-link-input]').count() == 3 and page.locator('[data-card-link-input="1"]').input_value() == '', 'one box per card, blank where the card uses the ad\'s link')
    page.fill('[data-card-link-input="1"]', 'javascript:alert(1)'); page.wait_for_timeout(150)
    check('Card 2:' in text(page, '[data-card-links-problem]') and page.locator('[data-card-links-save]').is_disabled(), 'a bad card link is named by card and cannot be saved')
    page.fill('[data-card-link-input="1"]', 'brand.example.com/pages/about'); page.fill('[data-card-link-input="2"]', ''); page.wait_for_timeout(150)
    page.click('[data-card-links-save]'); page.wait_for_timeout(900)
    c = sent(st, 'PATCH', r'/campaign-drafts/ads/9/card-links')
    check(len(c) == 1 and c[0][2] == {'links': ['https://brand.example.com/products/commuter', 'https://brand.example.com/pages/about', '']}, f'one entry per card, cleaned, blank for the ad\'s own link {c}')
    t = text(page, '[data-card-links]'); check('brand.example.com/pages/about' in t and page.locator('[data-card-links-form]').count() == 0, 'saved and shown')
    check(noscroll(page), 'no horizontal scroll'); ctx.close()
    st = {'meta': draft(), 'reject_cards': 'Card 3: That link is too long.'}; ctx = setup(b, st); page = open_draft(ctx); page.click('[data-card-links-edit]'); page.click('[data-card-links-save]'); page.wait_for_timeout(900)
    check('Card 3: That link is too long.' in text(page, '[data-card-links-form]'), "the server's reason is shown and the form stays open"); ctx.close()

    print('a phone')
    st = {'meta': draft('OUTCOME_SALES')}; ctx = setup(b, st, vp=(375, 800)); page = open_draft(ctx); check(noscroll(page), 'no horizontal scroll')
    page.click('[data-bidding-edit]'); page.wait_for_selector('[data-bidding-form]'); page.click('[data-bidding-strategy="COST_TARGET"]'); page.wait_for_timeout(300); check(noscroll(page), 'no horizontal scroll with the editor open')
    page.click('[data-bidding-cancel]'); page.click('[data-card-links-edit]'); page.wait_for_timeout(300); check(noscroll(page), 'no horizontal scroll with the card links open'); ctx.close()
    b.close()
print(f'\n{checks} checks, {len(fails)} failed'); sys.exit(1 if fails else 0)
