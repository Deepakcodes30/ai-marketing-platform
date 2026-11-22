# Browser checks for Content > Strategy & voice (Step 7). Run against `next start -p 3100`; the API is mocked.
import sys, json, re, time
from playwright.sync_api import sync_playwright
src = open(__file__.replace('strategy_e2e.py', 'home_e2e.py')).read().split("with sync_playwright() as p:")[0]
sys.argv = sys.argv[:2] if len(sys.argv) > 1 else ['x']
exec(src)

SET = {
  'strategy': {'current': {'id': 2, 'version': 2, 'section': 'content', 'marketing': None, 'content': {'frequency': '5 posts a week across Instagram and Facebook'}, 'contentVersion': 2, 'contentAt': '2026-09-15T12:00:00Z', 'createdAt': '2026-09-15T12:00:00Z'}, 'versions': [{'id': 2, 'version': 2, 'section': 'content', 'content': {'frequency': '5 posts a week across Instagram and Facebook'}}, {'id': 1, 'version': 1, 'section': 'content', 'content': {'frequency': 'old'}}]},
  'content-pillars': {'pillars': [{'id': i, 'name': n} for i, n in enumerate(['Education', 'Social proof', 'Behind the scenes', 'Offers', 'Community', 'Product tips', 'Seasonal'])]},
  'brand-voice': {'profile': {'emotionalTone': 'Warm and confident', 'sentenceStyle': 'Short and direct', 'wordsToUse': ['crafted', 'lasting'], 'wordsToAvoid': ['cheap'], 'alwaysRules': ['Use first person plural'], 'neverRules': ['No emojis in headlines'], 'formattingRules': []}},
  'home-summary': {'summary': {'needsAttention': {}, 'goals': [], 'upcomingPosts': [], 'ads': None}},
}
EMPTY = {'strategy': {'current': None, 'versions': []}, 'content-pillars': {'pillars': []}, 'brand-voice': {'profile': None}, 'home-summary': SET['home-summary']}
def new(b, data, vp=(1280, 900), fail=()):
    ctx = b.new_context(viewport={'width': vp[0], 'height': vp[1]}, bypass_csp=True); calls = mock(ctx, data, fail=fail); return ctx, calls
def tabs(page): return [a.inner_text() for a in page.locator('main nav[aria-label="Content pages"] a').all()]

with sync_playwright() as p:
    b = p.chromium.launch()
    print('everything set')
    ctx, calls = new(b, SET); page = ctx.new_page(); page.goto(BASE + '/content/strategy'); page.wait_for_selector('#readiness'); page.wait_for_selector('#voice li')
    check('All three are set' in text(page, '#readiness'), 'readiness says all set')
    check('Sep 1' in text(page, '#strategy') and '5 posts a week' in text(page, '#strategy') and 'automatically' in text(page, '#strategy'), 'strategy: latest date + frequency + how it is used')
    check('7 pillars' in text(page, '#pillars') and 'Education' in text(page, '#pillars') and '+1 more' in text(page, '#pillars') and 'Seasonal' not in text(page, '#pillars'), 'pillars: count, six names, +1 more')
    v = text(page, '#voice'); check('Warm and confident' in v and 'crafted, lasting' in v and 'cheap' in v and 'Rules: 2' in v, 'voice: tone, words, rule count')
    for sec, href, label in (('strategy', '/strategy#content', 'Open strategy'), ('pillars', '/content-pillars', 'Manage pillars'), ('voice', '/brand-voice', 'Edit voice')): check(page.locator(f'#{sec} a[href="{href}"]').inner_text() == label, f'{sec} links to its existing editor')
    check(page.locator('a[href="/settings?view=brain"]').count() == 1 and page.locator('a[href="/settings?view=personas"]').count() == 1, 'points to Business Brain and personas')
    check(page.locator('aside nav a[aria-current="page"]').inner_text().strip().endswith('Content'), 'sidebar highlights Content')
    check(page.locator('main nav[aria-label="Content pages"] a[aria-current="page"]').inner_text() == 'Strategy & voice', 'its tab is shown as current')
    check(not any(m not in ('GET', 'OPTIONS') and '/organizations/' in pth for m, pth in calls), 'the page only reads'); check(noscroll(page), 'no horizontal scroll'); page.screenshot(path='/tmp/claude-0/strategy_desktop.png', full_page=True)
    ctx.close()

    print('nothing set')
    ctx, calls = new(b, EMPTY); page = ctx.new_page(); page.goto(BASE + '/content/strategy'); page.wait_for_selector('#readiness'); page.wait_for_timeout(500)
    check('Not set up yet: Strategy, Pillars, Voice' in text(page, '#readiness'), 'readiness names what is missing')
    check(page.locator('#strategy a[href="/strategy#content"]').inner_text() == 'Create a strategy' and page.locator('#pillars a').inner_text() == 'Add pillars' and page.locator('#voice a').inner_text() == 'Set your voice', 'empty cards offer the right first step')
    check('No strategy yet' in text(page, '#strategy') and 'No pillars yet' in text(page, '#pillars') and 'No voice set yet' in text(page, '#voice'), 'honest empty messages'); ctx.close()

    print('partial failure')
    ctx, calls = new(b, SET, fail=('content-pillars',)); page = ctx.new_page(); page.goto(BASE + '/content/strategy'); page.wait_for_selector('#voice li'); page.wait_for_timeout(2500)
    check('could not be loaded' in text(page, '#pillars') and '5 posts a week' in text(page, '#strategy') and 'Warm and confident' in text(page, '#voice'), 'one failing card does not blank the others')
    check(page.locator('#readiness').count() == 0, 'no readiness claim while a part is unknown')
    n = len([c for c in calls if c[1].endswith('/content-pillars')]); page.click('#pillars >> text=Try again'); page.wait_for_timeout(800); check(len([c for c in calls if c[1].endswith('/content-pillars')]) > n, '"Try again" re-requests'); ctx.close()

    print('navigation: behind Content')
    ctx, calls = new(b, SET); page = ctx.new_page(); page.goto(BASE + '/content'); page.wait_for_selector('main nav[aria-label="Content pages"]')
    check(tabs(page) == ['Overview', 'Calendar', 'Drafts', 'Scheduled', 'Published', 'Library'], 'the six content tabs are unchanged (Create is a button, not a tab)')
    page.click('main nav[aria-label="Content pages"] button:has-text("More")'); more = page.locator('[role=menu] a').all_inner_texts()
    check(all(x in more for x in ['Strategy & voice', 'Content Pillars', 'Brand Voice']), f'they are under More: {more}')
    page.click('[role=menu] a:has-text("Strategy & voice")'); page.wait_for_url('**/content/strategy'); page.wait_for_selector('#readiness')
    page.click('#pillars a'); page.wait_for_url('**/content-pillars'); page.wait_for_selector('h1:has-text("Content pillars")', timeout=10000)
    check(page.locator('aside nav a[aria-current="page"]').inner_text().strip().endswith('Content'), 'the pillars page now highlights Content')
    check(page.locator('main nav[aria-label="Content pages"] a[aria-current="page"]').inner_text() == 'Content Pillars', 'and shows Content Pillars as the current page')
    page.goto(BASE + '/settings-check') if False else None
    page.goto(BASE + '/settings?view=personas'); page.wait_for_selector('main nav[aria-label="Settings pages"]', timeout=15000); page.click('main nav[aria-label="Settings pages"] button:has-text("More")'); sm = page.locator('[role=menu] a').all_inner_texts()
    check(not any(x in sm for x in ['Brand Voice', 'Content Strategy', 'Content Pillars']), f'Settings no longer lists them: {sm}'); check(page.locator('nav[aria-label="Brand views"] a:text-is("Business Brain")').count() == 1 and page.locator('nav[aria-label="Brand views"] a:text-is("Personas")').count() == 1, 'Settings still has Business Brain and Personas, as views')
    page.keyboard.press('Escape')
    sb = [a.inner_text().strip() for a in page.locator('aside nav[aria-label="Main"] a').all()]; check(len(sb) == 6, f'the sidebar is still six rows: {sb}')
    page.goto(BASE + '/content/create'); page.wait_for_selector('a[href="/content/strategy"]'); check(True, 'Create links to Strategy & voice'); ctx.close()

    print('old routes still open their own page')
    ctx, calls = new(b, SET); page = ctx.new_page()
    for route, h1 in (('/content-strategy', 'Strategy'), ('/content-pillars', 'Content pillars'), ('/brand-voice', 'Brand voice')):
        page.goto(BASE + route); ok = True
        try: page.wait_for_selector(f'h1:has-text("{h1}")', timeout=10000)
        except Exception: ok = False
        check(ok, f'{route} still opens a page'); check(page.locator('aside nav a[aria-current="page"]').inner_text().strip().endswith('Home' if route == '/content-strategy' else 'Content'), f'{route} highlights its section')
    page.goto(BASE + '/content-pillars/new'); page.wait_for_timeout(1500); check('could not be found' not in page.locator('body').inner_text(), '/content-pillars/new still resolves'); ctx.close()

    print('mobile')
    ctx, calls = new(b, SET, vp=(390, 800)); page = ctx.new_page(); page.goto(BASE + '/content/strategy'); page.wait_for_selector('#voice li'); check(noscroll(page), 'no horizontal scroll at 390px'); page.screenshot(path='/tmp/claude-0/strategy_mobile.png', full_page=True); ctx.close()
    b.close()
print(f'\n{checks} checks, {len(fails)} failed'); sys.exit(1 if fails else 0)
