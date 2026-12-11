# Browser checks for turning a calendar entry into a post (the entry's detail window). Run against `next start -p 3100`; the API is mocked.
import sys, json, re, datetime
from playwright.sync_api import sync_playwright
_here = __file__; __file__ = _here.replace('calendarpost_e2e.py', 'create_e2e.py')
src = open(__file__).read().split("\nwith sync_playwright() as p:\n")[0]
exec(src); __file__ = _here  # BASE, check, mock, noscroll, text, fails, checks, CORS

today = datetime.date.today().isoformat()
def entry(i, platform, topic, **kw): return {'id': i, 'scheduledDate': today, 'platform': platform, 'format': topic, 'topic': topic, 'hook': 'Rain is coming.', 'contentConcept': 'Show the range.', 'cta': 'Shop now', 'hashtags': ['#a'], 'status': 'planned', 'approvalStatus': 'pending', **kw}

def setup(b, entries, accounts, role='owner', fail=None):
    ctx = b.new_context(viewport={'width': 1280, 'height': 900}, bypass_csp=True); mock(ctx, {}); st = {'entries': entries, 'calls': []}
    def h(route):
        r = route.request; path = re.sub(r'^.*?/api/v1', '', r.url.split('?')[0])
        if r.method == 'OPTIONS': return route.fulfill(status=204, headers={**CORS, 'access-control-allow-headers': '*', 'access-control-allow-methods': '*'})
        def ok(d, s=200): route.fulfill(status=s, content_type='application/json', body=json.dumps({'success': True, 'data': d}), headers=CORS)
        if path == '/organizations/1' and r.method == 'GET': return ok({'organization': {'id': 1, 'name': 'Acme', 'role': role}})
        if path == '/organizations': return ok({'organizations': [{'id': 1, 'name': 'Acme', 'role': role}]})
        if path == '/organizations/1/calendar-entries' and r.method == 'GET': return ok({'entries': st['entries']})
        if path == '/organizations/1/social-accounts': return ok({'accounts': accounts})
        m = re.match(r'^/organizations/1/social-posts/from-calendar/(\d+)$', path)
        if m and r.method == 'POST':
            raw = r.post_data_buffer or b''; st['calls'].append((int(m.group(1)), raw.decode('latin1')))
            if fail: return route.fulfill(status=409, content_type='application/json', body=json.dumps({'success': False, 'error': {'code': 'ALREADY_HAS_POST', 'message': fail}}), headers=CORS)
            for e in st['entries']:
                if e['id'] == int(m.group(1)): e['posts'] = [{'id': 7, 'status': 'draft', 'platform': e['platform']}]
            return ok({'post': {'id': 7, 'status': 'draft'}}, 201)
        route.fallback()
    ctx.route('**/api/v1/**', h)
    return ctx, st

def open_entry(page, topic):
    page.goto(BASE + '/content-calendar'); page.wait_for_selector(f'div[title*="{topic}"]'); page.click(f'div[title*="{topic}"]'); page.wait_for_selector('text=Delete entry')

FB = {'id': 11, 'platform': 'facebook', 'accountName': 'Acme Page', 'status': 'connected'}
IG = {'id': 12, 'platform': 'instagram', 'accountName': 'acme.ig', 'status': 'connected'}
with sync_playwright() as p:
    b = p.chromium.launch()
    open('/tmp/pic.png', 'wb').write(bytes.fromhex('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000001e221bc330000000049454e44ae426082'))

    print('a Facebook entry becomes a draft post')
    ctx, st = setup(b, [entry(1, 'facebook', 'Monsoon sale')], [FB, IG]); page = ctx.new_page(); errs = []; page.on('pageerror', lambda e: errs.append(str(e)))
    open_entry(page, 'Monsoon sale'); page.wait_for_selector('#entry-post-account')
    opts = [o.text_content() for o in page.locator('#entry-post-account option').all()]; check(opts == ['Choose an account', 'Acme Page'], f'only the Facebook account is offered {opts}')
    check('own text' in text(page, '#entry-post') and 'edit it in Posts' in text(page, '#entry-post'), 'it says the draft uses the plan\'s own text')
    page.click('button:has-text("Create draft post")'); page.wait_for_selector('text=Choose the account'); check(not st['calls'], 'no account chosen: nothing sent')
    page.select_option('#entry-post-account', '11'); page.click('button:has-text("Create draft post")'); page.wait_for_selector('#entry-post-made')
    check(len(st['calls']) == 1 and st['calls'][0][0] == 1 and 'socialAccountId' in st['calls'][0][1] and '11' in st['calls'][0][1], 'the entry and account were sent')
    check('draft' in text(page, '#entry-post-made').lower() and page.locator('#entry-post-made a[href="/content/library?type=posts"]').count() == 1, 'it says a draft was made and links to Posts')
    check(page.locator('#entry-post-account').count() == 0, 'the form is gone once there is a post'); check(not errs, f'no page errors {errs[:2]}'); ctx.close()

    print('Instagram needs a picture')
    ctx, st = setup(b, [entry(2, 'instagram', 'Reel plan')], [FB, IG]); page = ctx.new_page(); open_entry(page, 'Reel plan'); page.wait_for_selector('#entry-post-account')
    check('needed for Instagram' in text(page, '#entry-post'), 'the picture field says it is needed')
    page.select_option('#entry-post-account', '12'); page.click('button:has-text("Create draft post")'); page.wait_for_selector('text=Instagram needs a picture'); check(not st['calls'], 'refused before sending')
    page.set_input_files('#entry-post-files', '/tmp/pic.png'); page.click('button:has-text("Create draft post")'); page.wait_for_selector('#entry-post-made')
    check(len(st['calls']) == 1 and 'pic.png' in st['calls'][0][1], 'the picture went with it'); ctx.close()
    ctx, st = setup(b, [entry(3, 'instagram', 'Has picture', creativeId=5, creative={'id': 5, 'imageUrl': 'https://img.test/a.png'})], [IG]); page = ctx.new_page(); open_entry(page, 'Has picture'); page.wait_for_selector('#entry-post-account')
    check('optional' in text(page, '#entry-post'), 'an entry with its own picture does not need an upload'); page.select_option('#entry-post-account', '12'); page.click('button:has-text("Create draft post")'); page.wait_for_selector('#entry-post-made'); check(len(st['calls']) == 1, 'sent without an upload'); ctx.close()

    print('no account, already posted, batch, errors, viewer')
    ctx, st = setup(b, [entry(4, 'tiktok', 'Tiktok plan')], [FB]); page = ctx.new_page(); open_entry(page, 'Tiktok plan'); page.wait_for_selector('#entry-post-noaccount')
    check(page.locator('#entry-post-noaccount a[href="/settings/accounts"]').count() == 1 and 'tiktok' in text(page, '#entry-post-noaccount'), 'no account on that platform: it says so and links to connect one'); ctx.close()
    ctx, st = setup(b, [entry(5, 'facebook', 'Already posted', posts=[{'id': 3, 'status': 'scheduled', 'platform': 'facebook'}])], [FB]); page = ctx.new_page(); open_entry(page, 'Already posted'); page.wait_for_selector('#entry-post-made')
    check('scheduled' in text(page, '#entry-post-made') and page.locator('#entry-post-account').count() == 0, 'an entry with a post shows it instead of the form'); ctx.close()
    ctx, st = setup(b, [entry(6, 'facebook', 'Batch entry', batchItem={'id': 9})], [FB]); page = ctx.new_page(); open_entry(page, 'Batch entry'); page.wait_for_selector('#entry-post-batch')
    check(page.locator('#entry-post-batch a[href="/content/library?type=batches"]').count() == 1 and page.locator('#entry-post-account').count() == 0, 'a batch entry points to the batch'); ctx.close()
    ctx, st = setup(b, [entry(7, 'facebook', 'Raced')], [FB], fail='This entry already has a post. Open it in Posts to edit or schedule it.'); page = ctx.new_page(); open_entry(page, 'Raced'); page.wait_for_selector('#entry-post-account')
    page.select_option('#entry-post-account', '11'); page.click('button:has-text("Create draft post")'); page.wait_for_selector('text=already has a post'); check(page.locator('#entry-post-made').count() == 0, 'a refusal shows the server\'s message and no success'); ctx.close()
    ctx, st = setup(b, [entry(8, 'facebook', 'Viewer plan')], [FB], role='viewer'); page = ctx.new_page(); open_entry(page, 'Viewer plan'); page.wait_for_timeout(500)
    check(page.locator('#entry-post-account').count() == 0 and page.locator('button:has-text("Create draft post")').count() == 0, 'a viewer is not offered the button'); ctx.close()
    b.close()
print(f'\n{checks} checks, {len(fails)} failed'); sys.exit(1 if fails else 0)
