# Browser checks for videos: post a video from its card, the panel and "Open the video" right after making one, a video that failed, and a list that fills in by itself.
# Run against `next start -p 3100`; the API is mocked.
import sys, json, re
from playwright.sync_api import sync_playwright
src = open(__file__.replace('videopublish_e2e.py', 'home_e2e.py')).read().split("with sync_playwright() as p:")[0]
sys.argv = sys.argv[:2] if len(sys.argv) > 1 else ['x']
exec(src)  # BASE, CORS, check, mock, noscroll, text, fails, checks

MP4 = 'data:video/mp4;base64,AAAA'
def video(i, status='completed', **kw): return {'id': i, 'topic': f'Video {i}', 'status': status, 'videoUrl': MP4 if status == 'completed' else None, 'generationMethod': 'slideshow', 'scenes': [{}, {}], **kw}
IG = {'id': 3, 'platform': 'instagram', 'accountName': 'acme_ig', 'status': 'connected'}
FB = {'id': 4, 'platform': 'facebook', 'accountName': 'Acme Page', 'status': 'connected'}
SCRIPT = {'script': {'hook': 'Stop scrolling', 'scenes': [{'visual': 'Bag on desk', 'voiceover': 'Meet the bag', 'duration': '0-3s'}], 'cta': 'Shop now', 'estimatedLength': '15 seconds'}, 'review': {'status': 'passed', 'reasons': []}}

def setup(b, videos=None, made=None, accounts=(IG, FB)):
    ctx = b.new_context(viewport={'width': 1280, 'height': 900}, bypass_csp=True)
    mock(ctx, {'videos': {'videos': videos if videos is not None else [video(5)]}, 'social-accounts': {'accounts': list(accounts)}, 'scripts/generate': SCRIPT, 'scripts': {'script': {'id': 8}},
               'videos/spend-summary': {}, 'products': {'products': []}, 'content-opportunities': {'opportunities': []}})
    st = {'posts': [], 'lists': 0, 'poll': None}
    def h(route):
        r = route.request; path = re.sub(r'^.*?/api/v1', '', r.url.split('?')[0])
        if r.method == 'OPTIONS': return route.fulfill(status=204, headers={**CORS, 'access-control-allow-headers': '*', 'access-control-allow-methods': '*'})
        def ok(d, s=200): route.fulfill(status=s, content_type='application/json', body=json.dumps({'success': True, 'data': d}), headers=CORS)
        if re.match(r'^/organizations/1/videos/generate$', path): return ok({'video': made}, 201)
        if re.match(r'^/organizations/1/videos$', path) and r.method == 'GET' and st['poll'] is not None:
            st['lists'] += 1; return ok({'videos': st['poll'](st['lists'])})
        if re.match(r'^/organizations/1/social-posts/publish-source$', path):
            body = json.loads(r.post_data or '{}'); st['posts'].append(body)
            return ok({'results': [{'accountId': i, 'platform': 'instagram' if i == 3 else 'facebook', 'accountName': 'x', 'outcome': 'published', 'postId': 90 + i} for i in body['accountIds']], 'slides': 1}, 201)
        route.fallback()
    ctx.route('**/api/v1/**', h)
    return ctx, st

with sync_playwright() as p:
    b = p.chromium.launch()

    print('a video in the list')
    ctx, st = setup(b); page = ctx.new_page(); errs = []; page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(BASE + '/content/library?type=videos'); page.wait_for_selector('[data-video-card="5"]')
    check(page.locator('[data-video-card="5"] [data-post-video]').count() == 1, 'a finished video has "Post this video"')
    page.click('[data-post-video]'); page.wait_for_selector('[data-publish-panel="video"]')
    check('One video' in text(page, '[data-publish-panel="video"]') and 'Reel on Instagram' in text(page, '[data-publish-panel="video"]'), 'it says what happens on each platform')
    check(page.locator('[data-publish-account]').count() == 2 and page.locator('[data-publish-go]').inner_text().strip() == 'Publish to 2 accounts now', 'both accounts are chosen to begin with')
    page.fill('[data-publish-caption]', 'Watch this'); page.click('[data-publish-go]'); page.wait_for_selector('[data-publish-result]')
    r = st['posts'][0]; check(r['sourceType'] == 'video' and r['sourceId'] == 5 and r['accountIds'] == [3, 4] and r['caption'] == 'Watch this' and 'scheduledAt' not in r, f'it posts the video now to both accounts ({r})')
    check(page.locator('[data-result-outcome="published"]').count() == 2, 'each account says it is posted')
    check(not errs, f'no page errors {errs[:2]}'); ctx.close()

    print('a video that is not finished or failed')
    ctx, st = setup(b, videos=[video(5, 'pending'), video(6, 'failed', errorMessage='ffmpeg said no')]); page = ctx.new_page(); page.goto(BASE + '/content/library?type=videos'); page.wait_for_selector('[data-video-card="5"]')
    check(page.locator('[data-post-video]').count() == 0, 'only a finished video can be posted'); ctx.close()

    print('a list that fills in by itself')
    ctx, st = setup(b, videos=[video(5, 'pending', createdAt='2999-01-01T00:00:00Z')]); st['poll'] = lambda n: [video(5, 'pending', createdAt='2999-01-01T00:00:00Z')] if n < 2 else [video(5)]
    page = ctx.new_page(); page.goto(BASE + '/content/library?type=videos'); page.wait_for_selector('[data-video-card="5"]')
    page.wait_for_selector('[data-post-video]', timeout=20000); check(True, 'the finished video appeared without reloading the page')
    n = st['lists']; page.wait_for_timeout(8000); check(st['lists'] - n <= 1, f'asking stopped once nothing was pending ({st["lists"] - n} more in 8s)'); ctx.close()

    print('right after making one')
    for case, made in (('finished', video(6)), ('being made', video(6, 'pending'))):
        ctx, st = setup(b, videos=[video(5)], made=made); page = ctx.new_page(); errs = []; page.on('pageerror', lambda e: errs.append(str(e)))
        page.goto(BASE + '/content/library?type=videos'); page.wait_for_selector('#promo'); page.click('[role=radio]:has-text("Awareness")'); page.fill('#promo', 'Our brand story in 30 seconds'); page.click('button:has-text("Create video")')
        page.wait_for_selector('#part-hook'); page.click('button:has-text("Make the video")'); page.wait_for_selector('section[aria-label="Created"]')
        t = text(page, 'section[aria-label="Created"]')
        if case == 'finished':
            check('Your video is ready' in t and page.locator('[data-made-video]').count() == 1 and page.locator('#made-video-publish').count() == 1, 'a finished video is shown, with the panel to post it')
            page.click('#made-video-publish [data-publish-go]'); page.wait_for_selector('[data-publish-result]'); check(st['posts'][0]['sourceId'] == 6 and st['posts'][0]['sourceType'] == 'video', 'it posts that video')
        else:
            check('being made' in t and page.locator('#made-video-publish').count() == 0, 'a video still being made says so and has no post panel yet')
        page.click('[data-open-video]'); page.wait_for_timeout(300); check(page.url.endswith('/content/library?type=videos') or '#video-6' in page.url, f'"Open the video" does something ({page.url})')
        check(not errs, f'no page errors {errs[:2]}'); ctx.close()

    print('the video failed')
    ctx, st = setup(b, made=video(6, 'failed', errorMessage='ffmpeg could not build the clip')); page = ctx.new_page()
    page.goto(BASE + '/content/library?type=videos'); page.wait_for_selector('#promo'); page.click('[role=radio]:has-text("Awareness")'); page.fill('#promo', 'Our brand story in 30 seconds'); page.click('button:has-text("Create video")')
    page.wait_for_selector('#part-hook'); page.click('button:has-text("Make the video")'); page.wait_for_selector('[role=alert]:has-text("could not be made")', timeout=10000)
    t = text(page, '[role=alert]:has-text("could not be made")'); check('ffmpeg could not build the clip' in t and 'Nothing was charged' in t, f'it says the video failed and why ({t[:120]!r})')
    check(page.locator('section[aria-label="Created"]').count() == 0 and page.locator('#part-hook').count() == 1, 'it does not say "being made"; the script is still there to try again'); ctx.close()
    b.close()
print(f'\n{checks} checks, {len(fails)} failed'); sys.exit(1 if fails else 0)
