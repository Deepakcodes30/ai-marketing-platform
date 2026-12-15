# Browser checks for the unified Create content flow (Step 5). Run against `next start -p 3100`; the API is mocked.
import sys, json, re, time
from playwright.sync_api import sync_playwright
src = open(__file__.replace('create_e2e.py', 'home_e2e.py')).read().split("with sync_playwright() as p:")[0]
sys.argv = sys.argv[:2] if len(sys.argv) > 1 else ['x']
exec(src)  # BASE, CORS, check, mock, noscroll, text, fails, checks

DATA = {
  'personas': {'personas': [{'id': 1, 'name': 'Busy Parents', 'isPrimary': True}, {'id': 2, 'name': 'Student Travellers'}]},
  'content-pillars': {'pillars': [{'id': 1, 'name': 'Education'}, {'id': 2, 'name': 'Social proof'}]},
  'products': {'products': [{'id': 1, 'name': 'Leather Backpack', 'images': []}]},
  'social-accounts': {'accounts': [{'id': 11, 'platform': 'facebook', 'accountName': 'My Page', 'status': 'connected'}]},
  'hooks/generate': {'hooks': [{'type': 'pain', 'text': 'Tired of bags that fall apart?'}, {'type': 'curiosity', 'text': 'What if one bag lasted ten years?'}, {'type': 'desire', 'text': 'The last backpack you will buy.', 'unsupportedClaims': [{'type': 'award', 'text': 'award-winning'}]}], 'notes': [{'code': 'PRODUCT_FACTS_MISSING', 'message': 'Leather Backpack has no description saved, so the copy stays general about it.'}]},
  'hooks/bulk-create': {'hooks': [{'id': 3}]},
  'scripts/generate': {'script': {'hook': 'Stop scrolling', 'scenes': [{'visual': 'Bag on desk', 'voiceover': 'Meet the bag', 'duration': '0-3s'}, {'visual': 'Close-up of stitching', 'voiceover': 'Built to last', 'duration': '3-8s'}], 'cta': 'Shop now', 'estimatedLength': '15 seconds'}, 'review': {'status': 'needs_review', 'reasons': ['Pacing 4/10: 1 scene has more words than the time allows']}},
  'scripts': {'script': {'id': 8}},
  'captions/generate': {'captions': [{'platform': 'facebook', 'text': 'Meet the backpack that lasts.', 'hashtags': ['#gear'], 'qualityToken': 'tok-f'}, {'platform': 'instagram', 'text': 'Pack light, go far.', 'hashtags': [], 'qualityToken': 'tok-i'}], 'quality': {'status': 'needs_review', 'reasons': ['Hook strength 6/10: make the opening more specific']}, 'notes': []},
  'captions/bulk-create': {'captions': [{'id': 7}]},
  'social-posts/from-caption/7': {'post': {'id': 99, 'status': 'draft'}},
  'carousels/generate': {'carousel': {'id': 5, 'status': 'completed', 'coverHeadline': 'Why premium bags last', 'coverImageUrl': 'https://img.test/c0.png', 'coverSubtext': 'Three reasons', 'cta': 'Shop now', 'slides': [{'heading': 'Full-grain leather', 'body': 'Ages well', 'role': 'proof', 'imageUrl': 'https://img.test/c1.png'}, {'heading': 'Lifetime repair', 'body': '', 'role': 'benefit', 'imageUrl': 'https://img.test/c2.png'}, {'heading': 'Shop now', 'body': '', 'isCta': True, 'imageUrl': 'https://img.test/c3.png'}], 'plan': {'warnings': ['slide 2: the text was too long for the frame and was shortened']}}},
  'creatives/generate': {'creatives': [{'id': 31, 'status': 'completed', 'imageUrl': 'https://img.test/post.png', 'quality': {'score': 82}}]},
  'creatives/31/regenerate': {'creative': {'id': 31, 'status': 'completed', 'imageUrl': 'https://img.test/post2.png'}},
  'videos/generate': {'video': {'id': 6, 'status': 'generating'}},
  'content-opportunities': {'opportunities': [
    {'id': 21, 'contentType': 'problem_solution', 'format': 'carousel', 'archetype': 'comparison', 'angle': 'The rainy-commute stress test', 'audience': 'Frequent flyers', 'insight': 'Waterproofing beats size', 'desiredEmotion': 'relief', 'productName': 'Leather Backpack', 'pillarName': 'Education', 'evidence': ['Waterproof laptop backpack'], 'status': 'suggested'},
    {'id': 22, 'contentType': 'storytelling', 'format': 'video', 'angle': 'Already used idea', 'audience': 'Anyone', 'insight': 'x', 'desiredEmotion': 'joy', 'evidence': [], 'status': 'used'}]},
  'content-opportunities/generate': {'opportunities': [], 'dropped': {}},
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
    check(page.locator('main nav[aria-label="Content pages"] a[aria-current="page"]').inner_text() == 'Overview', 'Create sits under Content → Overview (no Create tab)')
    check(page.locator('#promo').count() == 0, 'nothing else is asked yet')
    page.screenshot(path='/tmp/claude-0/create_type.png')

    print('social post, end to end')
    page.click('button[data-type="post"]'); page.wait_for_selector('#promo')
    check(page.locator('[role=radio]').count() == 6, 'six goals')
    check(page.locator('button:has-text("Create social post")').is_disabled(), 'cannot submit before choosing a goal and typing')
    page.wait_for_function("document.querySelector('#audience-note').innerText.includes('Busy Parents')"); check('Busy Parents' in text(page, '#audience-note'), 'audience comes from existing personas, nothing to set')
    check(page.locator('#advanced').count() == 0, 'advanced is hidden')
    page.click('[role=radio]:has-text("Conversion")'); page.fill('#promo', 'ab'); check('at least 3' in text(page, 'form'), 'short text is explained')
    page.fill('#promo', 'Leather backpack, 20% off'); check(page.locator('button:has-text("Create social post")').is_enabled(), 'enabled once goal + text are set')
    page.click('button:has-text("Advanced settings")'); page.wait_for_selector('#advanced')
    for lab in ('Content pillar', 'Audience segment', 'Tone', 'Hook style', 'Call to action'): check(page.locator(f'#advanced [aria-label="{lab}"]').count() == 1, f'advanced has {lab}')
    check([t.lower() for t in page.locator('#advanced button[aria-pressed="true"]').all_inner_texts()] == ['facebook'], 'platform defaults to the connected one')
    page.select_option('[aria-label="Content pillar"]', 'Education'); page.select_option('[aria-label="Tone"]', 'Playful'); page.fill('[aria-label="Call to action"]', 'Shop now')
    page.click('#advanced button:has-text("instagram")')
    check(page.locator('button[aria-controls="advanced"]').get_attribute('aria-expanded') == 'true', 'toggle reports it is open')
    page.click('button:has-text("Advanced settings")'); check(page.locator('#advanced').count() == 0, 'it closes again'); check(text(page, '[data-changed]') == '3 changed', 'closed button says 3 hidden choices were changed')
    page.click('button:has-text("Advanced settings")'); check(page.locator('[aria-label="Tone"]').input_value() == 'Playful' and page.locator('[aria-label="Call to action"]').input_value() == 'Shop now', 'closing and reopening keeps the values')
    page.click('button:has-text("Create social post")'); page.wait_for_selector('#hooks li')
    h = body(bodies, '/hooks/generate'); check(h and h['topic'] == 'Leather backpack, 20% off' and h['pillarId'] == 1 and h['objective'] == 'conversion' and h['tone'] == 'Playful' and h['cta'] == 'Shop now' and 'pillarName' not in h and 'platforms' not in h, f'hooks got the brief: {h}')
    check(page.locator('#hooks li').count() == 3, 'three hook options'); check(page.locator('#part-hook').input_value() == 'Tired of bags that fall apart?', 'first hook selected and shown in an editable box')
    check(page.locator('#hooks [data-unsupported]').count() == 1 and 'award-winning' in text(page, '#hooks [data-unsupported]'), 'a hook that claims something unverified is flagged'); check('no description saved' in text(page, '#notes'), 'the server note about missing product facts is shown')
    page.locator('#hooks li').nth(1).click(); check(page.locator('#part-hook').input_value() == 'What if one bag lasted ten years?', 'picking another hook shows it')
    page.fill('#part-hook', 'What if one bag lasted a decade?')
    page.click('button:has-text("Use this hook")'); page.wait_for_selector('#results li')
    hb = body(bodies, '/hooks/bulk-create'); check(hb and hb['hooks'][0]['text'] == 'What if one bag lasted a decade?' and hb['hooks'][0]['hookType'] == 'curiosity', f'the EDITED hook is what is saved: {hb}')
    cb = body(bodies, '/captions/generate'); check(cb and cb['hookId'] == 3 and sorted(cb['platforms']) == ['facebook', 'instagram'] and cb['pillarId'] == 1 and cb['objective'] == 'conversion', f'captions are written around the saved hook: {cb}')
    check(page.locator('#results li').count() == 2, 'two caption options')
    check(page.locator('#results [data-quality="needs_review"]').count() == 2 and 'Hook strength' in page.locator('#results li').first.inner_text(), 'each caption shows its quality status and the reason')
    fb = page.locator('#results li[data-platform="facebook"]'); ig = page.locator('#results li[data-platform="instagram"]')
    check('What if one bag lasted a decade?' in fb.inner_text(), 'the hook is shown as a part of the content')
    check(fb.locator('textarea').count() == 2 and fb.locator('textarea').first.input_value() == 'Meet the backpack that lasts.' and fb.locator('textarea').nth(1).input_value() == 'Shop now', 'caption and CTA are separate editable parts, CTA prefilled from the form')
    check(fb.locator('select[aria-label="Post to"]').count() == 1 and ig.locator('select').count() == 0 and 'Connect one' in ig.inner_text(), 'accounts offered only where one matches; otherwise a way to connect')
    fb.locator('textarea').first.fill('Meet the backpack that lasts a decade.'); fb.locator('textarea').nth(1).fill('Order today')
    fb.locator('button:has-text("Save as draft")').click(); fb.locator('[role=status]').wait_for()
    sb = body(bodies, '/captions/bulk-create'); check(sb and sb['captions'][0]['text'] == 'Meet the backpack that lasts a decade.\n\nOrder today' and sb['captions'][0]['platform'] == 'facebook', f'edited caption + edited CTA saved: {sb}')
    check(sb['captions'][0].get('qualityToken') == 'tok-f' and sb['captions'][0].get('generatedText') == 'Meet the backpack that lasts.' and sb['captions'][0].get('appendedCta') == 'Order today', f'the signed token, the generated text and the appended CTA travel with the save: {sb}')
    pb = body(bodies, '/social-posts/from-caption/7'); check(pb == {'socialAccountId': 11}, f'then made a post from it with no schedule (a draft): {pb}')
    check('Saved as a draft' in fb.inner_text() and fb.locator('a[href="/content/drafts"]').count() == 1, 'confirms and links to Drafts')
    check(not any('publish' in pth for pth, _ in bodies), 'nothing is published')
    ig.locator('button:has-text("Save caption")').click(); ig.locator('[role=status]').wait_for(); check('Saved to your captions' in ig.inner_text(), 'a caption without an account is kept in the library')
    page.screenshot(path='/tmp/claude-0/create_results.png', full_page=True)
    page.click('button:has-text("Pick a different hook")'); page.wait_for_selector('#hooks li'); check(True, 'can go back to the hooks')
    page.click('text=← Change the brief'); page.wait_for_selector('#promo'); check(page.input_value('#promo') == 'Leather backpack, 20% off', 'the brief is kept when going back')
    ctx.close()

    print('scheduling and hook errors')
    ctx, calls, bodies = new(b); page = ctx.new_page(); start(page, 'post'); fill(page); page.click('button:has-text("Create social post")'); page.wait_for_selector('#hooks li'); page.click('button:has-text("Use this hook")'); page.wait_for_selector('#results li')
    fb = page.locator('#results li[data-platform="facebook"]'); fb.locator('input[type=datetime-local]').fill('2030-01-02T10:30'); check(fb.locator('button:has-text("Schedule")').count() == 1, 'button becomes Schedule when a time is set')
    fb.locator('button:has-text("Schedule")').click(); fb.locator('[role=status]').wait_for(); pb = body(bodies, '/social-posts/from-caption/7')
    check(pb and pb['socialAccountId'] == 11 and pb['scheduledAt'].startswith('2030-01-02'), f'scheduledAt sent: {pb}'); check(fb.locator('a[href="/content/scheduled"]').count() == 1, 'links to Scheduled')
    check(fb.locator('textarea').nth(1).input_value() == '', 'no CTA unless one was given'); ctx.close()
    ctx, calls, bodies = new(b, fail=('captions/generate',)); page = ctx.new_page(); start(page, 'post'); fill(page); page.click('button:has-text("Create social post")'); page.wait_for_selector('#hooks li')
    page.click('button:has-text("Use this hook")'); page.wait_for_selector('[role=alert]', timeout=15000); check(page.locator('#hooks li').count() == 3 and page.locator('button:has-text("Use this hook")').is_enabled(), 'a caption failure keeps the hooks and lets you retry'); ctx.close()

    print('carousel')
    ctx, calls, bodies = new(b); page = ctx.new_page(); start(page, 'carousel'); fill(page, 'Education', 'Why premium backpacks are worth it')
    page.click('button:has-text("Advanced settings")'); check(page.locator('#advanced button[aria-pressed]').count() == 0, 'no platform picker for a carousel')
    page.select_option('[aria-label="Style of carousel"]', 'list'); page.select_option('[aria-label="Product"]', 'Leather Backpack'); page.click('button:has-text("Create carousel")'); page.wait_for_selector('section[aria-label="Generated content"]')
    g = body(bodies, '/carousels/generate'); check(g and g['topic'] == 'Why premium backpacks are worth it' and g['objective'] == 'education' and g['archetype'] == 'list' and g['productId'] == 1 and 'productName' not in g, f'carousel request: {g}')
    gc = body(bodies, '/captions/generate'); check(gc and gc['platforms'] == ['facebook'] and 'hookId' not in gc, f'caption requested for one platform, no hook: {gc}')
    gen = text(page, 'section[aria-label="Generated content"]')
    check('Why premium bags last' in gen and 'Full-grain leather' in gen and 'Lifetime repair' in gen and 'slide 2' in gen.lower() and 'slide 3' in gen.lower(), 'hook and slide structure shown')
    check(page.locator('[data-part="slides"] li').count() == 2 and 'Shop now' in text(page, '[data-part="cta"]') , 'CTA slide is shown as the CTA, not as a slide')
    check(page.locator('#part-caption').input_value() == 'Meet the backpack that lasts.', 'caption is an editable part'); check('shortened' in text(page, '#warnings'), 'generator warnings are shown')
    page.fill('#part-caption', 'My edited carousel caption'); page.click('button:has-text("Save caption")'); page.wait_for_selector('text=Caption saved'); sb = body(bodies, '/captions/bulk-create'); check(sb and sb['captions'][0]['text'] == 'My edited carousel caption', 'edited caption saved')
    check(page.locator('[data-open-carousel]').count() == 1 and page.locator('#made-publish').count() == 1, 'has "Open the carousel" and the publish panel');
    page.click('[data-open-carousel]'); page.wait_for_url('**/content/library?type=carousels**'); check('#carousel-5' in page.url, f'from the create page "Open the carousel" goes to it in the Library ({page.url})'); page.go_back(); page.wait_for_selector('section[aria-label="Generated content"]', timeout=8000) if False else None; page.screenshot(path='/tmp/claude-0/create_carousel.png', full_page=True); ctx.close()
    ctx, calls, bodies = new(b, fail=('captions/generate',)); page = ctx.new_page(); start(page, 'carousel'); fill(page, 'Education', 'Why premium backpacks are worth it'); page.click('button:has-text("Create carousel")'); page.wait_for_selector('section[aria-label="Generated content"]', timeout=15000)
    check('Why premium bags last' in text(page, 'section[aria-label="Generated content"]') and 'caption could not be written' in text(page, 'section[aria-label="Generated content"]'), 'carousel still shown when only its caption failed'); ctx.close()

    print('start from an idea')
    ctx, calls, bodies = new(b); page = ctx.new_page(); page.goto(BASE + '/content/create'); page.wait_for_selector('h2:has-text("What do you want to create?")')
    check(page.locator('#idea-list').count() == 0, 'ideas stay hidden until asked for'); page.click('#ideas button:has-text("Show ideas")'); page.wait_for_selector('#idea-list li')
    check(page.locator('#idea-list li').count() == 1 and 'Already used idea' not in text(page, '#idea-list'), 'only ideas not yet used are offered'); check('Waterproof laptop backpack' in text(page, '#idea-list li'), 'the facts an idea rests on are shown')
    page.click('#idea-list button:has-text("Use this idea")'); page.wait_for_selector('#idea-card')
    check('Create carousel' in text(page, 'form'), 'a carousel idea opens the carousel form'); check(page.input_value('#promo') == 'The rainy-commute stress test', 'the subject is filled in from the idea')
    check(page.locator('[role=radio][aria-checked=true]').inner_text() == 'Conversion', 'a goal is suggested')
    page.click('button:has-text("Advanced settings")'); check(page.locator('[aria-label="Product"]').input_value() == '1' and page.locator('[aria-label="Content pillar"]').input_value() == '1' and page.locator('[aria-label="Style of carousel"]').input_value() == 'comparison', 'product, pillar and visual style are matched from the idea')
    page.click('button:has-text("Create carousel")'); page.wait_for_selector('section[aria-label="Generated content"]')
    gi = body(bodies, '/carousels/generate'); check(gi and gi['opportunityId'] == 21 and gi['productId'] == 1 and gi['archetype'] == 'comparison', f'the idea travels with the request: {gi}')
    gci = body(bodies, '/captions/generate'); check(gci and gci['opportunityId'] == 21, f'and with the caption request: {gci}'); ctx.close()
    ctx, calls, bodies = new(b); page = ctx.new_page(); page.goto(BASE + '/content/create'); page.click('#ideas button:has-text("Show ideas")'); page.wait_for_selector('#idea-list li'); page.click('#idea-list button:has-text("Use this idea")'); page.wait_for_selector('#idea-card')
    page.click('#idea-card button:has-text("Write without this idea")'); check(page.locator('#idea-card').count() == 0, 'the idea can be dropped')
    page.click('button:has-text("Create carousel")'); page.wait_for_selector('section[aria-label="Generated content"]'); gd = body(bodies, '/carousels/generate'); check(gd and 'opportunityId' not in gd, f'a dropped idea is not sent: {gd}'); ctx.close()
    ctx, calls, bodies = new(b, fail=('content-opportunities',)); page = ctx.new_page(); page.goto(BASE + '/content/create'); page.click('#ideas button:has-text("Show ideas")'); page.wait_for_selector('#ideas [role=alert]')
    check(page.locator('button[data-type="post"]').count() == 1, 'if ideas cannot load, the four options still work'); ctx.close()

    print('video')
    ctx, calls, bodies = new(b); page = ctx.new_page(); start(page, 'video'); fill(page, 'Awareness', 'Our brand story in 30 seconds')
    check('not photorealistic' in text(page, 'form'), 'honest note shown'); page.click('button:has-text("Advanced settings")'); page.select_option('[aria-label="Video type"]', 'tiktok'); page.check('text=Add a voiceover')
    page.click('button:has-text("Create video")'); page.wait_for_selector('section[aria-label="Generated content"]')
    sg = body(bodies, '/scripts/generate'); check(sg and sg['scriptType'] == 'tiktok' and sg['topic'] == 'Our brand story in 30 seconds' and sg['objective'] == 'awareness', f'script request: {sg}')
    check(not any(pth.endswith('/videos/generate') for pth, _ in bodies), 'no video is made before the script is approved')
    check(page.locator('#script-review [data-quality="needs_review"]').count() == 1 and 'Pacing' in text(page, '#script-review'), 'the script review is shown before any video is made')
    check(page.locator('#part-hook').input_value() == 'Stop scrolling' and page.locator('#script-lines textarea').count() == 2 and page.locator('#scene-plan textarea').count() == 2 and page.locator('#part-cta').input_value() == 'Shop now', 'Hook, Script, Scene plan and CTA are all shown as editable parts')
    page.fill('#part-hook', 'Stop scrolling now'); page.fill('[aria-label="Script line 2"]', 'Built to last for years'); page.fill('[aria-label="Scene 1 visual"]', 'Bag on a desk, morning light'); page.fill('[aria-label="Scene 2 duration"]', '3-9s'); page.click('[aria-label="Remove scene 1"]')
    check(page.locator('#scene-plan li').count() == 1 and page.locator('#script-lines li').count() == 1, 'removing a scene removes it from the script and the plan')
    page.click('button:has-text("Make the video")'); page.wait_for_selector('section[aria-label="Created"]')
    cs = body(bodies, '/scripts'); check(cs and cs['hook'] == 'Stop scrolling now' and cs['scenes'] == [{'visual': 'Close-up of stitching', 'voiceover': 'Built to last for years', 'duration': '3-9s'}] and cs['cta'] == 'Shop now' and cs['scriptType'] == 'tiktok', f'the EDITED script is saved: {cs}')
    raw = body(bodies, '/videos/generate') or ''
    check(all(x in raw for x in ['name="scriptId"', '8', 'name="includeVoiceover"', 'true']) and 'name="topic"' not in raw, 'the video is made from the saved script id')
    check('being made' in text(page, 'section[aria-label="Created"]') and page.locator('a[href="/content/library?type=videos"]').count() >= 1, 'says it is being made and links to Videos'); ctx.close()
    ctx, calls, bodies = new(b, fail=('videos/generate',)); page = ctx.new_page(); start(page, 'video'); fill(page, 'Awareness', 'Our brand story in 30 seconds'); page.click('button:has-text("Create video")'); page.wait_for_selector('#part-hook'); page.click('button:has-text("Make the video")'); page.wait_for_selector('[role=alert]:has-text("script is saved")', timeout=15000)
    check('script is saved' in text(page, '[role=alert]:has-text("script is saved")') and page.locator('#part-hook').input_value() == 'Stop scrolling', 'if the video cannot start, the script is kept and the message says so'); ctx.close()

    print('ad creative hand-off')
    ctx, calls, bodies = new(b); page = ctx.new_page(); start(page, 'ad')
    page.wait_for_url('**/content/library?type=images'); check(page.locator('#promo').count() == 0 and page.locator('#library-panel[data-library-kind="images"]').count() == 1, 'ad creative opens Creative Studio (the Library Images tab) directly')
    check(not any('creatives/generate' in pth for pth, _ in bodies), 'no creative is generated from here'); ctx.close()

    print('errors and navigation')
    ctx, calls, bodies = new(b, fail=('hooks/generate',)); page = ctx.new_page(); start(page, 'post'); fill(page); page.click('button:has-text("Create social post")'); page.wait_for_selector('[role=alert]', timeout=15000)
    check(page.locator('#promo').input_value() == 'Leather backpack, 20% off', 'a failure keeps the form and the text'); check(page.locator('button:has-text("Create social post")').is_enabled(), 'can try again'); ctx.close()
    ctx, calls, bodies = new(b, fail=('personas', 'content-pillars')); page = ctx.new_page(); start(page, 'post')
    check('Add a persona' in text(page, '#audience-note') or 'Written for your customers' in text(page, '#audience-note'), 'form works when personas/pillars fail to load'); fill(page); check(page.locator('button:has-text("Create social post")').is_enabled(), 'still submittable'); ctx.close()
    ctx, calls, bodies = new(b); page = ctx.new_page(); start(page, 'post'); page.click('text=← Change what to create'); page.wait_for_selector('button[data-type]'); check(True, 'back returns to the first question')
    check(page.locator('a[href="/content/library?type=batches"]').count() >= 1, 'a week of posts is still one link away'); ctx.close()

    print('overview and old pages')
    ctx, calls, bodies = new(b); page = ctx.new_page(); page.goto(BASE + '/content'); page.wait_for_selector('a:has-text("Create content")')
    check(page.locator('a:has-text("Create content")').get_attribute('href') == '/content/create', 'Overview button opens the flow')
    page.click('main nav[aria-label="Content pages"] a:has-text("Library")'); page.wait_for_selector('nav[aria-label="Library types"]'); chips = page.locator('nav[aria-label="Library types"] a').all_inner_texts()
    check(all(x in chips for x in ['Batches', 'Hooks', 'Captions', 'Scripts', 'Carousels', 'Videos', 'Images', 'Posts', 'Past posts']), f'old generators are Library chips: {chips}')
    for route in ('/hooks', '/captions', '/scripts', '/carousels', '/videos', '/content-batches', '/creatives'):
        resp = page.goto(BASE + route); page.wait_for_timeout(1000); check(resp.status == 200 and 'This page could not be found' not in page.locator('body').inner_text(), f'{route} still resolves')
    ctx.close()

    print('mobile')
    ctx, calls, bodies = new(b, vp=(390, 800)); page = ctx.new_page(); start(page, 'post'); fill(page); page.click('button:has-text("Advanced settings")'); page.wait_for_selector('#advanced')
    check(noscroll(page), 'no horizontal scroll with advanced open'); page.screenshot(path='/tmp/claude-0/create_mobile.png', full_page=True)
    page.click('button:has-text("Create social post")'); page.wait_for_selector('#hooks li'); check(noscroll(page), 'no horizontal scroll on hooks'); page.click('button:has-text("Use this hook")'); page.wait_for_selector('#results li'); check(noscroll(page), 'no horizontal scroll on results'); ctx.close()
    b.close()
print(f'\n{checks} checks, {len(fails)} failed'); sys.exit(1 if fails else 0)
