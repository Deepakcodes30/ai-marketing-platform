# Browser checks for dismissing, bringing back and deleting ideas on Create content. Run against `next start -p 3100`; the API is mocked.
import sys, json, re
from playwright.sync_api import sync_playwright
_here = __file__; __file__ = _here.replace('ideasmanage_e2e.py', 'create_e2e.py')
src = open(__file__).read().split("\nwith sync_playwright() as p:\n")[0]
exec(src); __file__ = _here  # BASE, check, mock, noscroll, text, fails, checks, CORS

def idea(i, angle, status='suggested'): return {'id': i, 'angle': angle, 'status': status, 'format': 'image', 'audience': 'commuters', 'desiredEmotion': 'trust', 'insight': 'People commute in rain', 'evidence': ['Waterproof zip'], 'contentType': 'educational'}

def setup(b, role='owner', fail=None):
    ctx = b.new_context(viewport={'width': 1280, 'height': 900}, bypass_csp=True); mock(ctx, {})
    st = {'ideas': [idea(1, 'Rain test'), idea(2, 'Zip close-up'), idea(3, 'Old angle', 'dismissed'), idea(4, 'Used one', 'used')], 'calls': []}
    def h(route):
        r = route.request; path = re.sub(r'^.*?/api/v1', '', r.url.split('?')[0])
        if r.method == 'OPTIONS': return route.fulfill(status=204, headers={**CORS, 'access-control-allow-headers': '*', 'access-control-allow-methods': '*'})
        def ok(d): route.fulfill(status=200, content_type='application/json', body=json.dumps({'success': True, 'data': d}), headers=CORS)
        if path == '/organizations/1' and r.method == 'GET': return ok({'organization': {'id': 1, 'name': 'Acme', 'role': role}})
        if path == '/organizations': return ok({'organizations': [{'id': 1, 'name': 'Acme', 'role': role}]})
        if path == '/organizations/1/content-opportunities' and r.method == 'GET': return ok({'opportunities': st['ideas']})
        m = re.match(r'^/organizations/1/content-opportunities/(\d+)(/status)?$', path)
        if m and r.method in ('PATCH', 'DELETE'):
            n = int(m.group(1)); body = json.loads(r.post_data or '{}') if r.post_data else {}; st['calls'].append((r.method, n, body.get('status')))
            if fail: return route.fulfill(status=403, content_type='application/json', body=json.dumps({'success': False, 'error': {'code': 'FORBIDDEN', 'message': fail}}), headers=CORS)
            if r.method == 'DELETE': st['ideas'] = [x for x in st['ideas'] if x['id'] != n]
            else:
                for x in st['ideas']:
                    if x['id'] == n: x['status'] = body['status']
            return ok({'message': 'ok'})
        route.fallback()
    ctx.route('**/api/v1/**', h)
    return ctx, st

def open_ideas(page):
    page.goto(BASE + '/content/create'); page.wait_for_selector('#ideas'); page.click('#ideas button:has-text("Show ideas")'); page.wait_for_selector('#idea-list li')

with sync_playwright() as p:
    b = p.chromium.launch()
    print('dismiss and bring back')
    ctx, st = setup(b); page = ctx.new_page(); errs = []; page.on('pageerror', lambda e: errs.append(str(e)))
    open_ideas(page); check(page.locator('#idea-list li').count() == 2 and page.locator('#dismissed-ideas').count() == 1 and 'dismissed ideas (1)' in text(page, '#dismissed-ideas'), 'two ideas offered; one dismissed idea is tucked away and counted')
    check('Old angle' not in text(page, '#idea-list') and page.locator('[data-dismissed="3"]').count() == 0, 'the dismissed idea is hidden until asked for')
    page.click('[aria-label="Not for me: Rain test"]'); page.wait_for_selector('#idea-note')
    check(('PATCH', 1, 'dismissed') in st['calls'] and page.locator('#idea-list li').count() == 1 and 'will not be suggested again' in text(page, '#idea-note'), 'Not for me hides it and says it will not come back')
    check('dismissed ideas (2)' in text(page, '#dismissed-ideas'), 'the dismissed count went up')
    page.click('#dismissed-ideas > button'); page.wait_for_selector('[data-dismissed="1"]'); check(page.locator('[data-dismissed]').count() == 2, 'both dismissed ideas are listed')
    page.click('[aria-label="Bring back: Rain test"]'); page.wait_for_function("document.querySelectorAll('#idea-list li').length === 2")
    check(('PATCH', 1, 'suggested') in st['calls'] and 'brought back' in text(page, '#idea-note'), 'Bring back puts it in the list again')
    check(not errs, f'no page errors {errs[:2]}'); ctx.close()

    print('delete asks first')
    ctx, st = setup(b); page = ctx.new_page(); open_ideas(page); page.click('#dismissed-ideas > button'); page.wait_for_selector('[data-dismissed="3"]')
    page.click('[aria-label="Delete: Old angle"]'); check('for good' in text(page, '[data-dismissed="3"]') and not [c for c in st['calls'] if c[0] == 'DELETE'], 'Delete asks first and says a similar idea could return')
    page.click('[data-dismissed="3"] button:has-text("Keep it")'); check(page.locator('[aria-label="Delete: Old angle"]').count() == 1 and not st['calls'], 'Keep it cancels and sends nothing')
    page.click('[aria-label="Delete: Old angle"]'); page.click('[data-dismissed="3"] button:has-text("Delete for good")'); page.wait_for_selector('#idea-note')
    check(('DELETE', 3, None) in st['calls'] and 'deleted' in text(page, '#idea-note') and page.locator('#dismissed-ideas').count() == 0, 'deleted: sent, confirmed, and the dismissed section is gone'); ctx.close()

    print('errors and viewers')
    ctx, st = setup(b, fail='You do not have permission to do that.'); page = ctx.new_page(); open_ideas(page); page.click('[aria-label="Not for me: Rain test"]'); page.wait_for_selector('#idea-manage-error')
    check('permission' in text(page, '#idea-manage-error') and page.locator('#idea-list li').count() == 2, 'a refusal is shown and the idea stays'); ctx.close()
    ctx, st = setup(b, role='viewer'); page = ctx.new_page(); open_ideas(page); page.click('#dismissed-ideas > button'); page.wait_for_selector('[data-dismissed="3"]')
    check(page.locator('[aria-label^="Not for me"]').count() == 0 and page.locator('[aria-label^="Delete"]').count() == 0 and page.locator('[aria-label^="Bring back"]').count() == 0 and page.locator('button:has-text("Use this idea")').count() == 2, 'a viewer can read and use ideas but not change them'); ctx.close()
    b.close()
print(f'\n{checks} checks, {len(fails)} failed'); sys.exit(1 if fails else 0)
