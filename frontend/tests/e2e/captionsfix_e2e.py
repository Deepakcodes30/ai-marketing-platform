# Browser checks for: the pillar list on Hooks / Captions / Scripts, and editing a batch caption in place (including one that failed its quality check).
# Run against `next start -p 3100`; the API is mocked.
import sys, json, re
from playwright.sync_api import sync_playwright
src = open(__file__.replace('captionsfix_e2e.py', 'home_e2e.py')).read().split("with sync_playwright() as p:")[0]
sys.argv = sys.argv[:2] if len(sys.argv) > 1 else ['x']
exec(src)  # BASE, CORS, check, mock, noscroll, text, fails, checks

IMG = 'data:image/gif;base64,R0lGODlhAQABAAAAACw='
PILLARS = [{'id': 1, 'name': 'Education'}, {'id': 2, 'name': 'Behind the scenes'}]
IG = {'id': 3, 'platform': 'instagram', 'accountName': 'acme_ig', 'status': 'connected'}

def batch(state):
    cap = {'id': 11, 'platform': 'instagram', 'hashtags': ['#bags']}
    if state['fixed']: cap = {**cap, 'text': 'A bag built for the daily commute.', 'qualityStatus': 'needs_review'}
    else: cap = {**cap, 'text': 'Grab it today: 50% off and a lifetime guarantee.', 'qualityStatus': 'failed', 'qualityReasons': ['"50% off" is a discount that is not in the product facts, brand profile or what you wrote for this piece.', '"lifetime guarantee" is a guarantee that is not in the product facts, brand profile or what you wrote for this piece.']}
    item = {'id': 1, 'status': 'ready', 'creativeId': 1, 'creative': {'imageUrl': IMG}, 'captions': [cap], 'calendarEntry': {'id': 1, 'scheduledDate': '2026-11-01', 'format': 'post', 'pillarName': 'Education', 'topic': 'Topic 1'}}
    return {'id': 5, 'status': 'ready', 'requestedCount': 1, 'startDate': '2026-11-01', 'platforms': ['instagram'], 'items': [item], 'counts': {'total': 1, 'queued': 0, 'generating': 0, 'ready': 1, 'failed': 0, 'needsReview': 0}}

def setup(b, pillars=PILLARS):
    ctx = b.new_context(viewport={'width': 1280, 'height': 900}, bypass_csp=True)
    mock(ctx, {'content-pillars': {'pillars': pillars}, 'hooks': {'hooks': []}, 'captions': {'captions': []}, 'scripts': {'scripts': []}, 'products': {'products': []},
               'social-accounts': {'accounts': [IG]}, 'calendar-entries': {'entries': []}, 'content-batches': {'batches': []},
               'hooks/generate': {'hooks': [{'text': 'A hook', 'hookType': 'curiosity'}]}, 'captions/generate': {'captions': [], 'quality': {'status': 'passed', 'reasons': []}, 'notes': []}, 'scripts/generate': {'script': {'hook': 'H', 'scenes': [], 'cta': 'C'}}})
    st = {'fixed': False, 'bodies': [], 'saved': []}
    def h(route):
        r = route.request; path = re.sub(r'^.*?/api/v1', '', r.url.split('?')[0])
        if r.method == 'OPTIONS': return route.fulfill(status=204, headers={**CORS, 'access-control-allow-headers': '*', 'access-control-allow-methods': '*'})
        def ok(d, s=200): route.fulfill(status=s, content_type='application/json', body=json.dumps({'success': True, 'data': d}), headers=CORS)
        if r.method == 'POST' and re.search(r'/(hooks|captions|scripts)/generate$', path): st['bodies'].append((path, json.loads(r.post_data or '{}'))); return route.fallback()
        if re.match(r'^/organizations/1/content-batches$', path): return ok({'batches': [{**batch(st), 'items': None}]})
        if re.match(r'^/organizations/1/content-batches/5$', path): return ok({'batch': batch(st)})
        if re.match(r'^/organizations/1/captions/11$', path) and r.method == 'PATCH':
            body = json.loads(r.post_data or '{}'); st['saved'].append(body); st['fixed'] = True; return ok({'caption': {'id': 11, 'text': body['text']}})
        route.fallback()
    ctx.route('**/api/v1/**', h)
    return ctx, st

with sync_playwright() as p:
    b = p.chromium.launch()

    print('the pillar is chosen from a list')
    for route, kind, gen, label in (('hooks', 'hooks', 'hooks/generate', 'Generate hooks'), ('captions', 'captions', 'captions/generate', 'Generate'), ('scripts', 'scripts', 'scripts/generate', 'Generate')):
        ctx, st = setup(b); page = ctx.new_page(); errs = []; page.on('pageerror', lambda e: errs.append(str(e)))
        page.goto(BASE + f'/content/library?type={kind}'); page.wait_for_selector('select#pillarName'); page.wait_for_function("document.querySelectorAll('select#pillarName option').length === 3")
        opts = page.locator('select#pillarName option').all_inner_texts()
        check(opts == ['Let the AI choose', 'Education', 'Behind the scenes'], f'{kind}: the list is "Let the AI choose" then the business\'s pillars ({opts})')
        check(page.locator('input#pillarName').count() == 0, f'{kind}: no free-text box any more')
        page.select_option('select#pillarName', 'Education')
        check(page.input_value('select#pillarName') == 'Education', f'{kind}: a pillar can be picked'); check(not errs, f'{kind}: no page errors {errs[:2]}'); ctx.close()
    ctx, st = setup(b, pillars=[]); page = ctx.new_page(); page.goto(BASE + '/content/library?type=hooks'); page.wait_for_selector('[data-no-pillars]')
    check(page.get_attribute('[data-no-pillars] a', 'href') == '/content-pillars' and page.locator('select#pillarName option').count() == 1, 'with no pillars: only "Let the AI choose", and a link to add pillars'); ctx.close()

    print('editing a batch caption')
    ctx, st = setup(b); page = ctx.new_page(); errs = []; page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(BASE + '/content/library?type=batches&batch=5'); page.wait_for_selector('[data-caption="11"]')
    check(page.get_attribute('[data-caption="11"]', 'data-caption-status') == 'failed', 'the caption is marked as failed')
    blocked = text(page, '[data-caption-blocked]'); check('cannot be scheduled yet' in blocked and '50% off' in blocked and 'lifetime guarantee' in blocked, f'it says exactly why ({blocked[:120]!r})')
    btn = page.locator('#batch-item-1 button:text-is("Approve & schedule")'); check(btn.is_disabled() and page.locator('[data-caption-blocks]').count() == 1, 'the post cannot be approved until the caption is fixed')
    check(page.locator('[data-caption-fix]').count() == 1, 'the schedule-all box says one post has a caption to fix')
    page.click('[data-caption-edit]'); page.wait_for_selector('[data-caption-text]'); check(page.input_value('[data-caption-text]').startswith('Grab it today'), 'the editor starts with the caption')
    # Edit, then Save without changing anything: nothing is sent, the block stays, and it says why nothing happened
    page.click('[data-caption-save]'); page.wait_for_selector('[data-caption-unchanged]')
    check(st['saved'] == [] and page.get_attribute('[data-caption="11"]', 'data-caption-status') == 'failed' and page.locator('[data-caption-blocked]').count() == 1, 'Save with no change sends nothing and the caption stays blocked')
    check('did not change the words' in text(page, '[data-caption-unchanged]') and btn.is_disabled(), 'it says so, and the post still cannot be approved')
    page.click('[data-caption-edit]'); page.wait_for_selector('[data-caption-text]'); check(page.locator('[data-caption-unchanged]').count() == 0, 'the note goes away when editing again')
    page.fill('[data-caption-text]', 'A bag built for the daily commute.'); page.click('[data-caption-save]')
    page.wait_for_selector('[data-caption="11"][data-caption-status="needs_review"]', timeout=8000)
    check(st['saved'] == [{'text': 'A bag built for the daily commute.'}], f'the new text was saved ({st["saved"]})')
    check('daily commute' in text(page, '[data-caption="11"]') and page.get_attribute('[data-caption="11"]', 'data-caption-status') == 'needs_review', 'the post shows the new caption and no longer says it failed')
    check(btn.is_enabled() and page.locator('[data-caption-blocks]').count() == 0 and page.locator('[data-caption-fix]').count() == 0, 'the post can now be approved')
    check(not errs, f'no page errors {errs[:2]}'); ctx.close()
    b.close()
print(f'\n{checks} checks, {len(fails)} failed'); sys.exit(1 if fails else 0)
