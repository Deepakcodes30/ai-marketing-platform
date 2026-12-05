# Browser checks for the one Strategy page (Phase 2A). Run against `next start -p 3100`; the API is mocked.
import sys, json, re
from playwright.sync_api import sync_playwright
src = open(__file__.replace('strategypage_e2e.py', 'home_e2e.py')).read().split("with sync_playwright() as p:")[0]
sys.argv = sys.argv[:2] if len(sys.argv) > 1 else ['x']
exec(src)

M1 = {'marketingObjectives': ['Double repeat orders'], 'targetAudience': 'Busy gift buyers', 'positioning': 'The calm premium choice', 'channels': ['Instagram', 'Email'], 'contentStrategy': 'Educate first', 'advertisingStrategy': 'Retarget visitors', 'budgetAllocation': '60/40', 'customerAcquisitionStrategy': 'Referrals', 'retentionStrategy': 'Reorder reminders', 'kpis': [{'metric': 'Monthly revenue', 'target': '₹5 lakh'}], 'testingStrategy': 'Two hooks a week'}
M0 = dict(M1, positioning='Older positioning')
C1 = {'contentMix': [{'pillar': 'Education', 'percentage': 60}, {'pillar': 'Offers', 'percentage': 40}], 'frequency': '5 posts a week', 'platformPlans': [{'platform': 'Instagram', 'plan': 'Reels twice a week'}], 'bestTimesToPost': [{'platform': 'Instagram', 'times': 'Evenings'}], 'formatTypes': [{'pillar': 'Education', 'formats': ['reel']}], 'repurposingPlan': 'Cut reels into stories'}
V1 = {'id': 11, 'version': 1, 'section': 'marketing', 'origin': 'generated', 'goal': 'Win the gifting season', 'marketing': M0, 'content': None, 'marketingVersion': 1, 'contentVersion': None, 'marketingAt': '2026-05-02T10:00:00Z', 'contentAt': None, 'createdAt': '2026-05-02T10:00:00Z'}
V2 = dict(V1, id=12, version=2, section='content', content=C1, contentVersion=1, contentAt='2026-06-09T10:00:00Z', createdAt='2026-06-09T10:00:00Z', origin='migrated')
V3 = dict(V2, id=13, version=3, section='marketing', marketing=M1, marketingVersion=2, goal='Double repeat orders', marketingAt='2026-07-01T10:00:00Z', createdAt='2026-07-01T10:00:00Z', origin='generated')
SET = {'strategy': {'current': V3, 'versions': [V3, V2, V1]}}
EMPTY = {'strategy': {'current': None, 'versions': []}}
ONLY_MARKETING = {'strategy': {'current': V1, 'versions': [V1]}}

def new(b, data, vp=(1280, 900), fail=()):
    ctx = b.new_context(viewport={'width': vp[0], 'height': vp[1]}, bypass_csp=True); calls = mock(ctx, data, fail=fail); return ctx, calls
def posted(calls, suffix): return [c for c in calls if c[0] == 'POST' and c[1].endswith(suffix)]

with sync_playwright() as p:
    b = p.chromium.launch()
    print('everything set')
    ctx, calls = new(b, SET); page = ctx.new_page(); page.goto(BASE + '/strategy'); page.wait_for_selector('#marketing'); page.wait_for_selector('#content')
    check('Version 3, saved Jul 1, 2026.' in text(page, '[data-strategy-headline]'), 'headline: version and date')
    check('The calm premium choice' in text(page, '#marketing') and 'Double repeat orders' in text(page, '#marketing') and 'Made Jul 1, 2026' in text(page, '#marketing'), 'marketing: positioning, goal, date')
    check('5 posts a week' in text(page, '#content') and 'Education (60%)' in text(page, '#content') and 'Made Jun 9, 2026' in text(page, '#content'), 'content: frequency, mix, its own date')
    check(page.locator('#marketing >> text=Track this goal').count() == 1, 'a KPI can be tracked as a goal')
    check('no ad account' not in page.inner_text('main').lower() and 'connected yet' not in page.inner_text('main').lower(), 'no stale "nothing is connected" claim')
    check(page.locator('aside nav a[aria-current="page"]').inner_text().strip().endswith('Home'), 'sidebar highlights Home')
    check('Marketing & content strategy' in [a.inner_text() for a in page.locator('main nav[aria-label="Home pages"] a').all()] and page.locator('h1').first.inner_text() == 'Marketing and content strategy', 'Marketing & content strategy is a tab under Home, and the page is titled the same')
    items = page.locator('#history li').count(); check(items == 3, f'three saved versions listed: {items}')
    check(page.locator('#history button:has-text("Remove")').count() == 1, 'only the newest version can be removed')
    check('carried over from your earlier strategies' in text(page, '#history'), 'a carried-over version is labelled')
    page.click('#history li:nth-child(3) button:has-text("View")'); page.wait_for_selector('text=Older positioning')
    check('Not made yet at this version' in text(page, '#history li:nth-child(3)'), 'an old version shows the section that did not exist yet')
    check(page.locator('#history li:nth-child(3) >> text=Track this goal').count() == 0, 'old versions are read-only')
    check(noscroll(page), 'no horizontal scroll'); page.screenshot(path='/tmp/claude-0/strategy_page_desktop.png', full_page=True)
    ctx.close()

    print('making a marketing strategy asks for a goal and sends it')
    ctx, calls = new(b, SET); page = ctx.new_page(); page.goto(BASE + '/strategy'); page.wait_for_selector('#marketing')
    check(page.locator('#goal').count() == 0, 'the goal form is hidden while a strategy exists')
    page.click('#marketing >> text=Make a new one'); page.fill('#goal', 'Reach 10,000 customers'); page.click('button:has-text("Make marketing strategy")'); page.wait_for_timeout(800)
    sent = posted(calls, '/strategy/marketing/generate'); check(len(sent) == 1, f'one marketing request: {sent}')
    ctx.close()

    print('making a content strategy')
    ctx, calls = new(b, SET); page = ctx.new_page(); page.goto(BASE + '/strategy'); page.wait_for_selector('#content')
    page.click('#content button:has-text("Make a new one")'); page.wait_for_timeout(800)
    check(len(posted(calls, '/strategy/content/generate')) == 1, 'one content request'); ctx.close()

    print('removing the newest version')
    ctx, calls = new(b, SET); page = ctx.new_page(); page.on('dialog', lambda d: d.accept()); page.goto(BASE + '/strategy'); page.wait_for_selector('#history')
    page.click('#history button:has-text("Remove")'); page.wait_for_timeout(800)
    check(any(c[0] == 'DELETE' and c[1].endswith('/strategy/versions/13') for c in calls), 'removes version 13 (the newest)'); ctx.close()

    print('nothing yet')
    ctx, calls = new(b, EMPTY); page = ctx.new_page(); page.goto(BASE + '/strategy'); page.wait_for_selector('#marketing')
    check('No strategy yet.' in text(page, '[data-strategy-headline]'), 'headline says none')
    check(page.locator('#goal').count() == 1 and 'No marketing strategy yet' in text(page, '#marketing') and 'No content strategy yet' in text(page, '#content'), 'both sections invite the first step')
    check(page.locator('#history').count() == 0, 'no history block when empty'); ctx.close()

    print('marketing only')
    ctx, calls = new(b, ONLY_MARKETING); page = ctx.new_page(); page.goto(BASE + '/strategy'); page.wait_for_selector('#marketing')
    check('Not made yet: content strategy' in text(page, '[data-strategy-headline]') and page.locator('#content button:has-text("Make content strategy")').count() == 1, 'content is offered, marketing is shown'); ctx.close()

    print('failure')
    ctx, calls = new(b, SET, fail=('strategy',)); page = ctx.new_page(); page.goto(BASE + '/strategy'); page.wait_for_timeout(3500)
    check('could not be loaded' in page.inner_text('main') and page.locator('text=Try again').count() >= 1, 'a failed load says so and offers Try again'); ctx.close()

    print('old addresses')
    ctx, calls = new(b, SET); page = ctx.new_page()
    for old in ('/marketing-strategy', '/content-strategy'):
        page.goto(BASE + old); ok = True
        try: page.wait_for_url('**/strategy', timeout=10000)
        except Exception: ok = False
        check(ok, f'{old} lands on /strategy')
    ctx.close()

    print('mobile')
    ctx, calls = new(b, SET, vp=(390, 800)); page = ctx.new_page(); page.goto(BASE + '/strategy'); page.wait_for_selector('#marketing'); page.wait_for_timeout(500)
    check(noscroll(page), 'no horizontal scroll at 390px'); page.screenshot(path='/tmp/claude-0/strategy_page_mobile.png', full_page=True); ctx.close()
    b.close()
print(f'\n{checks} checks, {len(fails)} failed'); sys.exit(1 if fails else 0)
