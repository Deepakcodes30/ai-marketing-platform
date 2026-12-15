# Browser checks for editing business details in Settings > Workspace. Run against `next start -p 3100`; the API is mocked.
import sys, json, re
from playwright.sync_api import sync_playwright
_here = __file__; __file__ = _here.replace('businessdetails_e2e.py', 'create_e2e.py')
src = open(__file__).read().split("\nwith sync_playwright() as p:\n")[0]
exec(src); __file__ = _here  # BASE, check, mock, noscroll, text, fails, checks, CORS

OPTIONS = {'industries': ['Retail', 'Food', 'Services'], 'businessTypes': ['Online store', 'Local shop'], 'countries': ['India', 'United States'], 'currencies': ['INR', 'USD'], 'businessStages': ['Starting', 'Growing']}
ORG = {'id': 1, 'name': 'Acme Bags', 'website': 'acme.com', 'industry': 'Retail', 'businessType': 'Online store', 'country': 'India', 'currency': 'INR', 'businessStage': 'Growing', 'description': 'We sell leather bags online.', 'targetMarket': None, 'role': 'owner'}

def setup(b, role='owner', fail=False, vp=(1280, 900)):
    ctx = b.new_context(viewport={'width': vp[0], 'height': vp[1]}, bypass_csp=True); mock(ctx, DATA_WS); state = {'org': {**ORG, 'role': role}, 'patches': []}
    def h(route):
        r = route.request; path = re.sub(r'^.*?/api/v1', '', r.url.split('?')[0])
        if r.method == 'OPTIONS': return route.fulfill(status=204, headers={**CORS, 'access-control-allow-headers': '*', 'access-control-allow-methods': '*'})
        def ok(d): route.fulfill(status=200, content_type='application/json', body=json.dumps({'success': True, 'data': d}), headers=CORS)
        if path == '/organizations/options': return ok(OPTIONS)
        if path == '/organizations/1' and r.method == 'GET': return ok({'organization': state['org']})
        if path == '/organizations/1' and r.method == 'PATCH':
            body = json.loads(r.post_data or '{}'); state['patches'].append(body)
            if fail: return route.fulfill(status=422, content_type='application/json', body=json.dumps({'success': False, 'error': {'code': 'VALIDATION_ERROR', 'message': 'Website is not a valid address'}}), headers=CORS)
            state['org'] = {**state['org'], **body}; return ok({'organization': state['org']})
        if path == '/organizations': return ok({'organizations': [{'id': 1, 'name': state['org']['name'], 'industry': 'Retail', 'country': 'India', 'role': role}]})
        route.fallback()
    ctx.route('**/api/v1/**', h)
    return ctx, state
DATA_WS = {}

with sync_playwright() as p:
    b = p.chromium.launch()

    print('an owner edits the details')
    ctx, st = setup(b); page = ctx.new_page(); errs = []; page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(BASE + '/settings/workspace'); page.wait_for_selector('#org-name'); check(text(page, '#org-currency') == 'INR' and text(page, '#org-website') == 'acme.com', 'the summary shows website and currency')
    check(page.locator('#business-details-form').count() == 0, 'the form is closed to begin with'); page.click('#edit-details'); page.wait_for_selector('#business-details-form')
    check(page.locator('#name').input_value() == 'Acme Bags' and page.locator('#industry').input_value() == 'Retail' and page.locator('#currency').input_value() == 'INR' and page.locator('#description').input_value().startswith('We sell'), 'it starts from what is saved')
    check(page.locator('button:has-text("Save changes")').is_disabled(), 'nothing to save until something changes')
    check('Meta and on Google' in text(page, '#business-details-form') and 'Brand Setup' in text(page, '#business-details-form'), 'the website field says it is shared and what it is for')
    page.fill('#name', 'Acme Luggage'); check(page.locator('button:has-text("Save changes")').is_enabled(), 'a change enables saving'); check(page.locator('#money-note').count() == 0, 'no currency note for a name change')
    page.select_option('#currency', 'USD'); check(page.locator('#money-note').count() == 1, 'changing the currency warns that saved amounts are not converted')
    page.fill('#website', ''); page.fill('#targetMarket', 'Frequent flyers')
    page.click('button:has-text("Save changes")'); page.wait_for_selector('#details-saved')
    check(st['patches'] == [{'name': 'Acme Luggage', 'website': '', 'currency': 'USD', 'targetMarket': 'Frequent flyers'}], f'only the changed fields were sent: {st["patches"]}')
    try: page.wait_for_function("document.querySelector('#org-name') && document.querySelector('#org-name').innerText === 'Acme Luggage'", timeout=5000)
    except Exception: pass  # the check below says what it saw
    check(page.locator('#business-details-form').count() == 0 and text(page, '#org-name') == 'Acme Luggage' and text(page, '#org-currency') == 'USD', 'the form closes and the page shows the new details'); check(not errs, f'no page errors {errs[:2]}'); ctx.close()

    print('the time zone')
    ctx, st = setup(b); page = ctx.new_page(); errs = []; page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(BASE + '/settings/workspace'); page.wait_for_selector('#edit-details'); page.click('#edit-details'); page.wait_for_selector('#timezone')
    check(page.locator('#timezone').input_value() == '' and 'post at 9:00 AM' in text(page, '#timezone-hint'), 'a business with no zone yet shows the choice empty and says what it is for')
    check(page.locator('#timezone option[value="Asia/Kolkata"]').count() == 1 and page.locator('#timezone option[value="UTC"]').count() == 1, 'the list has real zones')
    check(page.locator('button:has-text("Save changes")').is_disabled(), 'an empty zone is not a change')
    page.select_option('#timezone', 'Asia/Kolkata'); check(page.locator('button:has-text("Save changes")').is_enabled() and page.locator('#use-browser-timezone').count() == 0, 'choosing one enables saving and removes the browser suggestion')
    page.click('button:has-text("Save changes")'); page.wait_for_selector('#details-saved')
    check(st['patches'] == [{'timezone': 'Asia/Kolkata'}], f'only the zone was sent: {st["patches"]}'); check(not errs, f'no page errors {errs[:2]}'); ctx.close()

    print('a problem is told, nothing is sent')
    ctx, st = setup(b); page = ctx.new_page(); page.goto(BASE + '/settings/workspace'); page.wait_for_selector('#edit-details'); page.click('#edit-details'); page.fill('#name', 'A'); page.click('button:has-text("Save changes")')
    check('2 to 150' in page.locator('#business-details-form').inner_text() and st['patches'] == [], 'a too-short name is refused on the page, not sent')
    page.fill('#name', 'Acme 2'); page.fill('#description', 'short'); page.click('button:has-text("Save changes")'); check('10 to 2000' in page.locator('#business-details-form').inner_text() and st['patches'] == [], 'a too-short description is refused'); page.click('button:has-text("Cancel")'); check(page.locator('#business-details-form').count() == 0 and page.locator('#details-saved').count() == 0, 'cancel closes it without a saved notice'); ctx.close()
    ctx, st = setup(b, fail=True); page = ctx.new_page(); page.goto(BASE + '/settings/workspace'); page.wait_for_selector('#edit-details'); page.click('#edit-details'); page.fill('#website', 'not a site'); page.click('button:has-text("Save changes")')
    page.wait_for_selector('text=Website is not a valid address'); check(page.locator('#business-details-form').count() == 1 and text(page, '#org-name') == 'Acme Bags', 'the server reason is shown and the form stays open with nothing changed'); ctx.close()

    print('others can look, not change')
    for role in ('editor', 'viewer'):
        ctx, st = setup(b, role=role); page = ctx.new_page(); page.goto(BASE + '/settings/workspace'); page.wait_for_selector('#org-name'); check(page.locator('#edit-details').count() == 0 and 'owner or admin' in text(page, '#edit-note'), f'{role}: no edit button, with the reason'); ctx.close()
    ctx, st = setup(b, role='admin'); page = ctx.new_page(); page.goto(BASE + '/settings/workspace'); page.wait_for_selector('#org-name'); check(page.locator('#edit-details').count() == 1, 'an admin can edit'); ctx.close()

    print('phone')
    ctx, st = setup(b, vp=(375, 700)); page = ctx.new_page(); page.goto(BASE + '/settings/workspace'); page.wait_for_selector('#edit-details'); page.click('#edit-details'); page.wait_for_selector('#business-details-form'); check(noscroll(page), 'phone: the form fits without sideways scroll')
    page.select_option('#currency', 'USD'); check(noscroll(page), 'phone: with the currency note it still fits'); page.screenshot(path='/tmp/bd_phone.png', full_page=True); ctx.close()
    b.close()
print(f'\n{checks} checks, {len(fails)} failed'); sys.exit(1 if fails else 0)
