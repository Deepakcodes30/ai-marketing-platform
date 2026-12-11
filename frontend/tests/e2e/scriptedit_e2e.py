# Browser checks for editing a saved script (Content > Library > Scripts). Run against `next start -p 3100`; the API is mocked.
import sys, json, re
from playwright.sync_api import sync_playwright
_here = __file__; __file__ = _here.replace('scriptedit_e2e.py', 'create_e2e.py')
src = open(__file__).read().split("\nwith sync_playwright() as p:\n")[0]
exec(src); __file__ = _here  # BASE, check, mock, noscroll, text, fails, checks, CORS

def script(i, topic, **kw): return {'id': i, 'scriptType': 'reels', 'topic': topic, 'hook': f'Hook {i}', 'scenes': [{'visual': 'Close-up', 'voiceover': 'Built to last', 'duration': '3s'}], 'cta': 'Shop now', 'estimatedLength': '30 seconds', **kw}

def setup(b, role='owner', fail=None):
    ctx = b.new_context(viewport={'width': 1280, 'height': 900}, bypass_csp=True); mock(ctx, {})
    st = {'scripts': [script(1, 'Rain test'), script(2, 'Other')], 'calls': []}
    def h(route):
        r = route.request; path = re.sub(r'^.*?/api/v1', '', r.url.split('?')[0])
        if r.method == 'OPTIONS': return route.fulfill(status=204, headers={**CORS, 'access-control-allow-headers': '*', 'access-control-allow-methods': '*'})
        def ok(d): route.fulfill(status=200, content_type='application/json', body=json.dumps({'success': True, 'data': d}), headers=CORS)
        if path == '/organizations/1' and r.method == 'GET': return ok({'organization': {'id': 1, 'name': 'Acme', 'role': role}})
        if path == '/organizations': return ok({'organizations': [{'id': 1, 'name': 'Acme', 'role': role}]})
        if path == '/organizations/1/scripts' and r.method == 'GET': return ok({'scripts': st['scripts']})
        m = re.match(r'^/organizations/1/scripts/(\d+)$', path)
        if m and r.method == 'PATCH':
            body = json.loads(r.post_data or '{}'); st['calls'].append((int(m.group(1)), body))
            if fail: return route.fulfill(status=422, content_type='application/json', body=json.dumps({'success': False, 'error': {'code': 'VALIDATION_ERROR', 'message': fail}}), headers=CORS)
            for x in st['scripts']:
                if x['id'] == int(m.group(1)): x.update(body)
            return ok({'script': body})
        route.fallback()
    ctx.route('**/api/v1/**', h)
    return ctx, st

def open_scripts(page):
    page.goto(BASE + '/content/library?type=scripts'); page.wait_for_selector('text=Your script library'); page.wait_for_selector('text=Hook 1')

with sync_playwright() as p:
    b = p.chromium.launch()
    print('edit and save')
    ctx, st = setup(b); page = ctx.new_page(); errs = []; page.on('pageerror', lambda e: errs.append(str(e)))
    open_scripts(page); check(page.locator('[aria-label="Edit this script"]').count() == 2, 'each saved script has an Edit button')
    page.locator('[aria-label="Edit this script"]').first.click(); page.wait_for_selector('#script-editor-1')
    check(page.input_value('#se-hook-1') == 'Hook 1' and page.input_value('#se-topic-1') == 'Rain test' and page.input_value('#se-cta-1') == 'Shop now' and page.input_value('#se-length-1') == '30 seconds', 'the form starts with the saved wording')
    check(page.input_value('[aria-label="Scene 1 visual"]') == 'Close-up' and page.input_value('[aria-label="Scene 1 duration"]') == '3s', 'the scene is filled in')
    check(page.locator('#script-editor-1 button:has-text("Save changes")').is_disabled(), 'Save is off until something changes'); check('keeps the wording' in text(page, '#script-editor-1'), 'it says a made video is not changed')
    page.fill('#se-hook-1', 'A better hook'); page.fill('[aria-label="Scene 1 voiceover"]', 'Made to last'); check(page.locator('#script-editor-1 button:has-text("Save changes")').is_enabled(), 'Save turns on')
    page.click('#script-editor-1 button:has-text("+ Add a scene")'); page.fill('[aria-label="Scene 2 visual"]', 'Pack shot'); page.fill('[aria-label="Scene 2 duration"]', '2s')
    page.fill('#se-cta-1', ''); page.click('#script-editor-1 button:has-text("Save changes")'); page.wait_for_selector('[data-script-saved]')
    c = st['calls']; check(len(c) == 1 and c[0][0] == 1 and c[0][1]['hook'] == 'A better hook' and c[0][1]['cta'] == '' and len(c[0][1]['scenes']) == 2 and c[0][1]['scenes'][0]['voiceover'] == 'Made to last' and c[0][1]['scenes'][1]['visual'] == 'Pack shot' and c[0][1]['topic'] == 'Rain test', f'the whole edited script was sent: {c}')
    check('A better hook' in text(page, 'main') and 'Script updated' in text(page, 'main') and page.locator('#script-editor-1').count() == 0, 'the card shows the new wording and says it was updated')
    check('Hook 2' in text(page, 'main'), 'the other script is untouched'); check(not errs, f'no page errors {errs[:2]}'); ctx.close()

    print('cancel, remove a scene, and a refusal')
    ctx, st = setup(b); page = ctx.new_page(); open_scripts(page)
    page.locator('[aria-label="Edit this script"]').first.click(); page.fill('#se-hook-1', 'Changed'); page.click('#script-editor-1 button:has-text("Cancel")')
    check(page.locator('#script-editor-1').count() == 0 and 'Hook 1' in text(page, 'main') and not st['calls'], 'Cancel discards the edit and sends nothing')
    page.locator('[aria-label="Edit this script"]').first.click(); check(page.input_value('#se-hook-1') == 'Hook 1', 'reopening starts from the saved script, not the abandoned edit')
    page.click('[aria-label="Remove scene 1"]'); check(page.locator('[data-scene]').count() == 0, 'a scene can be removed'); page.click('#script-editor-1 button:has-text("Save changes")'); page.wait_for_selector('[data-script-saved]'); check(st['calls'][0][1]['scenes'] == [], 'an empty scene list is saved'); ctx.close()
    ctx, st = setup(b, fail='Hook is too long.'); page = ctx.new_page(); open_scripts(page); page.locator('[aria-label="Edit this script"]').first.click(); page.fill('#se-hook-1', 'x'); page.click('#script-editor-1 button:has-text("Save changes")'); page.wait_for_selector('text=Hook is too long.')
    check(page.locator('#script-editor-1').count() == 1 and page.locator('[data-script-saved]').count() == 0, 'a refusal shows the message and keeps the form open'); ctx.close()

    print('twenty scenes at most; viewers')
    ctx, st = setup(b); page = ctx.new_page(); open_scripts(page); page.locator('[aria-label="Edit this script"]').first.click()
    for _ in range(25): 
        if page.locator('#script-editor-1 button:has-text("+ Add a scene")').count(): page.click('#script-editor-1 button:has-text("+ Add a scene")')
    check(page.locator('[data-scene]').count() == 20 and 'up to 20 scenes' in text(page, '#script-editor-1'), 'the form stops at twenty scenes and says so'); ctx.close()
    ctx, st = setup(b, role='viewer'); page = ctx.new_page(); open_scripts(page); page.wait_for_timeout(600)
    check(page.locator('[aria-label="Edit this script"]').count() == 0 and page.locator('button:has-text("Delete")').count() == 0 and 'Hook 1' in text(page, 'main'), 'a viewer reads scripts but sees no Edit or Delete'); ctx.close()
    b.close()
print(f'\n{checks} checks, {len(fails)} failed'); sys.exit(1 if fails else 0)
