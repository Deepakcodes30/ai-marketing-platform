# Browser checks for ad-asset approval (Phase 4): the "Use in ads" control on image, carousel and video cards, and the reason an asset was chosen in campaign review.
# Run against `next start -p 3100`; the API is mocked. Usage: python3 tests/e2e/adassets_e2e.py http://localhost:3100
import sys, json, re, time
from playwright.sync_api import sync_playwright
src = open(__file__.replace('adassets_e2e.py', 'home_e2e.py')).read().split("with sync_playwright() as p:")[0]
sys.argv = sys.argv[:2] if len(sys.argv) > 1 else ['x']
exec(src)  # BASE, CORS, check, mock, noscroll, text, fails, checks

IMG = 'data:image/gif;base64,R0lGODlhAQABAIAAAAUEBAAAACwAAAAAAQABAAACAkQBADs='
def st(t, i, code, approval='unreviewed', quality='passed', reason=''):
    return {'assetType': t, 'assetId': i, 'approvalStatus': approval, 'qualityStatus': quality, 'eligible': code in ('approved', 'passed', 'unchecked'), 'code': code, 'reason': reason, 'decidedAt': None}
DATA = {
  'creatives': {'creatives': [
    {'id': 1, 'creativeType': 'social_post', 'status': 'completed', 'imageUrl': IMG, 'prompt': 'Waiting for a look', 'reviewed': False},
    {'id': 2, 'creativeType': 'social_post', 'status': 'completed', 'imageUrl': IMG, 'prompt': 'Already kept', 'reviewed': True}]},
  'carousels': {'carousels': [{'id': 1, 'topic': 'A weak carousel', 'status': 'completed', 'coverImageUrl': IMG, 'coverHeadline': 'Weak', 'slides': []}]},
  'videos': {'videos': [{'id': 1, 'topic': 'Unchecked video', 'status': 'completed', 'videoUrl': 'https://example.test/v.mp4'}]},
  'products': {'products': []}, 'content-pillars': {'pillars': []},
}
STATE = {}
def reset():
    STATE.clear()
    for s in [st('creative', 1, 'needs_review', quality='needs_review', reason='It needs your review before it is used in ads. Approve it if it is good to go.'),
              st('creative', 2, 'passed', reason='Passed its quality checks.'),
              st('carousel', 1, 'failed', quality='failed', reason='It failed its quality check, so it cannot be used in ads until it is fixed or made again.'),
              st('video', 1, 'unjudged', quality='unjudged', reason='It has not been quality-checked. Approve it if you have looked at it and it is good to go.')]:
        STATE[(s['assetType'], s['assetId'])] = s
def derive(s, decision):
    # what the server answers after a decision: rejected is off, approved is ready, undo falls back to the quality-based standing
    base = {'creative:1': 'needs_review', 'creative:2': 'passed', 'carousel:1': 'failed', 'video:1': 'unjudged'}[f"{s['assetType']}:{s['assetId']}"]
    if decision == 'rejected': return {**s, 'approvalStatus': 'rejected', 'code': 'rejected', 'eligible': False, 'reason': 'You rejected this for ads.'}
    if decision == 'approved': return {**s, 'approvalStatus': 'approved', 'code': 'approved', 'eligible': True, 'reason': 'Approved by a person for ads.'}
    return st(s['assetType'], s['assetId'], base, quality=s['qualityStatus'], reason=s['reason'] if s['approvalStatus'] == 'unreviewed' else {'needs_review': 'It needs your review before it is used in ads. Approve it if it is good to go.', 'passed': 'Passed its quality checks.', 'failed': 'It failed its quality check, so it cannot be used in ads until it is fixed or made again.', 'unjudged': 'It has not been quality-checked. Approve it if you have looked at it and it is good to go.'}[base])

def install(ctx, fail_approval=False):
    sent = []
    def h(route):
        r = route.request; pth = re.sub(r'^.*?/api/v1', '', r.url.split('?')[0])
        if r.method == 'OPTIONS': return route.fulfill(status=204, headers={**CORS, 'access-control-allow-headers': '*', 'access-control-allow-methods': '*'})
        if r.method == 'GET' and pth.endswith('/ad-assets'):
            return route.fulfill(status=200, content_type='application/json', body=json.dumps({'success': True, 'data': {'assets': list(STATE.values())}}), headers=CORS)
        m = re.match(r'.*/ad-assets/(\w+)/(\d+)/approval$', pth)
        if m and r.method == 'PATCH':
            body = json.loads(r.post_data or '{}'); sent.append((pth, body))
            if fail_approval: return route.fulfill(status=400, content_type='application/json', body=json.dumps({'success': False, 'error': {'code': 'VALIDATION_ERROR', 'message': 'This asset failed its quality check, so it cannot be approved for ads.'}}), headers=CORS)
            key = (m.group(1), int(m.group(2))); STATE[key] = derive(STATE[key], body['status'])
            return route.fulfill(status=200, content_type='application/json', body=json.dumps({'success': True, 'data': {'asset': STATE[key]}}), headers=CORS)
        route.fallback()
    ctx.route('**/api/v1/**', h)
    return sent

def card(page, kind, i): return page.locator(f'[data-ad-asset="{kind}-{i}"]')
def chip(page, kind, i): return card(page, kind, i).locator('[data-ad-chip]').inner_text()
def actions(page, kind, i): return [a.get_attribute('data-ad-action') for a in card(page, kind, i).locator('[data-ad-action]').all()]
def open_kind(page, k):
    page.goto(BASE + f'/content/library?type={k}'); page.wait_for_selector(f'#library-panel[data-library-kind="{k}"]'); page.wait_for_selector('[data-ad-asset]', timeout=8000)

with sync_playwright() as p:
    b = p.chromium.launch()
    reset()
    ctx = b.new_context(viewport={'width': 1280, 'height': 900}, bypass_csp=True); mock(ctx, DATA); sent = install(ctx); page = ctx.new_page(); errs = []; page.on('pageerror', lambda e: errs.append(str(e)))

    print('images')
    open_kind(page, 'images')
    check(chip(page, 'creative', 1) == 'Needs your approval for ads', f'a picture waiting for review says so: {chip(page, "creative", 1)!r}')
    check('needs your review' in text(page, '[data-ad-asset="creative-1"] [data-ad-hint]'), 'and says why')
    check(actions(page, 'creative', 1) == ['approved', 'rejected'], f'it can be approved or kept out: {actions(page, "creative", 1)}')
    check(chip(page, 'creative', 2) == 'Ready for ads' and card(page, 'creative', 2).locator('[data-ad-hint]').count() == 0, 'a picture that passed is ready with no nagging')
    check(actions(page, 'creative', 2) == ['approved', 'rejected'], 'a passed picture can still be kept out')
    card(page, 'creative', 1).locator('[data-ad-action="approved"]').click(); page.wait_for_function("document.querySelector('[data-ad-asset=\"creative-1\"] [data-ad-chip]').innerText === 'Approved for ads'")
    check(sent[-1] == ('/organizations/1/ad-assets/creative/1/approval', {'status': 'approved'}), f'approve sends the decision: {sent[-1]}')
    check(actions(page, 'creative', 1) == ['rejected', 'unreviewed'], f'after approving: keep out or undo: {actions(page, "creative", 1)}')
    card(page, 'creative', 2).locator('[data-ad-action="rejected"]').click(); page.wait_for_function("document.querySelector('[data-ad-asset=\"creative-2\"] [data-ad-chip]').innerText === 'Kept out of ads'")
    check(sent[-1][1] == {'status': 'rejected'}, 'keeping a picture out sends rejected')
    check(actions(page, 'creative', 2) == ['approved', 'unreviewed'], 'a rejected picture can come back')
    card(page, 'creative', 2).locator('[data-ad-action="unreviewed"]').click(); page.wait_for_function("document.querySelector('[data-ad-asset=\"creative-2\"] [data-ad-chip]').innerText === 'Ready for ads'")
    check(sent[-1][1] == {'status': 'unreviewed'}, 'undo returns it to its quality-based standing')
    page.screenshot(path='/tmp/claude-0/adassets_images.png')

    print('carousel (failed quality)')
    open_kind(page, 'carousels')
    check(chip(page, 'carousel', 1) == 'Cannot be used in ads', 'a failed carousel says it cannot be used')
    check(actions(page, 'carousel', 1) == ['rejected'], f'and cannot be approved: {actions(page, "carousel", 1)}')
    check('failed its quality check' in text(page, '[data-ad-asset="carousel-1"] [data-ad-hint]'), 'the reason is shown')

    print('video (never checked)')
    open_kind(page, 'videos')
    check(chip(page, 'video', 1) == 'Needs your approval for ads', 'an unchecked video waits for approval')
    check(actions(page, 'video', 1) == ['approved', 'rejected'], 'it can be approved')
    card(page, 'video', 1).locator('[data-ad-action="approved"]').click(); page.wait_for_function("document.querySelector('[data-ad-asset=\"video-1\"] [data-ad-chip]').innerText === 'Approved for ads'")
    check(sent[-1][0] == '/organizations/1/ad-assets/video/1/approval', 'video approval goes to its own asset')

    print('a refused decision is explained')
    reset(); ctx2 = b.new_context(viewport={'width': 1280, 'height': 900}, bypass_csp=True); mock(ctx2, DATA); install(ctx2, fail_approval=True); pg2 = ctx2.new_page()
    open_kind(pg2, 'images'); card(pg2, 'creative', 1).locator('[data-ad-action="approved"]').click(); pg2.wait_for_timeout(900)
    check('cannot be approved for ads' in text(pg2, '[data-ad-asset="creative-1"]'), 'the server\'s reason is shown next to the asset')
    check(chip(pg2, 'creative', 1) == 'Needs your approval for ads', 'and nothing changed')

    print('mobile')
    reset(); ctx3 = b.new_context(viewport={'width': 390, 'height': 800}, bypass_csp=True); mock(ctx3, DATA); install(ctx3); pg3 = ctx3.new_page()
    open_kind(pg3, 'images'); check(noscroll(pg3), 'no sideways scroll at phone width')
    check(card(pg3, 'creative', 1).locator('[data-ad-action]').first.is_visible(), 'the buttons are visible')

    print('campaign review shows why an asset is in the ad')
    DRAFT = {'id': 77, 'name': 'Meta draft', 'status': 'draft', 'objective': 'OUTCOME_TRAFFIC', 'adAccount': {'name': 'Acct'}, 'page': {'accountName': 'Pg'}, 'budgetType': 'DAILY', 'budgetAmount': 20, 'budgetStrategy': 'ABO', 'currency': 'USD', 'endDate': '2026-12-01',
             'adSets': [{'id': 5, 'name': 'Cold', 'budgetAmount': 20, 'allocationPercent': 100, 'targeting': {}, 'placement': 'AUTOMATIC', 'ads': [
               {'id': 9, 'name': 'A1', 'headline': 'Rain-proof your commute', 'primaryText': 'Stay dry', 'description': 'd', 'ctaType': 'LEARN_MORE', 'creativeSourceType': 'creative', 'creativeSourceId': 2, 'creativeImageUrl': IMG,
                'creativeSelection': {'source': 'ai', 'aiReason': 'The picture says what the goal says.', 'reasons': ['Made for Roam Backpack.', 'Quality score 8.8/10.'], 'qualityStatus': 'passed', 'approvalStatus': 'unreviewed'}},
               {'id': 10, 'name': 'A2', 'headline': 'Second', 'primaryText': 'p', 'description': 'd', 'ctaType': 'LEARN_MORE', 'creativeSourceType': 'creative', 'creativeSourceId': 1, 'creativeImageUrl': IMG,
                'creativeSelection': {'source': 'person', 'reasons': [], 'qualityStatus': 'needs_review', 'approvalStatus': 'unreviewed'}},
               {'id': 11, 'name': 'A3', 'headline': 'Old ad', 'primaryText': 'p', 'description': 'd', 'ctaType': 'LEARN_MORE', 'creativeSourceType': 'creative', 'creativeSourceId': 2, 'creativeImageUrl': IMG, 'creativeSelection': None}]}]}
    CAMP = {'campaign-drafts': {'drafts': [DRAFT]}, 'campaign-drafts/available-creatives': {
              'creatives': [{'id': 2, 'sourceType': 'creative', 'imageUrl': IMG, 'label': 'Passed', 'standing': {'eligible': True, 'code': 'passed', 'reason': 'Passed its quality checks.'}},
                            {'id': 1, 'sourceType': 'creative', 'imageUrl': IMG, 'label': 'Needs review', 'standing': {'eligible': False, 'code': 'needs_review', 'reason': 'It needs your review before it is used in ads.'}}],
              'carousels': [], 'videos': []}}
    ctx4 = b.new_context(viewport={'width': 1280, 'height': 900}, bypass_csp=True); mock(ctx4, {**DATA, **CAMP}); pg4 = ctx4.new_page(); errs4 = []; pg4.on('pageerror', lambda e: errs4.append(str(e)))
    def swap(route):
        r = route.request
        if r.method == 'PATCH' and r.url.endswith('/ads/10/creative'):
            return route.fulfill(status=200, content_type='application/json', body=json.dumps({'success': True, 'data': {'ad': {'id': 10, 'selectionWarning': 'It needs your review before it is used in ads. Approve it if it is good to go.'}}}), headers=CORS)
        route.fallback()
    ctx4.route('**/api/v1/**', swap)
    pg4.goto(BASE + '/campaign-builder'); pg4.wait_for_selector('[data-creative-why]', timeout=10000)
    why = pg4.locator('[data-creative-why]')
    check(why.count() == 2, f'an ad with no record (made before this existed) shows nothing: {why.count()} notes for 3 ads')
    t0 = why.nth(0).inner_text(); check('Chosen by the AI' in t0 and 'The picture says what the goal says.' in t0 and 'Made for Roam Backpack.' in t0 and 'Quality score 8.8/10.' in t0, f'the AI\'s choice lists its reasons: {t0!r}')
    t1 = why.nth(1).inner_text(); check('You chose this' in t1 and 'waiting for review' in t1, f'a hand pick of an unreviewed asset says so: {t1!r}')
    pg4.locator('button:has-text("Use a different creative")').nth(1).click(); pg4.wait_for_selector('[data-picker-option]')
    check(pg4.locator('[data-picker-option="creative-1"]').get_attribute('data-standing') == 'needs_review' and 'Not approved' in pg4.locator('[data-picker-option="creative-1"]').inner_text(), 'the picker marks the asset that is not approved')
    check('Not approved' not in pg4.locator('[data-picker-option="creative-2"]').inner_text(), 'and not the one that is')
    pg4.locator('[data-picker-option="creative-1"]').click(); pg4.wait_for_selector('[data-selection-warning]')
    check('needs your review' in text(pg4, '[data-selection-warning]'), 'choosing it shows the warning')
    pg4.screenshot(path='/tmp/claude-0/adassets_campaign.png')
    check(not errs and not errs4, f'no page errors: {errs[:1]} {errs4[:1]}')
    b.close()

print(f'adassets_e2e.py: {checks - len(fails)}/{checks} checks passed')
if fails: print('FAILED:', fails); sys.exit(1)
