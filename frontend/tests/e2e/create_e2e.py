# Browser checks for the unified Create content flow (Step 5). Run against `next start -p 3100`; the API is mocked.
import sys, json, re, time
from playwright.sync_api import sync_playwright
src = open(__file__.replace('create_e2e.py', 'home_e2e.py')).read().split("with sync_playwright() as p:")[0]
sys.argv = sys.argv[:2] if len(sys.argv) > 1 else ['x']
exec(src)  # BASE, CORS, check, mock, noscroll, text, fails, checks

DATA = {
  'personas': {'personas': [{'id': 1, 'name': 'Busy Parents'}, {'id': 2, 'name': 'Student Travellers'}]},
  'content-pillars': {'pillars': [{'id': 1, 'name': 'Education'}, {'id': 2, 'name': 'Social proof'}]},
  'products': {'products': [{'id': 1, 'name': 'Leather Backpack', 'images': []}]},
  'social-accounts': {'accounts': [{'id': 11, 'platform': 'facebook', 'accountName': 'My Page', 'status': 'connected'}]},
  'captions/generate': {'captions': [{'platform': 'facebook', 'text': 'Meet the backpack that lasts.', 'hashtags': ['#gear']}, {'platform': 'instagram', 'text': 'Pack light, go far.', 'hashtags': []}]},
  'captions/bulk-create': {'captions': [{'id': 7}]},
  'social-posts/from-caption/7': {'post': {'id': 99, 'status': 'draft'}},
  'carousels/generate': {'carousel': {'id': 5, 'status': 'completed'}},
  'videos/generate': {'video': {'id': 6, 'status': 'generating'}},
  'home-summary': {'summary': {'needsAttention': {}, 'goals': [], 'upcomingPosts': [], 'ads': None}},
}

def new(b, vp=(1280, 900), fail=(), data=DATA):
    ctx = b.new_context(viewport={'width': vp[0], 'height': vp[1]}, bypass_csp=True)
    calls = mock(ctx, data, fail=fail)
    bodies = []
    def rec(route):
        r = route.request
        if r.method in ('POST', 'PATCH'): bodies.append((re.sub(r'^.*?/api/v1', '', r.url.split('?')[0]), r.post_data or ''))
        route.fallback()
    ctx.route('**/api/v1/**', rec)
    return ctx, calls, bodies
def body(bodies, suffix):
    for pth, b in bodies:
        if pth.endswith(suffix):
            try: return json.loads(b)
            except Exception: return b
    return None
def start(page, typ):
    page.goto(BASE + '/content/create'); page.wait_for_selector(f'button[data-type="{typ}"]'); page.click(f'button[data-type="{typ}"]'); page.wait_for_selector('form, section[aria-label="Ad creative"]')
def fill(page, goal='Conversion', promo='Leather backpack, 20% off'):
    page.click(f'[role=radio]:has-text("{goal}")'); page.fill('#promo', promo)

with sync_playwright() as p:
    b = p.chromium.launch()
    print('first screen')
    ctx, calls, bodies = new(b); page = ctx.new_page()
    page.goto(BASE + '/content/create'); page.wait_for_selector('h2:has-text("What do you want to create?")')
    check([x.inner_text().split('\n')[0] for x in page.locator('button[data-type]').all()] == ['Social post', 'Carousel', 'Video', 'Ad creative'], 'four options')
    check(page.locator('main nav[aria-label="Content pages"] a[aria-current="page"]').inner_text() == 'Create', 'the Create tab is current')
    check(page.locator('#promo').count() == 0, 'nothing else is asked yet')
    page.screenshot(path='/tmp/claude-0/create_type.png')

    print('social post, end to end')
    page.click('button[data-type="post"]'); page.wait_for_selector('#promo')
    check(page.locator('[role=radio]').count() == 6, 'six goals')
    check(page.locator('button:has-text("Create social post")').is_disabled(), 'cannot submit before choosing a goal and typing')
    check('Busy Parents' in text(page, '#audience-note'), 'audience comes from existing personas, nothing to set')
    check(page.locator('#advanced').count() == 0, 'advanced is hidden')
    page.click('[role=radio]:has-text("Conversion")'); page.fill('#promo', 'ab'); check('at least 3' in text(page, 'form'), 'short text is explained')
    page.fill('#promo', 'Leather backpack, 20% off'); check(page.locator('button:has-text("Create social post")').is_enabled(), 'enabled once goal + text are set')
    page.click('button:has-text("Advanced settings")'); page.wait_for_selector('#advanced')
    for lab in ('Content pillar', 'Audience segment', 'Tone', 'Hook style', 'Call to action'): check(page.locator(f'#advanced [aria-label="{lab}"]').count() == 1, f'advanced has {lab}')
    check([t.lower() for t in page.locator('#advanced button[aria-pressed="true"]').all_inner_texts()] == ['facebook'], 'platform defaults to the connected one')
    page.select_option('[aria-label="Content pillar"]', 'Education'); page.select_option('[aria-label="Tone"]', 'Playful'); page.fill('[aria-label="Call to action"]', 'Shop now')
    page.click('#advanced button:has-text("instagram")')
    page.click('button:has-text("Create social post")'); page.wait_for_selector('#results li')
    g = body(bodies, '/captions/generate')
    check(g and g['topic'] == 'Leather backpack, 20% off (goal: drive sales or sign-ups; tone: playful; call to action: Shop now)' and g['pillarName'] == 'Education' and sorted(g['platforms']) == ['facebook', 'instagram'], f'generator got the brief: {g}')
    check(page.locator('#results li').count() == 2, 'two options shown')
    fb = page.locator('#results li[data-platform="facebook"]'); ig = page.locator('#results li[data-platform="instagram"]')
    check(fb.locator('select[aria-label="Post to"]').count() == 1 and ig.locator('select').count() == 0 and 'Connect one' in ig.inner_text(), 'accounts offered only where one matches; otherwise a way to connect')
    fb.locator('button:has-text("Save as draft")').click(); fb.locator('[role=status]').wait_for()
    sb = body(bodies, '/captions/bulk-create'); check(sb and sb['captions'][0]['text'] == 'Meet the backpack that lasts.' and sb['captions'][0]['platform'] == 'facebook', 'caption saved to the library first')
    pb = body(bodies, '/social-posts/from-caption/7'); check(pb == {'socialAccountId': 11}, f'then made a post from it with no schedule (a draft): {pb}')
    check('Saved as a draft' in fb.inner_text() and fb.locator('a[href="/content/drafts"]').count() == 1, 'confirms and links to Drafts')
    check(not any('publish' in pth for pth, _ in bodies), 'nothing is published')
    ig.locator('button:has-text("Save caption")').click(); ig.locator('[role=status]').wait_for(); check('Saved to your captions' in ig.inner_text(), 'a caption without an account is kept in the library')
    page.screenshot(path='/tmp/claude-0/create_results.png', full_page=True)
    page.click('button:has-text("Change the brief")'); page.wait_for_selector('#promo'); check(page.input_value('#promo') == 'Leather backpack, 20% off', 'the brief is kept when going back')
    ctx.close()

    print('scheduling')
    ctx, calls, bodies = new(b); page = ctx.new_page(); start(page, 'post'); fill(page); page.click('button:has-text("Create social post")'); page.wait_for_selector('#results li')
    fb = page.locator('#results li[data-platform="facebook"]'); fb.locator('input[type=datetime-local]').fill('2030-01-02T10:30'); check(fb.locator('button:has-text("Schedule")').count() == 1, 'button becomes Schedule when a time is set')
    fb.locator('button:has-text("Schedule")').click(); fb.locator('[role=status]').wait_for(); pb = body(bodies, '/social-posts/from-caption/7')
    check(pb and pb['socialAccountId'] == 11 and pb['scheduledAt'].startswith('2030-01-02'), f'scheduledAt sent: {pb}'); check(fb.locator('a[href="/content/scheduled"]').count() == 1, 'links to Scheduled'); ctx.close()

    print('carousel')
    ctx, calls, bodies = new(b); page = ctx.new_page(); start(page, 'carousel'); fill(page, 'Education', 'Why premium backpacks are worth it')
    page.click('button:has-text("Advanced settings")'); check(page.locator('#advanced button[aria-pressed]').count() == 0, 'no platform picker for a carousel')
    page.select_option('[aria-label="Visual style"]', 'list'); page.select_option('[aria-label="Product"]', 'Leather Backpack'); page.click('button:has-text("Create carousel")'); page.wait_for_selector('section[aria-label="Created"]')
    g = body(bodies, '/carousels/generate'); check(g and g['topic'].startswith('Why premium backpacks are worth it (goal: educate the audience') and g['archetype'] == 'list' and g['productName'] == 'Leather Backpack', f'carousel request: {g}')
    check(page.locator('a[href="/carousels"]').count() >= 1 and 'ready' in text(page, 'section[aria-label="Created"]'), 'result links to Carousels'); ctx.close()

    print('video')
    ctx, calls, bodies = new(b); page = ctx.new_page(); start(page, 'video'); fill(page, 'Awareness', 'Our brand story in 30 seconds')
    check('not photorealistic' in text(page, 'form'), 'honest note shown'); page.click('button:has-text("Advanced settings")'); page.select_option('[aria-label="Video type"]', 'tiktok'); page.check('text=Add a voiceover')
    page.click('button:has-text("Create video")'); page.wait_for_selector('section[aria-label="Created"]'); raw = body(bodies, '/videos/generate') or ''
    check(all(s in raw for s in ['name="topic"', 'Our brand story in 30 seconds (goal: build awareness)', 'name="scriptType"', 'tiktok', 'name="includeVoiceover"', 'true']), 'video request carries topic, type and voiceover as form fields')
    check('being made' in text(page, 'section[aria-label="Created"]') and page.locator('a[href="/videos"]').count() >= 1, 'says it is being made and links to Videos'); ctx.close()

    print('ad creative hand-off')
    ctx, calls, bodies = new(b); page = ctx.new_page(); start(page, 'ad')
    check(page.locator('a[href="/creatives"]:has-text("Open Creative Studio")').count() == 1 and page.locator('#promo').count() == 0, 'ad creative goes to Creative Studio')
    check(not any('creatives/generate' in pth for pth, _ in bodies), 'no creative is generated from here'); ctx.close()

    print('errors and navigation')
    ctx, calls, bodies = new(b, fail=('captions/generate',)); page = ctx.new_page(); start(page, 'post'); fill(page); page.click('button:has-text("Create social post")'); page.wait_for_selector('[role=alert]', timeout=15000)
    check(page.locator('#promo').input_value() == 'Leather backpack, 20% off', 'a failure keeps the form and the text'); check(page.locator('button:has-text("Create social post")').is_enabled(), 'can try again'); ctx.close()
    ctx, calls, bodies = new(b, fail=('personas', 'content-pillars')); page = ctx.new_page(); start(page, 'post')
    check('Add a persona' in text(page, '#audience-note') or 'Written for your customers' in text(page, '#audience-note'), 'form works when personas/pillars fail to load'); fill(page); check(page.locator('button:has-text("Create social post")').is_enabled(), 'still submittable'); ctx.close()
    ctx, calls, bodies = new(b); page = ctx.new_page(); start(page, 'post'); page.click('text=← Change what to create'); page.wait_for_selector('button[data-type]'); check(True, 'back returns to the first question')
    check(page.locator('a[href="/content-batches"]').count() >= 1, 'a week of posts is still one link away'); ctx.close()

    print('overview and old pages')
    ctx, calls, bodies = new(b); page = ctx.new_page(); page.goto(BASE + '/content'); page.wait_for_selector('a:has-text("Create content")')
    check(page.locator('a:has-text("Create content")').get_attribute('href') == '/content/create', 'Overview button opens the flow')
    page.click('main nav[aria-label="Content pages"] button:has-text("More")'); more = page.locator('[role=menu] a').all_inner_texts()
    check('Content Batches' in more and 'Hooks' in more and 'Captions' in more and 'Scripts' in more and 'Carousels' in more and 'Videos' in more, f'old generators still under More: {more}')
    for route in ('/hooks', '/captions', '/scripts', '/carousels', '/videos', '/content-batches', '/creatives'):
        resp = page.goto(BASE + route); page.wait_for_timeout(1000); check(resp.status == 200 and 'This page could not be found' not in page.locator('body').inner_text(), f'{route} still resolves')
    ctx.close()

    print('mobile')
    ctx, calls, bodies = new(b, vp=(390, 800)); page = ctx.new_page(); start(page, 'post'); fill(page); page.click('button:has-text("Advanced settings")'); page.wait_for_selector('#advanced')
    check(noscroll(page), 'no horizontal scroll with advanced open'); page.screenshot(path='/tmp/claude-0/create_mobile.png', full_page=True)
    page.click('button:has-text("Create social post")'); page.wait_for_selector('#results li'); check(noscroll(page), 'no horizontal scroll on results'); ctx.close()
    b.close()
print(f'\n{checks} checks, {len(fails)} failed'); sys.exit(1 if fails else 0)
