# Browser checks for the one Create campaign flow: Create campaign IS the Drafts view; no "ad variants" menu (the AI decides); new creatives with a regenerate button on each ad;
# an existing Facebook / Instagram post as the ad; and Google drafts that look like Meta drafts. Run against `next start -p 3100`; the API is mocked.
# Usage: python3 tests/e2e/oneflow_e2e.py http://localhost:3100
import sys, json, re, copy
from playwright.sync_api import sync_playwright
src = open(__file__.replace('oneflow_e2e.py', 'home_e2e.py')).read().split("with sync_playwright() as p:")[0]
sys.argv = sys.argv[:2] if len(sys.argv) > 1 else ['x']
exec(src)  # BASE, CORS, check, mock, noscroll, text, fails, checks

IMG = 'data:image/gif;base64,R0lGODlhAQABAIAAAAUEBAAAACwAAAAAAQABAAACAkQBADs='
IMG2 = 'data:image/gif;base64,R0lGODlhAQABAIAAAP///wAAACH5BAEAAAAALAAAAAABAAEAAAICRAEAOw=='
def ad(i=9, **over):
    a = {'id': i, 'name': f'A{i}', 'headline': f'Head {i}', 'primaryText': 'Stay dry', 'description': 'd', 'ctaType': 'LEARN_MORE', 'creativeSourceType': 'creative', 'creativeSourceId': 2, 'creativeImageUrl': IMG,
         'creativeSelection': {'source': 'ai', 'aiReason': 'It matches the goal.', 'reasons': []}}
    a.update(over); return a
def meta_draft(placement='AUTOMATIC', status='draft', ads=None):
    return {'id': 77, 'name': 'Meta draft', 'status': status, 'objective': 'OUTCOME_TRAFFIC', 'adAccount': {'name': 'Acct'}, 'page': {'accountName': 'Pg'}, 'budgetType': 'DAILY', 'budgetAmount': 20, 'budgetStrategy': 'ABO', 'currency': 'USD', 'endDate': '2030-01-01',
            'adSets': [{'id': 5, 'name': 'Cold', 'budgetAmount': 20, 'allocationPercent': 100, 'targeting': {}, 'placement': placement, 'ads': ads or [ad()]}]}
def google_draft(status='draft', **over):
    d = {'id': 88, 'name': 'Google draft', 'status': status, 'advertisingChannelType': 'SEARCH', 'adAccount': {'name': 'G Acct'}, 'dailyBudget': 500, 'currency': 'INR', 'endDate': '2030-01-01', 'containsEuPoliticalAdvertising': False,
         'adGroups': [{'id': 3, 'name': 'Bags', 'keywords': [{'text': 'blue bag', 'matchType': 'PHRASE'}], 'ads': [{'id': 31, 'headlines': ['H1', 'H2', 'H3'], 'descriptions': ['D1', 'D2'], 'finalUrl': 'https://brand.example.com/'}]}]}
    d.update(over); return d
FB = [{'platform': 'facebook', 'id': 'PG1_1001', 'pageId': 'PG1', 'message': 'Monsoon sale is on', 'imageUrl': IMG, 'permalink': 'https://f/1', 'mediaType': 'photo', 'createdAt': '2026-12-01T10:00:00Z', 'eligible': True, 'reason': None}]
IGP = [{'platform': 'instagram', 'id': '9001', 'pageId': 'PG1', 'instagramUserId': 'IG7', 'message': 'New arrivals', 'imageUrl': IMG, 'permalink': 'https://i/a', 'mediaType': 'image', 'createdAt': '2026-12-02T10:00:00Z', 'eligible': True, 'reason': None},
       {'platform': 'instagram', 'id': '9002', 'pageId': 'PG1', 'instagramUserId': 'IG7', 'message': 'Music post', 'imageUrl': IMG, 'permalink': 'https://i/b', 'mediaType': 'image', 'createdAt': '2026-12-03T10:00:00Z', 'eligible': False, 'reason': 'It has copyrighted music.'}]

def setup(b, state, vp=(1280, 900)):
    ctx = b.new_context(viewport={'width': vp[0], 'height': vp[1]}, bypass_csp=True); mock(ctx, {}); state.setdefault('calls', [])
    def ok(route, data, status=200): route.fulfill(status=status, content_type='application/json', body=json.dumps({'success': True, 'data': data}), headers=CORS)
    def err(route, status, msg, code='VALIDATION_ERROR'): route.fulfill(status=status, content_type='application/json', body=json.dumps({'success': False, 'error': {'code': code, 'message': msg}}), headers=CORS)
    def h(route):
        r = route.request; path = re.sub(r'^.*?/api/v1', '', r.url.split('?')[0]); m = r.method
        if m == 'OPTIONS': return route.fulfill(status=204, headers={**CORS, 'access-control-allow-headers': '*', 'access-control-allow-methods': '*'})
        if not path.startswith('/organizations/1'): return route.fallback()
        sub = path[len('/organizations/1'):]
        if m != 'GET': state['calls'].append((m, sub, json.loads(r.post_data) if r.post_data else None))
        if sub == '' and m == 'GET': return ok(route, {'organization': {'id': 1, 'name': 'Acme', 'role': 'owner', 'website': 'https://brand.example.com'}})
        if sub == '/products': return ok(route, {'products': [{'id': 1, 'name': 'Blue bag', 'images': ['x'], 'url': 'https://brand.example.com/p'}]})
        if sub.startswith('/brand-profile'): return ok(route, {'brandProfile': {'website': 'https://brand.example.com'}})
        if sub == '/meta-ads/ad-accounts': return ok(route, {'adAccounts': [{'id': 3, 'name': 'Acct', 'status': 'connected', 'currency': 'USD'}]})
        if sub == '/google-ads/ad-accounts': return ok(route, {'adAccounts': [{'id': 4, 'name': 'G Acct', 'status': 'connected', 'currencyCode': 'INR'}]})
        if sub == '/campaign-drafts/eligible-pages': return ok(route, {'pages': [{'id': 7, 'accountName': 'Pg'}]})
        if sub in ('/campaign-plans', '/google-campaign-plans'): return ok(route, {'plans': state.get('plans', [])})
        if sub == '/campaign-drafts' and m == 'GET': return ok(route, {'drafts': [state['meta']]})
        if sub == '/google-campaign-drafts' and m == 'GET': return ok(route, {'drafts': [state['google']]})
        if sub == '/campaign-drafts/available-creatives': return ok(route, {'creatives': [{'id': 2, 'sourceType': 'creative', 'imageUrl': IMG, 'label': 'A picture'}, {'id': 3, 'sourceType': 'creative', 'imageUrl': IMG2, 'label': 'Another'}], 'carousels': [], 'videos': []})
        if sub == '/campaign-drafts/generate' and m == 'POST': return ok(route, {'draft': state['meta']}, 201)
        mm = re.match(r'^/campaign-drafts/ads/(\d+)/creative/regenerate$', sub)
        if mm and m == 'POST':
            if state.get('regen_fail'): return err(route, 502, 'The picture could not be made this time. Nothing was charged; try again.', 'AI_PROVIDER_ERROR')
            a = state['meta']['adSets'][0]['ads'][0]; a.update({'creativeSourceId': 55, 'creativeImageUrl': IMG2, 'existingPost': None}); return ok(route, {'ad': {'id': int(mm.group(1))}})
        mm = re.match(r'^/campaign-drafts/(\d+)/existing-posts$', sub)
        if mm and m == 'GET':
            plat = re.search(r'platform=(\w+)', r.url).group(1)
            if state.get('posts_fail'): return err(route, 502, 'Meta did not return your posts right now. Try again in a moment.', 'META_ERROR')
            if plat == 'instagram' and state.get('ig_unlinked'): return ok(route, {'platform': 'instagram', 'posts': [], 'notLinked': True})
            return ok(route, {'platform': plat, 'posts': FB if plat == 'facebook' else IGP})
        mm = re.match(r'^/campaign-drafts/ads/(\d+)/existing-post$', sub)
        if mm and m == 'PUT':
            body = json.loads(r.post_data); post = next(p for p in FB + IGP if p['id'] == body['postId'])
            a = state['meta']['adSets'][0]['ads'][0]; a.update({'creativeSourceType': None, 'creativeSourceId': None, 'existingPost': post, 'creativeImageUrl': post['imageUrl'], 'creativeSelection': {'source': 'person', 'existingPost': post['platform']}})
            return ok(route, {'ad': {'id': int(mm.group(1))}})
        mm = re.match(r'^/campaign-drafts/ads/(\d+)/creative$', sub)
        if mm and m == 'PATCH':
            body = json.loads(r.post_data); a = state['meta']['adSets'][0]['ads'][0]; a.update({'creativeSourceType': body['creativeSourceType'], 'creativeSourceId': body['creativeSourceId'], 'existingPost': None}); return ok(route, {'ad': {'id': int(mm.group(1))}})
        if sub == '/google-campaign-drafts/88/approve' and m == 'POST':
            if state.get('approve_fail'): return err(route, 400, 'Google refused the campaign.', 'VALIDATION_ERROR')
            state['google'].update({'status': 'approved', 'googleCampaignId': 'C-1'}); return ok(route, {'draft': state['google']})
        if re.match(r'^/(google-)?campaign-drafts/\d+/review$', sub): return ok(route, {'scorecard': {'platform': 'meta', 'draftId': 77, 'verdict': 'ready', 'counts': {'block': 0, 'warn': 0, 'pass': 1, 'info': 0}, 'note': 'n', 'areas': [], 'items': []}, 'aiReview': None})
        route.fallback()
    ctx.route('**/api/v1/**', h); return ctx

def sent(state, method, pattern): return [c for c in state['calls'] if c[0] == method and re.search(pattern, c[1])]
def fresh(**kw): return {'meta': meta_draft(**kw.pop('meta', {})), 'google': google_draft(**kw.pop('google', {})), **kw}

with sync_playwright() as p:
    b = p.chromium.launch()

    print('Create campaign is the Drafts view (Meta and Google), and what the link carries is filled in')
    st = fresh(); ctx = setup(b, st); page = ctx.new_page(); errs = []; page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(BASE + '/ads/create?goal=Sell+more+bags&platform=meta'); page.wait_for_url('**/ads/campaigns?view=drafts**'); page.wait_for_selector('#goalDescription')
    check(page.input_value('#goalDescription') == 'Sell more bags', 'the old address lands on Drafts with the goal filled in')
    page.goto(BASE + '/ads'); page.wait_for_selector('a:has-text("Create campaign")')
    check(page.locator('a:has-text("Create campaign")').get_attribute('href') == '/ads/campaigns?view=drafts&platform=meta', 'the Create campaign button opens Drafts')
    page.goto(BASE + '/ads/create?platform=google&goal=Leads+for+bags'); page.wait_for_url('**platform=google**'); page.wait_for_selector('#googleGoalDescription')
    check(page.input_value('#googleGoalDescription') == 'Leads for bags', 'Google: the same one flow, goal filled in')

    print('the Meta form: no "ad variants" menu, and the new-creatives choice is clear')
    page.goto(BASE + '/ads/campaigns?view=drafts&platform=meta'); page.wait_for_selector('#goalDescription')
    check(page.locator('#adsPerAdSet').count() == 0 and 'Ad variants per ad set' not in text(page, 'main'), 'there is no ad-variants menu')
    check('Also generate fresh creatives for this campaign' in text(page, 'main') and '3 new ad images are made now for this campaign' in text(page, 'main'), 'the option to make new creatives is on the form and says what it does')
    page.wait_for_function("document.querySelector('#adAccountId').options.length > 1"); page.select_option('#adAccountId', 'Acct')
    page.wait_for_function("document.querySelector('#pageId') && !document.querySelector('#pageId').disabled"); page.select_option('#pageId', 'Pg')
    page.click('input[name="metaBudget-type"][value="DAILY"]'); page.fill('#metaBudget-amount', '500'); page.fill('#goalDescription', 'Sell more bags')
    page.check('text=Also generate fresh creatives for this campaign'); page.wait_for_selector('#productName'); page.select_option('#productName', 'Blue bag')
    page.click('button:has-text("Generate draft")'); page.wait_for_timeout(600)
    body = sent(st, 'POST', r'/campaign-drafts/generate')[0][2]
    check(body.get('generateFreshCreatives') is True and body.get('productName') == 'Blue bag', f'new creatives asked for with the product: {body.get("generateFreshCreatives")} {body.get("productName")}')
    check('adsPerAdSet' not in body, 'nothing is sent about ads per ad set: the AI decides')

    print('each draft ad: make a new picture, and swap for another from the library (no approval badges)')
    page.wait_for_selector('[data-regenerate-creative]')
    check('Make a new picture' in text(page, '[data-regenerate-creative]'), 'the button is there')
    page.click('[data-regenerate-creative]'); page.wait_for_function("document.querySelector('main img[src*=\"R0lGODlhAQABAIAAAP\"]') !== null", timeout=8000)
    check(len(sent(st, 'POST', r'/ads/9/creative/regenerate')) == 1, 'one request makes one new picture')
    check(st['meta']['adSets'][0]['ads'][0]['creativeSourceId'] == 55, 'the ad now uses it')
    st['regen_fail'] = True; page.click('[data-regenerate-creative]'); page.wait_for_selector('text=Nothing was charged; try again')
    check(True, 'a picture that does not come out says so and nothing changes')
    page.click('text=Use a different creative'); page.wait_for_selector('[data-picker-option]')
    check(page.locator('[data-picker-option]').count() == 2 and page.locator('[data-standing]').count() == 0 and 'Not approved' not in text(page, 'main') and 'Held back' not in text(page, 'main'), 'the picker shows pictures only, no approval badges')
    page.locator('[data-picker-option="creative-3"]').click(); page.wait_for_timeout(500)
    check(sent(st, 'PATCH', r'/ads/9/creative')[-1][2] == {'creativeSourceType': 'creative', 'creativeSourceId': 3}, 'picking another one sends that choice')

    print('use an existing Facebook or Instagram post as the ad')
    page.click('[data-use-existing-post]'); page.wait_for_selector('[data-existing-post-picker] [data-post-option]')
    check(page.locator('[data-post-tab]').count() == 2 and 'Monsoon sale is on' in text(page, '[data-existing-post-picker]'), 'Facebook posts are listed first')
    page.click('[data-post-tab="instagram"]'); page.wait_for_selector('[data-post-option="9001"]')
    check(page.locator('[data-post-option="9002"]').is_disabled() and 'copyrighted music' in text(page, '[data-post-option="9002"]'), 'an Instagram post Meta says cannot be an ad is disabled, with the reason')
    page.click('[data-post-tab="facebook"]'); page.wait_for_selector('[data-post-option="PG1_1001"]'); page.click('[data-post-option="PG1_1001"]')
    page.wait_for_selector('[data-existing-post-text]')
    put = sent(st, 'PUT', r'/ads/9/existing-post')[-1][2]
    check(put == {'platform': 'facebook', 'postId': 'PG1_1001'}, f'choosing a post sends it: {put}')
    check('Monsoon sale is on' in text(page, '[data-existing-post-text]') and 'existing Facebook post' in text(page, 'main'), 'the ad now shows the post it uses')
    check('You chose this post' in text(page, '[data-creative-why]'), 'and says you chose it')
    page.click('[data-use-existing-post]'); page.wait_for_selector('[data-existing-post-picker]'); page.click('[data-post-tab="instagram"]'); page.wait_for_selector('[data-post-option="9001"]'); page.click('[data-post-option="9001"]'); page.wait_for_timeout(500)
    check(sent(st, 'PUT', r'/ads/9/existing-post')[-1][2] == {'platform': 'instagram', 'postId': '9001'}, 'an Instagram post is chosen the same way')
    st['ig_unlinked'] = True; page.click('[data-use-existing-post]'); page.wait_for_selector('[data-existing-post-picker]'); page.click('[data-post-tab="facebook"]'); page.click('[data-post-tab="instagram"]')
    page.wait_for_selector('text=No Instagram account is linked'); check(True, 'no linked Instagram account is explained')
    st['posts_fail'] = True; page.click('[data-post-tab="facebook"]'); page.click('[data-post-tab="instagram"]'); page.click('[data-post-tab="facebook"]'); page.wait_for_selector('[data-existing-post-picker] [role=alert]')
    check('Try again' in text(page, '[data-existing-post-picker] [role=alert]'), 'Meta not answering is a clear "try again"')
    page.screenshot(path='/tmp/claude-0/oneflow_posts.png')
    check(not errs, f'no page errors: {errs[:2]}')

    print('posts are only offered on automatic placements')
    st = fresh(meta={'placement': 'REELS'}); ctx = setup(b, st); page = ctx.new_page(); page.goto(BASE + '/ads/campaigns?view=drafts&platform=meta'); page.wait_for_selector('[data-regenerate-creative]')
    check(page.locator('[data-use-existing-post]').count() == 0, 'a Reels ad set does not offer existing posts')

    print('Plans: the same "Build a draft from this plan" on both platforms')
    plans_m = [{'id': 4, 'goalDescription': 'Sell bags', 'recommendedObjective': 'OUTCOME_SALES', 'budgetAmount': 500, 'budgetType': 'DAILY', 'budgetCurrency': 'USD', 'adAccountId': 3, 'reasoning': 'r'}]
    plans_g = [{'id': 6, 'goalDescription': 'Leads', 'recommendedChannelType': 'SEARCH', 'budgetAmount': 25, 'budgetCurrency': 'USD', 'reasoning': 'r'}]
    st = fresh(); st['plans'] = plans_m; ctx = setup(b, st); page = ctx.new_page()
    page.goto(BASE + '/ads/campaigns?view=plans&platform=meta'); page.wait_for_selector('[data-build-from-plan]')
    check('plan=4' in page.locator('[data-build-from-plan]').get_attribute('href') and 'view=drafts' in page.locator('[data-build-from-plan]').get_attribute('href'), 'Meta plan: opens Drafts with the plan')
    st['plans'] = plans_g; page.goto(BASE + '/ads/campaigns?view=plans&platform=google'); page.wait_for_selector('[data-build-from-plan]')
    check('plan=6' in page.locator('[data-build-from-plan]').get_attribute('href') and 'platform=google' in page.locator('[data-build-from-plan]').get_attribute('href'), 'Google plan: the same')
    page.click('[data-build-from-plan]'); page.wait_for_selector('#googleCampaignPlanId'); check('Leads' in page.inner_text('#googleCampaignPlanId') and page.eval_on_selector('#googleCampaignPlanId', 'e => e.value').startswith('Leads'), 'and the plan is already chosen in the form')

    print('Google drafts look and work like Meta drafts')
    st = fresh(); ctx = setup(b, st); page = ctx.new_page(); errsg = []; page.on('pageerror', lambda e: errsg.append(str(e)))
    page.goto(BASE + '/ads/campaigns?view=drafts&platform=google'); page.wait_for_selector('button:has-text("Approve & create on Google")')
    check('Draft — awaiting review' in text(page, 'main'), 'the same status words as Meta')
    check('Budget:' in text(page, 'main') and '500 INR per day' in text(page, 'main'), 'the same budget row')
    page.click('button:has-text("Approve & create on Google")'); page.wait_for_selector('text=Confirm before creating real objects on Google')
    check(len(sent(st, 'POST', r'/google-campaign-drafts/88/approve')) == 0, 'nothing is created before the confirmation')
    page.click('button:has-text("Cancel")'); check(page.locator('text=Confirm before creating real objects on Google').count() == 0, 'it can be cancelled')
    page.click('button:has-text("Approve & create on Google")'); page.click('button:has-text("Yes, create these real objects")'); page.wait_for_selector('text=Created on Google (paused)')
    check('Real Google campaign ID: C-1' in text(page, 'main') and 'PAUSED' in text(page, 'main'), 'the created notice says it is paused')
    st = fresh(google={'status': 'failed', 'errorMessage': 'Google said no'}); ctx = setup(b, st); page = ctx.new_page()
    page.goto(BASE + '/ads/campaigns?view=drafts&platform=google'); page.wait_for_selector('text=Creation failed')
    check('Google said no' in text(page, 'main') and page.locator('button:has-text("Try again")').count() == 1, 'a failed draft explains and offers Try again, like Meta')
    check(not errsg, f'no page errors: {errsg[:2]}')

    print('mobile')
    st = fresh(); ctx = setup(b, st, vp=(390, 800)); page = ctx.new_page(); page.goto(BASE + '/ads/campaigns?view=drafts&platform=meta'); page.wait_for_selector('[data-regenerate-creative]')
    page.click('[data-use-existing-post]'); page.wait_for_selector('[data-existing-post-picker] [data-post-option]')
    check(noscroll(page), 'no sideways scroll at phone width with the post picker open')
    b.close()

print(f'oneflow_e2e.py: {checks - len(fails)}/{checks} checks passed')
if fails: print('FAILED:', fails); sys.exit(1)
