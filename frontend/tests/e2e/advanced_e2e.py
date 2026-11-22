# Browser checks for Advanced tools (Step 26). Run against `next start -p 3100`; the API is mocked.
import sys, json, re
from playwright.sync_api import sync_playwright
src = open(__file__.replace('advanced_e2e.py', 'home_e2e.py')).read().split("with sync_playwright() as p:")[0]
sys.argv = sys.argv[:2] if len(sys.argv) > 1 else ['x']
exec(src)  # BASE, CORS, check, mock, noscroll, text, fails, checks, RICH, EMPTY

with sync_playwright() as p:
    b = p.chromium.launch()
    ctx = b.new_context(viewport={'width': 1280, 'height': 900}, bypass_csp=True); calls = mock(ctx, RICH); page = ctx.new_page(); errs = []; page.on('pageerror', lambda e: errs.append(str(e)))
    print('where it is, and where it is not')
    page.goto(BASE + '/dashboard'); page.wait_for_selector('aside nav[aria-label="Main"]')
    side = page.locator('aside nav[aria-label="Main"] a').all_inner_texts(); check(len(side) == 6 and not any('Advanced' in s for s in side), f'sidebar still has six rows and no Advanced tools: {side}')
    page.goto(BASE + '/settings'); page.wait_for_selector('main nav[aria-label="Settings pages"]')
    tabs = page.locator('main nav[aria-label="Settings pages"] a').all_inner_texts(); check(len(tabs) == 5 and not any('Advanced' in t for t in tabs), f'not a Settings tab: {tabs}')
    page.click('main nav[aria-label="Settings pages"] button:has-text("More")'); check(page.locator('[role=menu] a[href="/settings/advanced"]').count() == 1, 'it is under Settings → More'); page.click('[role=menu] a[href="/settings/advanced"]'); page.wait_for_url('**/settings/advanced')
    print('the directory')
    page.wait_for_selector('[data-tool]'); check(text(page, 'h1') == 'Advanced tools', 'title'); check('never need these' in text(page, 'main'), 'says normal people do not need it')
    groups = [g.get_attribute('aria-label') for g in page.locator('main section[aria-label]').all()]; check(groups == ['Experiments and optimization', 'Detailed intelligence', 'Campaign planning tools', 'Research', 'Diagnostics'], f'groups {groups}')
    tools = [t.get_attribute('data-tool') for t in page.locator('[data-tool]').all()]; check(len(tools) == 17 and len(set(tools)) == 17, f'17 tools, each once: {len(tools)}')
    check('Automated Optimization' in text(page, '[data-tool="/ads/campaigns?view=optimization"]') and 'AI Campaign Planner' in text(page, '[data-tool="/ads/campaigns?view=plans"]'), 'labels match the rest of the app')
    check(page.locator('main section[aria-label] button').count() == 0, 'nothing runs from here: links only'); check(noscroll(page), 'no horizontal scroll')
    print('every link opens its page')
    for t in tools:
        resp = page.goto(BASE + t); page.wait_for_timeout(700)
        check(resp.status == 200 and page.url.endswith(t.split('&')[0] if False else t) and 'could not be found' not in page.inner_text('body'), f'{t} opens, not redirected')
    page.goto(BASE + '/settings/advanced'); page.wait_for_selector('[data-tool]'); page.click('[data-tool="/insights?view=content-dna"] a'); page.wait_for_url('**/insights?view=content-dna'); check(True, 'a row click navigates'); page.go_back(); page.wait_for_selector('[data-tool]'); check(True, 'Back returns to the directory')
    print('their old places are now views inside Ads')
    page.goto(BASE + '/ads'); page.wait_for_selector('main nav[aria-label="Ads pages"] button:has-text("More")'); page.click('main nav[aria-label="Ads pages"] button:has-text("More")'); more = page.locator('[role=menu] a').all_inner_texts(); check(more == ['Create campaign'], f'Ads More holds only Create campaign {more}')
    check(not errs, f'no page errors {errs[:2]}'); ctx.close()
    ctx = b.new_context(viewport={'width': 375, 'height': 800}, bypass_csp=True); mock(ctx, RICH); page = ctx.new_page(); page.goto(BASE + '/settings/advanced'); page.wait_for_selector('[data-tool]'); page.wait_for_timeout(400); check(noscroll(page), 'phone: no horizontal scroll'); ctx.close(); b.close()
print(f'\n{checks} checks, {len(fails)} failed'); sys.exit(1 if fails else 0)
