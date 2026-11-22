# Browser checks for the Create campaign flow (Step 10). Run against `next start -p 3100`; the API is mocked.
import sys, json, re, time
from playwright.sync_api import sync_playwright
src = open(__file__.replace('createcampaign_e2e.py', 'home_e2e.py')).read().split("with sync_playwright() as p:")[0]
sys.argv = sys.argv[:2] if len(sys.argv) > 1 else ['x']
exec(src)  # BASE, CORS, check, mock, noscroll, text, fails, checks

META_PLAN = {'plan': {'id': 4, 'recommendedObjective': 'OUTCOME_SALES', 'reasoning': 'Sales fits a purchase goal.', 'budgetType': 'DAILY', 'budgetAmount': 500, 'budgetCurrency': 'USD', 'creativeStrategy': 'Lead with the leather close-up.', 'campaignStructure': '1 campaign, 2 ad sets', 'audienceRecommendations': [{'name': 'Busy parents', 'description': 'Aged 28-40'}]}}
G_PLAN = {'plan': {'id': 9, 'recommendedChannelType': 'SEARCH', 'reasoning': 'Search captures intent.', 'budgetAmount': 25, 'budgetCurrency': 'USD', 'adCopyStrategy': 'Match the query', 'adGroupStructure': '2 ad groups', 'keywordRecommendations': [{'adGroupName': 'Brand', 'keywords': [{'text': 'leather bag', 'matchType': 'EXACT'}]}]}}
DRAFT = {'id': 11, 'name': 'Backpack sales', 'status': 'draft', 'budgetType': 'DAILY', 'budgetAmount': 500, 'currency': 'USD', 'adAccount': {'name': 'Main'}, 'page': {'accountName': 'My Page'}, 'adSets': [{'id': 1, 'ads': [{'id': 1}]}, {'id': 2, 'ads': [{'id': 2}]}]}
DATA = {
  'meta-ads/ad-accounts': {'adAccounts': [{'id': 3, 'name': 'Main', 'status': 'connected', 'currency': 'USD'}, {'id': 4, 'name': 'Old', 'status': 'revoked', 'currency': 'USD'}]},
  'google-ads/ad-accounts': {'adAccounts': [{'id': 2, 'name': 'G Main', 'status': 'connected', 'currencyCode': 'USD'}]},
  'campaign-plans/generate': META_PLAN, 'google-campaign-plans/generate': G_PLAN,
  'campaign-drafts/eligible-pages': {'pages': [{'id': 7, 'accountName': 'My Page'}]},
  'campaign-drafts/generate': {'draft': DRAFT},
  'campaign-drafts/11/approve': {'draft': {**DRAFT, 'status': 'created', 'metaCampaignId': 'm1'}},
  'campaign-drafts/11/reject': {'draft': {**DRAFT, 'status': 'rejected'}},
}

def new(b, data=DATA, vp=(1280, 900), fail=()):
    ctx = b.new_context(viewport={'width': vp[0], 'height': vp[1]}, bypass_csp=True)
    calls = mock(ctx, data, fail=fail); bodies = []
    def rec(route):
        r = route.request
        if r.method in ('POST', 'PATCH'): bodies.append((re.sub(r'^.*?/api/v1/organizations/\d+/', '', r.url.split('?')[0]), r.post_data or ''))
        route.fallback()
    ctx.route('**/api/v1/**', rec)
    return ctx, calls, bodies
def body(bodies, suffix):
    for pth, b in bodies:
        if pth == suffix:
            try: return json.loads(b)
            except Exception: return b
    return None
def meta_goal(page, goal='Get more purchases of our backpacks', amount='500'):
    page.wait_for_selector('#create-goal'); page.fill('#goal', goal)
    page.wait_for_function("document.querySelector('#adAccountId').options.length > 1"); page.select_option('#adAccountId', '3')
    page.click('input[name="create-type"][value="DAILY"]'); page.fill('#create-amount', amount)

with sync_playwright() as p:
    b = p.chromium.launch()
    print('goal step')
    ctx, calls, bodies = new(b); page = ctx.new_page(); errs = []; page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(BASE + '/ads/create'); page.wait_for_selector('#create-goal')
    check(page.locator('h1').inner_text() == 'Create campaign', 'title is Create campaign')
    check(page.evaluate("[...document.querySelectorAll('main a')].filter(a => !a.closest('nav') && a.textContent.includes('Create campaign')).length") == 0, 'no second Create button on this page')
    check(page.locator('main nav[aria-label="Ads pages"] a[aria-current="page"]').inner_text() == 'Overview', 'sits under Ads → Overview in the Ads bar (Create campaign is a button, not a tab)')
    check(page.locator('[data-step][aria-current=step]').inner_text().split()[0] == '1', 'step 1 is current')
    opts = [o.inner_text() for o in page.locator('#adAccountId option').all()]
    check(opts == ['Choose an ad account', 'Main'], f'only the connected account is offered {opts}')
    check(page.locator('input[name="create-type"]:checked').count() == 0, 'budget type is not preselected')
    page.click('button:has-text("Get my recommendation")'); page.wait_for_selector('#goal-problem')
    check('achieve' in text(page, '#goal-problem'), 'asks for the goal first')
    check(body(bodies, 'campaign-plans/generate') is None, 'nothing was sent')
    page.fill('#goal', 'Get more purchases of our backpacks'); page.select_option('#adAccountId', '3'); page.click('button:has-text("Get my recommendation")')
    check('budget type' in text(page, '#goal-problem'), 'then the budget type')
    page.screenshot(path='/tmp/claude-0/cc_goal.png')

    print('Meta: recommend, build, approve')
    page.click('input[name="create-type"][value="DAILY"]'); page.fill('#create-amount', '500'); page.click('button:has-text("Get my recommendation")')
    page.wait_for_selector('#recommendation')
    sent = body(bodies, 'campaign-plans/generate')
    check(sent == {'goalDescription': 'Get more purchases of our backpacks', 'budgetType': 'DAILY', 'budgetAmount': 500, 'budgetCurrency': 'USD', 'adAccountId': 3}, f'plan request is right {sent}')
    check("Here's what I recommend" in text(page, '#recommendation h2'), 'headline')
    keys = [x.get_attribute('data-row') for x in page.locator('[data-row]').all()]
    check(keys == ['objective', 'platform', 'budget', 'audience', 'conversion', 'creative', 'structure'], f'seven rows in order {keys}')
    check('Sales' in text(page, '[data-row=objective]') and 'Purchases' in text(page, '[data-row=conversion]') and 'Busy parents' in text(page, '[data-row=audience]'), 'row values')
    check('Planner' not in page.inner_text('#recommendation') and 'Builder' not in page.inner_text('#recommendation'), 'no planner/builder wording')
    page.wait_for_function("document.querySelector('#pageId') && document.querySelector('#pageId').value === '7'")
    check(page.locator('#pageId').input_value() == '7', 'the only eligible Page is preselected')
    check(page.locator('[data-step][aria-current=step]').inner_text().split()[0] == '2', 'step 2 is current')
    check(page.locator('button:has-text("Approve & build")').count() == 1, 'one Approve & build button')
    check(page.locator('#endDate').count() == 0 and page.locator('#special').count() == 0 and page.locator('[data-changed]').count() == 0, 'run-until and special category are tucked away, nothing changed')
    page.click('button:has-text("More options")'); page.wait_for_selector('#endDate'); check(page.locator('#special').input_value() == 'NONE' and bool(page.locator('#endDate').input_value()), 'defaults are filled in')
    page.select_option('#special', 'HOUSING'); page.click('button:has-text("More options")'); check(text(page, '[data-changed]') == '1 changed', 'closed button says one choice was changed')
    page.click('button:has-text("More options")'); page.select_option('#special', 'NONE'); page.click('button:has-text("More options")'); check(page.locator('[data-changed]').count() == 0, 'putting it back removes the hint')
    check(body(bodies, 'campaign-drafts/generate') is None, 'nothing built before approval')
    page.screenshot(path='/tmp/claude-0/cc_recommend.png')
    page.click('button:has-text("Approve & build")'); page.wait_for_selector('#review')
    d = body(bodies, 'campaign-drafts/generate')
    check(d and d['campaignPlanId'] == 4 and d['pageId'] == 7 and d['adAccountId'] == 3 and d['budgetType'] == 'DAILY' and d['budgetAmount'] == 500 and d['specialAdCategory'] == 'NONE' and d['includeRetargeting'] is False, f'build request carries the plan and choices {d}')
    check(re.match(r'^\d{4}-\d\d-\d\dT', d['endDate']) is not None, 'end date is sent as a date')
    check('Backpack sales' in text(page, '#review') and '2 ad sets, 2 ads' in text(page, '#review') and 'My Page' in text(page, '#review'), 'review shows the draft')
    check('Ready for your approval' in text(page, '#draft-status'), 'status')
    check(body(bodies, 'campaign-drafts/11/approve') is None, 'not approved yet')
    page.click('button:has-text("Approve campaign")'); page.wait_for_selector('#confirm')
    check('5 real objects' in text(page, '#confirm') and 'paused' in text(page, '#confirm'), 'confirmation counts objects and says paused')
    page.click('#confirm button:has-text("Cancel")'); check(page.locator('#confirm').count() == 0, 'cancel returns to review'); check(body(bodies, 'campaign-drafts/11/approve') is None, 'cancel created nothing')
    page.click('button:has-text("Approve campaign")'); page.click('#confirm button:has-text("Yes, create it")'); page.wait_for_selector('#created-note')
    check(any(m == 'POST' and pth.endswith('/campaign-drafts/11/approve') for m, pth in calls), 'approve was called once confirmed')
    check('paused' in text(page, '#created-note').lower() and 'Created on Meta' in text(page, '#draft-status'), 'created paused')
    check(page.locator('a:has-text("See your campaigns")').get_attribute('href') == '/ads/campaigns', 'link to campaigns')
    page.screenshot(path='/tmp/claude-0/cc_done.png')
    check(not errs, f'no page errors {errs[:2]}')
    ctx.close()

    print('Meta: a bad end date reopens the hidden options')
    ctx, calls, bodies = new(b); page = ctx.new_page(); page.goto(BASE + '/ads/create'); meta_goal(page); page.click('button:has-text("Get my recommendation")'); page.wait_for_selector('#recommendation'); page.wait_for_function("document.querySelector('#pageId').value === '7'")
    page.click('button:has-text("More options")'); page.fill('#endDate', '2020-01-01'); page.click('button:has-text("More options")'); check(page.locator('#endDate').count() == 0 and text(page, '[data-changed]') == '1 changed', 'closed, with a hint')
    page.click('button:has-text("Approve & build")'); page.wait_for_selector('#endDate'); check('end date' in page.inner_text('#recommendation').lower() and body(bodies, 'campaign-drafts/generate') is None, 'the error opens the options and nothing is built'); ctx.close()

    print('Meta: start over / reject, change goal')
    ctx, calls, bodies = new(b); page = ctx.new_page(); page.goto(BASE + '/ads/create'); meta_goal(page); page.click('button:has-text("Get my recommendation")'); page.wait_for_selector('#recommendation')
    page.click('button:has-text("Change my goal")'); page.wait_for_selector('#create-goal'); check(page.locator('#goal').input_value() == 'Get more purchases of our backpacks', 'changing the goal keeps what was typed')
    page.click('button:has-text("Get my recommendation")'); page.wait_for_selector('#recommendation'); page.wait_for_function("document.querySelector('#pageId').value === '7'")
    page.click('button:has-text("Approve & build")'); page.wait_for_selector('#review'); page.click('button:has-text("Start over")'); page.wait_for_selector('#create-goal')
    check(any(pth.endswith('/campaign-drafts/11/reject') for m, pth in calls), 'start over rejects the draft'); ctx.close()

    print('Meta: no eligible Page, several Pages')
    ctx, calls, bodies = new(b, {**DATA, 'campaign-drafts/eligible-pages': {'pages': []}}); page = ctx.new_page(); page.goto(BASE + '/ads/create'); meta_goal(page); page.click('button:has-text("Get my recommendation")')
    page.wait_for_selector('#no-page'); check(page.locator('button:has-text("Approve & build")').is_disabled(), 'cannot build without a Page'); check(page.locator('#no-page a').get_attribute('href') == '/settings/accounts?view=social', 'points to connecting a Page'); ctx.close()
    ctx, calls, bodies = new(b, {**DATA, 'campaign-drafts/eligible-pages': {'pages': [{'id': 7, 'accountName': 'A'}, {'id': 8, 'accountName': 'B'}]}}); page = ctx.new_page(); page.goto(BASE + '/ads/create'); meta_goal(page); page.click('button:has-text("Get my recommendation")')
    page.wait_for_selector('#recommendation'); page.wait_for_function("document.querySelector('#pageId') && document.querySelector('#pageId').options.length === 3"); check(page.locator('#pageId').input_value() == '' and page.locator('button:has-text("Approve & build")').is_disabled(), 'several Pages: the person chooses')
    page.select_option('#pageId', '8'); check(not page.locator('button:has-text("Approve & build")').is_disabled(), 'choosing enables the build'); ctx.close()

    print('Meta: failures')
    ctx, calls, bodies = new(b, DATA, fail=('campaign-plans/generate',)); page = ctx.new_page(); page.goto(BASE + '/ads/create'); meta_goal(page); page.click('button:has-text("Get my recommendation")')
    page.wait_for_selector('#create-goal [role=alert]'); check(page.locator('#recommendation').count() == 0 and 'boom' in text(page, '#create-goal [role=alert]'), 'a failed recommendation stays on the goal with the reason'); check(page.locator('#goal').input_value() != '', 'typed goal is kept'); ctx.close()
    ctx, calls, bodies = new(b, DATA, fail=('campaign-drafts/generate',)); page = ctx.new_page(); page.goto(BASE + '/ads/create'); meta_goal(page); page.click('button:has-text("Get my recommendation")'); page.wait_for_selector('#recommendation'); page.wait_for_function("document.querySelector('#pageId').value === '7'")
    page.click('button:has-text("Approve & build")'); page.wait_for_selector('#recommendation [role=alert]'); check(page.locator('#review').count() == 0 and page.locator('button:has-text("Approve & build")').count() == 1, 'a failed build stays on the recommendation and can be retried'); ctx.close()
    ctx, calls, bodies = new(b, DATA, fail=('campaign-drafts/11/approve',)); page = ctx.new_page(); page.goto(BASE + '/ads/create'); meta_goal(page); page.click('button:has-text("Get my recommendation")'); page.wait_for_selector('#recommendation'); page.wait_for_function("document.querySelector('#pageId').value === '7'")
    page.click('button:has-text("Approve & build")'); page.wait_for_selector('#review'); page.click('button:has-text("Approve campaign")'); page.click('#confirm button:has-text("Yes, create it")'); page.wait_for_selector('#review [role=alert]')
    check(page.locator('#created-note').count() == 0 and 'Ready for your approval' in text(page, '#draft-status'), 'a failed approval does not claim success'); ctx.close()

    print('Google')
    ctx, calls, bodies = new(b); page = ctx.new_page(); page.goto(BASE + '/ads/create?platform=google'); page.wait_for_selector('#create-goal')
    check(page.locator('[role=tab][aria-selected=true]').inner_text() == 'Google', 'Google selected from the address')
    check(page.locator('input[name="create-type"]').count() == 0 and page.locator('#create-amount').count() == 1, 'Google asks for a daily budget only')
    page.fill('#goal', 'Get leads for our shop'); page.wait_for_function("document.querySelector('#adAccountId').options.length > 1"); page.select_option('#adAccountId', '2'); page.fill('#create-amount', '25'); page.click('button:has-text("Get my recommendation")'); page.wait_for_selector('#recommendation')
    sent = body(bodies, 'google-campaign-plans/generate'); check(sent == {'goalDescription': 'Get leads for our shop', 'budgetAmount': 25, 'budgetCurrency': 'USD', 'adAccountId': 2}, f'google plan request {sent}')
    keys = [x.get_attribute('data-row') for x in page.locator('[data-row]').all()]; check(keys == ['objective', 'platform', 'budget', 'audience', 'creative', 'structure'], f'google rows {keys}')
    check('Brand: leather bag' in text(page, '[data-row=audience]') and 'Search' in text(page, '[data-row=objective]'), 'google values')
    check(page.locator('#google-next').count() == 1, 'explains the next step')
    href = page.locator('a:has-text("Approve & build")').get_attribute('href'); check(href == '/ads/campaigns?view=drafts&platform=google&plan=9&account=2&budget=25&goal=Get+leads+for+our+shop', f'hands the plan to the form {href}')
    page.screenshot(path='/tmp/claude-0/cc_google.png')
    page.click('a:has-text("Approve & build")'); page.wait_for_selector('#campaign-view[data-view="drafts"]'); page.wait_for_selector('#googleGoalDescription')
    page.wait_for_function("document.querySelector('#googleGoalDescription').value.length > 0")
    check(page.locator('#googleGoalDescription').input_value() == 'Get leads for our shop' and page.locator('#googleBudgetAmount').input_value() == '25', 'goal and budget are prefilled in the existing form')
    ctx.close()
    ctx, calls, bodies = new(b); page = ctx.new_page(); page.goto(BASE + '/campaign-builder?platform=google&plan=9&account=2&budget=25&goal=Hi+there'); page.wait_for_selector('#googleGoalDescription'); page.wait_for_function("document.querySelector('#googleGoalDescription').value === 'Hi there'")
    page.fill('#googleGoalDescription', 'Edited'); page.wait_for_timeout(300); check(page.locator('#googleGoalDescription').input_value() == 'Edited', 'later edits are not overwritten'); ctx.close()

    print('platform switch, not connected, org switch, old pages, mobile')
    ctx, calls, bodies = new(b); page = ctx.new_page(); page.goto(BASE + '/ads/create'); meta_goal(page)
    page.click('[role=tab]:has-text("Google")'); page.wait_for_selector('input#create-amount:not([name])') if False else page.wait_for_timeout(300)
    check(page.locator('#adAccountId').input_value() == '' and page.locator('input[name="create-type"]').count() == 0, 'switching platform does not carry the account over'); ctx.close()
    ctx, calls, bodies = new(b, {**DATA, 'meta-ads/ad-accounts': {'adAccounts': []}}); page = ctx.new_page(); page.goto(BASE + '/ads/create'); page.wait_for_selector('#no-account')
    check(page.locator('#no-account a').get_attribute('href') == '/ads/campaigns?view=manage&platform=meta' and page.locator('button:has-text("Get my recommendation")').is_disabled(), 'not connected: connect link, cannot continue'); ctx.close()
    ctx, calls, bodies = new(b); page = ctx.new_page(); page.goto(BASE + '/ads/create'); page.wait_for_selector('#create-goal')
    sw = page.locator('aside button:has-text("Business 1")')
    if sw.count():
        sw.first.click(); page.click('[role=menuitem]:has-text("Business 2"), [role=option]:has-text("Business 2"), button:has-text("Business 2")'); page.wait_for_timeout(800)
        check(any(c[1].startswith('/organizations/2/meta-ads/ad-accounts') for c in calls), 'switching business reloads accounts for the new business')
    ctx.close()
    ctx, calls, bodies = new(b)
    for r in ['/campaign-planner', '/campaign-builder', '/campaign-builder?platform=google', '/ads']:
        pg = ctx.new_page(); resp = pg.goto(BASE + r); pg.wait_for_timeout(500); check(resp.status == 200 and 'could not be found' not in pg.inner_text('body'), f'{r} still resolves'); pg.close()
    page = ctx.new_page(); page.goto(BASE + '/ads'); page.wait_for_selector('a:has-text("Create campaign")'); page.click('a:has-text("Create campaign")'); page.wait_for_url('**/ads/create?platform=meta'); check(True, 'Ads page Create campaign opens this flow'); ctx.close()
    ctx, calls, bodies = new(b, vp=(375, 800)); page = ctx.new_page(); page.goto(BASE + '/ads/create'); meta_goal(page); check(noscroll(page), 'goal step fits a phone')
    page.click('button:has-text("Get my recommendation")'); page.wait_for_selector('#recommendation'); check(noscroll(page), 'recommendation fits a phone'); page.screenshot(path='/tmp/claude-0/cc_mobile.png')
    page.wait_for_function("document.querySelector('#pageId').value === '7'"); page.click('button:has-text("Approve & build")'); page.wait_for_selector('#review'); check(noscroll(page), 'review fits a phone'); ctx.close()
    b.close()
print(f'\n{checks} checks, {len(fails)} failed'); sys.exit(1 if fails else 0)
