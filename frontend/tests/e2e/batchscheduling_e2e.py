# Browser checks for a batch with a video still being made, a post that needs a read, scheduling that approves, and the missing time zone. Run against `next start -p 3100`; the API is mocked.
import sys, json, re
from playwright.sync_api import sync_playwright
src = open(__file__.replace('batchscheduling_e2e.py', 'home_e2e.py')).read().split("with sync_playwright() as p:")[0]
sys.argv = sys.argv[:2] if len(sys.argv) > 1 else ['x']
exec(src)  # BASE, CORS, check, mock, noscroll, text, fails, checks

def entry(i): return {'id': i, 'scheduledDate': f'2026-11-0{i}', 'format': 'reel', 'pillarName': 'Education', 'topic': f'Topic {i}'}
def item(i, **kw): return {'id': i, 'status': 'ready', 'calendarEntry': entry(i), 'captions': [{'platform': 'instagram', 'text': f'Caption {i}'}], **kw}

def setup(b):
    ctx = b.new_context(viewport={'width': 1280, 'height': 900}, bypass_csp=True)
    mock(ctx, {'content-batches': {'batches': []}, 'products': {'products': []}, 'social-accounts': {'accounts': [{'id': 3, 'platform': 'instagram', 'accountName': 'acme_insta', 'status': 'connected'}]}, 'calendar-entries': {'entries': []}})
    st = {'gets': 0, 'phase': 0, 'schedules': [], 'tz_missing': False}
    def view():
        waiting = st['phase'] < 3
        items = [item(1, creativeId=1, creative={'imageUrl': 'data:image/gif;base64,R0lGODlhAQABAAAAACw='}),
                 item(2, creativeId=2, needsReview=True, creative={'imageUrl': 'data:image/gif;base64,R0lGODlhAQABAAAAACw='}),
                 item(3, **({'pendingVideoId': 9, 'pendingVideo': {'id': 9, 'status': 'pending', 'videoStyle': 'cinematic'}} if waiting else {'videoId': 9, 'video': {'id': 9, 'status': 'completed', 'videoUrl': 'data:video/mp4;base64,AAAA', 'videoStyle': 'cinematic'}}))]
        return {'id': 5, 'status': 'ready', 'requestedCount': 3, 'startDate': '2026-11-01', 'platforms': ['instagram'], 'items': items,
                'counts': {'total': 3, 'queued': 0, 'generating': 0, 'ready': 3, 'failed': 0, 'needsReview': 1, 'videoPending': 1 if waiting else 0}}
    def h(route):
        r = route.request; path = re.sub(r'^.*?/api/v1', '', r.url.split('?')[0])
        def ok(d, s=200): route.fulfill(status=s, content_type='application/json', body=json.dumps({'success': True, 'data': d}), headers=CORS)
        if r.method == 'OPTIONS': return route.fulfill(status=204, headers={**CORS, 'access-control-allow-headers': '*', 'access-control-allow-methods': '*'})
        if re.match(r'^/organizations/1/content-batches$', path) and r.method == 'POST': return ok({'batch': {'id': 5, 'status': 'generating', 'requestedCount': 3, 'startDate': '2026-11-01', 'counts': {'total': 0, 'queued': 0, 'generating': 0, 'ready': 0, 'failed': 0, 'needsReview': 0, 'videoPending': 0}}}, 201)
        if re.match(r'^/organizations/1/content-batches/5$', path): st['gets'] += 1; v = view(); st['phase'] += 1; return ok({'batch': v})
        if re.match(r'^/organizations/1/content-batches/5/auto-schedule$', path):
            st['schedules'].append(json.loads(r.post_data or '{}'))
            if st['tz_missing']: return route.fulfill(status=422, content_type='application/json', body=json.dumps({'success': False, 'error': {'code': 'TIMEZONE_REQUIRED', 'message': 'Choose your business time zone first (Settings > Business details), so a post planned for 9:00 AM goes out at 9:00 AM where you are.'}}), headers=CORS)
            return ok({'scheduled': [{'itemId': 1, 'date': '2026-11-01', 'postCount': 1, 'approved': True, 'localTime': '2026-11-01 09:00'}, {'itemId': 3, 'date': '2026-11-03', 'postCount': 1, 'approved': True, 'localTime': '2026-11-03 18:30'}],
                       'skipped': [{'itemId': 2, 'date': '2026-11-02', 'topic': 'Topic 2', 'reason': 'This post needs your review first. Open it, check it, then approve it on its own.'}], 'timezone': 'Asia/Kolkata', 'timezoneSource': 'business'})
        route.fallback()
    ctx.route('**/api/v1/**', h)
    return ctx, st

def open_batch(page):
    page.goto(BASE + '/content/library?type=batches&batch=5'); page.wait_for_selector('#batch-progress')

with sync_playwright() as p:
    b = p.chromium.launch()
    print('a video still being made, a post to read first, and what "schedule" does')
    ctx, st = setup(b); page = ctx.new_page(); errs = []; page.on('pageerror', lambda e: errs.append(str(e)))
    open_batch(page); page.wait_for_selector('#batch-item-3 [data-item-badge]', timeout=12000)
    check(page.get_attribute('#batch-item-3 [data-item-badge]', 'data-item-badge') == 'video' and 'Video being made' in text(page, '#batch-item-3'), f'the post waiting for its video says so ({text(page, "#batch-item-3")[:70]!r})')
    check(page.get_attribute('#batch-item-2 [data-item-badge]', 'data-item-badge') == 'read-first' and 'Read first' in text(page, '#batch-item-2'), 'the flagged post says "Read first"')
    check(page.get_attribute('#batch-item-1 [data-item-badge]', 'data-item-badge') == 'ready', 'the cleared post says Ready')
    check(page.locator('button:has-text("Approve & schedule 1 ready day")').is_enabled(), 'the button counts only the post that can go out now (1)')
    check('Confirm & schedule' not in text(page, 'body'), 'it no longer says "Confirm"')
    note = text(page, '#schedule-note'); check('approves them' in note and 'by itself at its planned time' in note, f'the note says scheduling approves ({note[:80]!r})')
    check(page.locator('[data-read-first]').count() == 1 and page.locator('[data-videos-waiting]').count() == 1, 'it names the post to read and the post waiting for a video')
    page.wait_for_function("document.querySelector('#batch-item-3 [data-item-badge]') && document.querySelector('#batch-item-3 [data-item-badge]').dataset.itemBadge === 'ready'", timeout=15000)
    check(page.locator('button:has-text("Approve & schedule 2 ready days")').is_enabled(), 'when the video arrives (the screen asked again by itself), the post can be scheduled: 2 days')
    check(page.locator('[data-videos-waiting]').count() == 0, 'and the waiting note is gone')
    n = st['gets']; page.wait_for_timeout(7000); check(st['gets'] - n <= 1, f'asking stopped once no video was pending ({st["gets"] - n} more asks in 7s)')
    page.click('button:has-text("Approve & schedule 2 ready days")'); page.wait_for_selector('#scheduled-times', timeout=8000)
    check(st['schedules'][0].get('accountsByPlatform') == {'instagram': 3} or st['schedules'][0].get('accountsByPlatform') == {'instagram': '3'}, f'the connected account was sent ({st["schedules"][0]})')
    check(len(st['schedules']) == 1, 'one request scheduled them'); body = text(page, 'body')
    check('2 days scheduled and approved' in body and 'Asia/Kolkata' in body, 'the result says scheduled AND approved, and the time zone')
    check('09:00' in text(page, '#scheduled-times') and '18:30' in text(page, '#scheduled-times'), f'it lists each day with its time ({text(page, "#scheduled-times")!r})')
    check('needs your review first' in body, 'the post left out says why')
    check(noscroll(page), 'no horizontal scroll'); check(not errs, f'no page errors {errs[:2]}'); ctx.close()

    print('no time zone yet')
    ctx, st = setup(b); st['tz_missing'] = True; st['phase'] = 5; page = ctx.new_page(); errs = []; page.on('pageerror', lambda e: errs.append(str(e)))
    open_batch(page); page.wait_for_selector('button:has-text("Approve & schedule 2 ready days")', timeout=12000)
    page.click('button:has-text("Approve & schedule 2 ready days")'); page.wait_for_selector('#timezone-needed', timeout=8000)
    check('business time zone' in text(page, 'body'), 'the server\'s plain-words message is shown')
    check(page.get_attribute('#timezone-needed a', 'href') == '/settings/workspace', 'with a link to where the zone is set')
    check(page.locator('#scheduled-times').count() == 0, 'nothing is shown as scheduled'); check(not errs, f'no page errors {errs[:2]}'); ctx.close()
    b.close()
print(f'\n{checks} checks, {len(fails)} failed'); sys.exit(1 if fails else 0)
