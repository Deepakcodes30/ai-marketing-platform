# Browser checks for usage observation (Step 25). Run against `next start -p 3100`; the API is mocked.
import sys, json, re
from playwright.sync_api import sync_playwright
src = open(__file__.replace('usage_e2e.py', 'home_e2e.py')).read().split("with sync_playwright() as p:")[0]
sys.argv = sys.argv[:2] if len(sys.argv) > 1 else ['x']
exec(src)  # BASE, CORS, check, mock, noscroll, text, fails, checks, RICH, EMPTY

SUMMARY = {'days': 30, 'since': '2026-09-09T00:00:00Z', 'items': [
    {'kind': 'route', 'name': '/hooks', 'total': 5, 'errors': 0, 'people': 2, 'lastAt': '2026-10-05T10:00:00Z'},
    {'kind': 'route', 'name': '/campaign-planner', 'total': 1, 'errors': 0, 'people': 1, 'lastAt': '2026-10-02T10:00:00Z'},
    {'kind': 'route', 'name': '/ads/create', 'total': 9, 'errors': 0, 'people': 3, 'lastAt': '2026-10-08T10:00:00Z'},
    {'kind': 'action', 'name': 'generateCampaignPlan', 'total': 6, 'errors': 1, 'people': 2, 'lastAt': '2026-10-08T10:00:00Z'},
    {'kind': 'action', 'name': 'generateCampaignDraft', 'total': 4, 'errors': 0, 'people': 2, 'lastAt': '2026-10-08T10:00:00Z'},
    {'kind': 'action', 'name': 'approveCampaignDraft', 'total': 3, 'errors': 2, 'people': 2, 'lastAt': '2026-10-08T10:00:00Z'}]}

def usage_routes(ctx, summary=SUMMARY, post_status=201, summary_status=200, calc_status=200):
    posts = []; sums = []
    def ev(route):
        r = route.request
        if r.method == 'OPTIONS': return route.fulfill(status=204, headers={**CORS, 'access-control-allow-headers': '*', 'access-control-allow-methods': '*'})
        posts.append((re.sub(r'^.*?/api/v1', '', r.url), json.loads(r.post_data or '{}')))
        if post_status != 201: return route.fulfill(status=post_status, content_type='application/json', body=json.dumps({'success': False, 'error': {'code': 'X', 'message': 'boom'}}), headers=CORS)
        route.fulfill(status=201, content_type='application/json', body=json.dumps({'success': True, 'data': {'accepted': len(json.loads(r.post_data or '{}').get('events', []))}}), headers=CORS)
    def sm(route):
        r = route.request
        if r.method == 'OPTIONS': return route.fulfill(status=204, headers={**CORS, 'access-control-allow-headers': '*', 'access-control-allow-methods': '*'})
        sums.append(r.url)
        if summary_status != 200: return route.fulfill(status=summary_status, content_type='application/json', body=json.dumps({'success': False, 'error': {'code': 'X', 'message': 'no'}}), headers=CORS)
        d = json.loads(json.dumps(summary)); m = re.search(r'days=(\d+)', r.url); d['days'] = int(m.group(1)) if m else 30
        route.fulfill(status=200, content_type='application/json', body=json.dumps({'success': True, 'data': d}), headers=CORS)
    def calc(route):
        r = route.request
        if r.method == 'OPTIONS': return route.fulfill(status=204, headers={**CORS, 'access-control-allow-headers': '*', 'access-control-allow-methods': '*'})
        if calc_status != 200: return route.fulfill(status=calc_status, content_type='application/json', body=json.dumps({'success': False, 'error': {'code': 'X', 'message': 'boom'}}), headers=CORS)
        route.fulfill(status=200, content_type='application/json', body=json.dumps({'success': True, 'data': {'score': {}}}), headers=CORS)
    ctx.route(re.compile(r'.*/api/v1/organizations/\d+/usage-events$'), ev); ctx.route(re.compile(r'.*/api/v1/organizations/\d+/usage-summary.*'), sm); ctx.route(re.compile(r'.*/api/v1/organizations/\d+/health-scores/calculate$'), calc)
    return posts, sums

def hide(page): page.evaluate("Object.defineProperty(document,'visibilityState',{value:'hidden',configurable:true}); document.dispatchEvent(new Event('visibilitychange'))")
def sent(posts): return [e for _, b in posts for e in b.get('events', [])]

with sync_playwright() as p:
    b = p.chromium.launch()
    print('visits are recorded without query strings')
    ctx = b.new_context(viewport={'width': 1280, 'height': 900}, bypass_csp=True); calls = mock(ctx, RICH); posts, _ = usage_routes(ctx); page = ctx.new_page(); errs = []; page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(BASE + '/campaign-planner?secret=abc#x'); page.wait_for_selector('[data-new-flow]'); page.wait_for_timeout(500); hide(page); page.wait_for_timeout(900)
    page.goto(BASE + '/ads'); page.wait_for_selector('#platform-meta'); hide(page); page.wait_for_timeout(1200)
    ev = sent(posts); names = [e['name'] for e in ev if e['kind'] == 'route']
    check('/campaign-planner' in names and '/ads' in names, f'both pages recorded {names}'); check(all('?' not in e['name'] and '#' not in e['name'] for e in ev), 'no query string or hash is ever sent')
    check(all(pth == '/organizations/1/usage-events' for pth, _ in posts), 'sent for the active business'); check(not any(e['name'] in ('login', 'refreshToken', 'recordUsage', 'getUsageSummary') for e in ev), 'no auth or recorder events')
    check('/campaign-planner' in names, 'a page opened by a bookmark before the workspace loaded is still counted')
    hide(page); page.wait_for_timeout(600); page.goto(BASE + '/experiments?x=1'); page.wait_for_url('**/analytics/experiments**'); page.wait_for_timeout(500); hide(page); page.wait_for_timeout(1200)
    names = [e['name'] for e in sent(posts) if e['kind'] == 'route']; check('/experiments' in names and '/analytics/experiments' in names, 'a redirected old address is counted, then the new page')
    hide(page); page.wait_for_timeout(600); page.goto(BASE + '/personas'); page.wait_for_selector('h1'); page.goto(BASE + '/personas/new'); page.wait_for_selector('h1'); hide(page); page.wait_for_timeout(1200)
    names = [e['name'] for e in sent(posts) if e['kind'] == 'route']; check('/personas/new' in names, 'route patterns, not raw addresses')
    check(not errs, f'no page errors {errs[:2]}'); ctx.close()

    print('action outcomes')
    ctx = b.new_context(viewport={'width': 1280, 'height': 900}, bypass_csp=True); mock(ctx, {**RICH, 'health-scores': {'scores': []}}); posts, _ = usage_routes(ctx); page = ctx.new_page()
    page.goto(BASE + '/analytics'); page.wait_for_selector('#health'); page.wait_for_selector('#health >> text=Calculate now'); page.click('#health >> text=Calculate now'); page.wait_for_timeout(900); hide(page); page.wait_for_timeout(1200)
    acts = [e for e in sent(posts) if e['kind'] == 'action']; check(any(e['name'] == 'calculateHealthScore' and e['status'] == 'ok' for e in acts), f'a finished action is recorded as ok {acts}')
    ctx.close()
    ctx = b.new_context(viewport={'width': 1280, 'height': 900}, bypass_csp=True); mock(ctx, {**RICH, 'health-scores': {'scores': []}}); posts, _ = usage_routes(ctx, calc_status=500); page = ctx.new_page()
    page.goto(BASE + '/analytics'); page.wait_for_selector('#health >> text=Calculate now'); page.click('#health >> text=Calculate now'); page.wait_for_timeout(900); hide(page); page.wait_for_timeout(1200)
    acts = [e for e in sent(posts) if e['kind'] == 'action']; check(any(e['name'] == 'calculateHealthScore' and e['status'] == 'error' for e in acts), f'a failed action is recorded as error {acts}')
    check(not any('text' in e or 'body' in e for e in acts), 'only names and outcomes, no content'); ctx.close()

    print('recording failures never reach the person')
    ctx = b.new_context(viewport={'width': 1280, 'height': 900}, bypass_csp=True); mock(ctx, RICH); posts, _ = usage_routes(ctx, post_status=500); page = ctx.new_page(); errs = []; page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(BASE + '/dashboard'); page.wait_for_selector('#needs-attention li')
    for r in ['/content', '/ads', '/analytics']:
        page.goto(BASE + r); page.wait_for_timeout(300); hide(page); page.wait_for_timeout(400)
    check(page.locator('text=boom').count() == 0 and not any(x.inner_text().strip() for x in page.locator('[role=alert]').all()), 'no error is shown'); check(len(posts) <= 8, f'no retry storm: {len(posts)} attempts'); check(not errs, f'no page errors {errs[:2]}'); ctx.close()

    print('Page usage (owner/admin)')
    ctx = b.new_context(viewport={'width': 1280, 'height': 900}, bypass_csp=True); mock(ctx, RICH); posts, sums = usage_routes(ctx); page = ctx.new_page()
    page.goto(BASE + '/settings'); page.wait_for_selector('main nav[aria-label="Settings pages"] button:has-text("More")'); page.click('main nav[aria-label="Settings pages"] button:has-text("More")'); check(page.locator('[role=menu] a[href="/settings/usage"]').count() == 1, 'Page usage is under More'); page.keyboard.press('Escape')
    page.goto(BASE + '/settings/usage'); page.wait_for_selector('[data-page="/hooks"]'); check(text(page, 'h1') == 'Page usage', 'title')
    check(page.locator('[data-page]').count() == 25, f'one row per watched page: {page.locator("[data-page]").count()}')
    first = page.locator('[data-page]').first; check(first.get_attribute('data-page') == '/hooks' and '5 visits by 2 people' in first.inner_text(), f'most-visited first with counts: {first.inner_text()!r}')
    q = text(page, '[data-page="/captions"]'); check('No visits in the last 30 days' in q and 'unused' not in q.lower(), 'a quiet page is not called unused'); check('now: Content → Create' in q, 'says where the job lives now')
    check('3 of 25' not in text(page, '#usage-pages-summary') and '2 of 25 watched pages were opened in the last 30 days.' == text(page, '#usage-pages-summary'), text(page, '#usage-pages-summary'))
    wf = text(page, '[data-workflow="campaign"]'); check('9 visits to the start page' in wf and '5 planned (1 failed)' in wf and '4 built a draft' in wf and '1 approved (2 failed)' in wf, f'campaign workflow {wf!r}')
    check('0 visits to the start page' in text(page, '[data-workflow="content"]'), 'content workflow with no activity says so')
    check(page.locator('[data-failing="approveCampaignDraft"]').count() == 1 and 'a failed' not in text(page, '#usage-errors'), 'failing actions listed')
    check('Nothing is removed automatically' in text(page, 'main'), 'says nothing is removed'); check(page.locator('main button:has-text("Delete"), main button:has-text("Remove"), main button:has-text("Hide")').count() == 0, 'no delete, remove or hide control')
    check(page.locator('[data-page="/hooks"] a[href="/hooks"]').count() == 1, 'rows open the page itself')
    page.click('[data-window="90"]'); page.wait_for_selector('#usage-pages-summary:has-text("last 90 days")'); check(any('days=90' in u for u in sums), 'the window asks the server for 90 days'); check(page.locator('[data-window="90"]').get_attribute('aria-pressed') == 'true', 'pressed state')
    check(noscroll(page), 'no horizontal scroll'); ctx.close()

    print('editors, errors, empty, business switch, phone')
    ctx = b.new_context(viewport={'width': 1280, 'height': 900}, bypass_csp=True); mock(ctx, RICH); usage_routes(ctx, summary_status=403); page = ctx.new_page(); page.goto(BASE + '/settings/usage'); page.wait_for_selector('#usage-forbidden'); check('Only owners and admins' in text(page, '#usage-forbidden') and page.locator('[data-page]').count() == 0, 'a non-admin is told, and sees nothing'); ctx.close()
    ctx = b.new_context(viewport={'width': 1280, 'height': 900}, bypass_csp=True); mock(ctx, RICH); posts, sums = usage_routes(ctx, summary_status=500); page = ctx.new_page(); page.goto(BASE + '/settings/usage'); page.wait_for_selector('#usage-pages >> text=Try again'); check('could not be loaded' in text(page, '#usage-pages'), 'failure said plainly')
    n = len(sums); page.click('#usage-pages >> text=Try again'); page.wait_for_timeout(900); check(len(sums) > n, 'Try again re-requests'); ctx.close()
    ctx = b.new_context(viewport={'width': 1280, 'height': 900}, bypass_csp=True); mock(ctx, RICH); usage_routes(ctx, summary={'days': 30, 'items': []}); page = ctx.new_page(); page.goto(BASE + '/settings/usage'); page.wait_for_selector('#usage-workflows'); page.wait_for_timeout(600)
    check('No one has started a workflow in the last 30 days.' in text(page, '#usage-workflows'), 'honest empty workflows'); check('0 of 25 watched pages' in text(page, '#usage-pages-summary'), 'honest empty pages'); ctx.close()
    ctx = b.new_context(viewport={'width': 1280, 'height': 900}, bypass_csp=True); calls = mock(ctx, RICH); usage_routes(ctx); page = ctx.new_page(); page.goto(BASE + '/settings/usage'); page.wait_for_selector('[data-page]'); sw = page.locator('aside button:has-text("Business 1")')
    if sw.count():
        urls = []; page.on('request', lambda r: urls.append(r.url) if 'usage-summary' in r.url else None)
        sw.first.click(); page.click('[role=menuitem]:has-text("Business 2"), [role=option]:has-text("Business 2"), button:has-text("Business 2")'); page.wait_for_timeout(900); check(any('/organizations/2/usage-summary' in u for u in urls), 'switching business reloads its usage')
    ctx.close()
    ctx = b.new_context(viewport={'width': 375, 'height': 800}, bypass_csp=True); mock(ctx, RICH); usage_routes(ctx); page = ctx.new_page(); page.goto(BASE + '/settings/usage'); page.wait_for_selector('[data-page]'); page.wait_for_timeout(500); check(noscroll(page), 'phone: no horizontal scroll'); ctx.close(); b.close()
print(f'\n{checks} checks, {len(fails)} failed'); sys.exit(1 if fails else 0)
