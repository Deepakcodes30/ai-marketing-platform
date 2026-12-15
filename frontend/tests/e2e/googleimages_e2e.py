# Browser checks for the Google form: make landscape and square images with AI (from a product or your own photo) and have them chosen, make either one again,
# the "to continue you still need" list beside Generate draft (Google and Meta), and the clearer "no conversion action" explanation. API mocked; run against `next start -p 3100`.
# Usage: python3 tests/e2e/googleimages_e2e.py http://localhost:3100
import sys, json, re
from playwright.sync_api import sync_playwright
src = open(__file__.replace('googleimages_e2e.py', 'home_e2e.py')).read().split("with sync_playwright() as p:")[0]
sys.argv = sys.argv[:2] if len(sys.argv) > 1 else ['x']
exec(src)  # BASE, CORS, check, mock, noscroll, text, fails, checks

IMG = 'data:image/gif;base64,R0lGODlhAQABAIAAAAUEBAAAACwAAAAAAQABAAACAkQBADs='
IMG2 = 'data:image/gif;base64,R0lGODlhAQABAIAAAP///wAAACH5BAEAAAAALAAAAAABAAEAAAICRAEAOw=='

def setup(b, state, vp=(1280, 900)):
    ctx = b.new_context(viewport={'width': vp[0], 'height': vp[1]}, bypass_csp=True); mock(ctx, {}); state['calls'] = []; state.setdefault('creatives', {'landscape': [], 'square': []})
    def ok(route, data, status=200): route.fulfill(status=status, content_type='application/json', body=json.dumps({'success': True, 'data': data}), headers=CORS)
    def err(route, status, msg, code='VALIDATION_ERROR'): route.fulfill(status=status, content_type='application/json', body=json.dumps({'success': False, 'error': {'code': code, 'message': msg}}), headers=CORS)
    def h(route):
        r = route.request; path = re.sub(r'^.*?/api/v1', '', r.url.split('?')[0]); m = r.method
        if m == 'OPTIONS': return route.fulfill(status=204, headers={**CORS, 'access-control-allow-headers': '*', 'access-control-allow-methods': '*'})
        if not path.startswith('/organizations/1'): return route.fallback()
        sub = path[len('/organizations/1'):]
        if m != 'GET': state['calls'].append((m, sub, r.post_data or ''))
        if sub == '' and m == 'GET': return ok(route, {'organization': {'id': 1, 'name': 'Acme', 'role': 'owner', 'website': 'https://brand.example.com'}})
        if sub == '/products': return ok(route, {'products': [{'id': 1, 'name': 'Blue bag', 'images': ['x'], 'url': 'https://brand.example.com/p'}, {'id': 2, 'name': 'No photo thing', 'images': []}]})
        if sub.startswith('/brand-profile'): return ok(route, {'brandProfile': {'website': 'https://brand.example.com'}})
        if sub == '/google-ads/ad-accounts': return ok(route, {'adAccounts': state.get('g_accounts') or [{'id': 4, 'name': 'G Acct', 'status': 'connected', 'currencyCode': 'INR', 'googleCustomerId': '1112223333'}]})
        if sub == '/meta-ads/ad-accounts': return ok(route, {'adAccounts': state.get('m_accounts') or [{'id': 3, 'name': 'Acct', 'status': 'connected', 'currency': 'USD', 'metaAdAccountId': 'act_1'}]})
        if sub == '/campaign-drafts/eligible-pages': return ok(route, {'pages': [{'id': 7, 'accountName': 'Pg'}]})
        if sub in ('/campaign-plans', '/google-campaign-plans'): return ok(route, {'plans': []})
        if sub in ('/campaign-drafts', '/google-campaign-drafts'): return ok(route, {'drafts': []})
        if sub == '/google-campaign-drafts/eligible-creatives': return ok(route, {'landscape': state['creatives']['landscape'], 'square': state['creatives']['square']})
        if sub == '/google-campaign-drafts/conversion-setup': return ok(route, {'goalTypes': [], 'candidates': [], 'recommendation': None, 'crossAccount': False, 'warnings': []})
        if sub == '/creatives/generate' and m == 'POST':
            body = r.post_data or ''; ratio = '16:9' if '16:9' in body else '1:1'; kind = 'landscape' if ratio == '16:9' else 'square'
            if state.get('fail_square') and kind == 'square': return ok(route, {'creatives': [{'id': 99, 'status': 'failed'}]}, 201)
            cid = 100 + len(state['creatives'][kind]); c = {'id': cid, 'imageUrl': IMG, 'status': 'completed', 'aspectRatio': ratio}
            state['creatives'][kind].insert(0, {'id': cid, 'imageUrl': IMG}); return ok(route, {'creatives': [c]}, 201)
        mm = re.match(r'^/creatives/(\d+)/regenerate$', sub)
        if mm and m == 'POST':
            cid = int(mm.group(1))
            for kind in state['creatives']:
                for c in state['creatives'][kind]:
                    if c['id'] == cid: c['imageUrl'] = IMG2
            return ok(route, {'creative': {'id': cid, 'imageUrl': IMG2, 'status': 'completed'}})
        route.fallback()
    ctx.route('**/api/v1/**', h); return ctx

def posts(st, pattern): return [c for c in st['calls'] if re.search(pattern, c[1])]

with sync_playwright() as p:
    b = p.chromium.launch()

    print('Google Performance Max: make landscape and square images with AI')
    st = {}; ctx = setup(b, st); page = ctx.new_page(); errs = []; page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(BASE + '/ads/campaigns?view=drafts&platform=google'); page.wait_for_selector('#googleCampaignType'); page.select_option('#googleCampaignType', 'Performance Max'); page.wait_for_selector('[data-image-maker]')
    check('make some with AI below' in text(page, 'main'), 'with no images, the form points at the AI option instead of only Creative Studio')
    check('Make new images with AI' in text(page, '[data-image-maker]') and 'landscape and square' in text(page, '[data-image-maker]'), 'the maker says what it makes')
    check(page.locator('#gImageProduct option').count() == 2, 'only products that have photos are offered')
    check(page.is_disabled('[data-make-images]'), 'the Make button waits for a product or a photo')
    miss = text(page, '[data-missing-list]')
    check('a landscape (16:9) image' in miss and 'a square (1:1) image' in miss and 'choose an ad account' in miss and 'the political advertising declaration' in miss, f'the list beside Generate draft says what is missing: {miss[:160]}')
    check(page.is_disabled('button:has-text("Generate draft")'), 'and the button stays disabled')
    page.select_option('#gImageProduct', 'Blue bag'); page.fill('#gImageNote', 'Show it on a rainy street'); page.click('[data-make-images]')
    page.wait_for_selector('[data-made-image="square"]')
    gens = posts(st, r'^/creatives/generate$')
    check(len(gens) == 2, f'two pictures are asked for: {len(gens)}')
    check(all('name="candidates"\r\n\r\n1' in g[2] and 'name="creativeType"\r\n\r\nad_creative' in g[2] and 'name="productName"\r\n\r\nBlue bag' in g[2] and 'rainy street' in g[2] for g in gens), 'each asks for one ad picture from the chosen product and note')
    check('16:9' in gens[0][2] and '1:1' in gens[1][2], 'one landscape (16:9) and one square (1:1)')
    check('1/5 chosen' in text(page, 'main') and page.locator('[data-made-image="landscape"]').count() == 1, 'both new pictures are chosen for you')
    miss = text(page, '[data-missing-list]') if page.locator('[data-missing-list]').count() else ''
    check('landscape' not in miss and 'square' not in miss, 'the image items are gone from the list')
    page.click('[data-make-another="landscape"]'); page.wait_for_function("document.querySelector('[data-make-another=landscape]').textContent.includes('Make another')")
    check(len(posts(st, r'^/creatives/100/regenerate$')) == 1, 'Make another regenerates that picture only')
    check(page.locator('[data-made-image="landscape"] img').get_attribute('src') == IMG2, 'and shows the new picture')
    check(not errs, f'no page errors: {errs[:2]}')

    print('a picture that fails does not lose the other, and says so')
    st = {'fail_square': True}; ctx = setup(b, st); page = ctx.new_page(); page.goto(BASE + '/ads/campaigns?view=drafts&platform=google'); page.wait_for_selector('#googleCampaignType'); page.select_option('#googleCampaignType', 'Performance Max'); page.wait_for_selector('#gImageProduct')
    page.select_option('#gImageProduct', 'Blue bag'); page.click('[data-make-images]'); page.wait_for_selector('[data-image-maker] [role=alert]')
    check('Square' in text(page, '[data-image-maker] [role=alert]') and 'Nothing is charged' in text(page, '[data-image-maker] [role=alert]'), 'the failed size is named, with a "not charged, try again"')
    check(page.locator('[data-made-image="landscape"]').count() == 1 and page.locator('[data-made-image="square"]').count() == 0, 'the landscape that worked is kept')
    miss = text(page, '[data-missing-list]'); check('a square (1:1) image' in miss and 'a landscape' not in miss, 'only the square is still listed as missing')

    print('a photo of your own')
    st = {}; ctx = setup(b, st); page = ctx.new_page(); page.goto(BASE + '/ads/campaigns?view=drafts&platform=google'); page.wait_for_selector('#googleCampaignType'); page.select_option('#googleCampaignType', 'Performance Max'); page.wait_for_selector('[data-image-maker]')
    page.click('input[name="gImageSource"] >> nth=1'); page.wait_for_selector('#gImageFiles')
    check(page.is_disabled('[data-make-images]'), 'it waits for a photo')
    open('/tmp/own.png', 'wb').write(bytes.fromhex('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360f8cfc0000003010100c9fe92ef0000000049454e44ae426082'))
    page.set_input_files('#gImageFiles', '/tmp/own.png'); page.click('[data-make-images]'); page.wait_for_selector('[data-made-image="square"]')
    gens = posts(st, r'^/creatives/generate$')
    check(len(gens) == 2 and all('name="referenceImages"' in g[2] and 'name="productName"' not in g[2] for g in gens), 'the photo is sent as the reference, with no product')

    print('Meta form: the same kind of note')
    st = {}; ctx = setup(b, st); page = ctx.new_page(); page.goto(BASE + '/ads/campaigns?view=drafts&platform=meta'); page.wait_for_selector('[data-missing-list]')
    miss = text(page, '[data-missing-list]'); check('choose an ad account' in miss and 'choose a Facebook Page' in miss, f'Meta says what is missing: {miss}')
    page.wait_for_function("document.querySelector('#adAccountId').options.length > 1"); page.select_option('#adAccountId', 'Acct')
    page.wait_for_function("document.querySelector('#pageId') && !document.querySelector('#pageId').disabled"); page.select_option('#pageId', 'Pg'); page.wait_for_timeout(300)
    check(page.locator('[data-missing-list]').count() == 0 and not page.is_disabled('button:has-text("Generate draft")'), 'with both chosen the note goes and the button works')

    print('the Purchase / Lead "no conversion action" message explains itself')
    st = {}; ctx = setup(b, st); page = ctx.new_page(); page.goto(BASE + '/ads/campaigns?view=drafts&platform=google'); page.wait_for_selector('#googleGoal')
    page.wait_for_function("document.querySelector('#googleAdAccountId').options.length > 1"); page.select_option('#googleAdAccountId', 'G Acct'); page.select_option('#googleGoal', label='Sales - get purchases')
    page.wait_for_selector('#googleConversionGoalType'); page.select_option('#googleConversionGoalType', 'Purchase'); page.wait_for_selector('text=has no enabled')
    t = text(page, 'main')
    check('A conversion action is how Google counts the result you want' in t and 'completed purchase' in t and 'nothing to optimise toward' in t, 'it says what a conversion action is and why it is needed')
    check('conversion action' in text(page, '[data-missing-list]') and 'Purchase' in text(page, '[data-missing-list]'), 'and the list beside the button names it too')

    print('the ad account selector works for accounts with no name and for accounts that share a name')
    st = {'g_accounts': [{'id': 4, 'name': None, 'status': 'connected', 'currencyCode': 'INR', 'googleCustomerId': '1112223333'}, {'id': 5, 'name': 'Shop', 'status': 'connected', 'currencyCode': 'INR', 'googleCustomerId': '555'}, {'id': 6, 'name': 'Shop', 'status': 'connected', 'currencyCode': 'INR', 'googleCustomerId': '666'}],
          'm_accounts': [{'id': 3, 'name': None, 'status': 'connected', 'currency': 'USD', 'metaAdAccountId': 'act_2772312349604864'}]}
    ctx = setup(b, st); page = ctx.new_page(); page.goto(BASE + '/ads/campaigns?view=drafts&platform=google'); page.wait_for_selector('#googleAdAccountId')
    page.wait_for_function("document.querySelector('#googleAdAccountId').options.length > 3")
    opts = page.eval_on_selector_all('#googleAdAccountId option', 'els => els.map(e => e.textContent.trim())')
    check('1112223333' in ' '.join(opts) and 'Shop (555)' in opts and 'Shop (666)' in opts, f'a nameless account shows its number and same-name accounts are told apart: {opts}')
    page.select_option('#googleAdAccountId', label='1112223333'); page.wait_for_timeout(200)
    check(page.eval_on_selector('#googleAdAccountId', 'e => e.options[e.selectedIndex].textContent.trim()') == '1112223333', 'Google: a nameless account stays selected')
    page.select_option('#googleAdAccountId', label='Shop (666)'); page.wait_for_timeout(200)
    check(page.eval_on_selector('#googleAdAccountId', 'e => e.options[e.selectedIndex].textContent.trim()') == 'Shop (666)', 'Google: the second of two same-name accounts stays selected')
    check('choose an ad account' not in (text(page, '[data-missing-list]') if page.locator('[data-missing-list]').count() else ''), 'and the missing list no longer asks for one')
    page.goto(BASE + '/ads/campaigns?view=drafts&platform=meta'); page.wait_for_selector('#adAccountId'); page.wait_for_function("document.querySelector('#adAccountId').options.length > 1")
    page.select_option('#adAccountId', label='act_2772312349604864'); page.wait_for_timeout(200)
    check(page.eval_on_selector('#adAccountId', 'e => e.options[e.selectedIndex].textContent.trim()') == 'act_2772312349604864', 'Meta: a nameless account stays selected')

    print('mobile')
    st = {}; ctx = setup(b, st, vp=(390, 800)); page = ctx.new_page(); page.goto(BASE + '/ads/campaigns?view=drafts&platform=google'); page.wait_for_selector('#googleCampaignType'); page.select_option('#googleCampaignType', 'Performance Max'); page.wait_for_selector('[data-image-maker]')
    page.select_option('#gImageProduct', 'Blue bag'); page.click('[data-make-images]'); page.wait_for_selector('[data-made-image="square"]')
    check(noscroll(page), 'no sideways scroll at phone width')
    b.close()

print(f'googleimages_e2e.py: {checks - len(fails)}/{checks} checks passed')
if fails: print('FAILED:', fails); sys.exit(1)
