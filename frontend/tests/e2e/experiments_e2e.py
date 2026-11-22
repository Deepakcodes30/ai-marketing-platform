# Browser checks for Experiments under Analytics (Steps 16 and 27). Run against `next start -p 3100`; the API is mocked.
import sys, json, re
from playwright.sync_api import sync_playwright
src = open(__file__.replace('experiments_e2e.py', 'home_e2e.py')).read().split("with sync_playwright() as p:")[0]
sys.argv = sys.argv[:2] if len(sys.argv) > 1 else ['x']
exec(src)  # BASE, CORS, check, mock, noscroll, text, fails, checks

EXPS = [
  {'id': 1, 'name': 'Question hook test', 'platform': 'meta', 'dimension': 'hook', 'metric': 'ctr', 'status': 'running', 'hypothesis': 'Question hooks get more clicks.', 'plannedEnd': '2026-10-30', 'evaluation': {'summary': 'Not enough data yet.', 'variants': [], 'needs': [{'key': 'imp', 'label': 'Impressions', 'met': False, 'have': 500, 'need': 1000}]}},
  {'id': 2, 'name': 'CTA wording', 'platform': 'google', 'dimension': 'cta', 'metric': 'cvr', 'status': 'draft', 'hypothesis': 'Shorter CTA converts better.'},
  {'id': 3, 'name': 'Old offer test', 'platform': 'meta', 'dimension': 'offer', 'metric': 'ctr', 'status': 'concluded', 'outcome': 'winner', 'hypothesis': 'Discount wins.', 'winnerVariantId': 9, 'evaluation': {'summary': 'Discount won.', 'variants': [{'id': 9, 'label': 'A', 'value': 'discount', 'isControl': False, 'impressions': 2000, 'clicks': 100, 'conversions': 5, 'rate': 0.05}]}},
]
SUG = {'suggestions': [{'learningId': 7, 'platform': 'meta', 'dimension': 'hook', 'value': 'question', 'claim': 'Question hooks beat statements once.'}]}
def data(exps, sugg=SUG): return {'experiments': {'experiments': exps}, 'experiments/suggestions': sugg, 'meta-ads/campaigns': {'campaigns': []}, 'google-ads/campaigns': {'campaigns': []}}
def new(b, d, vp=(1280, 900), fail=()):
    ctx = b.new_context(viewport={'width': vp[0], 'height': vp[1]}, bypass_csp=True); calls = mock(ctx, d, fail=fail); return ctx, calls

with sync_playwright() as p:
    b = p.chromium.launch()
    print('Analytics → Experiments')
    ctx, calls = new(b, data(EXPS)); page = ctx.new_page(); errs = []; page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(BASE + '/analytics'); page.wait_for_selector('main nav[aria-label="Analytics pages"]')
    tabs = [x.inner_text() for x in page.locator('main nav[aria-label="Analytics pages"] a').all()]; check(tabs[-1] == 'Experiments' and len(tabs) == 7, f'tabs {tabs}')
    page.click('main nav[aria-label="Analytics pages"] a:has-text("Experiments")'); page.wait_for_url('**/analytics/experiments'); page.wait_for_selector('#experiment-open [class*=rounded-2xl]', timeout=8000)
    check(page.locator('main nav[aria-label="Analytics pages"] a[aria-current="page"]').inner_text() == 'Experiments', 'Experiments tab is current'); check(page.locator('aside nav a[aria-current="page"]').inner_text() == 'Analytics', 'sidebar highlights Analytics')
    check('Experiments' not in [x.inner_text() for x in page.locator('aside nav a').all()], 'not a sidebar item')
    o = text(page, '#experiment-open'); check('Question hook test' in o and 'CTA wording' in o and 'Old offer test' not in o, 'open experiments'); check('Old offer test' in text(page, '#experiment-done') and 'Winner found' in text(page, '#experiment-done'), 'finished experiments')
    check('Start experiment' in o and 'Check results now' in o and 'Stop without a result' in o, 'actions kept'); check('Impressions: 500 of 1,000' in o, 'running needs shown')
    check('Question hooks beat statements once.' in text(page, '#experiment-ideas'), 'ideas listed')
    check(all(m == 'GET' for m, pth in calls if pth.startswith('/organizations')), 'only reads on load')
    print('actions')
    page.click('#experiment-open >> text=Start experiment'); page.wait_for_timeout(600)
    check(any(m == 'POST' and pth == '/organizations/1/experiments/2/start' for m, pth in calls), 'Start uses the existing endpoint')
    page.click('#experiment-open >> text=Check results now'); page.wait_for_timeout(600); check(any(m == 'POST' and pth == '/organizations/1/experiments/1/evaluate' for m, pth in calls), 'Check results uses the existing endpoint')
    page.click('#experiment-ideas >> text=Test this'); page.wait_for_selector('form >> text=New experiment'); check('question' in page.locator('form input').nth(0).input_value() + page.locator('form textarea').input_value(), 'Test this seeds the form')
    check(page.locator('form button[type=submit]').is_disabled(), 'cannot create without two ads'); page.click('#experiment-new'); page.wait_for_timeout(200); check(page.locator('form').count() == 0, 'Close hides the form')
    check(noscroll(page), 'no horizontal scroll'); check(not errs, f'no page errors {errs[:2]}'); ctx.close()

    print('old address, More, links')
    ctx, calls = new(b, data(EXPS)); page = ctx.new_page(); page.goto(BASE + '/experiments'); page.wait_for_selector('#experiment-open [class*=rounded-2xl]', timeout=8000)
    check(page.locator('main nav[aria-label="Analytics pages"]').count() == 1 and 'Question hook test' in text(page, '#experiment-open'), '/experiments redirects into Analytics → Experiments'); check(page.url.endswith('/analytics/experiments'), f'and the address is the new one: {page.url}')
    page.goto(BASE + '/ads/experiments?x=1'); page.wait_for_url('**/analytics/experiments?x=1', timeout=10000); check(True, 'the Ads address redirects too, keeping its query')
    page.goto(BASE + '/ads'); page.wait_for_selector('main nav[aria-label="Ads pages"] button:has-text("More")'); page.click('main nav[aria-label="Ads pages"] button:has-text("More")')
    check('Experiments' not in page.locator('[role=menu]').inner_text() and 'Experiments' not in [x.inner_text() for x in page.locator('main nav[aria-label="Ads pages"] a').all()], 'Experiments is no longer anywhere in Ads'); page.keyboard.press('Escape')
    page.goto(BASE + '/analytics'); page.wait_for_selector('main nav[aria-label="Analytics pages"]'); check(page.locator('main nav[aria-label="Analytics pages"] button:has-text("More")').count() == 0 and page.locator('main nav[aria-label="Analytics pages"] a:has-text("Experiments")').count() == 1, 'Experiments is one tab in Analytics and is not duplicated anywhere')
    page.goto(BASE + '/insights'); page.wait_for_timeout(1500); ctx.close()

    print('empty, failure, org switch, phone')
    ctx, calls = new(b, data([], {'suggestions': []})); page = ctx.new_page(); page.goto(BASE + '/analytics/experiments'); page.wait_for_selector('text=No experiments yet'); check(page.locator('#experiment-ideas').count() == 0 and page.locator('#experiment-new').count() == 1, 'empty state'); ctx.close()
    ctx, calls = new(b, data(EXPS), fail=('experiments',)); page = ctx.new_page(); page.goto(BASE + '/analytics/experiments'); page.wait_for_selector('text=could not be loaded', timeout=8000); check(page.locator('#experiment-new').count() == 1, 'failed list: page still usable')
    n = len([c for c in calls if c[1].endswith('/experiments')]); page.click('text=Try again'); page.wait_for_timeout(800); check(len([c for c in calls if c[1].endswith('/experiments')]) > n, 'Try again re-requests'); ctx.close()
    ctx, calls = new(b, data(EXPS)); page = ctx.new_page(); page.goto(BASE + '/analytics/experiments'); page.wait_for_selector('#experiment-open [class*=rounded-2xl]'); sw = page.locator('aside button:has-text("Business 1")')
    if sw.count():
        sw.first.click(); page.click('[role=menuitem]:has-text("Business 2"), [role=option]:has-text("Business 2"), button:has-text("Business 2")'); page.wait_for_timeout(800); check(any(c[1].startswith('/organizations/2/experiments') for c in calls), 'switching business reloads experiments')
    ctx.close()
    ctx, calls = new(b, data(EXPS), vp=(375, 800)); page = ctx.new_page()
    for r in ['/ads', '/analytics/experiments', '/experiments', '/ads/experiments']:
        page.goto(BASE + r); page.wait_for_selector('h1'); page.wait_for_timeout(600); check(noscroll(page), f'{r} has no horizontal scroll on a phone')
    page.goto(BASE + '/analytics/experiments'); page.wait_for_selector('#experiment-open [class*=rounded-2xl]'); page.screenshot(path='/tmp/claude-0/exp_m.png', full_page=True); ctx.close()
    b.close()
print(f'\n{checks} checks, {len(fails)} failed'); sys.exit(1 if fails else 0)
