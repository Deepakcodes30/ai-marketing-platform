# Browser checks for Content > Library (Part B). Run against `next start -p 3100`; the API is mocked. Usage: python3 tests/e2e/library_e2e.py http://localhost:3100
# What matters: everything saved on the old pages is still listed and still editable/deletable from its Library panel.
import sys, json, re, time
from playwright.sync_api import sync_playwright
src = open(__file__.replace('library_e2e.py', 'home_e2e.py')).read().split("with sync_playwright() as p:")[0]
sys.argv = sys.argv[:2] if len(sys.argv) > 1 else ['x']
exec(src)  # BASE, CORS, check, mock, noscroll, text, fails, checks

DATA = {
  'hooks': {'hooks': [{'id': 1, 'hookType': 'curiosity', 'text': 'What if one bag lasted a decade?', 'topic': 'Backpacks'}, {'id': 2, 'hookType': 'pain', 'text': 'Tired of bags that fall apart?', 'topic': 'Backpacks'}]},
  'captions': {'captions': [{'id': 1, 'platform': 'instagram', 'text': 'Meet the backpack that lasts.', 'hashtags': ['bags']}]},
  'scripts': {'scripts': [{'id': 1, 'scriptType': 'reels', 'title': 'Brand story', 'hook': 'Stop scrolling', 'scenes': [{'visual': 'Close-up', 'voiceover': 'Built to last', 'duration': '3-9s'}], 'cta': 'Shop now'}]},
  'carousels': {'carousels': [{'id': 1, 'topic': 'Why premium backpacks are worth it', 'status': 'completed', 'frames': []}]},
  'videos': {'videos': [{'id': 1, 'status': 'completed', 'title': 'Brand film'}]},
  'creatives': {'creatives': []},
  'content-batches': {'batches': [{'id': 1, 'status': 'ready', 'requestedCount': 7, 'createdAt': '2026-10-05T00:00:00Z'}]},
  'content-memory/external-posts': {'posts': [{'id': 1, 'platform': 'instagram', 'text': 'An old launch post', 'postedAt': '2026-01-02T00:00:00Z'}]},
  'social-posts': {'posts': [{'id': 1, 'platform': 'instagram', 'status': 'draft', 'approvalStatus': 'pending', 'caption': 'A draft post', 'socialAccount': {'accountName': 'brandig'}, 'createdAt': '2026-10-01T00:00:00Z'}]},
}

with sync_playwright() as p:
    b = p.chromium.launch()
    ctx = b.new_context(viewport={'width': 1280, 'height': 900}, bypass_csp=True); calls = mock(ctx, DATA); page = ctx.new_page(); errs = []; page.on('pageerror', lambda e: errs.append(str(e)))
    def open_kind(k):
        page.goto(BASE + f'/content/library?type={k}'); page.wait_for_selector(f'#library-panel[data-library-kind="{k}"]'); page.wait_for_timeout(900)
        return text(page, '#library-panel')
    t = open_kind('hooks'); check('What if one bag lasted a decade?' in t and 'Tired of bags that fall apart?' in t and 'Your hook library' in t, f'hooks: saved hooks listed ({t[:80]!r})')
    check(page.locator('#library-panel button:has-text("Edit")').count() == 2 and page.locator('#library-panel button:has-text("Delete")').count() == 2, 'hooks: each saved hook can be edited and deleted')
    check(page.locator('#library-panel #topic').count() == 1 and page.locator('#library-panel button:has-text("Generate hooks")').count() == 1, 'hooks: the generator is still there')
    page.locator('#library-panel button:has-text("Delete")').first.click(); page.wait_for_timeout(600); check(any(m == 'DELETE' and re.search(r'/organizations/1/hooks/1$', pth) for m, pth in calls), 'hooks: delete reaches the same endpoint as before')
    t = open_kind('captions'); check('Meet the backpack that lasts.' in t and 'Your caption library' in t, 'captions: saved captions listed')
    t = open_kind('scripts'); check('Brand story' in t or 'Stop scrolling' in t, 'scripts: saved scripts listed'); check('Your script library' in t, 'scripts: library heading')
    t = open_kind('carousels'); check('Why premium backpacks are worth it' in t and 'Your carousels' in t, 'carousels: saved carousels listed')
    t = open_kind('videos'); check('Your videos' in t, 'videos: panel with saved videos')
    t = open_kind('images'); check('Your creative library' in t, 'images: panel renders')
    t = open_kind('batches'); check('Generate real, complete posts' in t, f'batches: the batch generator is here ({t[:60]!r})')
    check(page.locator('#batch-video-note').count() == 1 and 'charged for the video as well' in page.locator('#batch-video-note').inner_text(), 'batches: the cost area says a real video is charged on top')
    t = open_kind('past-posts'); check('An old launch post' in t, 'past posts: saved posts listed')
    t = open_kind('posts'); check('Your posts' in t and 'A draft post' in t, 'posts: the scheduler list is here')
    check(page.locator('#library-panel button:has-text("Approve")').count() >= 1, 'posts: a post awaiting approval can be approved here')
    for k in ('hooks', 'posts', 'past-posts'):
        open_kind(k); check(noscroll(page), f'{k}: no horizontal scroll')
    check(not errs, f'no page errors: {errs[:2]}'); ctx.close()
    ctx = b.new_context(viewport={'width': 390, 'height': 800}, bypass_csp=True); mock(ctx, DATA); page = ctx.new_page()
    page.goto(BASE + '/content/library?type=hooks'); page.wait_for_selector('#library-panel'); page.wait_for_timeout(900); check(noscroll(page), 'Library on a phone: no horizontal scroll')
    check(page.locator('nav[aria-label="Library types"]').bounding_box()['width'] <= 390, 'the type chips wrap instead of overflowing'); ctx.close(); b.close()
print(f'\n{checks} checks, {len(fails)} failed'); sys.exit(1 if fails else 0)
