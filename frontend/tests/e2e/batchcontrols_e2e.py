# Browser checks for pausing, resuming and deleting a batch, the account every post needs, the Drafts list of batch posts, and the calendar's one "Generate automatically" link.
# Run against `next start -p 3100`; the API is mocked.
import sys, json, re
from playwright.sync_api import sync_playwright
src = open(__file__.replace('batchcontrols_e2e.py', 'home_e2e.py')).read().split("with sync_playwright() as p:")[0]
sys.argv = sys.argv[:2] if len(sys.argv) > 1 else ['x']
exec(src)  # BASE, CORS, check, mock, noscroll, text, fails, checks

IMG = 'data:image/gif;base64,R0lGODlhAQABAAAAACw='
def entry(i): return {'id': i, 'scheduledDate': f'2026-11-0{i}', 'format': 'post', 'pillarName': 'Education', 'topic': f'Topic {i}'}
def item(i, status, **kw): return {'id': i, 'status': status, 'calendarEntry': entry(i), 'captions': [{'id': i, 'platform': 'instagram', 'text': f'Caption {i}'}] if status == 'ready' else [], **({'creativeId': i, 'creative': {'imageUrl': IMG}} if status == 'ready' else {}), **kw}
def counts(items):
    c = {'total': len(items), 'queued': 0, 'generating': 0, 'ready': 0, 'failed': 0, 'needsReview': 0}
    for it in items: c['ready' if it['status'] in ('ready', 'approved', 'scheduled') else it['status']] += 1
    return c
ACCOUNT = {'id': 3, 'platform': 'instagram', 'accountName': 'acme_insta', 'status': 'connected'}

def setup(b, accounts=(ACCOUNT,), status='generating', ready_items=()):
    ctx = b.new_context(viewport={'width': 1280, 'height': 900}, bypass_csp=True)
    mock(ctx, {'content-batches': {'batches': []}, 'products': {'products': []}, 'social-accounts': {'accounts': list(accounts)}, 'calendar-entries': {'entries': []}, 'social-posts': {'posts': []}})
    st = {'status': status, 'calls': [], 'deleted': False, 'approves': []}
    def view():
        items = [item(1, 'ready'), item(2, 'generating' if st['status'] == 'generating' else 'queued'), item(3, 'queued')]
        return {'id': 5, 'status': st['status'], 'requestedCount': 3, 'startDate': '2026-11-01', 'platforms': ['instagram'], 'items': items, 'counts': counts(items)}
    def h(route):
        r = route.request; path = re.sub(r'^.*?/api/v1', '', r.url.split('?')[0])
        def ok(d, s=200): route.fulfill(status=s, content_type='application/json', body=json.dumps({'success': True, 'data': d}), headers=CORS)
        if r.method == 'OPTIONS': return route.fulfill(status=204, headers={**CORS, 'access-control-allow-headers': '*', 'access-control-allow-methods': '*'})
        if re.match(r'^/organizations/1/content-batches$', path): return ok({'batches': [] if st['deleted'] else [{**view(), 'items': None}]})
        if re.match(r'^/organizations/1/content-batches/5$', path) and r.method == 'GET': return ok({'batch': view()}) if not st['deleted'] else route.fulfill(status=404, content_type='application/json', body=json.dumps({'success': False, 'error': {'code': 'NOT_FOUND', 'message': 'Batch not found'}}), headers=CORS)
        if re.match(r'^/organizations/1/content-batches/5$', path) and r.method == 'DELETE': st['calls'].append('delete'); st['deleted'] = True; return ok({'deleted': True, 'id': 5, 'postsRemoved': 2, 'plannedDaysRemoved': 2, 'keptBecauseScheduled': 0})
        if re.match(r'^/organizations/1/content-batches/5/pause$', path): st['calls'].append('pause'); st['status'] = 'paused'; return ok({'batch': view()})
        if re.match(r'^/organizations/1/content-batches/5/resume$', path): st['calls'].append('resume'); st['status'] = 'generating'; return ok({'batch': view()})
        if re.match(r'^/organizations/1/content-batch-items/1/approve$', path): st['approves'].append(json.loads(r.post_data or '{}')); return ok({'item': {'id': 1, 'status': 'scheduled'}, 'posts': [{'id': 9}]})
        if re.match(r'^/organizations/1/content-batch-items/ready$', path): return ok({'items': list(ready_items)})
        route.fallback()
    ctx.route('**/api/v1/**', h)
    return ctx, st

with sync_playwright() as p:
    b = p.chromium.launch()

    print('pause, resume, delete')
    ctx, st = setup(b); page = ctx.new_page(); errs = []; page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(BASE + '/content/library?type=batches&batch=5'); page.wait_for_selector('#batch-progress')
    check(page.locator('[data-batch-pause]').count() == 1 and page.locator('[data-batch-resume]').count() == 0, 'while it is being made there is Pause and no Resume')
    check(page.locator('[data-batch-delete]').count() == 1, 'and Delete')
    check('not charged' in text(page, '[data-batch-controls]'), 'it says posts that have not started are not charged')
    page.click('[data-batch-pause]'); page.wait_for_selector('[data-batch-resume]')
    check(st['calls'] == ['pause'], f'one pause request {st["calls"]}')
    check('Paused' in text(page, '#batch-progress-line') and '2 not started, and not charged' in text(page, '#batch-progress-line'), f'the line says paused and what was not charged ({text(page, "#batch-progress-line")!r})')
    check(page.locator('[data-batch-pause]').count() == 0, 'Pause is gone once paused')
    check('Paused: not started, not charged' in text(page, '#batch-item-3'), 'the waiting post says it was not started')
    n = len(st['calls']); page.wait_for_timeout(5500); check(len(st['calls']) == n, 'nothing else was sent while paused')
    page.click('[data-batch-resume]'); page.wait_for_selector('[data-batch-pause]')
    check(st['calls'] == ['pause', 'resume'], f'resume was sent {st["calls"]}')
    page.click('[data-batch-delete]'); page.wait_for_selector('[data-batch-delete-confirm]')
    check(st['calls'][-1] != 'delete', 'Delete asks first')
    check('already scheduled' in text(page, '[data-batch-delete-confirm]') and 'stay in your Library' in text(page, '[data-batch-delete-confirm]'), 'it says what stays')
    page.click('[data-batch-delete-confirm] button:text-is("Keep it")'); check(page.locator('[data-batch-delete-confirm]').count() == 0 and 'delete' not in st['calls'], '"Keep it" cancels')
    page.click('[data-batch-delete]'); page.click('[data-batch-delete-yes]'); page.wait_for_selector('#batch-progress', state='detached', timeout=8000)
    check(st['calls'][-1] == 'delete', 'the delete request was sent')
    check(not errs, f'no page errors {errs[:2]}'); ctx.close()

    print('every post needs an account')
    ctx, st = setup(b, accounts=(), status='ready'); page = ctx.new_page(); errs = []; page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(BASE + '/content/library?type=batches&batch=5'); page.wait_for_selector('#batch-item-1')
    btn = page.locator('#batch-item-1 button:text-is("Approve & schedule")')
    check(btn.count() == 1 and btn.is_disabled(), 'with no connected account the approve button is off')
    check(page.locator('#batch-item-1 [data-no-account]').count() == 1 and page.get_attribute('#batch-item-1 [data-no-account] a', 'href') == '/settings/accounts?view=social', 'it says so and links to Connected accounts')
    check(page.locator('#schedule-all [data-no-account]').count() == 1 and page.locator('#schedule-all button:has-text("Choose an account first")').is_disabled(), 'the schedule-all button is off too')
    ctx.close()
    ctx, st = setup(b, status='ready'); page = ctx.new_page(); errs = []; page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(BASE + '/content/library?type=batches&batch=5'); page.wait_for_selector('#batch-item-1')
    btn = page.locator('#batch-item-1 button:text-is("Approve & schedule")'); check(btn.is_enabled(), 'with a connected account it is on, and the account is already chosen')
    btn.click(); page.wait_for_timeout(600)
    check(len(st['approves']) == 1 and str(st['approves'][0].get('accountsByPlatform', {}).get('instagram')) == '3', f'the account was sent without the person touching the list ({st["approves"]})')
    check(not errs, f'no page errors {errs[:2]}'); ctx.close()

    print('Drafts shows what the batches made')
    ready = [{'id': 1, 'status': 'ready', 'batch': {'id': 5}, 'calendarEntry': entry(1), 'creative': {'imageUrl': IMG}, 'captions': [{'platform': 'instagram', 'text': 'Caption 1'}]}]
    ctx, st = setup(b, status='ready', ready_items=ready); page = ctx.new_page(); errs = []; page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(BASE + '/content/drafts'); page.wait_for_selector('#batch-ready')
    check(page.locator('[data-batch-ready]').count() == 1 and 'Topic 1' in text(page, '#batch-ready'), 'the batch post is listed with its topic')
    check(page.get_attribute('#batch-ready a', 'href') == '/content/library?type=batches&batch=5', 'with a link that opens its batch')
    check('Nothing is waiting' not in text(page, 'body'), 'the empty message is not shown')
    check(not errs, f'no page errors {errs[:2]}'); ctx.close()
    ctx, st = setup(b, status='ready'); page = ctx.new_page(); page.goto(BASE + '/content/drafts'); page.wait_for_selector('#content-list'); page.wait_for_timeout(500)
    check(page.locator('#batch-ready').count() == 0 and 'Nothing is waiting' in text(page, 'body'), 'with none, the usual empty message shows'); ctx.close()

    print('the calendar')
    ctx, st = setup(b); page = ctx.new_page(); page.goto(BASE + '/content-calendar'); page.wait_for_selector('a:has-text("Generate automatically")')
    check('Generate manually' not in text(page, 'body'), 'no "Generate manually"')
    check(page.get_attribute('a:has-text("Generate automatically")', 'href') == '/content/library?type=batches', 'the one button goes to the batches screen'); ctx.close()
    b.close()
print(f'\n{checks} checks, {len(fails)} failed'); sys.exit(1 if fails else 0)
