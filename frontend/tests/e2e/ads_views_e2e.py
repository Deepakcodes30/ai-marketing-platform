# Browser checks for the Ads views: Campaigns (Meta | Google | Optimization; Running, Manage, Plans, Drafts per platform), Creative (Summary, Ad copy, Ad analysis, Creative DNA), Insights (Summary, Search intelligence).
# Run against `next start -p 3100`; the API is mocked. Each view must open from its address, mark itself as the open chip, keep the platform, and survive a refresh.
import sys, json, re, time
from playwright.sync_api import sync_playwright
src = open(__file__.replace('ads_views_e2e.py', 'ads_e2e.py')).read().split("\nwith sync_playwright() as p:\n")[0]
_here = __file__; __file__ = _here.replace('ads_views_e2e.py', 'ads_e2e.py'); exec(src); __file__ = _here  # BASE, check, mock, noscroll, text, fails, checks, RICH, EMPTY, new ...

def chips(page, label): return [x.inner_text() for x in page.locator(f'nav[aria-label="{label}"] a').all()]
def current(page, label): return page.locator(f'nav[aria-label="{label}"] a[aria-current="page"]').inner_text()

with sync_playwright() as p:
    b = p.chromium.launch()
    ctx, calls = new(b, RICH); page = ctx.new_page(); errs = []; page.on('pageerror', lambda e: errs.append(str(e)))

    print('campaigns: Meta | Google | Optimization on top; Running, Manage, Plans, Drafts for the chosen platform only')
    def scope(page): return [x.inner_text() for x in page.locator('nav[aria-label="Campaign scope"] a').all()]
    def scope_now(page): return page.locator('nav[aria-label="Campaign scope"] a[aria-current="page"]').inner_text()
    page.goto(BASE + '/ads/campaigns'); page.wait_for_selector('#campaign-view[data-view="running"]')
    check(scope(page) == ['Meta', 'Google', 'Optimization'] and scope_now(page) == 'Meta', f'top row {scope(page)}, Meta open')
    check(chips(page, 'Campaign views') == ['Running', 'Manage', 'Plans', 'Drafts'], f'four chips under a platform {chips(page, "Campaign views")}')
    check(current(page, 'Campaign views') == 'Running', 'Running opens first'); check(page.locator('main nav[aria-label="Ads pages"] a[aria-current="page"]').inner_text() == 'Campaigns', 'Campaigns is the open tab')
    for label, view, qs in [('Manage', 'manage', 'view=manage&platform=meta'), ('Plans', 'plans', 'view=plans&platform=meta'), ('Drafts', 'drafts', 'view=drafts&platform=meta'), ('Running', 'running', 'view=running&platform=meta')]:
        page.click(f'nav[aria-label="Campaign views"] a:has-text("{label}")'); page.wait_for_selector(f'#campaign-view[data-view="{view}"]')
        check(current(page, 'Campaign views') == label and qs in page.url, f'{label}: chip is marked and the address says {qs}')
        page.wait_for_timeout(500); check(len(page.locator(f'#campaign-view[data-view="{view}"]').inner_text().strip()) > 20, f'{label}: the view has content'); check(noscroll(page), f'{label}: no horizontal scroll')
    # Optimization sits beside the platforms: no platform, no view chips
    page.click('nav[aria-label="Campaign scope"] a:has-text("Optimization")'); page.wait_for_selector('#campaign-view[data-view="optimization"]'); page.wait_for_timeout(500)
    check(scope_now(page) == 'Optimization' and 'view=optimization' in page.url and 'platform=' not in page.url, 'Optimization is its own top-level choice and carries no platform')
    check(page.locator('nav[aria-label="Campaign views"]').count() == 0, 'Optimization shows no Meta/Google view chips'); check(len(page.locator('#campaign-view').inner_text().strip()) > 20, 'Optimization has content'); check(noscroll(page), 'Optimization: no horizontal scroll')
    page.click('nav[aria-label="Campaign scope"] a:has-text("Google")'); page.wait_for_selector('#campaign-view[data-view="running"][data-platform="google"]')
    check(scope_now(page) == 'Google' and 'platform=google' in page.url and chips(page, 'Campaign views') == ['Running', 'Manage', 'Plans', 'Drafts'], 'leaving Optimization for Google lands on Google Running')
    page.goto(BASE + '/ads/campaigns?view=manage&platform=google'); page.wait_for_selector('#campaign-view[data-view="manage"]')
    check(current(page, 'Campaign views') == 'Manage' and scope_now(page) == 'Google', 'Google management opens with Google selected')
    page.reload(); page.wait_for_selector('#campaign-view[data-view="manage"]'); check(current(page, 'Campaign views') == 'Manage' and 'platform=google' in page.url, 'a refresh keeps the view and the platform')
    page.click('nav[aria-label="Campaign views"] a:has-text("Running")'); page.wait_for_selector('#campaign-view[data-view="running"]'); check('platform=google' in page.url, 'switching view keeps the platform')
    # Plans and Drafts: only the chosen platform, and the same view stays open when the platform changes
    for plat, other in (('meta', 'google'), ('google', 'meta')):
        PL, OT = plat.capitalize(), other.capitalize()
        page.goto(BASE + f'/ads/campaigns?view=plans&platform={plat}'); page.wait_for_selector(f'#campaign-view[data-view="plans"][data-platform="{plat}"]'); page.wait_for_timeout(500)
        body = page.locator('#campaign-view').inner_text()
        check(f'{PL} campaign plans' in body and f'No {PL} plans generated yet' in body and f'No {OT} plans' not in body, f'Plans under {PL} show {PL} plans only')
        check(page.locator('#campaign-view button:text-is("Meta")').count() == 0 and page.locator('#campaign-view button:text-is("Google")').count() == 0, f'Plans under {PL} has no second Meta | Google switch')
        page.goto(BASE + f'/ads/campaigns?view=drafts&platform={plat}'); page.wait_for_selector(f'#campaign-view[data-view="drafts"][data-platform="{plat}"]'); page.wait_for_timeout(700)
        body = page.locator('#campaign-view').inner_text()
        check(f'{PL} campaign drafts' in body and f'No {OT} campaign drafts' not in body, f'Drafts under {PL} show {PL} drafts only')
        check(page.locator('#campaign-view button:text-is("Meta")').count() == 0 and page.locator('#campaign-view button:text-is("Google")').count() == 0, f'Drafts under {PL} has no second Meta | Google switch')
    page.goto(BASE + '/ads/campaigns?view=plans&platform=meta'); page.wait_for_selector('#campaign-view[data-view="plans"]')
    page.click('nav[aria-label="Campaign scope"] a:has-text("Google")'); page.wait_for_selector('#campaign-view[data-view="plans"][data-platform="google"]'); check('view=plans' in page.url and 'platform=google' in page.url, 'moving Meta -> Google keeps Plans open')
    page.goto(BASE + '/ads/campaigns?view=nonsense'); page.wait_for_selector('#campaign-view[data-view="running"]'); check(True, 'an unknown view opens Running')

    print('creative: four views, two only for Meta')
    page.goto(BASE + '/ads/creative'); page.wait_for_selector('#creative-view[data-view="summary"]')
    check(chips(page, 'Creative views') == ['Summary', 'Ad copy', 'Ad analysis', 'Creative DNA'], f'Meta chips {chips(page, "Creative views")}')
    for label, view in [('Ad copy', 'copy'), ('Ad analysis', 'analysis'), ('Creative DNA', 'dna'), ('Summary', 'summary')]:
        page.click(f'nav[aria-label="Creative views"] a:has-text("{label}")'); page.wait_for_selector(f'#creative-view[data-view="{view}"]'); check(current(page, 'Creative views') == label and f'view={view}' in page.url, f'{label} opens and is marked')
        page.wait_for_timeout(400); check(noscroll(page), f'{label}: no horizontal scroll')
    page.click('[role=tab]:has-text("Google")'); page.wait_for_selector('nav[aria-label="Creative views"] a:has-text("Ad analysis")'); page.wait_for_function('document.querySelectorAll(\'nav[aria-label="Creative views"] a\').length === 2')
    check(chips(page, 'Creative views') == ['Summary', 'Ad analysis'], f'Google has two chips {chips(page, "Creative views")}')
    page.goto(BASE + '/ads/creative?view=dna&platform=google'); page.wait_for_selector('#creative-view[data-view="summary"]'); check(True, 'a Meta-only view asked for on Google falls back to the summary')
    page.goto(BASE + '/ads/creative?view=analysis&platform=google'); page.wait_for_selector('#creative-view[data-view="analysis"]'); page.wait_for_timeout(400); check(len(page.locator('#creative-view').inner_text().strip()) > 20, 'Google ad analysis has content')

    print('insights: search intelligence is Google only')
    page.goto(BASE + '/ads/insights'); page.wait_for_selector('#insights-view[data-view="summary"]'); check(chips(page, 'Insight views') == ['Summary'], f'Meta has one chip {chips(page, "Insight views")}')
    page.click('[role=tab]:has-text("Google")'); page.wait_for_selector('nav[aria-label="Insight views"] a:has-text("Search intelligence")'); page.click('nav[aria-label="Insight views"] a:has-text("Search intelligence")')
    page.wait_for_selector('#insights-view[data-view="search"]'); page.wait_for_timeout(400); check(current(page, 'Insight views') == 'Search intelligence' and 'platform=google' in page.url, 'Search intelligence opens for Google')
    page.goto(BASE + '/ads/insights?view=search&platform=meta'); page.wait_for_selector('#insights-view[data-view="summary"]'); check(True, 'Search intelligence asked for on Meta opens the summary')
    check(not errs, f'no page errors {errs[:2]}'); ctx.close()

    print('old addresses and saved links')
    ctx, calls = new(b, RICH); page = ctx.new_page()
    for old, sel in [('/meta-ads', '#campaign-view[data-view="manage"]'), ('/google-ads', '#campaign-view[data-view="manage"]'), ('/campaign-planner', '#campaign-view[data-view="plans"]'), ('/optimization', '#campaign-view[data-view="optimization"]'), ('/ad-copy', '#creative-view[data-view="copy"]'), ('/creative-dna', '#creative-view[data-view="dna"]'), ('/creative-intelligence', '#creative-view[data-view="analysis"]'), ('/google-creative-intelligence', '#creative-view[data-view="analysis"]'), ('/google-intelligence', '#insights-view[data-view="search"]')]:
        page.goto(BASE + old); page.wait_for_selector(sel, timeout=20000); check(True, f'{old} -> {page.url.split("3100")[1]}')
    page.goto(BASE + '/campaign-builder?platform=google&plan=9&account=2'); page.wait_for_selector('#campaign-view[data-view="drafts"]'); check('plan=9' in page.url and 'account=2' in page.url and 'platform=google' in page.url, 'a saved builder link keeps its plan and account')
    check(page.locator('main nav[aria-label="Ads pages"] a[aria-current="page"]').inner_text() == 'Campaigns', 'the Ads bar shows Campaigns as the open tab'); ctx.close()

    print('phone')
    ctx, calls = new(b, RICH, vp=(375, 800)); page = ctx.new_page()
    for url, sel in [('/ads/campaigns', '#campaign-view'), ('/ads/campaigns?view=plans', '#campaign-view[data-view="plans"]'), ('/ads/campaigns?view=optimization', '#campaign-view[data-view="optimization"]'), ('/ads/creative', '#creative-view'), ('/ads/insights?view=search&platform=google', '#insights-view[data-view="search"]')]:
        page.goto(BASE + url); page.wait_for_selector(sel); page.wait_for_timeout(500); check(noscroll(page), f'{url} on a phone: no horizontal scroll')
    ctx.close(); b.close()
print(f'\n{checks} checks, {len(fails)} failed'); sys.exit(1 if fails else 0)
