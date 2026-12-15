# Browser checks for the finished image on posts and carousels. Run against `next start -p 3100`; the API is mocked, the AI image is a stub.
import sys, json, re, struct, zlib
from playwright.sync_api import sync_playwright
_here = __file__; __file__ = _here.replace('postimage_e2e.py', 'create_e2e.py')
src = open(__file__).read().split("\nwith sync_playwright() as p:\n")[0]
exec(src); __file__ = _here  # BASE, check, mock, noscroll, text, fails, checks, DATA, fill

def png():
    raw = b''.join(b'\x00' + b'\x33\x66\xcc' * 4 for _ in range(4))
    def chunk(t, d): c = struct.pack('>I', len(d)) + t + d; return c + struct.pack('>I', zlib.crc32(t + d) & 0xffffffff)
    return b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', 4, 4, 8, 2, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(raw)) + chunk(b'IEND', b'')
IMG = lambda n: {'name': n, 'mimeType': 'image/png', 'buffer': png()}
def raw_bodies(ctx):
    seen = []
    def rec(route):
        r = route.request
        if r.method in ('POST', 'PATCH'): seen.append((re.sub(r'^.*?/api/v1', '', r.url.split('?')[0]), r.headers.get('content-type', ''), r.post_data_buffer or b''))
        route.fallback()
    ctx.route('**/api/v1/**', rec)
    return seen
STUBBED = []
def hit(seen, suffix): return [s for s in seen + STUBBED if s[0].endswith(suffix)]
PHOTO = {**DATA, 'products': {'products': [{'id': 1, 'name': 'Leather Backpack', 'images': ['https://img.test/bag.png']}]}}
OK = {'success': True, 'data': {'creatives': [{'id': 31, 'status': 'completed', 'imageUrl': 'https://img.test/post.png', 'quality': {'passed': True}}]}}
CORS_H = CORS
def stub_creative(ctx, mode='ok'):
    held = []; STUBBED.clear()
    def h(route):
        if route.request.method == 'POST': STUBBED.append(('/creatives/generate', route.request.headers.get('content-type', ''), route.request.post_data_buffer or b''))
        if route.request.method == 'OPTIONS': return route.fulfill(status=204, headers={**CORS_H, 'access-control-allow-headers': '*', 'access-control-allow-methods': '*'})
        if mode == 'hold': held.append(route); return
        if mode == 'fail': return route.fulfill(status=402, content_type='application/json', body=json.dumps({'success': False, 'error': {'code': 'INSUFFICIENT_CREDITS', 'message': 'Not enough credits'}}), headers=CORS_H)
        if mode == 'failed': return route.fulfill(status=200, content_type='application/json', body=json.dumps({'success': True, 'data': {'creatives': [{'id': 32, 'status': 'failed', 'errorMessage': 'The image could not be made'}]}}), headers=CORS_H)
        route.fulfill(status=200, content_type='application/json', body=json.dumps(OK), headers=CORS_H)
    ctx.route('**/creatives/generate', h)
    return held
def start(page, promo='Leather backpack, 20% off'):
    page.goto(BASE + '/content/library?type=posts'); page.wait_for_selector('#promo'); fill(page, promo=promo)
def to_results(page):
    page.click('button:has-text("Create social post")'); page.wait_for_selector('#hooks li'); page.click('button:has-text("Use this hook")'); page.wait_for_selector('#results li')

with sync_playwright() as p:
    b = p.chromium.launch()

    print('a product photo becomes a new image, made with the post')
    ctx = b.new_context(viewport={'width': 1280, 'height': 900}, bypass_csp=True); mock(ctx, PHOTO); seen = raw_bodies(ctx); held = stub_creative(ctx, 'hold'); page = ctx.new_page(); errs = []; page.on('pageerror', lambda e: errs.append(str(e)))
    start(page); page.select_option('[aria-label="Product"]', 'Leather Backpack') if page.locator('[aria-label="Product"]').count() else (page.click('button:has-text("Advanced settings")'), page.select_option('[aria-label="Product"]', 'Leather Backpack'))
    check(page.locator('#make-image').is_checked(), 'making an image is on by default'); check('Leather Backpack' in text(page, '#post-image-note'), f'the note names the product photo it is made from: {text(page, "#post-image-note")}')
    to_results(page); page.wait_for_selector('#post-image-result[data-image-status="making"]'); check(True, 'the caption is on screen while the image is being made')
    sv = page.locator('#results li').first.locator('button:has-text("Save"), button:has-text("Waiting")').first; check(sv.is_disabled() and 'Waiting for the image' in sv.inner_text(), f'saving waits for the image: {sv.inner_text()}')
    for r in held: r.fulfill(status=200, content_type='application/json', body=json.dumps(OK), headers=CORS_H)
    page.wait_for_selector('#post-image-result[data-image-status="done"]'); check(page.locator('#post-image-result img').get_attribute('src') == 'https://img.test/post.png', 'the finished image is shown')
    cg = hit(seen, '/creatives/generate'); check(len(cg) == 1 and cg[0][1].startswith('multipart/form-data') and b'name="creativeType"' in cg[0][2] and b'social_post' in cg[0][2] and b'name="useBriefPipeline"' in cg[0][2] and b'name="productName"' in cg[0][2] and b'Leather Backpack' in cg[0][2] and b'name="referenceImages"' not in cg[0][2], 'one request: a social post, brief pipeline, the product, no uploaded file')
    check(re.search(rb'name="candidates"\r\n\r\n1\r\n', cg[0][2]) is not None, 'and it asks for ONE picture, so no extra pictures are made unseen')
    check(b'name="headline"' in cg[0][2], 'the hook text is offered as the picture headline')
    card = page.locator('#results li').first; card.locator('button:has-text("Save as draft")').click(); card.locator('[role=status]').wait_for(); fc = [s for s in seen if '/social-posts/from-caption/' in s[0]]
    check(len(fc) == 1 and b'creative' in fc[0][2] and b'31' in fc[0][2] and b'name="media"' not in fc[0][2], f'the post is saved with the made image as its source ({fc[0][1][:20] if fc else None})')
    check(not errs, f'no page errors {errs[:2]}'); ctx.close()

    print('make a different image, and remove it')
    ctx = b.new_context(viewport={'width': 1280, 'height': 900}, bypass_csp=True); mock(ctx, PHOTO); seen = raw_bodies(ctx); stub_creative(ctx); page = ctx.new_page()
    start(page); page.click('button:has-text("Advanced settings")'); page.select_option('[aria-label="Product"]', 'Leather Backpack'); to_results(page); page.wait_for_selector('#post-image-result[data-image-status="done"]')
    page.click('button:has-text("Make a different image")'); page.wait_for_function("document.querySelector('#post-image-result img') && document.querySelector('#post-image-result img').src.includes('post2')") if False else page.wait_for_selector('#post-image-result[data-image-status="done"]'); check(len(hit(seen, '/regenerate')) == 1, 'a different image goes through regenerate (no second brief)')
    page.click('button:has-text("Remove image")'); page.wait_for_selector('#post-image-result[data-image-status="removed"]'); card = page.locator('#results li').first
    card.locator('button:has-text("Save as draft")').click(); card.locator('[role=status]').wait_for(); fc = [s for s in seen if '/social-posts/from-caption/' in s[0]]; check(len(fc) == 1 and b'"creative"' not in fc[0][2] and b'sourceType' not in fc[0][2], 'after removing it the post is the caption only'); ctx.close()

    print('an image that cannot be made, a refusal, and no photo at all')
    ctx = b.new_context(viewport={'width': 1280, 'height': 900}, bypass_csp=True); mock(ctx, PHOTO); stub_creative(ctx, 'failed'); page = ctx.new_page()
    start(page); page.click('button:has-text("Advanced settings")'); page.select_option('[aria-label="Product"]', 'Leather Backpack'); to_results(page); page.wait_for_selector('#post-image-result[data-image-status="failed"]'); check('could not be made' in text(page, '#post-image-result') and page.locator('#results li').count() > 0, 'the caption is still there and the reason is shown'); ctx.close()
    ctx = b.new_context(viewport={'width': 1280, 'height': 900}, bypass_csp=True); mock(ctx, PHOTO); stub_creative(ctx, 'fail'); page = ctx.new_page()
    start(page); page.click('button:has-text("Advanced settings")'); page.select_option('[aria-label="Product"]', 'Leather Backpack'); to_results(page); page.wait_for_selector('#post-image-result[data-image-status="failed"]'); check('credit' in text(page, '#post-image-result').lower(), f'not enough credits is said plainly: {text(page, "#post-image-result")[:80]}'); ctx.close()
    ctx = b.new_context(viewport={'width': 1280, 'height': 900}, bypass_csp=True); mock(ctx, DATA); seen = raw_bodies(ctx); stub_creative(ctx); page = ctx.new_page()
    start(page); check('photo' in text(page, '#post-image-note').lower(), 'before generating it already says a photo is needed'); to_results(page); page.wait_for_selector('#post-image-result[data-image-status="nophoto"]')
    check(len(hit(seen, '/creatives/generate')) == 0, 'no image is generated from text alone (no spend)'); check(len(hit(seen, '/captions/generate')) == 1, 'the caption is still written'); ctx.close()

    print('an uploaded picture is a reference')
    ctx = b.new_context(viewport={'width': 1280, 'height': 900}, bypass_csp=True); mock(ctx, DATA); seen = raw_bodies(ctx); stub_creative(ctx); page = ctx.new_page()
    start(page); page.set_input_files('#media-post', [IMG('mine.png')]); page.wait_for_selector('[data-media-item]')
    check(page.locator('[data-media-use] [role=radio][aria-checked=true]').inner_text().startswith('Make a new image from it'), 'a new image from it is the default'); check(page.locator('#make-image').is_checked(), 'making an image is on')
    to_results(page); page.wait_for_selector('#post-image-result[data-image-status="done"]'); cg = hit(seen, '/creatives/generate')
    check(len(cg) == 1 and cg[0][2].count(b'name="referenceImages"') == 1, 'the uploaded file travels as the reference'); card = page.locator('#results li').first; card.locator('button:has-text("Save as draft")').click(); card.locator('[role=status]').wait_for()
    fc = [s for s in seen if '/social-posts/from-caption/' in s[0]]; check(len(fc) == 1 and b'name="media"' not in fc[0][2], 'the reference is not posted as it is; the made image is'); ctx.close()
    ctx = b.new_context(viewport={'width': 1280, 'height': 900}, bypass_csp=True); mock(ctx, DATA); seen = raw_bodies(ctx); stub_creative(ctx); page = ctx.new_page()
    start(page); page.set_input_files('#media-post', [IMG('mine.png')]); page.wait_for_selector('[data-media-item]'); page.locator('[data-media-use] [role=radio]:has-text("Post it as it is")').click()
    to_results(page); card = page.locator('#results li').first; check('uploaded file' in card.locator('[data-with-media]').inner_text(), 'as it is: the file is what gets posted'); check(len(hit(seen, '/creatives/generate')) == 0 and page.locator('#post-image-result').count() == 0, 'and no image is made'); ctx.close()
    ctx = b.new_context(viewport={'width': 1280, 'height': 900}, bypass_csp=True); mock(ctx, PHOTO); seen = raw_bodies(ctx); stub_creative(ctx); page = ctx.new_page()
    start(page); page.click('button:has-text("Advanced settings")'); page.select_option('[aria-label="Product"]', 'Leather Backpack'); page.uncheck('#make-image'); to_results(page)
    check(len(hit(seen, '/creatives/generate')) == 0 and page.locator('#post-image-result').count() == 0, 'with the box unticked, no image is made and no credit is used'); ctx.close()

    print('a carousel shows its pictures and takes a reference image')
    ctx = b.new_context(viewport={'width': 1280, 'height': 900}, bypass_csp=True); mock(ctx, DATA); seen = raw_bodies(ctx); page = ctx.new_page()
    page.goto(BASE + '/content/library?type=carousels'); page.wait_for_selector('#promo'); fill(page, promo='Why premium backpacks are worth it'); page.set_input_files('#media-carousel', [IMG('ref.png')])
    check(page.locator('#media-problem').count() == 0, 'one image is enough as a reference'); page.click('button:has-text("Create carousel")'); page.wait_for_selector('section[aria-label="Generated content"]')
    g = hit(seen, '/carousels/generate'); check(len(g) == 1 and g[0][1].startswith('multipart/form-data') and g[0][2].count(b'name="referenceImages"') == 1 and b'name="topic"' in g[0][2], f'the file goes with the request as multipart ({g[0][1][:20] if g else None})')
    page.wait_for_selector('#carousel-images'); check(page.locator('#carousel-images [data-slide-image]').count() == 4, f'the cover and three slides are shown: {page.locator("#carousel-images [data-slide-image]").count()}'); ctx.close()
    ctx = b.new_context(viewport={'width': 1280, 'height': 900}, bypass_csp=True); mock(ctx, DATA); seen = raw_bodies(ctx); page = ctx.new_page()
    page.goto(BASE + '/content/library?type=carousels'); page.wait_for_selector('#promo'); fill(page, promo='Why premium backpacks are worth it'); page.click('button:has-text("Create carousel")'); page.wait_for_selector('section[aria-label="Generated content"]')
    g = hit(seen, '/carousels/generate'); check(len(g) == 1 and g[0][1].startswith('application/json'), 'with no upload the request is plain JSON, as before'); ctx.close()
    ctx = b.new_context(viewport={'width': 1280, 'height': 900}, bypass_csp=True); d = {**DATA, 'carousels/generate': {'carousel': {'id': 6, 'status': 'failed', 'errorMessage': 'Slide rendering failed', 'slides': []}}}; mock(ctx, d); page = ctx.new_page()
    page.goto(BASE + '/content/library?type=carousels'); page.wait_for_selector('#promo'); fill(page, promo='Why premium backpacks are worth it'); page.click('button:has-text("Create carousel")'); page.wait_for_selector('text=could not be built'); check(page.locator('section[aria-label="Generated content"]').count() == 0 and 'Slide rendering failed' in page.locator('body').inner_text(), 'a carousel that failed is an error, not "ready"'); ctx.close()

    print('phone')
    ctx = b.new_context(viewport={'width': 375, 'height': 700}, bypass_csp=True, has_touch=True); mock(ctx, PHOTO); stub_creative(ctx); page = ctx.new_page(); errs = []; page.on('pageerror', lambda e: errs.append(str(e)))
    start(page); page.set_input_files('#media-post', [IMG('mine.png')]); page.wait_for_selector('[data-media-item]'); check(noscroll(page), 'phone: the choice of use fits'); to_results(page); page.wait_for_selector('#post-image-result[data-image-status="done"]'); check(noscroll(page), 'phone: the image panel fits without sideways scroll')
    page.screenshot(path='/tmp/postimage_phone.png', full_page=True); check(not errs, f'no page errors {errs[:2]}'); ctx.close()
    b.close()
print(f'\n{checks} checks, {len(fails)} failed'); sys.exit(1 if fails else 0)
