# Browser checks for "create something for this product / audience / pillar" links and the Create form opening with that choice made. Run against `next start -p 3100`; the API is mocked.
import sys, json, re
from playwright.sync_api import sync_playwright
_here = __file__; __file__ = _here.replace('createfrom_e2e.py', 'create_e2e.py')
src = open(__file__).read().split("\nwith sync_playwright() as p:\n")[0]
exec(src); __file__ = _here  # BASE, check, mock, noscroll, text, fails, checks, CORS

def setup(b, role='owner'):
    ctx = b.new_context(viewport={'width': 1280, 'height': 900}, bypass_csp=True); mock(ctx, {}); st = {'calls': []}
    D = {
      'products': {'products': [{'id': 7, 'name': 'Leather Backpack', 'category': 'Bags', 'images': [], 'price': 4999}, {'id': 8, 'name': 'Trail Bottle', 'images': []}]},
      'personas': {'personas': [{'id': 3, 'name': 'Busy Parents', 'isPrimary': True}, {'id': 4, 'name': 'Student Travellers'}]},
      'content-pillars': {'pillars': [{'id': 5, 'name': 'Education'}, {'id': 6, 'name': 'Social proof'}]},
    }
    def h(route):
        r = route.request; path = re.sub(r'^.*?/api/v1', '', r.url.split('?')[0])
        if r.method == 'OPTIONS': return route.fulfill(status=204, headers={**CORS, 'access-control-allow-headers': '*', 'access-control-allow-methods': '*'})
        def ok(d, s=200): route.fulfill(status=s, content_type='application/json', body=json.dumps({'success': True, 'data': d}), headers=CORS)
        if path == '/organizations/1' and r.method == 'GET': return ok({'organization': {'id': 1, 'name': 'Acme', 'currency': 'INR', 'role': role}})
        if path == '/organizations': return ok({'organizations': [{'id': 1, 'name': 'Acme', 'role': role}]})
        m = re.match(r'^/organizations/1/(products|personas|content-pillars)$', path)
        if m and r.method == 'GET': return ok(D[m.group(1)])
        if path == '/organizations/1/products/import-from-website': return ok({'products': [{'name': 'Trail Bag', 'description': 'Light', 'price': 999, 'category': 'Bags', 'features': [], 'benefits': [], 'images': [], 'variants': []}]})
        if path == '/organizations/1/products/bulk-create' and r.method == 'POST': return ok({'products': [{'id': 21, 'name': 'Trail Bag'}]}, 201)
        m = re.match(r'^/organizations/1/(personas|content-pillars)/(\d+)$', path)
        if m and r.method == 'GET':
            key = 'persona' if m.group(1) == 'personas' else 'pillar'; lst = D[m.group(1)][m.group(1) if key == 'persona' else 'pillars']
            return ok({key: next(x for x in lst if x['id'] == int(m.group(2)))})
        m = re.match(r'^/organizations/1/products/(\d+)$', path)
        if m and r.method == 'GET': return ok({'product': {**D['products']['products'][0], 'id': int(m.group(1)), 'variants': [], 'features': [], 'benefits': [], 'source': 'manual'}})
        route.fallback()
    ctx.route('**/api/v1/**', h)
    return ctx, st

def qs(page): return page.evaluate("window.location.search")

with sync_playwright() as p:
    b = p.chromium.launch()
    print('links on the lists')
    ctx, st = setup(b); page = ctx.new_page(); errs = []; page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(BASE + '/settings?view=products'); page.wait_for_selector('[data-product="7"]')
    hrefs = page.locator('[data-product="7"] [data-create-kind]').evaluate_all('els => els.map(e => e.getAttribute("href"))')
    check(hrefs == ['/content/library?type=posts&product=7', '/content/library?type=carousels&product=7', '/content/library?type=videos&product=7'], f'each product has Post, Carousel and Video links {hrefs}')
    check(page.locator('[data-product="7"] a[href="/products/7/edit"]').count() == 1, 'the card still opens the product')
    page.goto(BASE + '/settings?view=personas'); page.wait_for_selector('[data-persona="3"]'); check(page.locator('[data-persona="3"] [data-create-kind="post"]').get_attribute('href') == '/content/library?type=posts&persona=3', 'each audience has links that carry its id')
    page.goto(BASE + '/content-pillars'); page.wait_for_selector('[data-pillar="5"]'); check(page.locator('[data-pillar="5"] [data-create-kind="video"]').get_attribute('href') == '/content/library?type=videos&pillar=5', 'each pillar has links that carry its id')
    page.goto(BASE + '/products/7/edit'); page.wait_for_selector('[data-create-for]'); check(page.locator('[data-create-for] [data-create-kind]').count() == 3, 'the product page has the links too')
    page.goto(BASE + '/personas/3'); page.wait_for_selector('[data-create-for]'); check(page.locator('[data-create-for] [data-create-kind]').count() == 3, 'and the audience page')
    page.goto(BASE + '/content-pillars/5'); page.wait_for_selector('[data-create-for]'); check(page.locator('[data-create-for] [data-create-kind]').count() == 3, 'and the pillar page'); ctx.close()

    print('the form opens with that choice made')
    ctx, st = setup(b); page = ctx.new_page(); page.goto(BASE + '/content/library?type=posts&product=7'); page.wait_for_selector('#promo'); page.wait_for_selector('#started-from')
    check(page.input_value('#promo') == 'Leather Backpack' and 'product Leather Backpack' in text(page, '#started-from'), 'a product link fills in what is promoted and says where it started from')
    check(page.locator('button[aria-pressed=true]:has-text("Leather Backpack")').count() == 1, 'the product chip is selected')
    page.wait_for_function("!window.location.search.includes('product=')"); check('type=posts' in qs(page) and 'product' not in qs(page), f'the prefill is taken out of the address so a reload does not redo it {qs(page)}')
    page.fill('#promo', 'My own words'); page.reload(); page.wait_for_selector('#promo'); page.wait_for_timeout(500); check(page.input_value('#promo') == '' and page.locator('#started-from').count() == 0, 'after a reload the form is blank again'); ctx.close()
    ctx, st = setup(b); page = ctx.new_page(); page.goto(BASE + '/content/library?type=carousels&product=8&persona=4&pillar=6'); page.wait_for_selector('#started-from')
    t = text(page, '#started-from'); check('product Trail Bottle' in t and 'audience Student Travellers' in t and 'pillar Social proof' in t, f'all three can be carried together: {t}')
    page.click('button:has-text("Advanced settings")'); check(page.locator('[aria-label="Audience segment"]').input_value() == '4' and page.locator('[aria-label="Content pillar"]').input_value() == '6' and page.locator('[aria-label="Product"]').input_value() == '8', 'the audience, pillar and product are selected under Advanced'); ctx.close()
    ctx, st = setup(b); page = ctx.new_page(); page.goto(BASE + '/content/library?type=videos&persona=3'); page.wait_for_selector('#promo'); page.wait_for_timeout(600)
    check(page.input_value('#promo') == '' and 'audience Busy Parents' in text(page, '#started-from'), 'an audience link leaves what is promoted for the person to write'); ctx.close()
    ctx, st = setup(b); page = ctx.new_page(); page.goto(BASE + '/content/library?type=posts&product=999&persona=abc&pillar=-1'); page.wait_for_selector('#promo'); page.wait_for_timeout(600)
    check(page.input_value('#promo') == '' and page.locator('#started-from').count() == 0, 'ids that are not the person\'s own are ignored'); check(not errs, f'no page errors {errs[:2]}'); ctx.close()

    print('after importing products')
    ctx, st = setup(b); page = ctx.new_page(); page.goto(BASE + '/settings?view=products'); page.wait_for_selector('#importProductsUrl'); page.fill('#importProductsUrl', 'https://shop.test/p/trail-bag'); page.click('button:has-text("Find products")'); page.wait_for_selector('text=Trail Bag')
    page.check('input[type=checkbox]'); page.click('button:has-text("Add selected")'); page.wait_for_selector('[data-created-product="21"]')
    check(page.locator('[data-created-product="21"] [data-create-kind="post"]').get_attribute('href') == '/content/library?type=posts&product=21', 'a freshly imported product offers to create content right away'); ctx.close()
    b.close()
print(f'\n{checks} checks, {len(fails)} failed'); sys.exit(1 if fails else 0)
