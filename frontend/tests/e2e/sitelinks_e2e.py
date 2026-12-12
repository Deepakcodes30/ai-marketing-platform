# Browser checks for Sitelinks on a Google Search draft: shown, edited, added from the site's pages, saved, and explained after approval. Run against `next start -p 3100`; the API is mocked.
import sys, json, re
from playwright.sync_api import sync_playwright
_here = __file__; __file__ = _here.replace('sitelinks_e2e.py', 'create_e2e.py')
src = open(__file__).read().split("\nwith sync_playwright() as p:\n")[0]
exec(src); __file__ = _here  # BASE, check, mock, noscroll, text, fails, checks, CORS

def sl(text, url, kind='page', d1=None, d2=None, edited=False): return {'linkText': text, 'description1': d1, 'description2': d2, 'finalUrl': url, 'kind': kind, 'edited': edited}
LIST = [sl('Backpacks', 'https://brand.example.com/collections/backpacks', 'collection', 'Browse the full range', 'Find the right one for you'), sl('About Us', 'https://brand.example.com/pages/about-us', 'about'),
        sl('Contact Us', 'https://brand.example.com/pages/contact', 'contact', 'Questions or a quote?', 'Get in touch with our team'), sl('Partner page', 'https://partner-brand.example.org/x', 'custom', edited=True)]
SUGGEST = [{'linkText': 'Customer Reviews', 'description1': 'See what customers say', 'description2': 'Read their experiences', 'finalUrl': 'https://brand.example.com/pages/reviews', 'kind': 'reviews', 'why': 'Your reviews page'},
           {'linkText': 'FAQs', 'description1': None, 'description2': None, 'finalUrl': 'https://brand.example.com/pages/faq', 'kind': 'faq', 'why': 'Your help page'}]
def google_draft(channel='SEARCH', status='draft', sitelinks=None, outcome=None):
    d = {'id': 88, 'name': 'Google draft', 'status': status, 'advertisingChannelType': channel, 'adAccount': {'name': 'G Acct'}, 'dailyBudget': 500, 'currency': 'INR', 'endDate': '2030-01-01', 'containsEuPoliticalAdvertising': False, 'adGroups': [], 'assetGroups': [],
         'assets': {'callouts': ['Free delivery', 'Easy returns']}, 'negativeKeywords': []}
    if sitelinks is not None: d['assets']['sitelinks'] = sitelinks
    if outcome: d['assets']['sitelinkOutcome'] = outcome
    if channel == 'SEARCH': d['adGroups'] = [{'id': 3, 'name': 'Bags', 'keywords': [{'text': 'blue bag', 'matchType': 'PHRASE'}], 'landingPageReason': 'Matched the page to the search.', 'ads': [{'id': 31, 'headlines': ['H1', 'H2', 'H3'], 'descriptions': ['Desc one here', 'Desc two here'], 'finalUrl': 'https://brand.example.com/'}]}]
    else: d['assetGroups'] = [{'id': 41, 'name': 'PMax group', 'finalUrl': 'https://brand.example.com/', 'businessName': 'Brand', 'headlines': ['a', 'b', 'c'], 'longHeadlines': ['long one'], 'descriptions': ['d1', 'd2'], 'landscapeImages': [], 'squareImages': [], 'logoImages': []}]
    return d

def setup(b, state):
    ctx = b.new_context(viewport={'width': 1280, 'height': 900}, bypass_csp=True); mock(ctx, {}); state.setdefault('calls', [])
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
        if sub == '/campaign-drafts' and m == 'GET': return ok(route, {'drafts': []})
        if sub == '/google-campaign-drafts' and m == 'GET': return ok(route, {'drafts': [state['google']]})
        if sub == '/google-campaign-drafts/88/sitelink-suggestions': state.setdefault('suggest_calls', 0); state['suggest_calls'] += 1; return ok(route, {'suggestions': state.get('suggestions', SUGGEST)})
        if sub == '/google-campaign-drafts/88/sitelinks' and m == 'PATCH':
            if state.get('reject'): return err(route, state['reject'])
            state['google']['assets']['sitelinks'] = json.loads(r.post_data)['sitelinks']
            return ok(route, {'draft': state['google']})
        route.fallback()
    ctx.route('**/api/v1/**', h); return ctx

def sent(state, method, pattern): return [c for c in state['calls'] if c[0] == method and re.search(pattern, c[1])]
def open_drafts(ctx): page = ctx.new_page(); page.goto(BASE + '/ads/campaigns?view=drafts&platform=google'); page.wait_for_selector('[data-sitelinks]', timeout=12000); page.wait_for_timeout(400); return page

with sync_playwright() as p:
    b = p.chromium.launch()
    print('a Search draft shows its proposed sitelinks')
    st = {'google': google_draft(sitelinks=LIST)}; ctx = setup(b, st); errs = []; page = open_drafts(ctx); page.on('pageerror', lambda e: errs.append(str(e)))
    t = text(page, '[data-sitelinks]')
    check('4 sitelinks' in t, f'the count is in the heading {t[:80]!r}')
    check(page.locator('[data-sitelink-item]').count() == 4, 'one card per sitelink')
    check('Backpacks' in t and 'Category' in t and 'Browse the full range' in t and 'brand.example.com/collections/backpacks' in t, 'words, kind, both description lines and the page are shown')
    check('About Us' in t and 'Contact Us' in t, 'About and Contact are there')
    check(text(page, '[data-sitelink-item] >> nth=3').count('different site') == 1 and 'edited' in text(page, '[data-sitelink-item] >> nth=3'), 'a link on another site is flagged, and an edited one says so')
    check('different site' not in text(page, '[data-sitelink-item] >> nth=0'), 'one on the same site is not flagged')
    check('Nothing is sent to Google until you approve' in t, 'it says nothing is sent until approval')
    check(not errs, f'no page errors {errs}')
    check(page.locator('[data-sitelinks]').count() == 1 and 'Callouts' in text(page, 'body'), 'the callouts are still shown')

    print('editing: change words, remove one, add a page from the site')
    page.click('[data-sitelinks-edit]'); page.wait_for_selector('[data-sitelink-row]'); page.wait_for_timeout(400)
    check(page.locator('[data-sitelink-row]').count() == 4 and not st.get('calls'), 'four editable rows, nothing sent yet')
    check(st.get('suggest_calls') == 1, 'the suggestions were asked for once, only when editing began')
    page.fill('[data-sitelink-text] >> nth=0', 'x' * 30); page.wait_for_timeout(150)
    check('30 characters; Google allows up to 25' in text(page, '[data-sitelink-row] >> nth=0') and page.locator('[data-sitelinks-save]').is_disabled(), 'too many characters is explained and cannot be saved')
    check('30/25' in text(page, '[data-sitelink-row] >> nth=0'), 'a counter shows 30/25')
    page.fill('[data-sitelink-text] >> nth=0', 'All Backpacks'); page.wait_for_timeout(150)
    check(page.locator('[data-sitelinks-save]').is_enabled(), 'fixing it enables saving')
    page.fill('[data-sitelink-desc1] >> nth=1', 'Who we are'); page.wait_for_timeout(150)
    check('both description lines or neither' in text(page, '[data-sitelink-row] >> nth=1') and page.locator('[data-sitelinks-save]').is_disabled(), 'one description line alone is refused in words')
    page.fill('[data-sitelink-desc2] >> nth=1', 'and why we started'); page.wait_for_timeout(150)
    page.click('[data-sitelink-remove] >> nth=3'); page.wait_for_timeout(150)
    check(page.locator('[data-sitelink-row]').count() == 3, 'the partner sitelink was removed')
    opts = page.locator('[data-sitelink-add-page] option').all_inner_texts()
    check(any('Customer Reviews' in o and 'Reviews' in o for o in opts) and any('FAQs' in o for o in opts), f'pages of the site can be added {opts}')
    page.select_option('[data-sitelink-add-page]', 'https://brand.example.com/pages/reviews'); page.wait_for_timeout(200)
    check(page.locator('[data-sitelink-row]').count() == 4 and page.input_value('[data-sitelink-text] >> nth=3') == 'Customer Reviews', 'choosing a page adds a row with its words filled in')
    check('Customer Reviews' not in ' '.join(page.locator('[data-sitelink-add-page] option').all_inner_texts()), 'a page already added is no longer offered')
    page.click('[data-sitelinks-save]'); page.wait_for_timeout(900)
    c = sent(st, 'PATCH', r'/google-campaign-drafts/88/sitelinks')
    check(len(c) == 1 and [x['linkText'] for x in c[0][2]['sitelinks']] == ['All Backpacks', 'About Us', 'Contact Us', 'Customer Reviews'], f'the whole list is sent once {c and [x["linkText"] for x in c[0][2]["sitelinks"]]}')
    body = c[0][2]['sitelinks']
    check(body[1]['description1'] == 'Who we are' and body[1]['description2'] == 'and why we started' and body[0]['finalUrl'] == 'https://brand.example.com/collections/backpacks', 'descriptions and pages are in the request')
    check(page.locator('[data-sitelink-row]').count() == 0 and page.locator('[data-sitelink-item]').count() == 4 and 'All Backpacks' in text(page, '[data-sitelinks]'), 'the editor closed and the new list is shown')

    print('duplicates and own pages')
    page.click('[data-sitelinks-edit]'); page.wait_for_selector('[data-sitelink-row]')
    page.click('[data-sitelink-add-own]'); page.wait_for_timeout(150)
    check(page.locator('[data-sitelink-row]').count() == 5 and page.locator('[data-sitelinks-save]').is_disabled(), 'a blank row cannot be saved')
    page.fill('[data-sitelink-text] >> nth=4', 'about us'); page.fill('[data-sitelink-url] >> nth=4', 'brand.example.com/pages/other'); page.wait_for_timeout(150)
    check('used twice' in text(page, '[data-sitelinks]') and page.locator('[data-sitelinks-save]').is_disabled(), 'the same words twice are refused')
    page.fill('[data-sitelink-text] >> nth=4', 'Gift cards'); page.fill('[data-sitelink-url] >> nth=4', 'https://brand.example.com/pages/about-us'); page.wait_for_timeout(150)
    check('same page' in text(page, '[data-sitelinks]') and page.locator('[data-sitelinks-save]').is_disabled(), 'the same page twice is refused')
    page.fill('[data-sitelink-url] >> nth=4', 'brand.example.com/products/gift-card'); page.wait_for_timeout(150)
    check(page.locator('[data-sitelinks-save]').is_enabled(), 'a different page is accepted')
    page.click('[data-sitelink-add-own]'); page.wait_for_timeout(150)
    check(page.locator('[data-sitelink-add-own]').count() == 0 and page.locator('[data-sitelink-row]').count() == 6, 'no more than six can be added')
    page.click('[data-sitelinks-cancel]'); page.wait_for_timeout(200)
    check(page.locator('[data-sitelink-row]').count() == 0 and page.locator('[data-sitelink-item]').count() == 4 and len(sent(st, 'PATCH', r'/sitelinks')) == 1, 'cancel changes nothing')
    ctx.close()

    print('the server refuses')
    st = {'google': google_draft(sitelinks=LIST), 'reject': 'Sitelink 2: that page is already used by another sitelink. Each sitelink should lead somewhere different.'}; ctx = setup(b, st); page = open_drafts(ctx)
    page.click('[data-sitelinks-edit]'); page.wait_for_selector('[data-sitelink-row]'); page.click('[data-sitelinks-save]'); page.wait_for_timeout(900)
    check('already used by another sitelink' in text(page, '[data-sitelinks]') and page.locator('[data-sitelink-row]').count() == 4, "the server's words are shown and the editor stays open")
    ctx.close()

    print('one sitelink, none, and a draft with nothing proposed')
    st = {'google': google_draft(sitelinks=[LIST[0]])}; ctx = setup(b, st); page = open_drafts(ctx)
    check('Google shows none until there are at least 2' in text(page, '[data-sitelinks]'), 'one sitelink says Google would show none')
    ctx.close()
    st = {'google': google_draft(sitelinks=[])}; ctx = setup(b, st); page = open_drafts(ctx)
    t = text(page, '[data-sitelinks]'); check('No sitelinks yet' in t and 'add some yourself' in t and 'Add sitelinks' in t, f'an empty list says so and offers to add {t[:120]!r}')
    page.click('[data-sitelinks-edit]'); page.wait_for_selector('[data-sitelinks-save]'); check('No sitelinks. Add some below' in text(page, '[data-sitelinks]') and page.locator('[data-sitelinks-save]').is_enabled(), 'an empty list can be saved (to leave them off)')
    ctx.close()

    print('a viewer, a processed draft, and Performance Max')
    st = {'google': google_draft(sitelinks=LIST), 'role': 'viewer'}; ctx = setup(b, st); page = open_drafts(ctx)
    check(page.locator('[data-sitelink-item]').count() == 4 and page.locator('[data-sitelinks-edit]').count() == 0, 'a viewer reads them but cannot edit')
    ctx.close()
    st = {'google': google_draft(status='approved', sitelinks=LIST, outcome={'wanted': 4, 'created': 4, 'error': None})}; ctx = setup(b, st); page = ctx.new_page(); page.goto(BASE + '/ads/campaigns?view=drafts&platform=google'); page.wait_for_selector('[data-sitelinks]', timeout=12000)
    check(page.locator('[data-sitelinks-edit]').count() == 0 and 'All 4 sitelinks were added to the campaign' in text(page, '[data-sitelinks-outcome]'), 'after approval: not editable, and it says all four were added')
    ctx.close()
    st = {'google': google_draft(status='approved', sitelinks=LIST, outcome={'wanted': 4, 'created': 0, 'error': 'Google did not accept the sitelinks: invalid url'})}; ctx = setup(b, st); page = ctx.new_page(); page.goto(BASE + '/ads/campaigns?view=drafts&platform=google'); page.wait_for_selector('[data-sitelinks]', timeout=12000)
    t = text(page, '[data-sitelinks-outcome]'); check('Google did not accept the sitelinks' in t and 'campaign itself was created' in t, f'a refusal by Google is explained, and the campaign is said to exist {t!r}')
    ctx.close()
    st = {'google': google_draft(channel='PERFORMANCE_MAX')}; ctx = setup(b, st); page = ctx.new_page(); page.goto(BASE + '/ads/campaigns?view=drafts&platform=google'); page.wait_for_selector('text=PMax group', timeout=12000); page.wait_for_timeout(400)
    check(page.locator('[data-sitelinks]').count() == 0, 'a Performance Max draft has no sitelinks panel')
    ctx.close()

    print('a phone')
    st = {'google': google_draft(sitelinks=LIST)}; ctx = setup(b, st); page = ctx.new_page(); page.set_viewport_size({'width': 375, 'height': 800}); page.goto(BASE + '/ads/campaigns?view=drafts&platform=google'); page.wait_for_selector('[data-sitelinks]', timeout=12000)
    check(noscroll(page), 'no horizontal scroll'); page.click('[data-sitelinks-edit]'); page.wait_for_selector('[data-sitelink-row]'); page.wait_for_timeout(300)
    check(noscroll(page), 'no horizontal scroll with the editor open'); ctx.close()
    b.close()
print(f'\n{checks} checks, {len(fails)} failed'); sys.exit(1 if fails else 0)
