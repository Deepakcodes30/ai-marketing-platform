# Browser checks for posting a carousel: the panel on each carousel, the one on the create result, "Open the carousel", now / at a time, accounts, results and errors.
# Run against `next start -p 3100`; the API is mocked.
import sys, json, re, datetime
from playwright.sync_api import sync_playwright
src = open(__file__.replace('carouselpublish_e2e.py', 'home_e2e.py')).read().split("with sync_playwright() as p:")[0]
sys.argv = sys.argv[:2] if len(sys.argv) > 1 else ['x']
exec(src)  # BASE, CORS, check, mock, noscroll, text, fails, checks

IMG = 'data:image/gif;base64,R0lGODlhAQABAAAAACw='
def carousel(i, n=4, status='completed'):
    return {'id': i, 'topic': f'Carousel {i}', 'status': status, 'coverImageUrl': IMG, 'coverHeadline': 'Cover', 'slides': [{'heading': f's{k}', 'imageUrl': IMG} for k in range(n - 1)]}
IG = {'id': 3, 'platform': 'instagram', 'accountName': 'acme_ig', 'status': 'connected'}
FB = {'id': 4, 'platform': 'facebook', 'accountName': 'Acme Page', 'status': 'connected'}
FB_OLD = {'id': 5, 'platform': 'facebook', 'accountName': 'Old Page', 'status': 'expired'}

def setup(b, accounts=(IG, FB, FB_OLD), carousels=None, reply=None, fail=None):
    ctx = b.new_context(viewport={'width': 1280, 'height': 900}, bypass_csp=True)
    data = {'carousels': {'carousels': carousels if carousels is not None else [carousel(5)]}, 'social-accounts': {'accounts': list(accounts)},
            'carousels/generate': {'carousel': {**carousel(6, 3), 'cta': 'Shop', 'slides': [{'heading': 'One', 'role': 'proof', 'imageUrl': IMG}, {'heading': 'Shop', 'isCta': True, 'imageUrl': IMG}]}},
            'captions/generate': {'captions': [{'platform': 'instagram', 'text': 'A caption to post', 'hashtags': ['#one', '#two']}], 'quality': {'status': 'passed', 'reasons': []}, 'notes': []},
            'products': {'products': []}, 'content-opportunities': {'opportunities': []}}
    mock(ctx, data); st = {'posts': [], 'made': False}
    def h(route):
        r = route.request; path = re.sub(r'^.*?/api/v1', '', r.url.split('?')[0])
        if r.method == 'OPTIONS': return route.fulfill(status=204, headers={**CORS, 'access-control-allow-headers': '*', 'access-control-allow-methods': '*'})
        if re.match(r'^/organizations/1/carousels/generate$', path): st['made'] = True; return route.fallback()
        if re.match(r'^/organizations/1/carousels$', path) and r.method == 'GET' and st['made']:
            return route.fulfill(status=200, content_type='application/json', body=json.dumps({'success': True, 'data': {'carousels': [carousel(6, 3), carousel(5)]}}), headers=CORS)
        if re.match(r'^/organizations/1/social-posts/publish-source$', path):
            st['posts'].append(json.loads(r.post_data or '{}'))
            if fail: return route.fulfill(status=422, content_type='application/json', body=json.dumps({'success': False, 'error': {'code': fail[0], 'message': fail[1]}}), headers=CORS)
            ids = st['posts'][-1]['accountIds']; when = st['posts'][-1].get('scheduledAt')
            res = [{'accountId': i, 'platform': 'instagram' if i == 3 else 'facebook', 'accountName': 'acme_ig' if i == 3 else 'Acme Page', **(reply(i, when) if reply else ({'outcome': 'scheduled', 'postId': 90 + i, 'scheduledAt': when} if when else {'outcome': 'published', 'postId': 90 + i}))} for i in ids]
            return route.fulfill(status=201, content_type='application/json', body=json.dumps({'success': True, 'data': {'results': res, 'slides': 4}}), headers=CORS)
        route.fallback()
    ctx.route('**/api/v1/**', h)
    return ctx, st

def future(h2=48): return (datetime.datetime.now() + datetime.timedelta(hours=h2)).strftime('%Y-%m-%dT%H:%M')
def past(): return (datetime.datetime.now() - datetime.timedelta(hours=5)).strftime('%Y-%m-%dT%H:%M')

with sync_playwright() as p:
    b = p.chromium.launch()

    print('a carousel in the list: publish now')
    ctx, st = setup(b); page = ctx.new_page(); errs = []; page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(BASE + '/content/library?type=carousels'); page.wait_for_selector('[data-carousel-card="5"]')
    check(page.locator('[data-carousel-card="5"] [data-post-carousel]').count() == 1, 'a finished carousel has "Post this carousel"')
    page.click('[data-post-carousel]'); page.wait_for_selector('[data-publish-carousel]')
    check(page.locator('[data-publish-account]').count() == 2, 'it offers the connected Instagram and Facebook accounts, not the expired one')
    check(page.locator('[data-publish-account="3"]').is_checked() and page.locator('[data-publish-account="4"]').is_checked(), 'the first account of each platform is already chosen')
    go = page.locator('[data-publish-go]'); check(go.inner_text().strip() == 'Publish to 2 accounts now', f'the button says what it will do ({go.inner_text()!r})')
    page.fill('[data-publish-caption]', 'Read all five'); page.click('[data-publish-account="4"]'); check(go.inner_text().strip() == 'Publish to 1 account now', 'unticking an account changes the button')
    go.click(); page.wait_for_selector('[data-publish-result]')
    check(len(st['posts']) == 1, 'one request'); r = st['posts'][0]
    check(r['sourceType'] == 'carousel' and r['sourceId'] == 5 and r['accountIds'] == [3] and r['caption'] == 'Read all five' and 'scheduledAt' not in r, f'it posts the carousel to the chosen account now ({r})')
    check('1 published' in text(page, '[data-publish-result]') and page.get_attribute('[data-publish-result] a', 'href') == '/content/published', 'the result says published and links to Published')
    check(not errs, f'no page errors {errs[:2]}'); ctx.close()

    print('at a time')
    ctx, st = setup(b); page = ctx.new_page(); page.goto(BASE + '/content/library?type=carousels'); page.wait_for_selector('[data-post-carousel]'); page.click('[data-post-carousel]')
    page.click('[data-when="later"]'); page.wait_for_selector('[data-publish-when]')
    go = page.locator('[data-publish-go]'); check(go.is_disabled(), 'with no time chosen the button is off')
    page.fill('[data-publish-when]', past()); check(page.locator('[data-when-problem]').count() == 1 and go.is_disabled(), 'a time that has passed is refused on the spot')
    page.fill('[data-publish-when]', future()); check(page.locator('[data-when-problem]').count() == 0 and go.is_enabled() and go.inner_text().strip() == 'Schedule for 2 accounts', f'a later time: the button says Schedule ({go.inner_text()!r})')
    go.click(); page.wait_for_selector('[data-publish-result]'); r = st['posts'][0]
    check(r.get('scheduledAt') and r['accountIds'] == [3, 4], f'the time was sent with both accounts ({r})')
    check(page.locator('[data-result-outcome="scheduled"]').count() == 2 and 'goes out by itself' in text(page, '[data-publish-result]') and page.locator('[data-publish-result] a[href="/content/scheduled"]').count() == 2, 'the result says scheduled, with a link to Scheduled')
    page.click('[data-publish-result] button:has-text("Post it somewhere else")'); page.wait_for_selector('[data-publish-go]'); ctx.close()

    print('one account fails')
    ctx, st = setup(b, reply=lambda i, w: {'outcome': 'failed', 'postId': 77, 'kept': True, 'message': 'Publishing failed: Instagram said no'} if i == 3 else {'outcome': 'published', 'postId': 78})
    page = ctx.new_page(); page.goto(BASE + '/content/library?type=carousels'); page.wait_for_selector('[data-post-carousel]'); page.click('[data-post-carousel]'); page.click('[data-publish-go]'); page.wait_for_selector('[data-publish-result]')
    t = text(page, '[data-publish-result]'); check('1 published, 1 did not go through' in t and 'Instagram said no' in t and 'try again from Drafts' in t, f'each account says what happened ({t[:160]!r})')
    ctx.close()

    print('the server refuses')
    ctx, st = setup(b, fail=('SCHEDULE_IN_PAST', 'That time has already passed. Choose a later date and time, or publish it now.')); page = ctx.new_page(); page.goto(BASE + '/content/library?type=carousels'); page.wait_for_selector('[data-post-carousel]'); page.click('[data-post-carousel]'); page.click('[data-publish-go]')
    page.wait_for_selector('[data-publish-error]'); check('already passed' in text(page, '[data-publish-error]') and page.locator('[data-publish-go]').is_enabled(), 'the plain-words reason is shown and the person can try again'); ctx.close()

    print('no account, and too many slides for Instagram')
    ctx, st = setup(b, accounts=()); page = ctx.new_page(); page.goto(BASE + '/content/library?type=carousels'); page.wait_for_selector('[data-post-carousel]'); page.click('[data-post-carousel]')
    check(page.locator('[data-no-account] a[href="/settings/accounts?view=social"]').count() == 1, 'no connected account: it says so and links to Connected accounts'); check(page.locator('[data-publish-go]').is_disabled(), 'and the button is off'); ctx.close()
    ctx, st = setup(b, carousels=[carousel(5, 12)]); page = ctx.new_page(); page.goto(BASE + '/content/library?type=carousels'); page.wait_for_selector('[data-post-carousel]'); page.click('[data-post-carousel]')
    check(page.locator('[data-publish-account="3"]').is_disabled() and 'at most 10 slides' in text(page, '[data-account-blocked]'), 'Instagram is off for a 12-slide carousel, with the reason')
    check(not page.locator('[data-publish-account="3"]').is_checked() and page.locator('[data-publish-account="4"]').is_checked(), 'Facebook stays chosen'); ctx.close()
    ctx, st = setup(b, carousels=[carousel(5, 3, 'pending'), carousel(7, 3, 'failed')]); page = ctx.new_page(); page.goto(BASE + '/content/library?type=carousels'); page.wait_for_selector('[data-carousel-card="5"]')
    check(page.locator('[data-post-carousel]').count() == 0, 'a carousel that is not finished cannot be posted'); ctx.close()

    print('right after making one')
    ctx, st = setup(b); page = ctx.new_page(); errs = []; page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(BASE + '/content/library?type=carousels'); page.wait_for_selector('#promo')
    page.click('[role=radio]:has-text("Education")'); page.fill('#promo', 'Why premium backpacks are worth it'); page.click('button:has-text("Create carousel")'); page.wait_for_selector('section[aria-label="Generated content"]', timeout=15000)
    check(page.locator('#made-publish').count() == 1, 'the result has the publish panel')
    check(page.locator('[data-publish-caption]').count() == 0 and page.locator('#part-caption').count() == 1, 'the caption is in one place (above), not twice')
    check('#one #two' in text(page, '[data-caption-note]'), 'it says the hashtags go too')
    check(page.locator('a:has-text("Post it from the Library")').count() == 0, 'the old "Post it from the Library" link is gone')
    page.fill('#part-caption', 'My own words'); page.click('#made-publish [data-publish-go]'); page.wait_for_selector('[data-publish-result]')
    r = st['posts'][0]; check(r['sourceId'] == 6 and r['caption'] == 'My own words\n\n#one #two' and r['accountIds'] == [3, 4], f'the new carousel and the edited caption are posted ({r})')
    st['posts'].clear(); page.click('[data-publish-result] button:has-text("Post it somewhere else")'); page.wait_for_selector('#made-publish [data-publish-go]')
    ctx.close()
    ctx, st = setup(b); page = ctx.new_page(); page.goto(BASE + '/content/library?type=carousels'); page.wait_for_selector('#promo')
    page.click('[role=radio]:has-text("Education")'); page.fill('#promo', 'Why premium backpacks are worth it'); page.click('button:has-text("Create carousel")'); page.wait_for_selector('[data-open-carousel]', timeout=15000)
    page.wait_for_selector('#carousel-6'); page.click('[data-open-carousel]'); page.wait_for_timeout(300)
    check(page.url.endswith('/content/library?type=carousels'), f'"Open the carousel" stays on the Carousels screen ({page.url})')
    check(page.evaluate("() => document.getElementById('carousel-6').className.includes('ring-2')"), 'and the new carousel is scrolled to and highlighted in the list')
    check(not errs, f'no page errors {errs[:2]}'); ctx.close()
    b.close()
print(f'\n{checks} checks, {len(fails)} failed'); sys.exit(1 if fails else 0)
