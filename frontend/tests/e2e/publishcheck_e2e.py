# Browser checks for a post whose publishing had no clear answer (Content > Library > Posts). Run against `next start -p 3100`; the API is mocked.
# What matters: such a post cannot be published, edited or deleted from the list, says why, and the person can settle it with one click; an ordinary failed post still can be retried.
import sys, json, re, time
from playwright.sync_api import sync_playwright
src = open(__file__.replace('publishcheck_e2e.py', 'home_e2e.py')).read().split("with sync_playwright() as p:")[0]
sys.argv = sys.argv[:2] if len(sys.argv) > 1 else ['x']
exec(src)  # BASE, CORS, check, mock, noscroll, text, fails, checks

post = lambda i, **kw: dict({'id': i, 'platform': 'instagram', 'status': 'failed', 'approvalStatus': 'approved', 'caption': f'Post {i}', 'socialAccount': {'accountName': 'brandig'}, 'createdAt': '2026-10-01T00:00:00Z', 'needsPublishCheck': False}, **kw)
DATA = {'social-posts': {'posts': [
  post(1, needsPublishCheck=True, errorMessage='No answer from Instagram when publishing (timeout). It may or may not be posted.'),
  post(2, errorMessage='Meta says the image is too small'),
]}}

with sync_playwright() as p:
    b = p.chromium.launch()
    ctx = b.new_context(viewport={'width': 1280, 'height': 900}, bypass_csp=True); calls = mock(ctx, DATA); page = ctx.new_page(); errs = []; page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(BASE + '/content/library?type=posts'); page.wait_for_selector('#library-panel[data-library-kind="posts"]'); page.wait_for_timeout(1000)
    cards = page.locator('#library-panel [data-publish-check]')
    check(cards.count() == 1, 'only the post with an unknown outcome shows the check box')
    box = text(page, '#library-panel [data-publish-check]')
    check('could not confirm' in box and 'Instagram' in box and 'twice' in box, f'the box says what is unsure and why it waits ({box[:80]!r})')
    check(page.locator('#library-panel [data-publish-check] button:has-text("It is posted")').count() == 1 and page.locator('#library-panel [data-publish-check] button:has-text("It is not posted")').count() == 1, 'both answers are offered')
    check(page.locator('#library-panel button:has-text("Publish now")').count() == 1, 'Publish now exists once: for the ordinary failed post, not the unsure one')
    check(page.locator('#library-panel button:has-text("Delete")').count() == 1, 'the unsure post cannot be deleted from the list')
    check('No answer from Instagram' in text(page, '#library-panel'), 'the reason is shown')
    check(noscroll(page), 'no horizontal scroll')
    page.locator('#library-panel [data-publish-check] button:has-text("It is posted")').click(); page.wait_for_timeout(700)
    hit = [(m, pth) for m, pth in calls if m == 'POST' and re.search(r'/organizations/1/social-posts/1/resolve-publish$', pth)]
    check(len(hit) == 1, 'the answer goes to the resolve endpoint of that post')
    page.locator('#library-panel button:has-text("Publish now")').first.click(); page.wait_for_timeout(500)
    check(any(m == 'POST' and re.search(r'/social-posts/2/publish-now$', pth) for m, pth in calls), 'an ordinary failed post can still be published again')
    check(not errs, f'no page errors: {errs[:2]}'); ctx.close()
    ctx = b.new_context(viewport={'width': 390, 'height': 800}, bypass_csp=True); mock(ctx, DATA); page = ctx.new_page()
    page.goto(BASE + '/content/library?type=posts'); page.wait_for_selector('#library-panel'); page.wait_for_timeout(1000)
    check(noscroll(page) and page.locator('#library-panel [data-publish-check]').count() == 1, 'on a phone: the box fits'); ctx.close(); b.close()
print(f'\n{checks} checks, {len(fails)} failed'); sys.exit(1 if fails else 0)
