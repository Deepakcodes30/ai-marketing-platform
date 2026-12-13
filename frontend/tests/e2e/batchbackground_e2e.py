# Browser checks for a content batch made in the background. Run against `next start -p 3100`; the API is mocked.
# What matters: the request answers at once, the screen follows the progress (planning -> posts being made -> done), a failed post can be tried again on its own,
# polling stops when the batch has ended, and the schedule button waits for the end.
import sys, json, re, time
from playwright.sync_api import sync_playwright
src = open(__file__.replace('batchbackground_e2e.py', 'home_e2e.py')).read().split("with sync_playwright() as p:")[0]
sys.argv = sys.argv[:2] if len(sys.argv) > 1 else ['x']
exec(src)  # BASE, CORS, check, mock, noscroll, text, fails, checks

def entry(i): return {'id': i, 'scheduledDate': f'2026-11-0{i}', 'format': 'reel', 'pillarName': 'Education', 'topic': f'Topic {i}'}
def item(i, status, **kw): return {'id': i, 'status': status, 'calendarEntry': entry(i), 'captions': [], **kw}
def counts(items):
    c = {'total': len(items), 'queued': 0, 'generating': 0, 'ready': 0, 'failed': 0, 'needsReview': 0}
    for it in items: c['ready' if it['status'] in ('ready', 'approved', 'scheduled') else it['status']] += 1
    return c

def setup(b, mode):
    """mode 'library' or 'calendar'. The batch moves one step on every time it is asked for: planning, then 1 of 3 made, then partial."""
    ctx = b.new_context(viewport={'width': 1280, 'height': 900}, bypass_csp=True)
    base = mock(ctx, {'content-batches': {'batches': []}, 'products': {'products': []}, 'social-accounts': {'accounts': []}, 'calendar-entries': {'entries': []}})
    st = {'gets': 0, 'posts': [], 'retries': [], 'phase': 0, 'batch': None}
    steps = [
        lambda: ('generating', []),
        lambda: ('generating', [item(1, 'ready', creativeId=1), item(2, 'generating'), item(3, 'queued')]),
        lambda: ('partial', [item(1, 'ready', creativeId=1), item(2, 'ready', creativeId=2), item(3, 'failed', errorMessage='Not enough credits to make this post (12 credits). Add credits, then press Try again.')]),
    ]
    def view():
        status, items = steps[min(st['phase'], 2)]() if not st['retries'] else ('ready', [item(1, 'ready', creativeId=1), item(2, 'ready', creativeId=2), item(3, 'ready', creativeId=3)])
        return {'id': 5, 'status': status, 'requestedCount': 3, 'startDate': '2026-11-01', 'platforms': ['instagram'], 'items': items, 'counts': counts(items)}
    def h(route):
        r = route.request; path = re.sub(r'^.*?/api/v1', '', r.url.split('?')[0])
        def ok(d, s=200): route.fulfill(status=s, content_type='application/json', body=json.dumps({'success': True, 'data': d}), headers=CORS)
        if r.method == 'OPTIONS': return route.fulfill(status=204, headers={**CORS, 'access-control-allow-headers': '*', 'access-control-allow-methods': '*'})
        if re.match(r'^/organizations/1/content-batches$', path) and r.method == 'POST':
            st['posts'].append(r.post_data or ''); st['batch'] = True; return ok({'batch': {'id': 5, 'status': 'generating', 'requestedCount': 3, 'startDate': '2026-11-01', 'counts': counts([])}}, 201)
        if re.match(r'^/organizations/1/content-batches$', path): return ok({'batches': [{**view(), 'items': None}] if st['batch'] else []})
        if re.match(r'^/organizations/1/content-batches/5$', path):
            st['gets'] += 1; v = view(); st['phase'] += 1; return ok({'batch': v})
        m = re.match(r'^/organizations/1/content-batch-items/(\d+)/retry$', path)
        if m and r.method == 'POST': st['retries'].append(int(m.group(1))); return ok({'item': {'id': int(m.group(1)), 'status': 'queued'}})
        route.fallback()
    ctx.route('**/api/v1/**', h)
    return ctx, st

with sync_playwright() as p:
    b = p.chromium.launch()

    print('Library > Batches')
    ctx, st = setup(b, 'library'); page = ctx.new_page(); errs = []; page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(BASE + '/content/library?type=batches'); page.wait_for_selector('#library-panel[data-library-kind="batches"]'); page.wait_for_timeout(700)
    page.click('button:has-text("Generate")'); page.wait_for_selector('#batch-progress')
    check(len(st['posts']) == 1, 'one request made the batch')
    check('Planning' in text(page, '#batch-progress-line'), f'first it says it is planning ({text(page, "#batch-progress-line")!r})')
    page.wait_for_selector('[data-item-state="working"]', timeout=12000)
    check('Making your posts' in text(page, '#batch-progress-line') and '1 of 3' in text(page, '#batch-progress-line'), f'then the progress ({text(page, "#batch-progress-line")!r})')
    check(page.locator('[data-item-state="waiting"]').count() == 1 and page.locator('[data-item-state="working"]').count() == 1, 'one post is being written, one is waiting')
    check('keeps going' in text(page, '#batch-progress'), 'it says it keeps going if the page is left')
    page.wait_for_selector('#batch-progress[data-batch-status="partial"]', timeout=12000)
    check('2 of 3 posts are ready; 1 failed' in text(page, '#batch-progress-line'), f'it ends partly done ({text(page, "#batch-progress-line")!r})')
    check('some failed' in text(page, '#library-panel'), 'the batch chip says some failed')
    check(page.locator('[data-item-state="failed"]').count() == 1 and 'Not enough credits' in text(page, '#batch-item-error-3'), 'the failed post shows why')
    check(page.locator('#batch-item-3 button:text-is("Try again")').count() == 1 and page.locator('#batch-item-1 button:text-is("Try again")').count() == 0, 'only the failed post can be tried again')
    page.click('#batch-item-3 button:text-is("Try again")'); page.wait_for_selector('#batch-progress[data-batch-status="ready"]', timeout=12000)
    check(st['retries'] == [3], f'only that post was retried {st["retries"]}')
    check('All 3 posts are made' in text(page, '#batch-progress-line'), 'then all are made')
    n = st['gets']; page.wait_for_timeout(7500); check(st['gets'] - n <= 1, f'polling stopped once it ended ({st["gets"] - n} more asks in 7.5s)')
    check(not errs, f'no page errors {errs[:2]}'); ctx.close()

    print('the Content calendar window')
    ctx, st = setup(b, 'calendar'); page = ctx.new_page(); errs = []; page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(BASE + '/content-calendar'); page.wait_for_selector('button:has-text("Generate automatically")'); page.click('button:has-text("Generate automatically")')
    page.wait_for_selector('button:has-text("Generate 7 day")'); page.click('button:has-text("Generate 7 day")'); page.wait_for_selector('#batch-progress')
    check(len(st['posts']) == 1, 'one request made the batch')
    btn = page.locator('button:has-text("Still making your posts")'); check(btn.count() == 1 and btn.is_disabled(), 'scheduling waits while it is being made')
    check('Close (it keeps going)' in text(page, 'body'), 'closing says it keeps going')
    page.wait_for_selector('[data-item-state="working"]', timeout=12000); check('1 of 3' in text(page, '#batch-progress-line'), f'progress is shown ({text(page, "#batch-progress-line")!r})')
    page.wait_for_selector('#batch-progress[data-batch-status="partial"]', timeout=12000)
    check(page.locator('button:has-text("Confirm & schedule 2 ready days")').is_enabled(), 'once it ends, the 2 ready days can be scheduled')
    check(page.locator('#batch-item-3 button:text-is("Try again")').count() == 1, 'the failed day can be tried again')
    page.click('#batch-item-3 button:text-is("Try again")'); page.wait_for_selector('#batch-progress[data-batch-status="ready"]', timeout=12000)
    check(st['retries'] == [3], 'only that day was retried'); check(page.locator('button:has-text("Confirm & schedule 3 ready days")').count() == 1, 'now all 3 can be scheduled')
    check(not errs, f'no page errors {errs[:2]}'); ctx.close()
    b.close()
print(f'\n{checks} checks, {len(fails)} failed'); sys.exit(1 if fails else 0)
