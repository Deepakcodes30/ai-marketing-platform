# Browser checks for Phase 5: a saved plan that is out of date, and the scorecard before approval. Run against `next start -p 3100`; the API is mocked.
# Usage: python3 tests/e2e/phase5_e2e.py http://localhost:3100
import sys, json, re, time
from playwright.sync_api import sync_playwright
src = open(__file__.replace('phase5_e2e.py', 'home_e2e.py')).read().split("with sync_playwright() as p:")[0]
sys.argv = sys.argv[:2] if len(sys.argv) > 1 else ['x']
exec(src)  # BASE, CORS, check, mock, noscroll, text, fails, checks

META_PLAN = {'plan': {'id': 4, 'recommendedObjective': 'OUTCOME_SALES', 'reasoning': 'Sales fits a purchase goal.', 'budgetType': 'DAILY', 'budgetAmount': 500, 'budgetCurrency': 'USD', 'creativeStrategy': 'Lead with the close-up.', 'campaignStructure': '1 campaign', 'audienceRecommendations': []}}
IMG = 'data:image/gif;base64,R0lGODlhAQABAIAAAAUEBAAAACwAAAAAAQABAAACAkQBADs='
def draft(**over):
    d = {'id': 11, 'name': 'Backpack sales', 'status': 'draft', 'objective': 'OUTCOME_SALES', 'budgetType': 'DAILY', 'budgetAmount': 500, 'budgetStrategy': 'ABO', 'currency': 'USD', 'endDate': '2026-12-20',
         'adAccount': {'name': 'Main'}, 'page': {'accountName': 'My Page'}, 'updatedAt': '2026-11-22T10:00:00Z',
         'planFreshness': {'status': 'current', 'changes': [], 'reusedAsHistory': False}, 'planAdherence': {'planId': 4, 'objective': {'planned': 'OUTCOME_SALES', 'final': 'OUTCOME_SALES', 'kept': True}},
         'adSets': [{'id': 1, 'name': 'Cold', 'budgetAmount': 500, 'allocationPercent': 100, 'targeting': {}, 'placement': 'AUTOMATIC', 'ads': [{'id': 1, 'name': 'A1', 'headline': 'H', 'primaryText': 'p', 'description': 'd', 'ctaType': 'LEARN_MORE', 'creativeSourceType': 'creative', 'creativeSourceId': 2, 'creativeImageUrl': IMG}]}]}
    d.update(over); return d
def it(i, area, level, title, detail=None, fix=None): return {'id': f'{area}-{i}', 'area': area, 'level': level, 'title': title, **({'detail': detail} if detail else {}), **({'fix': fix} if fix else {})}
BLOCKED = {'scorecard': {'platform': 'meta', 'draftId': 11, 'verdict': 'blocked', 'counts': {'block': 1, 'warn': 1, 'pass': 2, 'info': 1}, 'note': 'This review checks the campaign against your goal, account and the platform\'s rules. It does not predict sales, leads or ROAS.',
    'areas': [{'key': 'conversion', 'label': 'Conversion readiness and tracking', 'level': 'block', 'count': 1}, {'key': 'copy', 'label': 'Ad copy', 'level': 'warn', 'count': 1}, {'key': 'budget', 'label': 'Budget', 'level': 'pass', 'count': 1}, {'key': 'landing', 'label': 'Landing page', 'level': 'info', 'count': 1}],
    'items': [it(1, 'conversion', 'block', 'This objective needs conversion tracking, and this ad account has no Pixel chosen.', 'Without it Meta cannot tell which people took the action.', 'Choose a Pixel under Meta Ads settings.'),
              it(2, 'copy', 'warn', 'One ad promises a price or guarantee your business has not stated.'), it(3, 'budget', 'pass', 'The ad sets share the whole budget.'), it(4, 'landing', 'info', 'The landing page itself is not opened by this review.')]}, 'aiReview': None}
READY = {'scorecard': {'platform': 'meta', 'draftId': 11, 'verdict': 'ready', 'counts': {'block': 0, 'warn': 0, 'pass': 3, 'info': 0}, 'note': 'It does not predict sales, leads or ROAS.',
    'areas': [{'key': 'budget', 'label': 'Budget', 'level': 'pass', 'count': 3}], 'items': [it(i, 'budget', 'pass', f'Check {i} passed.') for i in range(3)]}, 'aiReview': None}
STALE = {'success': False, 'error': {'code': 'PLAN_OUT_OF_DATE', 'message': 'This saved plan is out of date: the budget is different. Make a new plan for this campaign, or choose to use the old one as background only.',
         'details': {'planId': 4, 'options': ['replan', 'reuse_as_background'], 'changes': [{'field': 'budgetAmount', 'label': 'The budget is different.', 'was': '300.00', 'now': '500.00'}, {'field': 'businessBrain', 'label': 'Your business information has changed since it was made.', 'was': 'version 3', 'now': 'version 5'}]}}}
BASE_DATA = {
  'meta-ads/ad-accounts': {'adAccounts': [{'id': 3, 'name': 'Main', 'status': 'connected', 'currency': 'USD'}]}, 'google-ads/ad-accounts': {'adAccounts': []},
  'campaign-plans/generate': META_PLAN, 'campaign-drafts/eligible-pages': {'pages': [{'id': 7, 'accountName': 'My Page'}]},
  'campaign-drafts': {'drafts': []}, 'campaign-plans': {'plans': []}, 'campaign-drafts/11/reject': {'draft': draft(status='rejected')},
}

def install(ctx, *, generate, review=BLOCKED, ai=None, approve_error=None):
    bodies = []; state = {'review': review}
    def h(route):
        r = route.request; pth = re.sub(r'^.*?/api/v1/organizations/\d+/', '', r.url.split('?')[0])
        if r.method == 'OPTIONS': return route.fallback()
        if r.method == 'POST': bodies.append((pth, json.loads(r.post_data or '{}')))
        def send(status, body): route.fulfill(status=status, content_type='application/json', body=json.dumps(body), headers=CORS)
        if pth == 'campaign-drafts/generate' and r.method == 'POST': return generate(send, len([1 for p_, _ in bodies if p_ == pth]))
        if pth == 'campaign-drafts/11/review' and r.method == 'GET': return send(200, {'success': True, 'data': state['review']})
        if pth == 'campaign-drafts/11/ai-review' and r.method == 'POST': return ai(send, state)
        if pth == 'campaign-drafts/11/approve' and r.method == 'POST':
            if approve_error: return send(400, approve_error)
            return send(200, {'success': True, 'data': {'draft': draft(status='created', metaCampaignId='m1')}})
        route.fallback()
    ctx.route('**/api/v1/**', h)
    return bodies, state
def new(b, vp=(1280, 900), data=BASE_DATA):
    ctx = b.new_context(viewport={'width': vp[0], 'height': vp[1]}, bypass_csp=True); mock(ctx, data); return ctx
def to_recommendation(page):
    page.goto(BASE + '/ads/create'); page.wait_for_selector('#create-goal'); page.fill('#goal', 'Get more purchases of our backpacks')
    page.wait_for_function("document.querySelector('#adAccountId').options.length > 1"); page.select_option('#adAccountId', '3')
    page.click('input[name="create-type"][value="DAILY"]'); page.fill('#create-amount', '500'); page.click('button:has-text("Get my recommendation")')
    page.wait_for_selector('#recommendation'); page.wait_for_function("document.querySelector('#pageId') && document.querySelector('#pageId').value === '7'")

with sync_playwright() as p:
    b = p.chromium.launch()

    print('a plan that is out of date: the build stops and shows what changed')
    ctx = new(b); page = ctx.new_page(); errs = []; page.on('pageerror', lambda e: errs.append(str(e)))
    def gen(send, n): return send(409, STALE) if n == 1 else send(200, {'success': True, 'data': {'draft': draft(planFreshness={'status': 'changed', 'changes': STALE['error']['details']['changes'], 'reusedAsHistory': True}, planAdherence={'planId': 4, 'asHistory': True})}})
    bodies, state = install(ctx, generate=gen)
    to_recommendation(page); page.click('button:has-text("Approve & build")'); page.wait_for_selector('[data-testid=plan-out-of-date]')
    panel = text(page, '[data-testid=plan-out-of-date]')
    check('This saved plan is out of date' in panel and 'The budget is different.' in panel and '300.00 → 500.00' in panel, f'the panel lists what changed: {panel[:140]!r}')
    check('business information has changed' in panel and 'version 3 → version 5' in panel, 'including the business information')
    check(page.locator('[data-testid=plan-out-of-date] button').count() == 2, 'two ways forward')
    check('out of date' not in text(page, '#recommendation').split('This saved plan is out of date')[0], 'the raw server message is not shown twice')
    check(page.locator('#review').count() == 0, 'no draft was shown')
    first = [b_ for p_, b_ in bodies if p_ == 'campaign-drafts/generate'][0]
    check(first.get('campaignPlanId') == 4 and 'reuseOutdatedPlan' not in first, f'the first request did not set the flag: {first.get("reuseOutdatedPlan")}')
    page.screenshot(path='/tmp/claude-0/p5_stale.png')
    page.click('[data-testid=plan-out-of-date] button:has-text("Use it as background anyway")'); page.wait_for_selector('#review')
    second = [b_ for p_, b_ in bodies if p_ == 'campaign-drafts/generate'][1]
    check(second.get('reuseOutdatedPlan') is True and second.get('campaignPlanId') == 4 and second.get('budgetAmount') == 500, f'"use as background" sends the same request with the flag: {second}')
    check(page.locator('[data-testid=plan-out-of-date]').count() == 0, 'the panel is gone once it builds')
    check('background only' in text(page, '[data-testid=plan-use]'), 'the draft says the plan was used as background only')

    print('a plan that is out of date: "Make a new plan" goes back to the goal')
    ctx = new(b); page = ctx.new_page(); install(ctx, generate=lambda send, n: send(409, STALE))
    to_recommendation(page); page.click('button:has-text("Approve & build")'); page.wait_for_selector('[data-testid=plan-out-of-date]')
    page.click('[data-testid=plan-out-of-date] button:has-text("Make a new plan")'); page.wait_for_selector('#create-goal')
    check(page.locator('[data-testid=plan-out-of-date]').count() == 0 and page.locator('#recommendation').count() == 0, 'it returns to step 1 with no stale panel')
    check(page.input_value('#goal') == 'Get more purchases of our backpacks', 'the goal is kept so planning again is one click')

    print('the scorecard: blockers switch approval off and say why')
    ctx = new(b); page = ctx.new_page(); errs2 = []; page.on('pageerror', lambda e: errs2.append(str(e)))
    bodies, state = install(ctx, generate=lambda send, n: send(200, {'success': True, 'data': {'draft': draft()}}))
    to_recommendation(page); page.click('button:has-text("Approve & build")'); page.wait_for_selector('[data-testid=campaign-review]')
    rv = page.locator('[data-testid=campaign-review]')
    check(rv.get_attribute('data-verdict') == 'blocked' and 'Fix before approving' in rv.inner_text(), 'the verdict is shown')
    check('1 to fix' in rv.inner_text() and '1 to look at' in rv.inner_text(), f'the counts are shown: {rv.inner_text()[:160]!r}')
    check('What to do: Choose a Pixel under Meta Ads settings.' in rv.inner_text(), 'a blocker says what to do')
    check('does not predict sales, leads or ROAS' in rv.inner_text(), 'and says it is not a forecast')
    check(page.locator('button:has-text("Approve campaign")').is_disabled(), 'Approve is switched off')
    check('Approval is off until one thing is fixed' in text(page, '[data-testid=approval-blocked]') and 'no Pixel chosen' in text(page, '[data-testid=approval-blocked]'), 'and the reason is next to it')
    check('The build checks passed' not in page.inner_text('#review'), 'no "checks passed" claim while blocked')
    page.screenshot(path='/tmp/claude-0/p5_blocked.png')
    check(not any(p_ == 'campaign-drafts/11/approve' for p_, _ in bodies), 'nothing was approved')

    print('the scorecard: ready lets approval through')
    ctx = new(b); page = ctx.new_page(); install(ctx, generate=lambda send, n: send(200, {'success': True, 'data': {'draft': draft()}}), review=READY)
    to_recommendation(page); page.click('button:has-text("Approve & build")'); page.wait_for_selector('[data-testid=campaign-review]')
    check(page.locator('[data-testid=campaign-review]').get_attribute('data-verdict') == 'ready', 'a clean review is ready')
    check(page.locator('button:has-text("Approve campaign")').is_enabled() and page.locator('[data-testid=approval-blocked]').count() == 0, 'Approve is on')
    check('The build checks passed' in page.inner_text('#review'), 'the "checks passed" note shows')
    page.click('button:has-text("Approve campaign")'); page.click('#confirm button:has-text("Yes, create it")'); page.wait_for_selector('#created-note')

    print('the server refusing at approval is still explained')
    ctx = new(b); page = ctx.new_page(); install(ctx, generate=lambda send, n: send(200, {'success': True, 'data': {'draft': draft()}}), review=READY,
        approve_error={'success': False, 'error': {'code': 'CAMPAIGN_REVIEW_BLOCKED', 'message': 'This campaign cannot be approved yet: an ad set has no location.', 'details': {'blockers': []}}})
    to_recommendation(page); page.click('button:has-text("Approve & build")'); page.wait_for_selector('[data-testid=campaign-review]')
    page.click('button:has-text("Approve campaign")'); page.click('#confirm button:has-text("Yes, create it")'); page.wait_for_selector('[role=alert]:has-text("cannot be approved yet")')
    check(True, 'the refusal reason is shown')

    print('the optional AI review')
    def ai_ok(send, state):
        review = {'areas': [{'area': 'business_fit', 'label': 'Fit with your business', 'verdict': 'good', 'note': 'It sells what you sell.'}, {'area': 'creative_message_fit', 'label': 'Creative and message fit', 'verdict': 'concern', 'note': 'The headline does not name the product.'}], 'recommendations': ['Name the backpack in the headline.'], 'reviewedAt': '2026-11-22T10:05:00Z', 'draftUpdatedAt': '2026-11-22T10:00:00Z'}
        state['review'] = {**state['review'], 'aiReview': review}   # the server stores it, so the next read of the review returns it
        return send(200, {'success': True, 'data': {'aiReview': review}})
    ctx = new(b); page = ctx.new_page(); bodies, state = install(ctx, generate=lambda send, n: send(200, {'success': True, 'data': {'draft': draft()}}), review=READY, ai=ai_ok)
    def charged(route):  # the business is charged, so the live price is shown next to the button
        u = route.request.url.split('?')[0]
        body = {'prices': [{'action': 'campaign_review', 'label': 'AI campaign review', 'credits': 2}]} if u.endswith('/credits/prices') else {'mode': 'enforce', 'enabled': True, 'balance': 100, 'pending': 0, 'plan': {'name': 'Starter', 'monthlyCredits': 300, 'billingPeriod': 'monthly'}, 'lots': []}
        route.fulfill(status=200, content_type='application/json', body=json.dumps({'success': True, 'data': body}), headers=CORS)
    ctx.route('**/api/v1/organizations/*/credits', charged); ctx.route('**/api/v1/organizations/*/credits/prices', charged)
    to_recommendation(page); page.click('button:has-text("Approve & build")'); page.wait_for_selector('[data-testid=ai-review]')
    page.wait_for_selector('[data-testid=ai-review] [data-credit-cost]'); check('Ask the AI to review this' in text(page, '[data-testid=ai-review]') and 'Uses 2 credits' in text(page, '[data-testid=ai-review]'), 'the button says what it costs')
    check(not any(p_.endswith('ai-review') for p_, _ in bodies), 'nothing is spent until it is asked for')
    page.click('[data-testid=ai-review] button'); page.wait_for_function("document.querySelector('[data-testid=ai-review]').innerText.includes('raised 1 concern')", timeout=8000)
    t = text(page, '[data-testid=ai-review]')
    check('Fit with your business' in t and 'The headline does not name the product.' in t and 'Name the backpack in the headline.' in t, f'the review is shown: {t[:200]!r}')
    check(any(p_ == 'campaign-drafts/11/ai-review' for p_, _ in bodies), 'one request was made')
    check('Review again' in t and 'Uses 2 credits' in t, 'it can be run again')

    print('out of credits is explained')
    def ai_402(send, state): return send(402, {'success': False, 'error': {'code': 'INSUFFICIENT_CREDITS', 'message': 'You do not have enough credits for this.', 'details': {'required': 2, 'available': 0}}})
    ctx = new(b); page = ctx.new_page(); install(ctx, generate=lambda send, n: send(200, {'success': True, 'data': {'draft': draft()}}), review=READY, ai=ai_402)
    to_recommendation(page); page.click('button:has-text("Approve & build")'); page.wait_for_selector('[data-testid=ai-review]'); page.click('[data-testid=ai-review] button')
    page.wait_for_selector('[data-testid=ai-review] [role=alert]'); check('not have enough credits' in text(page, '[data-testid=ai-review] [role=alert]'), 'the credit message is shown')

    print('the drafts panel shows the same review for Meta and Google')
    G = {'id': 21, 'name': 'Search draft', 'status': 'draft', 'advertisingChannelType': 'SEARCH', 'dailyBudget': 25, 'currency': 'USD', 'endDate': '2026-12-20', 'adAccount': {'name': 'G Main'}, 'containsEuPoliticalAdvertising': False, 'adGroups': [], 'assetGroups': [], 'planFreshness': {'status': 'unverified', 'changes': []}}
    GBLOCK = {'scorecard': {'platform': 'google', 'draftId': 21, 'verdict': 'blocked', 'counts': {'block': 1, 'warn': 0, 'pass': 0, 'info': 0}, 'note': 'n', 'areas': [{'key': 'keywords', 'label': 'Keywords', 'level': 'block', 'count': 1}], 'items': [it(1, 'keywords', 'block', 'An ad group has no keywords.', None, 'Add keywords.')]}, 'aiReview': None}
    data = {**BASE_DATA, 'campaign-drafts': {'drafts': [draft()]}, 'google-campaign-drafts': {'drafts': [G]}, 'google-ads/ad-accounts': {'adAccounts': [{'id': 2, 'name': 'G Main', 'status': 'connected', 'currencyCode': 'USD'}]}}
    ctx = new(b, data=data); page = ctx.new_page(); errs3 = []; page.on('pageerror', lambda e: errs3.append(str(e)))
    def rv(route):
        r = route.request; pth = re.sub(r'^.*?/api/v1/organizations/\d+/', '', r.url.split('?')[0])
        if r.method == 'GET' and pth == 'campaign-drafts/11/review': return route.fulfill(status=200, content_type='application/json', body=json.dumps({'success': True, 'data': BLOCKED}), headers=CORS)
        if r.method == 'GET' and pth == 'google-campaign-drafts/21/review': return route.fulfill(status=200, content_type='application/json', body=json.dumps({'success': True, 'data': GBLOCK}), headers=CORS)
        route.fallback()
    ctx.route('**/api/v1/**', rv)
    page.goto(BASE + '/campaign-builder'); page.wait_for_selector('[data-testid=campaign-review]', timeout=10000)
    check(page.locator('button:has-text("Approve & create on Meta")').is_disabled(), 'Meta: approval is off while blocked')
    check('built' not in text(page, '[data-testid=plan-use]').lower() or 'saved plan' in text(page, '[data-testid=plan-use]'), 'Meta: how the plan was used is shown')
    page.goto(BASE + '/ads/campaigns?view=drafts&platform=google'); page.wait_for_selector('[data-testid=campaign-review][data-verdict=blocked]', timeout=10000)
    check('An ad group has no keywords.' in page.inner_text('[data-testid=campaign-review]'), 'Google: the blocker is listed')
    check(page.locator('button:has-text("Approve & create (paused)")').is_disabled(), 'Google: approval is off while blocked')
    check('could not be checked against your current business knowledge' in page.inner_text('[data-testid=plan-use]'), 'Google: an unverifiable plan says so')

    print('mobile')
    ctx = new(b, vp=(390, 800)); page = ctx.new_page(); install(ctx, generate=lambda send, n: send(200, {'success': True, 'data': {'draft': draft()}}))
    to_recommendation(page); page.click('button:has-text("Approve & build")'); page.wait_for_selector('[data-testid=campaign-review]')
    check(noscroll(page), 'no sideways scroll at phone width with the scorecard open')
    page.screenshot(path='/tmp/claude-0/p5_mobile.png')
    check(not errs and not errs2 and not errs3, f'no page errors: {(errs + errs2 + errs3)[:2]}')
    b.close()

print(f'phase5_e2e.py: {checks - len(fails)}/{checks} checks passed')
if fails: print('FAILED:', fails); sys.exit(1)
