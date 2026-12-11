# Browser checks for Create content opening the Library tab with the full form, and for uploading your own media on all three kinds. Run against `next start -p 3100`; the API is mocked.
import sys, json, re, struct, zlib
from playwright.sync_api import sync_playwright
_here = __file__; __file__ = _here.replace('createmerge_e2e.py', 'create_e2e.py')
src = open(__file__).read().split("\nwith sync_playwright() as p:\n")[0]
exec(src); __file__ = _here  # BASE, check, mock, noscroll, text, fails, checks, DATA, new, body, start, fill

def png():
    raw = b''.join(b'\x00' + b'\x33\x66\xcc' * 4 for _ in range(4))
    def chunk(t, d): c = struct.pack('>I', len(d)) + t + d; return c + struct.pack('>I', zlib.crc32(t + d) & 0xffffffff)
    return b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', 4, 4, 8, 2, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(raw)) + chunk(b'IEND', b'')
IMG = lambda n: {'name': n, 'mimeType': 'image/png', 'buffer': png()}
VID = {'name': 'clip.mp4', 'mimeType': 'video/mp4', 'buffer': b'\x00\x00\x00\x18ftypmp42' + b'\x00' * 64}

DATA2 = {**DATA, 'social-accounts': {'accounts': [{'id': 11, 'platform': 'facebook', 'accountName': 'My Page', 'status': 'connected'}, {'id': 12, 'platform': 'instagram', 'accountName': 'my.ig', 'status': 'connected'}]},
         'social-posts': {'posts': [{'id': 1, 'caption': 'An earlier post', 'status': 'draft', 'approvalStatus': 'pending', 'platform': 'facebook'}]}, 'carousels': {'carousels': []}, 'videos': {'videos': []}}

def raw_bodies(ctx):
    seen = []
    def rec(route):
        r = route.request
        if r.method in ('POST', 'PATCH'): seen.append((re.sub(r'^.*?/api/v1', '', r.url.split('?')[0]), r.headers.get('content-type', ''), r.post_data_buffer or b''))
        route.fallback()
    ctx.route('**/api/v1/**', rec)
    return seen
def hit(seen, suffix): return [s for s in seen if s[0].endswith(suffix)]

with sync_playwright() as p:
    b = p.chromium.launch()

    print('the bug: choosing another kind from the Create menu changes the page, not only the address')
    ctx = b.new_context(viewport={'width': 1280, 'height': 900}, bypass_csp=True); mock(ctx, DATA2); page = ctx.new_page(); errs = []; page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(BASE + '/content/library?type=posts'); page.wait_for_selector('#promo'); check(page.locator('[data-create-flow="post"]').count() == 1, 'Posts shows the post form')
    for key, kind, h2 in [('video', 'videos', 'Video'), ('carousel', 'carousels', 'Carousel'), ('content', 'posts', 'Social post')]:
        page.locator('aside [data-quick-create] button').click(); page.click(f'[data-create="{key}"]'); page.wait_for_url(f'**/content/library?type={kind}'); page.wait_for_selector(f'[data-create-flow="{ {"videos": "video", "carousels": "carousel", "posts": "post"}[kind] }"]')
        check(page.locator('#library-panel').get_attribute('data-library-kind') == kind and page.locator('form h2').first.inner_text() == h2, f'Create > {key}: the page is the {h2} form, not the previous one')
    # the same from the page's own tabs and from the chooser
    page.click('nav[aria-label="Library types"] a:has-text("Carousels")'); page.wait_for_selector('[data-create-flow="carousel"]'); check(page.locator('form h2').first.inner_text() == 'Carousel', 'switching Library tabs switches the form')
    page.goto(BASE + '/content/create'); page.wait_for_selector('button[data-type="video"]'); page.click('button[data-type="video"]'); page.wait_for_url('**/content/library?type=videos'); page.wait_for_selector('[data-create-flow="video"]')
    check(page.locator('nav[aria-label="Library types"] a[aria-current="page"]').inner_text().startswith('Videos'), 'Create content > Video opens the Library, on the Videos tab')
    page.click('text=Change what to create'); page.wait_for_selector('button[data-type]'); check(page.url.endswith('/content/create'), 'Change what to create returns to the chooser')
    page.goto(BASE + '/content/create?type=carousel'); page.wait_for_url('**/content/library?type=carousels'); check(True, 'an old /content/create?type= link lands on the right tab')

    print('each tab: the full form and what was made before')
    for kind, flow, listh in [('posts', 'post', 'Your posts'), ('carousels', 'carousel', 'Your carousels'), ('videos', 'video', 'Your videos')]:
        page.goto(BASE + f'/content/library?type={kind}'); page.wait_for_selector(f'[data-create-flow="{flow}"] #promo')
        check(page.locator('[role=radio]').count() == 6 and page.locator('button:has-text("Advanced settings")').count() == 1 and page.locator('#media-section').count() == 1, f'{kind}: goals, what you are promoting, advanced settings and media upload')
        check(page.locator(f'h2:has-text("{listh}")').count() == 1, f'{kind}: "{listh}" is listed under the form')
        check(page.locator('form').count() == 1, f'{kind}: only one form on the page (no older second form)'); check(noscroll(page), f'{kind}: no sideways scroll')
    page.goto(BASE + '/content/library?type=posts'); page.wait_for_selector('text=An earlier post'); check(True, 'saved posts are still listed')
    jl = page.locator('[data-jump-to-list]'); check('Your posts (1)' in jl.inner_text() and '1 awaiting approval' in jl.inner_text() and jl.locator('a').get_attribute('href') == '#your-posts', 'a line says how many posts there are and how many await approval, and jumps to them')
    jl.locator('a').click(); page.wait_for_function("location.hash === '#your-posts'"); check(page.locator('#your-posts').is_visible(), 'the jump lands on the list')
    ctx.close()

    print('a post with two photos')
    ctx = b.new_context(viewport={'width': 1280, 'height': 900}, bypass_csp=True); mock(ctx, DATA2); seen = raw_bodies(ctx); page = ctx.new_page()
    page.goto(BASE + '/content/library?type=posts'); page.wait_for_selector('#promo'); fill(page)
    page.set_input_files('#media-post', [IMG('a.png'), IMG('b.png')]); page.wait_for_selector('[data-media-item]'); check(page.locator('[data-media-item]').count() == 2, 'two previews')
    page.click('[aria-label="Move b.png earlier"]'); check(page.locator('[data-media-item] button[aria-label^="Remove"]').first.get_attribute('aria-label') == 'Remove b.png', 'order can be changed')
    page.click('[aria-label="Remove a.png"]'); check(page.locator('[data-media-item]').count() == 1, 'a file can be removed'); page.set_input_files('#media-post', [IMG('c.png')]); check(page.locator('[data-media-item]').count() == 2, 'more can be added')
    page.locator('[data-media-use] [role=radio]:has-text("Post it as it is")').click(); check(page.locator('[data-media-use] [role=radio][aria-checked=true]').inner_text().startswith('Post it as it is'), 'they can be posted as they are, instead of used as a reference')
    page.click('button:has-text("Create social post")'); page.wait_for_selector('#hooks li'); page.click('button:has-text("Use this hook")'); page.wait_for_selector('#results li')
    card = page.locator('#results li[data-platform="instagram"]'); check(card.locator('[data-with-media]').inner_text().startswith('Posts with your 2 uploaded files'), 'the result says which files it will post with')
    card.locator('button:has-text("Save as draft")').click(); card.locator('[role=status]').wait_for()
    fc = hit(seen, '/social-posts/from-caption/7'); check(len(fc) == 1 and fc[0][1].startswith('multipart/form-data') and fc[0][2].count(b'name="media"') == 2 and b'name="socialAccountId"' in fc[0][2], f'the post is saved with both files in one request ({fc[0][1][:20] if fc else None})')
    ctx.close()

    print('a post with no media still saves as plain JSON')
    ctx = b.new_context(viewport={'width': 1280, 'height': 900}, bypass_csp=True); mock(ctx, DATA2); seen = raw_bodies(ctx); page = ctx.new_page()
    page.goto(BASE + '/content/library?type=posts'); page.wait_for_selector('#promo'); fill(page); page.click('button:has-text("Create social post")'); page.wait_for_selector('#hooks li'); page.click('button:has-text("Use this hook")'); page.wait_for_selector('#results li')
    page.locator('#results li[data-platform="facebook"] button:has-text("Save as draft")').click(); page.locator('#results li[data-platform="facebook"] [role=status]').wait_for(); fc = hit(seen, '/social-posts/from-caption/7')
    check(fc and fc[0][1].startswith('application/json') and json.loads(fc[0][2])['socialAccountId'] == 11, 'unchanged: JSON with the account'); ctx.close()

    print('a carousel from your own images')
    ctx = b.new_context(viewport={'width': 1280, 'height': 900}, bypass_csp=True); mock(ctx, DATA2); seen = raw_bodies(ctx); page = ctx.new_page()
    page.goto(BASE + '/content/library?type=carousels'); page.wait_for_selector('#promo'); fill(page, promo='Our monsoon range')
    btn = page.locator('button:has-text("Create carousel")'); check(btn.is_enabled(), 'with no media it is made by the AI as before')
    page.set_input_files('#media-carousel', [IMG('one.png')]); check(page.locator('#media-problem').count() == 0 and page.locator('button[type=submit]').is_enabled(), 'one image is enough as a reference: the AI designs the slides around it')
    page.locator('[data-media-use] [role=radio]:has-text("Use my images as the slides")').click(); check('at least 2' in text(page, '#media-problem') and page.locator('button[type=submit]').is_disabled(), 'as the slides themselves, one image is not a carousel: the reason is shown and it cannot be submitted')
    page.set_input_files('#media-carousel', [VID]); check(page.locator('#media-problem').count() == 1, 'a video is refused for a carousel')
    page.click('[aria-label="Remove clip.mp4"]'); page.click('[aria-label="Remove one.png"]'); page.set_input_files('#media-carousel', [IMG('one.png'), IMG('two.png')])
    check(page.locator('#media-problem').count() == 0 and 'used as they are' in text(page, '#media-note'), 'two images are fine, with a note on what happens'); check(page.locator('button[type=submit]').inner_text() == 'Write the caption', 'the button says what will be made')
    page.click('button:has-text("Advanced settings")'); check(page.locator('#advanced button[aria-pressed]').count() >= 2, 'platforms can be chosen for the caption'); page.click('#advanced button[aria-pressed="false"]:has-text("instagram")')
    page.click('button[type=submit]'); page.wait_for_selector('#results li'); check(len(hit(seen, '/carousels/generate')) == 0 and len(hit(seen, '/scripts/generate')) == 0 and len(hit(seen, '/hooks/generate')) == 0, 'no slides, script or hook were generated'); cap = [json.loads(x[2]) for x in hit(seen, '/captions/generate')]
    check(len(cap) == 1 and cap[0]['objective'] == 'conversion' and 'instagram' in cap[0]['platforms'] and 'hookId' not in cap[0], f'only a caption was asked for, with the goal and platform: {cap[0] if cap else None}')
    card = page.locator('#results li[data-platform="instagram"]'); card.locator('button:has-text("Save as draft")').click(); card.locator('[role=status]').wait_for(); fc = hit(seen, '/social-posts/from-caption/7')
    check(fc and fc[0][2].count(b'name="media"') == 2, 'saved as a post with both images, in order'); check(page.locator('#hook, [id$="-hook"]').count() == 0, 'no hook section for own media'); ctx.close()

    print('the carousel look: style, continuous background, product photo')
    ctx = b.new_context(viewport={'width': 1280, 'height': 900}, bypass_csp=True); mock(ctx, DATA2); seen = raw_bodies(ctx); page = ctx.new_page()
    page.goto(BASE + '/content/library?type=carousels'); page.wait_for_selector('#promo'); fill(page, promo='Our monsoon range'); page.click('button:has-text("Advanced settings")')
    check(page.locator('[aria-label="Style of carousel"]').count() == 1 and page.locator('[aria-label="Continuous AI background"]').input_value() == 'auto', 'style of carousel and the continuous AI background are in Advanced (Auto to begin with)')
    check(page.locator('#use-product-photo').count() == 0, 'the product photo option appears once a product is chosen'); page.select_option('[aria-label="Product"]', 'Leather Backpack')
    check(page.locator('#use-product-photo').is_checked() and 'no photos yet' in text(page, '#product-photo-missing'), 'it is on by default, with a note when the product has no photos')
    page.select_option('[aria-label="Style of carousel"]', 'list'); page.select_option('[aria-label="Continuous AI background"]', 'always'); page.uncheck('#use-product-photo')
    page.click('button[type=submit]'); page.wait_for_selector('section[aria-label="Generated content"]'); g = [json.loads(x[2]) for x in hit(seen, '/carousels/generate')]
    check(g and g[0]['archetype'] == 'list' and g[0]['useGeneratedBackdrop'] is True and g[0]['useProductPhoto'] is False and g[0]['productId'] == 1, f'all three travel with the request: {g[:1]}')
    page.goto(BASE + '/content/library?type=carousels'); page.wait_for_selector('#promo'); fill(page, promo='Our monsoon range'); page.click('button[type=submit]'); page.wait_for_selector('section[aria-label="Generated content"]')
    g2 = [json.loads(x[2]) for x in hit(seen, '/carousels/generate')][-1]; check('useProductPhoto' not in g2 and 'useGeneratedBackdrop' not in g2, 'left alone, nothing extra is sent'); ctx.close()

    print('a video from your own file')
    ctx = b.new_context(viewport={'width': 1280, 'height': 900}, bypass_csp=True); mock(ctx, DATA2); seen = raw_bodies(ctx); page = ctx.new_page()
    page.goto(BASE + '/content/library?type=videos'); page.wait_for_selector('#promo'); fill(page, promo='Behind the scenes')
    page.set_input_files('#media-video', [IMG('x.png')]); check('video file' in text(page, '#media-problem'), 'an image is not a video: reason shown')
    page.click('[aria-label="Remove x.png"]'); page.set_input_files('#media-video', [VID]); check(page.locator('#media-problem').count() == 0, 'one video file is accepted')
    page.click('button:has-text("Advanced settings")'); check(page.locator('#video-music').count() == 0, 'background music is hidden when using your own video')
    page.click('button[type=submit]'); page.wait_for_selector('#results li'); check(len(hit(seen, '/scripts/generate')) == 0 and len(hit(seen, '/captions/generate')) == 1, 'no script was written, only a caption')
    card = page.locator('#results li[data-platform="instagram"], #results li[data-platform="facebook"]').first; card.locator('button:has-text("Save as draft")').click(); card.locator('[role=status]').wait_for(); fc = hit(seen, '/social-posts/from-caption/7'); check(fc and fc[0][2].count(b'name="media"') == 1, 'the video goes with the post'); ctx.close()

    print('the AI-made video still works, with optional music')
    ctx = b.new_context(viewport={'width': 1280, 'height': 900}, bypass_csp=True); mock(ctx, DATA2); seen = raw_bodies(ctx); page = ctx.new_page()
    page.goto(BASE + '/content/library?type=videos'); page.wait_for_selector('#promo'); fill(page, promo='Behind the scenes'); page.click('button:has-text("Advanced settings")')
    page.set_input_files('#video-music', {'name': 'song.mp3', 'mimeType': 'audio/mpeg', 'buffer': b'ID3' + b'\x00' * 50}); page.click('button[type=submit]'); page.wait_for_selector('#part-hook'); page.click('button:has-text("Make the video")')
    page.wait_for_selector('section[aria-label="Created"]'); vg = hit(seen, '/videos/generate')
    check(len(vg) == 1 and vg[0][2].count(b'name="music"') == 1 and b'name="scriptId"' in vg[0][2], 'the music file travels with the video request'); ctx.close()

    print('an idea carries over to the tab for its kind')
    ctx = b.new_context(viewport={'width': 1280, 'height': 900}, bypass_csp=True); mock(ctx, DATA2); seen = raw_bodies(ctx); page = ctx.new_page()
    page.goto(BASE + '/content/create'); page.click('#ideas button:has-text("Show ideas")'); page.wait_for_selector('#idea-list li'); page.click('#idea-list button:has-text("Use this idea")'); page.wait_for_url('**/content/library?type=carousels'); page.wait_for_selector('#idea-card')
    check('rainy-commute' in text(page, '#idea-card') and page.locator('#promo').input_value().startswith('The rainy-commute') and page.locator('[role=radio][aria-checked="true"]').count() == 1, 'the carousel tab opens with the idea filled in')
    page.click('button[type=submit]'); page.wait_for_selector('section[aria-label="Generated content"]'); g = [json.loads(x[2]) for x in hit(seen, '/carousels/generate')]; check(g and g[0]['opportunityId'] == 21 and g[0]['productId'] == 1, f'the idea and its product travel with the request: {g[:1]}'); ctx.close()

    print('phone')
    ctx = b.new_context(viewport={'width': 375, 'height': 700}, bypass_csp=True, has_touch=True); mock(ctx, DATA2); page = ctx.new_page(); errs = []; page.on('pageerror', lambda e: errs.append(str(e)))
    for kind, mid in [('posts', 'post'), ('carousels', 'carousel'), ('videos', 'video')]:
        page.goto(BASE + f'/content/library?type={kind}'); page.wait_for_selector('#promo'); fill(page); page.set_input_files(f'#media-{mid}', [IMG('a.png'), IMG('b.png')] if mid != 'video' else [VID]); page.wait_for_selector('[data-media-item]')
        check(noscroll(page), f'phone {kind}: no sideways scroll with media attached')
        sb = page.locator('button[type=submit]'); sb.scroll_into_view_if_needed(); bb = sb.bounding_box(); check(bb['y'] >= 0 and bb['y'] + bb['height'] <= 701, f'phone {kind}: the submit button can be scrolled to')
    page.screenshot(path='/tmp/claude-0/create_phone.png', full_page=True); check(not errs, f'no page errors {errs[:2]}'); ctx.close()
    b.close()
print(f'\n{checks} checks, {len(fails)} failed'); sys.exit(1 if fails else 0)
