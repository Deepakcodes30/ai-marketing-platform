# Browser checks for the Analytics views: Overview (Summary, All metrics, Health history) and AI Insights (Insights, Learning loop, Content DNA).
# Run against `next start -p 3100`; the API is mocked. Each view opens from its address, marks itself as the open chip, and keeps what its old page did.
import sys, json, re, time
from playwright.sync_api import sync_playwright
_here = __file__; __file__ = _here.replace('analyticsviews_e2e.py', 'analytics_e2e.py')
src = open(__file__).read().split("\nwith sync_playwright() as p:\n")[0]
exec(src); __file__ = _here  # BASE, check, mock, noscroll, text, fails, checks, RICH, EMPTY, new ...

HEALTH = {'scores': [{'id': 2, 'overallScore': 78, 'createdAt': '2026-10-05', 'contentScore': 90, 'adsScore': 55, 'conversionScore': None, 'retentionScore': 70, 'brandScore': 82, 'customerAcquisitionScore': None, 'supportingData': {'dimensionsIncludedInOverall': 4}}, {'id': 1, 'overallScore': 70, 'createdAt': '2026-09-28'}]}
SCORECARD = {'statements': ['Too early to tell whether the loop helps.'], 'campaigns': {'assessed': 0, 'better': 0, 'similar': 0, 'worse': 0, 'pending': 0, 'inconclusive': 0}, 'assessments': []}
DNA_FULL = {**DNA, 'analysis': {'postsCompared': 12, 'postsMeasured': 12, 'sufficientData': True, 'dimensions': {}}}
DATA = {**RICH, 'content-dna': DNA_FULL, 'health-scores': HEALTH, 'learning/scorecard': SCORECARD}

def chips(page, label): return [x.inner_text() for x in page.locator(f'nav[aria-label="{label}"] a').all()]
def current(page, label): return page.locator(f'nav[aria-label="{label}"] a[aria-current="page"]').inner_text()

with sync_playwright() as p:
    b = p.chromium.launch()
    ctx, calls = new(b, DATA); page = ctx.new_page(); errs = []; page.on('pageerror', lambda e: errs.append(str(e)))

    print('overview: three views')
    page.goto(BASE + '/analytics'); page.wait_for_selector('#overview-view[data-view="summary"] #overview-tiles')
    check(chips(page, 'Overview views') == ['Summary', 'All metrics', 'Health history'] and current(page, 'Overview views') == 'Summary', 'three chips, Summary open')
    check(page.locator('main nav[aria-label="Analytics pages"] a[aria-current="page"]').inner_text() == 'Overview' and page.locator('main nav[aria-label="Analytics pages"] button:has-text("More")').count() == 0, 'Overview is the open tab and there is no More')
    page.click('nav[aria-label="Overview views"] a:has-text("All metrics")'); page.wait_for_selector('#overview-view[data-view="metrics"]'); page.wait_for_selector('#overview-view:has-text("Marketing Dashboard")')
    check(current(page, 'Overview views') == 'All metrics' and 'view=metrics' in page.url, 'All metrics opens and is marked')
    check(page.locator('#overview-view button:has-text("Download")').count() == 1, 'the dashboard keeps its Download report button'); check(noscroll(page), 'All metrics: no horizontal scroll')
    check(page.locator('#overview-view button').filter(has_text=re.compile('^(All platforms|Meta Ads|Google Ads)$')).count() == 3, 'the dashboard keeps its platform tabs'); page.click('#overview-view button:has-text("Meta Ads")'); page.wait_for_timeout(600); check(page.locator('#overview-view:has-text("Marketing Dashboard")').count() == 1 and 'view=metrics' in page.url, 'choosing a platform stays on the same view')
    page.click('nav[aria-label="Overview views"] a:has-text("Health history")'); page.wait_for_selector('#overview-view[data-view="health"]'); page.wait_for_selector('#overview-view:has-text("Marketing Health Score")')
    check(current(page, 'Overview views') == 'Health history' and page.locator('#overview-view button:has-text("Recalculate now")').count() == 1, 'Health history opens with Recalculate now')
    check('78' in text(page, '#overview-view') and '70' in text(page, '#overview-view'), 'every past score is listed'); check(noscroll(page), 'Health history: no horizontal scroll')
    page.reload(); page.wait_for_selector('#overview-view[data-view="health"]'); check(current(page, 'Overview views') == 'Health history', 'a refresh keeps the view')
    page.goto(BASE + '/analytics?view=nonsense'); page.wait_for_selector('#overview-view[data-view="summary"]'); check(True, 'an unknown view opens the summary')

    print('ai insights: three views')
    page.goto(BASE + '/insights'); page.wait_for_selector('#insights-view[data-view="insights"] #learned')
    check(chips(page, 'Insight views') == ['Insights', 'Learning loop', 'Content DNA'] and current(page, 'Insight views') == 'Insights', 'three chips, Insights open')
    check(page.locator('button:has-text("Update insights")').count() == 1, 'the Update insights action is still on the page')
    page.click('nav[aria-label="Insight views"] a:has-text("Learning loop")'); page.wait_for_selector('#insights-view[data-view="learning"]'); page.wait_for_selector('#insights-view:has-text("Learning Loop")')
    check(current(page, 'Insight views') == 'Learning loop' and 'view=learning' in page.url, 'Learning loop opens and is marked'); check(noscroll(page), 'Learning loop: no horizontal scroll')
    page.click('nav[aria-label="Insight views"] a:has-text("Content DNA")'); page.wait_for_selector('#insights-view[data-view="content-dna"]'); page.wait_for_selector('#insights-view:has-text("Content DNA")')
    check(current(page, 'Insight views') == 'Content DNA' and page.locator('#insights-view button:has-text("Read results and learn")').count() == 1, 'Content DNA opens with its Read results and learn button'); check(noscroll(page), 'Content DNA: no horizontal scroll')
    page.click('nav[aria-label="Insight views"] a:has-text("Insights")'); page.wait_for_selector('#insights-view[data-view="insights"] #learned'); check(True, 'back to Insights')
    check(not errs, f'no page errors {errs[:2]}'); ctx.close()

    print('old addresses and saved links')
    ctx, calls = new(b, DATA); page = ctx.new_page()
    for old, sel in [('/marketing-dashboard', '#overview-view[data-view="metrics"]'), ('/health-score', '#overview-view[data-view="health"]'), ('/learning', '#insights-view[data-view="learning"]'), ('/content-dna', '#insights-view[data-view="content-dna"]')]:
        page.goto(BASE + old); page.wait_for_selector(sel, timeout=20000); check(True, f'{old} -> {page.url.split("3100")[1]}')
    page.goto(BASE + '/dashboard'); page.wait_for_selector('#health'); page.click('#health a:has-text("Why?")'); page.wait_for_url('**/analytics#health'); page.wait_for_selector('#health-why-toggle'); check(True, 'Home "Why?" still lands on the health block of Overview')
    ctx.close()

    print('empty and failing')
    ctx, calls = new(b, {**EMPTY, 'content-dna': {'headline': None, 'analysis': None, 'recommendations': [], 'learnings': []}, 'health-scores': {'scores': []}, 'learning/scorecard': SCORECARD}); page = ctx.new_page()
    page.goto(BASE + '/analytics?view=health'); page.wait_for_selector('#overview-view[data-view="health"]'); page.wait_for_timeout(600); check(len(page.locator('#overview-view').inner_text().strip()) > 20, 'Health history with no scores says something')
    page.goto(BASE + '/insights?view=content-dna'); page.wait_for_selector('#insights-view[data-view="content-dna"]'); page.wait_for_timeout(600); check(len(page.locator('#insights-view').inner_text().strip()) > 20, 'Content DNA with nothing measured says something'); ctx.close()

    print('phone')
    ctx, calls = new(b, DATA, vp=(375, 800)); page = ctx.new_page()
    for url, sel in [('/analytics', '#overview-view'), ('/analytics?view=metrics', '#overview-view[data-view="metrics"]'), ('/analytics?view=health', '#overview-view[data-view="health"]'), ('/insights?view=learning', '#insights-view[data-view="learning"]'), ('/insights?view=content-dna', '#insights-view[data-view="content-dna"]')]:
        page.goto(BASE + url); page.wait_for_selector(sel); page.wait_for_timeout(600); check(noscroll(page), f'{url} on a phone: no horizontal scroll')
    ctx.close(); b.close()
print(f'\n{checks} checks, {len(fails)} failed'); sys.exit(1 if fails else 0)
