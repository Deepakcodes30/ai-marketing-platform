# Browser checks for AI Insights (Step 12). Run against `next start -p 3100`; the API is mocked.
import sys, json, re, time
from playwright.sync_api import sync_playwright
src = open(__file__.replace('insights_e2e.py', 'home_e2e.py')).read().split("with sync_playwright() as p:")[0]
sys.argv = sys.argv[:2] if len(sys.argv) > 1 else ['x']
exec(src)  # BASE, CORS, check, mock, noscroll, text, fails, checks

LEDGER = {'learnings': [
  {'id': 1, 'claim': 'Close-up product shots beat your average on CTR by 40%.', 'kind': 'WORKED', 'status': 'confirmed', 'platform': 'meta', 'observations': 3, 'lastObservedAt': '2026-09-20'},
  {'id': 2, 'claim': 'Question headlines did worse than your average.', 'kind': 'FAILED', 'status': 'supported', 'platform': 'google', 'observations': 2, 'lastObservedAt': '2026-09-25'},
  {'id': 3, 'claim': 'Seen only once idea', 'kind': 'WORKED', 'status': 'hypothesis', 'platform': 'meta'},
  {'id': 4, 'claim': 'Reversed lesson', 'kind': 'WORKED', 'status': 'contradicted', 'platform': 'meta'}]}
DNA = {'headline': 'Your last 88 days of content suggest educational carousels win.', 'loop': {'statement': 'Of 12 posts with final numbers, 7 beat their baseline.'},
  'recommendations': [{'type': 'lean_into', 'dimension': 'format', 'value': 'carousel', 'text': 'Lean into carousels', 'n': 6, 'versusRest': 2.1, 'steering': True}, {'type': 'avoid', 'dimension': 'hook', 'value': 'question', 'text': 'Go easier on question hooks', 'n': 3, 'versusRest': 0.5, 'steering': False}],
  'learnings': [{'id': 9, 'dimension': 'format', 'value': 'carousel', 'claim': 'Carousels earned 2.1x the saves of your other posts.', 'status': 'supported'}], 'analysis': {'postsMeasured': 12}}
SCORE = {'statements': ['Of 4 campaigns with a decided result, 3 beat their baseline.'], 'campaigns': {'assessed': 4, 'better': 3, 'similar': 1, 'worse': 0, 'pending': 0, 'inconclusive': 0}, 'assessments': []}
RICH = {'learning/ledger': LEDGER, 'learning/scorecard': SCORE, 'content-dna': DNA, 'learning/refresh': {'created': 0, 'replicated': 1, 'contradicted': 0, 'retired': 0, 'sources': {}}, 'learning/assess': {}, 'content-dna/refresh': {'sync': {'synced': 3}, 'errors': []}}
EMPTY = {'learning/ledger': {'learnings': []}, 'learning/scorecard': {'statements': [], 'campaigns': {}, 'assessments': []}, 'content-dna': {'headline': None, 'recommendations': [], 'learnings': [], 'analysis': {'postsMeasured': 0}}}

def new(b, data, vp=(1280, 900), fail=()):
    ctx = b.new_context(viewport={'width': vp[0], 'height': vp[1]}, bypass_csp=True)
    return ctx, mock(ctx, data, fail=fail)

with sync_playwright() as p:
    b = p.chromium.launch()
    print('with insights')
    ctx, calls = new(b, RICH); page = ctx.new_page(); errs = []; page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(BASE + '/insights'); page.wait_for_selector('[data-insight]')
    check(page.locator('h1').inner_text() == 'AI Insights', 'title is AI Insights')
    check(page.locator('main nav[aria-label="Analytics pages"] a[aria-current="page"]').inner_text() == 'AI Insights', 'it is a tab in Analytics')
    ids = [x.get_attribute('data-insight') for x in page.locator('[data-insight]').all()]; check(ids == ['ads:1', 'content:format:carousel', 'ads:2', 'content:hook:question'], f'four insights, trusted only, strongest first {ids}')
    t = text(page, '#working'); check('3 beat their baseline' in t and '7 beat their baseline' in t, 'is it working: both loops')
    first = page.locator('[data-insight="ads:1"]'); ft = first.inner_text().lower()
    check('ai learned' in ft and 'recommended action' in ft and 'use this in your next campaign' in ft and 'seen in 3 independent 30-day periods' in ft, 'AI learned + evidence + recommended action')
    check(first.locator('a').get_attribute('href').startswith('/ads/campaigns?view=drafts&platform=meta&goal='), 'worked ad insight opens Create campaign with a goal')
    c = page.locator('[data-insight="content:format:carousel"]'); check('Carousels earned 2.1x' in c.inner_text() and 'Lean into carousels' in c.inner_text() and c.locator('a').get_attribute('href') == '/content/create', 'content insight and its action')
    check(page.locator('[data-insight="ads:2"] a').count() == 0 and 'avoid' in page.locator('[data-insight="ads:2"]').inner_text().lower(), 'a failed lesson says avoid, no button')
    check('Reversed lesson' not in page.inner_text('main') and 'Seen only once idea' in text(page, '#ideas'), 'reversed is hidden; seen-once is only under Worth testing')
    check(page.locator('[data-idea] a').get_attribute('href') == '/analytics/experiments', 'idea points at Experiments')
    check('educational carousels win' in text(page, '#learned'), 'Content DNA headline')
    body_text = page.inner_text('main')
    check('Learning Loop' in body_text and body_text.count('Learning Loop') == 1, 'the technical name appears once, as a link to the evidence')
    check(page.locator('a[href="/insights?view=learning"]').count() >= 1 and page.locator('a[href="/insights?view=content-dna"]').count() >= 1, 'full evidence is one click away')
    check(all(m == 'GET' for m, pth in calls if 'learning' in pth or 'content-dna' in pth), 'reads only until updated')
    check(noscroll(page), 'no horizontal scroll'); page.screenshot(path='/tmp/claude-0/ins_page.png', full_page=True)
    check(not errs, f'no page errors {errs[:2]}')

    print('update')
    page.click('button:has-text("Update insights")'); page.wait_for_timeout(1200)
    posts = [pth for m, pth in calls if m == 'POST']
    check(any(x.endswith('/learning/refresh') for x in posts) and any(x.endswith('/learning/assess') for x in posts) and any(x.endswith('/content-dna/refresh') for x in posts), 'refreshes the ledger, assesses campaigns, reads content results')
    check(page.locator('#update-problem').count() == 0, 'no error on success'); ctx.close()
    ctx, calls = new(b, RICH, fail=('content-dna/refresh',)); page = ctx.new_page(); page.goto(BASE + '/insights'); page.wait_for_selector('[data-insight]'); page.click('button:has-text("Update insights")'); page.wait_for_selector('#update-problem')
    check('boom' in text(page, '#update-problem') and any(m == 'POST' and pth.endswith('/learning/refresh') for m, pth in calls), 'a failure is shown, and the other steps still ran'); check(page.locator('[data-insight]').count() == 4, 'what was shown stays'); ctx.close()

    print('empty, failures, home, org switch, old pages, mobile')
    ctx, calls = new(b, EMPTY); page = ctx.new_page(); page.goto(BASE + '/insights'); page.wait_for_selector('#learned:has-text("Nothing learned yet")')
    check(page.locator('[data-insight]').count() == 0 and page.locator('#ideas').count() == 0, 'nothing is made up'); page.wait_for_selector('#working:has-text("Nothing to judge yet")', timeout=8000); check('Nothing to judge yet' in text(page, '#working'), 'honest is-it-working'); ctx.close()
    ctx, calls = new(b, RICH, fail=('content-dna',)); page = ctx.new_page(); page.goto(BASE + '/insights'); page.wait_for_selector('[data-insight]')
    check(page.locator('[data-insight^="ads:"]').count() == 2 and page.locator('[data-insight^="content:"]').count() == 0, 'if Content DNA fails the ads insights still show'); ctx.close()
    ctx, calls = new(b, RICH, fail=('learning/ledger', 'content-dna')); page = ctx.new_page(); page.goto(BASE + '/insights'); page.wait_for_selector('#learned:has-text("could not be loaded")'); check(page.locator('#learned button:has-text("Try again")').count() == 1, 'both failing: error with Try again'); ctx.close()
    ctx, calls = new(b, {**RICH, 'home-summary': {'summary': {'needsAttention': {}, 'goals': [], 'upcomingPosts': [], 'ads': None}}}); page = ctx.new_page(); page.goto(BASE + '/dashboard'); page.wait_for_selector('#learned a:has-text("See all insights")')
    check(page.locator('#learned a:has-text("See all insights")').get_attribute('href') == '/insights', 'Home links to AI Insights'); page.click('#learned a:has-text("See all insights")'); page.wait_for_url('**/insights'); page.wait_for_selector('[data-insight]'); check(True, 'and it opens')
    sw = page.locator('aside button:has-text("Business 1")')
    if sw.count():
        sw.first.click(); page.click('[role=menuitem]:has-text("Business 2"), [role=option]:has-text("Business 2"), button:has-text("Business 2")'); page.wait_for_timeout(800)
        check(any(c[1].startswith('/organizations/2/learning/ledger') for c in calls), 'switching business reloads insights')
    page.goto(BASE + '/insights'); page.wait_for_selector('main nav[aria-label="Analytics pages"]'); labels = [x.inner_text() for x in page.locator('nav[aria-label="Insight views"] a').all()]; check(labels == ['Insights', 'Learning loop', 'Content DNA'], f'Learning loop and Content DNA are views of this page {labels}'); check(page.locator('main nav[aria-label="Analytics pages"] button:has-text("More")').count() == 0, 'nothing is left under More')
    for r, sel in [('/learning', '#insights-view[data-view="learning"]'), ('/content-dna', '#insights-view[data-view="content-dna"]')]:
        pg = ctx.new_page(); pg.goto(BASE + r); pg.wait_for_url(lambda u, s=sel: 'view=' + s.split('"')[1] in u, timeout=20000); check(True, f'{r} opens its view'); pg.close()
    ctx.close()
    ctx, calls = new(b, RICH, vp=(375, 800)); page = ctx.new_page(); page.goto(BASE + '/insights'); page.wait_for_selector('[data-insight]'); check(noscroll(page), 'no horizontal scroll on a phone'); page.screenshot(path='/tmp/claude-0/ins_mobile.png'); ctx.close()
    b.close()
print(f'\n{checks} checks, {len(fails)} failed'); sys.exit(1 if fails else 0)
