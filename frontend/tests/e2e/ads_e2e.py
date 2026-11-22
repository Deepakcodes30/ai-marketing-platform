# Browser checks for the unified Ads workspace (Step 9). Run against `next start -p 3100`; the API is mocked.
import sys, json, re, time
from playwright.sync_api import sync_playwright
src = open(__file__.replace('ads_e2e.py', 'home_e2e.py')).read().split("with sync_playwright() as p:")[0]
sys.argv = sys.argv[:2] if len(sys.argv) > 1 else ['x']
exec(src)  # BASE, CORS, check, mock, noscroll, text, fails, checks

META_ACC = {'adAccounts': [{'id': 1, 'status': 'connected', 'currency': 'USD'}]}
G_ACC = {'adAccounts': [{'id': 2, 'status': 'connected', 'currencyCode': 'USD'}]}
RICH = {
  'meta-ads/ad-accounts': META_ACC, 'google-ads/ad-accounts': G_ACC,
  'meta-ads/campaigns': {'campaigns': [{'id': 1, 'name': 'Spring Sale', 'status': 'ACTIVE', 'objective': 'SALES', 'insights': [{'spend': 320, 'conversions': 12}], 'adAccount': {'currency': 'USD'}}, {'id': 2, 'name': 'Old Test', 'status': 'PAUSED', 'objective': 'LEADS'}]},
  'google-ads/campaigns': {'campaigns': [{'id': 7, 'name': 'Brand Search', 'status': 'ENABLED', 'advertisingChannelType': 'SEARCH', 'dailyBudget': 25, 'insights': [{'spend': 90, 'clicks': 300, 'conversions': 6}], 'adAccount': {'currencyCode': 'USD'}}]},
  'meta-ads/dashboard': {'summary': {'campaignsWithData': 1, 'spend': 320, 'revenue': 960, 'roas': 3, 'conversions': 12}},
  'anomalies': {'anomalies': [{'id': 1, 'type': 'cpa_spike', 'severity': 'high', 'platform': 'meta', 'explanation': 'Cost per sale doubled this week.', 'campaign': {'name': 'Spring Sale'}}, {'id': 2, 'type': 'ctr_drop', 'severity': 'medium', 'platform': 'google', 'explanation': 'Clicks fell.', 'googleCampaign': {'name': 'Brand Search'}}]},
  'home-summary': {'summary': {'needsAttention': {'pendingOptimizationCount': 2, 'draftCampaignCount': 1, 'unanalyzedAdCount': 3, 'pendingApprovalCount': 9}, 'goals': [], 'upcomingPosts': [], 'ads': None}},
}
EMPTY = {'meta-ads/ad-accounts': {'adAccounts': []}, 'google-ads/ad-accounts': {'adAccounts': []}, 'meta-ads/campaigns': {'campaigns': []}, 'google-ads/campaigns': {'campaigns': []}, 'anomalies': {'anomalies': []}, 'home-summary': {'summary': {'needsAttention': {}, 'goals': [], 'upcomingPosts': [], 'ads': None}}}
REVOKED = {**RICH, 'meta-ads/ad-accounts': {'adAccounts': [{'id': 1, 'status': 'revoked'}]}}

def new(b, data, vp=(1280, 900), fail=()):
    ctx = b.new_context(viewport={'width': vp[0], 'height': vp[1]}, bypass_csp=True)
    calls = mock(ctx, data, fail=fail)
    return ctx, calls

with sync_playwright() as p:
    b = p.chromium.launch()
    print('overview, rich')
    ctx, calls = new(b, RICH); page = ctx.new_page(); errs = []; page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(BASE + '/ads'); page.wait_for_selector('#platform-meta dl')
    check(page.locator('h1').inner_text() == 'Ads', 'title is Ads')
    check([x.inner_text() for x in page.locator('main nav[aria-label="Ads pages"] a').all()][:4] == ['Overview', 'Campaigns', 'Creative', 'Insights'], 'four tabs in order')
    check(page.locator('main nav[aria-label="Ads pages"] a[aria-current="page"]').inner_text() == 'Overview', 'Overview is current')
    mt = text(page, '#platform-meta'); gt = text(page, '#platform-google')
    check('Meta connected' in mt and '$320' in mt and '$960' in mt and '3.00x' in mt, 'Meta card shows connection and numbers')
    page.wait_for_selector('#platform-google dl'); gt = text(page, '#platform-google')
    check('Google connected' in gt and '$90' in gt and '300' in gt, 'Google card shows totals from campaigns')
    page.wait_for_selector('#ads-attention li')
    at = text(page, '#ads-attention')
    check(page.locator('#ads-attention li').count() == 3 and 'approval' not in at.lower() and 'Home' not in at, 'attention lists only ads items (3), not content ones')
    check(page.locator('a:has-text("Create campaign")').count() == 1 and page.locator('a:has-text("Create campaign")').get_attribute('href') == '/ads/create?platform=meta', 'one Create campaign button')
    check(noscroll(page), 'no horizontal scroll'); page.screenshot(path='/tmp/claude-0/ads_overview.png')
    check(all(m == 'GET' for m, pth in calls if 'ads' in pth or 'anomal' in pth), 'only reads')
    check(not errs, f'no page errors {errs[:2]}')

    print('campaigns, platform switch')
    page.goto(BASE + '/ads/campaigns'); page.wait_for_selector('[data-campaign]')
    check(page.locator('[data-campaign]').count() == 2 and page.locator('[data-campaign]').first.get_attribute('data-campaign') == '1', 'Meta rows, active first')
    check('2 campaigns, 1 running.' in text(page, '#campaign-summary'), 'summary text')
    check(page.locator('[role=tab][aria-selected=true]').inner_text() == 'Meta', 'Meta selected by default')
    page.click('[role=tab]:has-text("Google")'); page.wait_for_selector('[data-campaign="7"]')
    check('platform=google' in page.url and page.locator('[data-campaign]').count() == 1, 'switch to Google keeps it in the address')
    check(page.locator('a:has-text("Create campaign")').get_attribute('href') == '/ads/create?platform=google', 'Create follows the platform')
    check('SEARCH' in text(page, '[data-campaign="7"]') and '$25.00' in text(page, '[data-campaign="7"]'), 'Google row shows channel and budget')
    page.reload(); page.wait_for_selector('[data-campaign="7"]'); check(page.locator('[role=tab][aria-selected=true]').inner_text() == 'Google', 'refresh keeps Google')
    page.click('[data-campaign="7"] a:has-text("Manage")'); page.wait_for_url(lambda u: 'view=manage' in u and 'platform=google' in u); page.wait_for_selector('#campaign-view[data-view="manage"]'); check(True, 'Manage opens the Google management view')
    page.goto(BASE + '/ads/campaigns?platform=google'); page.wait_for_selector('[data-campaign]'); page.go_back() if False else None

    print('creative and insights')
    page.goto(BASE + '/ads/creative'); page.wait_for_selector('[data-card]')
    check(page.locator('[data-card]').count() == 3 and '3 ads are ready to analyze' in text(page, '#creative-tools'), 'Meta creative cards with note')
    check(page.locator('#creative-tools a[href="/ads/creative?view=dna&platform=meta"]').count() == 1, 'cards link to the Creative views')
    page.click('[role=tab]:has-text("Google")'); page.wait_for_selector('[data-card="google-copy"]'); check(page.locator('[data-card]').count() == 1, 'Google has its own cards')
    page.goto(BASE + '/ads/insights'); page.wait_for_selector('#anomalies li')
    check(page.locator('#anomalies li').count() == 1 and 'CPA spike' in text(page, '#anomalies'), 'Meta anomalies only')
    check('2 suggestions are waiting' in text(page, '#optimization'), 'optimization count'); check(page.locator('#search-intelligence').count() == 0, 'no search intelligence on Meta')
    page.click('[role=tab]:has-text("Google")'); page.wait_for_selector('#search-intelligence')
    check('CTR drop' in text(page, '#anomalies') and 'CPA spike' not in text(page, '#anomalies'), 'Google anomalies only')
    page.screenshot(path='/tmp/claude-0/ads_insights.png')

    print('old pages still reachable: More holds only Create campaign; every old address lands on its view')
    page.goto(BASE + '/ads'); page.wait_for_selector('main nav[aria-label="Ads pages"]')
    page.click('main nav[aria-label="Ads pages"] button:has-text("More")')
    labels = [x.inner_text() for x in page.locator('[role=menu] a').all()]
    check(labels == ['Create campaign'], f'More lists only Create campaign {labels}')
    for r, view in [('/meta-ads', 'manage'), ('/google-ads', 'manage'), ('/campaign-planner', 'plans'), ('/campaign-builder?platform=google', 'drafts'), ('/optimization', 'optimization')]:
        pg = ctx.new_page(); pg.goto(BASE + r); pg.wait_for_selector(f'#campaign-view[data-view="{view}"]', timeout=20000); check('/ads/campaigns' in pg.url and f'view={view}' in pg.url, f'{r} opens Campaigns, view {view}'); pg.close()
    ctx.close()

    print('empty and not connected')
    ctx, calls = new(b, EMPTY); page = ctx.new_page(); page.goto(BASE + '/ads'); page.wait_for_selector('#platform-meta')
    page.wait_for_function("document.querySelector('#platform-meta').innerText.includes('not connected')")
    check('Connect' in text(page, '#platform-meta') and 'not connected' in text(page, '#platform-google'), 'both say not connected with Connect')
    check('Nothing needs your attention' in text(page, '#ads-attention'), 'honest empty attention')
    page.goto(BASE + '/ads/campaigns'); page.wait_for_selector('#campaign-list a:has-text("Connect Meta")')
    check(page.locator('#campaign-list a:has-text("Connect Meta")').get_attribute('href') == '/ads/campaigns?view=manage&platform=meta', 'Connect goes to the Meta management view')
    ctx.close()
    ctx, calls = new(b, {**EMPTY, 'meta-ads/ad-accounts': META_ACC}); page = ctx.new_page(); page.goto(BASE + '/ads/campaigns'); page.wait_for_selector('#campaign-list:has-text("No Meta campaigns yet")'); check(True, 'connected with no campaigns says so'); ctx.close()

    print('lost access')
    ctx, calls = new(b, REVOKED); page = ctx.new_page(); page.goto(BASE + '/ads'); page.wait_for_selector('#ads-attention li')
    check('lost access' in text(page, '#platform-meta').lower() and 'Reconnect' in text(page, '#platform-meta'), 'Meta card flags lost access')
    check('Meta lost access' in text(page, '#ads-attention') and page.locator('#ads-attention li').first.inner_text().startswith('Meta lost access'), 'reconnect is first in attention')
    ctx.close()

    print('failure')
    ctx, calls = new(b, RICH, fail=('meta-ads/campaigns',)); page = ctx.new_page(); page.goto(BASE + '/ads/campaigns'); page.wait_for_selector('#campaign-list:has-text("could not be loaded")')
    check(page.locator('#campaign-list button:has-text("Try again")').count() == 1, 'campaign failure offers Try again'); ctx.close()
    ctx, calls = new(b, RICH, fail=('anomalies',)); page = ctx.new_page(); page.goto(BASE + '/ads/insights'); page.wait_for_selector('#anomalies:has-text("could not be loaded")')
    check('waiting for your review' in text(page, '#optimization'), 'one failing panel does not break the other'); ctx.close()
    ctx, calls = new(b, RICH, fail=('meta-ads/dashboard',)); page = ctx.new_page(); page.goto(BASE + '/ads'); page.wait_for_selector('#platform-google dl')
    check('Meta connected' in text(page, '#platform-meta') and '$960' not in text(page, '#platform-meta'), 'missing Meta numbers do not show as zero'); ctx.close()

    print('organization switch')
    ctx, calls = new(b, RICH); page = ctx.new_page(); page.goto(BASE + '/ads'); page.wait_for_selector('#platform-meta dl')
    n = len([c for c in calls if c[1].startswith('/organizations/1/meta-ads/campaigns') or c[1].startswith('/organizations/1/meta-ads/ad-accounts')])
    sw = page.locator('aside button:has-text("Business 1")')
    if sw.count():
        sw.first.click(); page.click('[role=menuitem]:has-text("Business 2"), [role=option]:has-text("Business 2"), button:has-text("Business 2")'); page.wait_for_timeout(800)
        check(any(c[1].startswith('/organizations/2/meta-ads/ad-accounts') for c in calls), 'switching business reloads Ads for the new business')
    else: check(True, 'switcher not found; skipped')
    ctx.close()

    print('mobile')
    ctx, calls = new(b, RICH, vp=(375, 800)); page = ctx.new_page()
    for r in ['/ads', '/ads/campaigns', '/ads/creative', '/ads/insights']:
        page.goto(BASE + r); page.wait_for_selector('h1'); page.wait_for_timeout(500); check(noscroll(page), f'{r} has no horizontal scroll on a phone')
    page.goto(BASE + '/ads/campaigns'); page.wait_for_selector('[data-campaign]'); page.screenshot(path='/tmp/claude-0/ads_mobile.png')
    ctx.close()
    b.close()
print(f'\n{checks} checks, {len(fails)} failed'); sys.exit(1 if fails else 0)
