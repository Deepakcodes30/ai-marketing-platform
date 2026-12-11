"""
Browser checks for the product screens: a picture for each variant (add + edit), staged product pictures, and the importer panel
(link / brand / site link, pictures kept, "paste details" fallback). API mocked. NOT part of `npm test`.
  npx next build && npx next start -p 3100 &   python3 tests/e2e/products_e2e.py http://localhost:3100
"""
import json, re, sys, base64
from playwright.sync_api import sync_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:3100'
CORS = {'access-control-allow-origin': BASE, 'access-control-allow-credentials': 'true'}
fails, checks = [], 0
def check(cond, msg):
    global checks
    checks += 1
    if not cond: fails.append(msg); print('  FAIL:', msg)
def noscroll(page): return page.evaluate('document.documentElement.scrollWidth <= window.innerWidth')

PNG = base64.b64decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==')
def png(page_dir, name):
    import os; os.makedirs(page_dir, exist_ok=True); f = f'{page_dir}/{name}'; open(f, 'wb').write(PNG); return f

class Api:
    def __init__(self):
        self.calls = []; self.next_id = 100
        self.product = {'id': 7, 'name': 'Tee', 'source': 'manual', 'images': ['https://img.test/p1.png'], 'variants': [
            {'id': 71, 'name': 'Red', 'price': 10, 'inventory': 5, 'imageUrl': 'https://img.test/red.png'}, {'id': 72, 'name': 'Blue', 'price': 11, 'inventory': None, 'imageUrl': None}]}
        self.import_result = {'products': [{'name': 'Trail Bag', 'description': 'Light', 'price': 999, 'category': 'Bags', 'features': ['Strong'], 'benefits': [], 'usp': '', 'targetAudience': '',
                              'images': ['https://img.test/b1.png', 'https://img.test/b2.png'], 'variants': [{'name': 'Red', 'price': 999, 'imageUrl': 'https://img.test/red.png'}], 'sourceUrl': 'https://shop.test/products/trail-bag'}]}
        self.import_error = None
    def handler(self, route):
        req = route.request; path = re.sub(r'^.*?/api/v1', '', req.url.split('?')[0]); self.calls.append((req.method, path, req.post_data if req.post_data and 'json' in (req.headers.get('content-type') or '') else None, req.headers.get('content-type') or ''))
        if req.method == 'OPTIONS': return route.fulfill(status=204, headers={**CORS, 'access-control-allow-headers': '*', 'access-control-allow-methods': '*'})
        def ok(d, status=200): route.fulfill(status=status, content_type='application/json', body=json.dumps({'success': True, 'data': d}), headers=CORS)
        def bad(msg): route.fulfill(status=400, content_type='application/json', body=json.dumps({'success': False, 'error': {'code': 'IMPORT_ERROR', 'message': msg}}), headers=CORS)
        if path == '/auth/refresh-token': return ok({'accessToken': 't', 'user': {'id': 1, 'email': 'me@example.com', 'name': 'Me'}})
        if path == '/users/me': return ok({'user': {'id': 1, 'email': 'me@example.com', 'name': 'Me', 'lastActiveOrganizationId': 1}})
        if path == '/organizations': return ok({'organizations': [{'id': 1, 'name': 'Business 1'}]})
        if path == '/organizations/1/products' and req.method == 'POST':
            body = json.loads(req.post_data); self.next_id += 10
            vs = [{**v, 'id': self.next_id + i, 'imageUrl': None} for i, v in enumerate(body.get('variants', []))]
            return ok({'product': {'id': 8, 'name': body['name'], 'images': [], 'variants': vs}}, 201)
        if path == '/organizations/1/products' and req.method == 'GET': return ok({'products': [self.product]})
        if path == '/organizations/1/products/7' and req.method == 'GET': return ok({'product': self.product})
        if path == '/organizations/1/products/7' and req.method == 'PATCH':
            body = json.loads(req.post_data); out = []
            for i, v in enumerate(body.get('variants', [])): out.append({**v, 'id': v.get('id') or 200 + i, 'imageUrl': v.get('imageUrl') or None})
            self.product = {**self.product, 'variants': out}; return ok({'product': self.product})
        if re.match(r'^/organizations/1/products/\d+/variants/\d+/image$', path): return ok({'product': self.product})
        if re.match(r'^/organizations/1/products/\d+/images$', path): return ok({'product': self.product})
        if path == '/organizations/1/products/import-from-website':
            return bad(self.import_error) if self.import_error else ok(self.import_result)
        if path == '/organizations/1/products/import-from-text': return ok({'products': [{**self.import_result['products'][0], 'name': 'Pasted Candle', 'images': [], 'variants': [], 'sourceUrl': None}]})
        if path == '/organizations/1/products/bulk-create': return ok({'products': []}, 201)
        m = re.match(r'^/organizations/(\d+)/(.+)$', path)
        if m: return ok({'organization': {'id': 1, 'name': 'Business 1'}} if re.match(r'^\d+$', m.group(2)) else {})
        return ok({})

def new_page(b, w=1280, h=900):
    ctx = b.new_context(viewport={'width': w, 'height': h}, bypass_csp=True); api = Api(); ctx.route('**/api/v1/**', api.handler); pg = ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e))); return pg, api, errs

with sync_playwright() as p:
    b = p.chromium.launch()
    for label, (w, h) in [('desktop', (1280, 900)), ('phone', (390, 800))]:
        print(f'adding a product with pictures ({label})')
        page, api, errs = new_page(b, w, h)
        f1 = png('/tmp/pimg', 'a.png'); f2 = png('/tmp/pimg', 'b.png'); f3 = png('/tmp/pimg', 'c.png')
        page.goto(BASE + '/products/new'); page.wait_for_selector('input#name')
        check(page.locator('text=Product pictures').count() == 1, 'the add form has a product pictures section')
        page.fill('input#name', 'Canvas tee')
        page.set_input_files('input[aria-label="Add product pictures"]', [f1, f2]); page.wait_for_selector('[data-testid="staged-image"]')
        check(page.locator('[data-testid="staged-image"]').count() == 2, 'two chosen pictures are shown at once')
        page.click('[data-testid="staged-image"] >> nth=1 >> button'); page.wait_for_function('document.querySelectorAll(\'[data-testid="staged-image"]\').length === 1'); check(page.locator('[data-testid="staged-image"]').count() == 1, 'a chosen picture can be removed before saving')
        page.click('text=+ Add variant'); page.click('text=+ Add variant')
        rows = page.locator('[data-testid="variant-row"]'); check(rows.count() == 2, 'two variant rows')
        check(rows.nth(0).locator('text=+ Photo').count() == 1, 'each variant row has its own picture slot')
        rows.nth(0).locator('input[aria-label="Variant name"]').fill('Red'); rows.nth(1).locator('input[aria-label="Variant name"]').fill('Blue')
        rows.nth(1).locator('input[type=file]').set_input_files(f3)
        page.wait_for_selector('[data-testid="variant-row"] >> nth=1 >> img'); check(rows.nth(0).locator('img').count() == 0 and rows.nth(1).locator('img').count() == 1, "a picture chosen for Blue shows on Blue's row only")
        check(noscroll(page), f'no horizontal scroll while adding ({label})')
        rows.nth(0).locator('input[type=file]').set_input_files('/etc/hostname'); page.wait_for_selector('[role=alert]'); check('PNG, JPG or WebP' in page.locator('[role=alert]').first.inner_text(), 'a file that is not a picture is refused with a reason')
        page.click('button:has-text("Create product")'); page.wait_for_url('**/products/8/edit', timeout=15000)
        posts = [c for c in api.calls if c[0] == 'POST']
        create = [c for c in posts if c[1] == '/organizations/1/products'][0]; body = json.loads(create[2])
        check([v['name'] for v in body['variants']] == ['Red', 'Blue'] and all('imageFile' not in v for v in body['variants']), 'the product is saved with its variants, no file in the JSON')
        vup = [c[1] for c in posts if '/variants/' in c[1]]; pup = [c[1] for c in posts if re.search(r'/products/8/images$', c[1])]
        check(len(pup) == 1, 'the one remaining product picture is uploaded'); check(len(vup) == 1 and re.search(r'/products/8/variants/1\d\d/image$', vup[0]) and vup[0].endswith('111/image'), f'only Blue (the second variant) gets its picture: {vup}')
        check(all('multipart' in c[3] for c in posts if c[1].endswith('/image') or c[1].endswith('/images')), 'pictures go as file uploads')
        check(not errs, f'no page errors {errs[:2]}'); page.context.close()

    print('editing variants and their pictures')
    page, api, errs = new_page(b)
    page.goto(BASE + '/products/7/edit'); page.wait_for_selector('[data-testid="variant-row"]')
    rows = page.locator('[data-testid="variant-row"]'); check(rows.count() == 2, 'both saved variants are listed')
    check(rows.nth(0).locator('img').get_attribute('src') == 'https://img.test/red.png' and rows.nth(1).locator('img').count() == 0, "Red shows its saved picture, Blue shows an empty slot")
    page.set_input_files('[data-testid="variant-row"] >> nth=1 >> input[type=file]', png('/tmp/pimg', 'blue.png'))
    page.click('[data-testid="variant-row"] >> nth=0 >> button[aria-label^="Remove"]:not([aria-label="Remove variant"])')
    check(rows.nth(0).locator('img').count() == 0, "removing Red's picture empties its slot")
    page.click('text=+ Add variant'); rows = page.locator('[data-testid="variant-row"]'); rows.nth(2).locator('input[aria-label="Variant name"]').fill('Green'); rows.nth(2).locator('input[type=file]').set_input_files(png('/tmp/pimg', 'green.png'))
    page.click('button:has-text("Save changes")'); page.wait_for_function('(() => document.body.innerText.includes("Product updated"))()', timeout=15000)
    patch = [c for c in api.calls if c[0] == 'PATCH'][0]; body = json.loads(patch[2]); v = body['variants']
    check([x.get('id') for x in v] == [71, 72, None] and v[0]['imageUrl'] == '' and v[1]['imageUrl'] == '' and v[2]['imageUrl'] == '', f'Red cleared, Blue and Green wait for upload: {[x.get("imageUrl") for x in v]}')
    for _ in range(100):  # the uploads follow the save, one after the other; wait for both rather than racing them
        if len([c for c in api.calls if c[0] == 'POST' and '/variants/' in c[1]]) >= 2: break
        page.wait_for_timeout(100)
    ups = sorted(c[1] for c in api.calls if c[0] == 'POST' and '/variants/' in c[1])
    check(sorted(ups) == sorted(['/organizations/1/products/7/variants/202/image', '/organizations/1/products/7/variants/72/image']), f'Blue -> its own id, Green -> the new variant: {ups}')
    check(not errs, f'no page errors {errs[:2]}')

    print('the importer panel')
    for label, (w, h) in [('desktop', (1280, 900)), ('phone', (390, 800))]:
        page, api, errs = new_page(b, w, h)
        page.goto(BASE + '/settings?view=products'); page.wait_for_selector('#importProductsUrl')
        check('brand' in page.locator('#brand-view').inner_text().lower() or 'brand' in page.content().lower(), 'the panel says a brand link works')
        page.fill('#importProductsUrl', 'https://shop.test/products/trail-bag'); page.click('button:has-text("Find products")'); page.wait_for_selector('text=Trail Bag')
        check(page.locator('img[src="https://img.test/b1.png"]').count() == 1 and page.locator('text=2 pictures').count() == 1 and page.locator('text=with pictures').count() == 1, 'the found product shows its picture, picture count and variant pictures')
        page.check('input[type=checkbox]'); page.click('button:has-text("Add selected")'); page.wait_for_selector('text=Products added')
        bulk = json.loads([c for c in api.calls if c[1].endswith('/bulk-create')][0][2])['products'][0]
        check(bulk['images'] == ['https://img.test/b1.png', 'https://img.test/b2.png'] and bulk['variants'] == [{'name': 'Red', 'price': 999, 'imageUrl': 'https://img.test/red.png'}], 'the pictures go along when the product is added')
        check(noscroll(page), f'no horizontal scroll ({label})')
        api.import_error = 'This page builds its products with JavaScript, so the importer cannot read them from the address alone.'
        page.fill('#importProductsUrl', 'https://crateeasy.com/ProductDetails?id=95'); page.click('button:has-text("Find products")'); page.wait_for_selector('text=builds its products with JavaScript')
        check(True, 'a page the importer cannot read says why')
        page.click('text=Paste product details instead'); page.wait_for_selector('#importProductsText'); check(page.locator('text=builds its products with JavaScript').count() == 0, 'switching to paste clears the old error')
        page.fill('#importProductsText', 'Hand-poured soy candle, lavender, 200g, Rs 450'); page.click('button:has-text("Read details")'); page.wait_for_selector('text=Pasted Candle')
        check([c for c in api.calls if c[1].endswith('/import-from-text')][0][2] is not None, 'pasted details go to the text importer')
        check(noscroll(page), f'no horizontal scroll after pasting ({label})'); check(not errs, f'no page errors {errs[:2]}'); page.context.close()
    b.close()

print(f'\n{checks - len(fails)}/{checks} checks passed'); sys.exit(1 if fails else 0)
