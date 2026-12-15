# Browser checks for Ads -> Creative (Step 11). Run against `next start -p 3100`; the API is mocked.
import sys, json, re, time
from playwright.sync_api import sync_playwright
src = open(__file__.replace('creative_e2e.py', 'home_e2e.py')).read().split("with sync_playwright() as p:")[0]
sys.argv = sys.argv[:2] if len(sys.argv) > 1 else ['x']
exec(src)  # BASE, CORS, check, mock, noscroll, text, fails, checks

META_REPORT = {'id': 1, 'adsAnalyzedCount': 7, 'createdAt': '2026-10-01T10:00:00Z', 'winningHook': 'pain', 'narrative': 'Pain hooks lead on your real numbers.',
  'supportingStats': {'hook': {'winner': 'pain', 'groups': [{'value': 'pain', 'count': 4, 'avgRoas': 3.2, 'avgCtr': 2}, {'value': 'story', 'count': 3, 'avgRoas': 1.4, 'avgCtr': 1}]},
                      'format': {'winner': 'closeup', 'groups': [{'value': 'closeup', 'count': 3, 'avgCtr': 2.4}]}, 'emotion': {'winner': None, 'groups': []}}}
G_REPORT = {'id': 2, 'adsAnalyzedCount': 5, 'winningHeadlineTheme': 'social_proof', 'narrative': 'Social proof wins.', 'supportingStats': {'headlineTheme': {'winner': {'value': 'social_proof', 'count': 3, 'avgCtr': 5}, 'groups': [{'value': 'social_proof', 'count': 3, 'avgCtr': 5}, {'value': 'direct_cta', 'count': 2, 'avgCtr': 2}]}}}
ROWS = {'rows': [{'adName': 'Close-up ad', 'campaignName': 'Spring', 'performance': {'roas': 3.1, 'ctr': 2.2, 'spend': 100}, 'attributes': {'hook': 'pain', 'format': 'closeup'}},
                 {'adName': 'Lifestyle ad', 'campaignName': 'Spring', 'performance': {'roas': 1.1, 'ctr': 1.0, 'spend': 80}, 'attributes': {'hook': 'story'}}, {'adName': 'No data', 'performance': None, 'attributes': {}}]}
G_ROWS = {'rows': [{'adName': 'Search ad', 'performance': {'roas': 2.0, 'ctr': 4.1}, 'attributes': {'headlineTheme': 'social_proof'}}]}
ACTIONS = {'actions': [{'id': 1, 'status': 'proposed', 'platform': 'meta', 'actionType': 'pause_ad', 'description': 'Pause the Lifestyle ad (spent 80 with no sales)'}, {'id': 2, 'status': 'proposed', 'platform': 'google', 'description': 'Raise the Brand Search budget'}, {'id': 3, 'status': 'executed', 'platform': 'meta', 'description': 'Old thing'}]}
HOME = {'summary': {'needsAttention': {'unanalyzedAdCount': 2}, 'goals': [], 'upcomingPosts': [], 'ads': None}}
RICH = {'creative-dna': {'reports': [META_REPORT]}, 'creative-intelligence/report': ROWS, 'google-ad-dna': {'reports': [G_REPORT]}, 'google-creative-intelligence/report': G_ROWS,
        'optimization/actions': ACTIONS, 'home-summary': HOME,
        'creative-intelligence/analyze-all': {'analyzedCount': 2}, 'creative-dna/generate': {'report': META_REPORT},
        'google-creative-intelligence/analyze-all': {'analyzed': 1, 'totalUnanalyzed': 1}, 'google-ad-dna/generate': {'report': G_REPORT}}
EMPTY = {'creative-dna': {'reports': []}, 'creative-intelligence/report': {'rows': []}, 'google-ad-dna': {'reports': []}, 'google-creative-intelligence/report': {'rows': []}, 'optimization/actions': {'actions': []}, 'home-summary': HOME}

def new(b, data, vp=(1280, 900), fail=()):
    ctx = b.new_context(viewport={'width': vp[0], 'height': vp[1]}, bypass_csp=True)
    return ctx, mock(ctx, data, fail=fail)

with sync_playwright() as p:
    b = p.chromium.launch()
    print('Meta, with results')
    ctx, calls = new(b, RICH); page = ctx.new_page(); errs = []; page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(BASE + '/ads/creative'); page.wait_for_selector('[data-finding]')
    check(page.locator('main nav[aria-label="Ads pages"] a[aria-current="page"]').inner_text() == 'Creative', 'Creative tab is current')
    f = [x.get_attribute('data-finding') for x in page.locator('[data-finding]').all()]; check(f == ['hook', 'format'], f'two findings, none for the attribute with no winner {f}')
    t = text(page, '#working'); check('Pain hooks are outperforming your other hooks' in t and 'Average ROAS 3.20x, against 1.40x for the rest' in t, 'finding with its evidence')
    check('Average CTR 2.40% across 3 ads' in t and 'Pain hooks lead on your real numbers.' in t, 'single-group evidence and the narrative')
    check('Based on 7 ads with real results' in text(page, '#report-line'), 'report line')
    check(page.locator('#working-title').inner_text() == 'What is working', 'section is called What is working')
    check(page.locator('#create-more h2').inner_text() == 'Create more like this', 'Create more like this block')
    href = page.locator('#create-more a:has-text("Create more like this")').get_attribute('href')
    check(href.startswith('/ads/campaigns?view=drafts&platform=meta&goal=Make+more+ads+like+my+best+performers'), f'it carries the goal {href}')
    check(page.locator('#best-ads [data-best-ad]').count() == 2 and 'Close-up ad' in text(page, '#best-ads'), 'two best ads, the one with no results is left out')
    check(page.locator('#best-ads [data-best-ad]').first.inner_text().startswith('Close-up ad') and 'ROAS 3.10x' in text(page, '#best-ads'), 'best first, with its numbers')
    check(page.locator('#to-approve [data-action]').count() == 1 and 'Pause the Lifestyle ad' in text(page, '#to-approve'), 'only this platform\'s proposed action')
    check(page.locator('#to-approve a:has-text("Review in Optimization")').get_attribute('href') == '/ads/campaigns?view=optimization', 'approval stays in Optimization')
    check(page.locator('#to-approve button').count() == 0, 'no approve/reject buttons here')
    check(page.locator('#creative-tools [data-card]').count() == 3 and '2 ads are ready to analyze' in text(page, '#creative-tools'), 'detail links remain, with notes')
    check(not any('google-ad-dna' in c[1] or 'google-creative-intelligence' in c[1] for c in calls), 'Google reports were not requested for Meta')
    check(all(m == 'GET' for m, pth in calls if 'creative' in pth or 'optimization' in pth), 'only reads so far')
    check(noscroll(page), 'no horizontal scroll'); page.screenshot(path='/tmp/claude-0/cr_meta.png', full_page=True)
    page.click('#create-more a:has-text("Create more like this")'); page.wait_for_selector('#goalDescription')
    page.wait_for_function("document.querySelector('#goalDescription').value.startsWith('Make more ads like my best performers')")
    check('hook: pain' in page.locator('#goalDescription').input_value(), 'the Create campaign goal is suggested, editable')
    page.fill('#goalDescription', 'My own words'); page.wait_for_timeout(300); check(page.locator('#goalDescription').input_value() == 'My own words', 'edits are kept')
    check(not errs, f'no page errors {errs[:2]}')

    print('Google')
    page.goto(BASE + '/ads/creative?platform=google'); page.wait_for_selector('[data-finding]')
    t = text(page, '#working'); check('Social proof headlines perform best' in t and 'Average CTR 5.00%, against 2.00% for the rest' in t, 'Google finding and evidence')
    check(page.locator('#best-ads [data-best-ad]').count() == 1 and 'Search ad' in text(page, '#best-ads'), 'Google best ads')
    check('Raise the Brand Search budget' in text(page, '#to-approve') and 'Pause the Lifestyle' not in text(page, '#to-approve'), 'Google proposed action only')
    check(page.locator('#create-more a:has-text("Create more like this")').get_attribute('href').startswith('/ads/campaigns?view=drafts&platform=google&goal='), 'Google create-more link')
    page.click('[role=tab]:has-text("Meta")'); page.wait_for_selector('[data-finding="hook"]'); check('platform=meta' in page.url, 'switch back to Meta')

    print('update button')
    n0 = len(calls); page.goto(BASE + '/ads/creative'); page.wait_for_selector('[data-finding]'); page.click('button:has-text("Update what is working")'); page.wait_for_timeout(900)
    posts = [pth for m, pth in calls if m == 'POST']
    check(any(x.endswith('/creative-intelligence/analyze-all') for x in posts) and any(x.endswith('/creative-dna/generate') for x in posts), 'analyzes new ads, then regenerates the report')
    ai = [i for i, (m, pth) in enumerate(calls) if m == 'POST' and pth.endswith('/analyze-all')]; di = [i for i, (m, pth) in enumerate(calls) if m == 'POST' and pth.endswith('/creative-dna/generate')]
    check(ai and di and ai[-1] < di[-1], 'in that order'); check(page.locator('#refresh-problem').count() == 0, 'no error shown on success')
    ctx.close()
    ctx, calls = new(b, RICH, fail=('creative-dna/generate',)); page = ctx.new_page(); page.goto(BASE + '/ads/creative'); page.wait_for_selector('[data-finding]'); page.click('button:has-text("Update what is working")'); page.wait_for_selector('#refresh-problem')
    check('boom' in text(page, '#refresh-problem') and page.locator('[data-finding]').count() == 2, 'a failed update says why and keeps what was shown'); ctx.close()
    ctx, calls = new(b, RICH, fail=('creative-intelligence/analyze-all',)); page = ctx.new_page(); page.goto(BASE + '/ads/creative'); page.wait_for_selector('[data-finding]'); page.click('button:has-text("Update what is working")'); page.wait_for_selector('#refresh-problem')
    check(not any(m == 'POST' and pth.endswith('/creative-dna/generate') for m, pth in calls), 'if analysis fails the report is not regenerated'); ctx.close()
    ctx, calls = new(b, RICH); page = ctx.new_page(); page.goto(BASE + '/ads/creative?platform=google'); page.wait_for_selector('[data-finding]'); page.click('button:has-text("Update what is working")'); page.wait_for_timeout(900)
    check(any(m == 'POST' and pth.endswith('/google-creative-intelligence/analyze-all') for m, pth in calls) and any(m == 'POST' and pth.endswith('/google-ad-dna/generate') for m, pth in calls), 'Google uses its own endpoints'); ctx.close()

    print('nothing learned yet, failures, org switch, mobile, old pages')
    ctx, calls = new(b, EMPTY); page = ctx.new_page(); page.goto(BASE + '/ads/creative'); page.wait_for_selector('#working:has-text("Nothing learned yet")')
    page.wait_for_selector('#best-ads:has-text("No ad has")'); page.wait_for_selector('#to-approve:has-text("No suggested")'); check(page.locator('#create-more').count() == 0, 'no Create more like this without findings'); check('No ad has real results yet' in text(page, '#best-ads') and 'No suggested changes' in text(page, '#to-approve'), 'honest empty blocks')
    check(page.locator('button:has-text("Update what is working")').count() == 1, 'the update button is still there'); ctx.close()
    ctx, calls = new(b, {**EMPTY, 'creative-intelligence/report': ROWS}); page = ctx.new_page(); page.goto(BASE + '/ads/creative'); page.wait_for_selector('#working:has-text("not enough real performance data")'); ctx.close()
    ctx, calls = new(b, RICH, fail=('creative-dna',)); page = ctx.new_page(); page.goto(BASE + '/ads/creative'); page.wait_for_selector('#working:has-text("could not be loaded")')
    check(page.locator('[data-best-ad]').count() == 2 and page.locator('[data-action]').count() == 1, 'one failing block does not take the others down'); check(page.locator('#working button:has-text("Try again")').count() == 1, 'Try again'); ctx.close()
    ctx, calls = new(b, RICH, fail=('optimization/actions',)); page = ctx.new_page(); page.goto(BASE + '/ads/creative'); page.wait_for_selector('#to-approve:has-text("could not be loaded")'); check(page.locator('[data-finding]').count() == 2, 'failed approvals block leaves findings'); ctx.close()
    ctx, calls = new(b, RICH); page = ctx.new_page(); page.goto(BASE + '/ads/creative'); page.wait_for_selector('[data-finding]')
    sw = page.locator('aside button:has-text("Business 1")')
    if sw.count():
        sw.first.click(); page.click('[role=menuitem]:has-text("Business 2"), [role=option]:has-text("Business 2"), button:has-text("Business 2")'); page.wait_for_timeout(800)
        check(any(c[1].startswith('/organizations/2/creative-dna') for c in calls), 'switching business reloads the reports for the new business')
    for r in ['/creative-dna', '/creative-intelligence', '/google-creative-intelligence', '/optimization']:
        pg = ctx.new_page(); resp = pg.goto(BASE + r); pg.wait_for_timeout(500); check(resp.status == 200 and 'could not be found' not in pg.inner_text('body'), f'{r} still resolves'); pg.close()
    ctx.close()
    ctx, calls = new(b, RICH, vp=(375, 800)); page = ctx.new_page(); page.goto(BASE + '/ads/creative'); page.wait_for_selector('[data-finding]'); check(noscroll(page), 'no horizontal scroll on a phone'); page.screenshot(path='/tmp/claude-0/cr_mobile.png'); ctx.close()
    b.close()
print(f'\n{checks} checks, {len(fails)} failed'); sys.exit(1 if fails else 0)
