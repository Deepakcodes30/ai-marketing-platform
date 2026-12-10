# Browser checks for the Content workspace (Step 4). Run against `next start -p 3100`; the API is mocked. Usage: python3 tests/e2e/content_e2e.py http://localhost:3100
import sys, json, re, time, datetime
from playwright.sync_api import sync_playwright
src = open(__file__.replace('content_e2e.py', 'home_e2e.py')).read().split("with sync_playwright() as p:")[0]
sys.argv = sys.argv[:2] if len(sys.argv) > 1 else ['x']
exec(src)  # BASE, CORS, check, mock, noscroll, text, fails, checks

today = datetime.date.today()
def d(n): return (today + datetime.timedelta(days=n)).isoformat()
def post(i, status, **kw): return {'id': i, 'platform': 'instagram', 'status': status, 'approvalStatus': 'pending', 'caption': f'Caption number {i}', 'socialAccount': {'accountName': 'brandig'}, 'createdAt': f'2026-10-0{i}T00:00:00Z', **kw}
POSTS = [post(1, 'draft'), post(2, 'draft', approvalStatus='approved'), post(3, 'failed', errorMessage='Token expired'),
         post(4, 'scheduled', approvalStatus='approved', scheduledAt='2026-10-20T10:00:00Z'), post(5, 'scheduled', approvalStatus='approved', scheduledAt='2026-10-12T10:00:00Z'),
         post(6, 'published', approvalStatus='approved', publishedAt='2026-09-01T10:00:00Z'), post(7, 'published', approvalStatus='approved', publishedAt='2026-09-20T10:00:00Z')]
RICH = {
  'social-posts': {'posts': POSTS},
  'calendar-entries': {'entries': [{'id': 1, 'scheduledDate': d(1), 'platform': 'instagram', 'format': 'reel', 'topic': 'Spring launch teaser'}, {'id': 2, 'scheduledDate': d(40), 'platform': 'facebook', 'format': 'post', 'topic': 'Far away'}]},
  'content-batches': {'batches': [{'id': 1, 'status': 'ready', 'requestedCount': 7, 'createdAt': '2026-10-05T00:00:00Z'}, {'id': 2, 'status': 'generating', 'requestedCount': 1, 'createdAt': '2026-10-08T00:00:00Z'}]},
  'home-summary': {'summary': {'needsAttention': {}, 'goals': [], 'upcomingPosts': [], 'ads': None}},
}
EMPTY = {'social-posts': {'posts': []}, 'calendar-entries': {'entries': []}, 'content-batches': {'batches': []}, 'home-summary': RICH['home-summary']}

def tabs(page): return [a.inner_text() for a in page.locator('main nav[aria-label="Content pages"] a').all()]
def cur(page): return page.locator('main nav[aria-label="Content pages"] a[aria-current="page"]').inner_text()

with sync_playwright() as p:
    b = p.chromium.launch()
    # ------------------------------------------------ rich overview
    print('overview with data')
    ctx = b.new_context(viewport={'width': 1280, 'height': 900}, bypass_csp=True); calls = mock(ctx, RICH); page = ctx.new_page()
    page.goto(BASE + '/content'); page.wait_for_selector('h1:has-text("Content")'); page.wait_for_selector('#needs-review li'); page.wait_for_timeout(500)
    check(tabs(page) == ['Overview', 'Calendar', 'Drafts', 'Scheduled', 'Published', 'Library', 'Content Pillars'], f'tabs: {tabs(page)}')
    check(cur(page) == 'Overview', 'Overview is the current tab')
    strip = text(page, 'section[aria-label="Content overview"]')
    check(all(w in strip for w in ['AWAITING APPROVAL', 'SCHEDULED', 'PUBLISHED', 'FAILED TO PUBLISH']) or all(w.lower() in strip.lower() for w in ['Awaiting approval', 'Scheduled', 'Published', 'Failed to publish']), 'four counts shown')
    nums = [page.locator('section[aria-label="Content overview"] a').nth(i).locator('p').nth(1).inner_text() for i in range(4)]
    check(nums == ['1', '2', '2', '1'], f'counts: {nums}')
    check(page.locator('a:has-text("Create content")').get_attribute('href') == '/content/create', 'Create content goes to Create')
    cs = page.locator('[data-header-link]'); check(cs.count() == 1 and cs.inner_text().strip() == 'Connect social accounts' and cs.get_attribute('href') == '/settings/accounts?view=social', 'a visible Connect social accounts button sits beside Create content')
    check(page.locator('[data-primary-action]').count() == 1, 'still exactly one primary action')
    rv = text(page, '#needs-review'); check('Caption number 1' in rv and 'Caption number 3' in rv and 'Token expired' in rv and 'Caption number 2' not in rv, 'review = pending draft + failed post only')
    check(page.locator('#needs-review button:has-text("Approve")').count() == 1 and page.locator('#needs-review button:has-text("Reject")').count() == 1, 'only the pending draft can be approved/rejected')
    cu = page.locator('#coming-up li'); check(cu.count() == 2 and 'Caption number 5' in cu.nth(0).inner_text() and cu.locator('button').count() == 0, 'coming up: soonest first, read-only')
    rp = page.locator('#recently-published li'); check(rp.count() == 2 and 'Caption number 7' in rp.nth(0).inner_text(), 'published: newest first')
    tw = text(page, '#this-week'); check('Spring launch teaser' in tw and 'Far away' not in tw, 'calendar shows the next 7 days only')
    bt = text(page, '#batches'); check('Generating 1 post' in bt and '7 posts ready to review' in bt, 'batches described')
    page.click('#needs-review button:has-text("Approve")'); page.wait_for_timeout(500)
    check(any(m == 'PATCH' and re.search(r'/organizations/1/social-posts/1/approve$', pth) for m, pth in calls), 'Approve calls the Scheduler endpoint for that post')
    page.click('#needs-review button:has-text("Reject")'); page.wait_for_timeout(500)
    check(any(m == 'PATCH' and re.search(r'/organizations/1/social-posts/1/reject$', pth) for m, pth in calls), 'Reject calls the Scheduler endpoint')
    check(noscroll(page), 'no horizontal scroll'); page.screenshot(path='/tmp/claude-0/content_desktop.png', full_page=True)
    # tab clicks
    for label, url, h1 in (('Drafts', '/content/drafts', 'Drafts'), ('Scheduled', '/content/scheduled', 'Scheduled'), ('Published', '/content/published', 'Published'), ('Calendar', '/content-calendar', 'Content calendar')):
        page.click(f'main nav[aria-label="Content pages"] a:text-is("{label}")'); page.wait_for_url('**' + url)
        page.wait_for_selector(f'main nav[aria-label="Content pages"] a[aria-current="page"]:text-is("{label}")', timeout=10000)
        check(cur(page) == label, f'{label} tab highlights itself')
        check(page.locator('aside nav a[aria-current="page"]').inner_text().strip().endswith('Content'), f'{label}: sidebar keeps Content highlighted')
    ctx.close()

    # ------------------------------------------------ the three tabs
    print('drafts / scheduled / published')
    ctx = b.new_context(viewport={'width': 1280, 'height': 900}, bypass_csp=True); mock(ctx, RICH); page = ctx.new_page()
    def rows(url):
        page.goto(BASE + url); page.wait_for_selector('#content-list li'); return [page.locator('#content-list li').nth(i).inner_text() for i in range(page.locator('#content-list li').count())]
    r = rows('/content/drafts'); check(len(r) == 3 and 'Caption number 1' in r[0] and 'awaiting approval' in r[0] and 'Caption number 3' in r[1] and 'Token expired' in r[1], 'drafts: pending first, then failed, then the rest')
    check(page.locator('#content-list button:has-text("Approve")').count() == 1, 'drafts: one approve button (pending only)')
    r = rows('/content/scheduled'); check(len(r) == 2 and 'Caption number 5' in r[0] and 'Caption number 4' in r[1], 'scheduled: soonest first')
    check(page.locator('#content-list a[href="/content/library?type=posts"]').count() == 2, 'scheduled: edit lives in the Library')
    r = rows('/content/published'); check(len(r) == 2 and 'Caption number 7' in r[0], 'published: newest first')
    check(page.locator('#content-list button').count() == 0 and page.locator('a[href="/content/library?type=past-posts"]').count() >= 1, 'published: read-only, points to Past posts')
    ctx.close()

    # ------------------------------------------------ empty
    print('empty workspace')
    ctx = b.new_context(viewport={'width': 1280, 'height': 900}, bypass_csp=True); mock(ctx, EMPTY); page = ctx.new_page()
    page.goto(BASE + '/content'); page.wait_for_selector('#needs-review'); page.wait_for_timeout(1200)
    for sel, want in (('#needs-review', 'Nothing is waiting on you.'), ('#coming-up', 'No posts are scheduled yet.'), ('#recently-published', 'Nothing has been published'), ('#this-week', 'Nothing is planned'), ('#batches', 'No batches yet')): check(want in text(page, sel), f'{sel}: {want}')
    check(text(page, 'section[aria-label="Content overview"]').count('0') >= 4, 'counts are real zeros')
    for u, want in (('/content/drafts', 'Nothing is waiting'), ('/content/scheduled', 'No posts are scheduled'), ('/content/published', 'Nothing has been published')):
        page.goto(BASE + u); page.wait_for_selector('#content-list'); page.wait_for_timeout(800); check(want in text(page, '#content-list'), f'{u} empty message')
    ctx.close()

    # ------------------------------------------------ failures are local
    print('a failing request stays local')
    ctx = b.new_context(viewport={'width': 1280, 'height': 900}, bypass_csp=True); calls = mock(ctx, RICH, fail=('calendar-entries', 'content-batches')); page = ctx.new_page()
    page.goto(BASE + '/content'); page.wait_for_selector('#needs-review li'); page.wait_for_timeout(2500)
    check('could not be loaded' in text(page, '#this-week') and 'could not be loaded' in text(page, '#batches'), 'failed blocks say so')
    check(page.locator('#needs-review li').count() == 2 and page.locator('#coming-up li').count() == 2, 'posts blocks unaffected')
    n = len([c for c in calls if c[1].endswith('/calendar-entries')]); page.click('#this-week >> text=Try again'); page.wait_for_timeout(800)
    check(len([c for c in calls if c[1].endswith('/calendar-entries')]) > n, '"Try again" re-requests')
    ctx.close()
    ctx = b.new_context(viewport={'width': 1280, 'height': 900}, bypass_csp=True); mock(ctx, RICH, fail=('social-posts',)); page = ctx.new_page()
    page.goto(BASE + '/content/drafts'); page.wait_for_selector('h1:has-text("Drafts")'); page.wait_for_selector('#content-list >> text=could not be loaded', timeout=15000)
    check(True, 'drafts shows a local error when posts fail'); ctx.close()

    # ------------------------------------------------ loading
    print('loading')
    ctx = b.new_context(viewport={'width': 1280, 'height': 900}, bypass_csp=True); mock(ctx, RICH, delay=('social-posts', 3)); page = ctx.new_page()
    page.goto(BASE + '/content', wait_until='commit')
    try: page.wait_for_selector('#needs-review [role=status]', timeout=8000); sk = True
    except Exception: sk = False
    check(sk, 'skeleton while loading'); page.wait_for_selector('#needs-review li', timeout=15000); ctx.close()

    # ------------------------------------------------ organization switch
    print('organization switch')
    ctx = b.new_context(viewport={'width': 1280, 'height': 900}, bypass_csp=True); calls = mock(ctx, RICH); page = ctx.new_page()
    page.goto(BASE + '/content'); page.wait_for_selector('#needs-review li'); calls.clear()
    page.click('aside button:has-text("Business 1")'); page.click('aside button:has-text("Business 2")'); page.wait_for_timeout(2000)
    after = [c[1] for c in calls]
    for k in ('social-posts', 'calendar-entries', 'content-batches'): check(f'/organizations/2/{k}' in after, f'after switching, {k} is read for organization 2')
    ctx.close()

    # ------------------------------------------------ mobile
    print('mobile')
    ctx = b.new_context(viewport={'width': 390, 'height': 800}, bypass_csp=True); mock(ctx, RICH); page = ctx.new_page()
    for u in ('/content', '/content/drafts', '/content/scheduled', '/content/published'):
        page.goto(BASE + u); page.wait_for_selector('h1'); page.wait_for_timeout(1000); check(noscroll(page), f'{u}: no horizontal scroll at 390px')
    page.goto(BASE + '/content'); page.wait_for_selector('#needs-review li'); page.screenshot(path='/tmp/claude-0/content_mobile.png', full_page=True)
    check(page.locator('a:has-text("Create content")').is_visible() and page.locator('[data-header-link]').is_visible(), 'Create content and Connect social accounts are visible on mobile'); check(noscroll(page), 'overview: no sideways scroll on mobile'); ctx.close()

    # ------------------------------------------------ old pages
    print('old content pages')
    ctx = b.new_context(viewport={'width': 1280, 'height': 900}, bypass_csp=True); mock(ctx, RICH); page = ctx.new_page()
    for route, kind in (('/scheduler', 'posts'), ('/past-posts', 'past-posts'), ('/hooks', 'hooks'), ('/captions', 'captions'), ('/scripts', 'scripts'), ('/creatives', 'images'), ('/carousels', 'carousels'), ('/videos', 'videos'), ('/content-batches', 'batches')):
        page.goto(BASE + route); page.wait_for_url(f'**/content/library?type={kind}', timeout=12000); page.wait_for_selector('#library-panel'); page.wait_for_timeout(600)
        check(page.locator('h1').first.inner_text() == 'Library' and page.locator('#library-panel').get_attribute('data-library-kind') == kind, f'{route} opens the Library on {kind}')
        check(page.locator('nav[aria-label="Library types"] a[aria-current="page"]').count() == 1 and page.locator('aside nav a[aria-current="page"]').inner_text().strip().endswith('Content'), f'{route}: one chip is current, and Content is highlighted')
    page.goto(BASE + '/content/library'); page.wait_for_selector('#library-panel'); check(page.locator('#library-panel').get_attribute('data-library-kind') == 'posts', 'no type opens Posts')
    page.goto(BASE + '/content/library?type=nope'); page.wait_for_selector('#library-panel'); check(page.locator('#library-panel').get_attribute('data-library-kind') == 'posts', 'an unknown type opens Posts')
    page.click('nav[aria-label="Library types"] a:has-text("Hooks")'); page.wait_for_url('**/content/library?type=hooks'); page.wait_for_selector('#library-panel[data-library-kind="hooks"]'); check(True, 'chips switch the panel')
    check(page.locator('[data-primary-action]').count() == 1, 'the Library has one primary action'); check(noscroll(page), 'no horizontal scroll')
    page.goto(BASE + '/content-calendar'); page.wait_for_selector('h1:has-text("Content calendar")'); check(True, 'Calendar tab still opens the Content calendar page')
    ctx.close(); b.close()
print(f'\n{checks} checks, {len(fails)} failed'); sys.exit(1 if fails else 0)
