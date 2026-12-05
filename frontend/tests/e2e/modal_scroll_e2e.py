# Real-browser check that every popup form can be scrolled to its bottom on a small phone screen, so the submit button is always reachable.
# Run against `next start -p 3100` (API mocked). Usage: python3 tests/e2e/modal_scroll_e2e.py http://localhost:3100
import sys, json, re, time, datetime
from playwright.sync_api import sync_playwright
src = open(__file__.replace('modal_scroll_e2e.py', 'home_e2e.py')).read().split("with sync_playwright() as p:")[0]
sys.argv = sys.argv[:2] if len(sys.argv) > 1 else ['x']
exec(src)  # BASE, CORS, check, mock, noscroll, text, fails, checks

today = datetime.date.today()
def d(n): return (today + datetime.timedelta(days=n)).isoformat()
DATA = {
  'calendar-entries': {'entries': [{'id': 1, 'scheduledDate': d(0), 'platform': 'instagram', 'format': 'reel', 'topic': 'Spring launch teaser', 'hook': 'A hook', 'caption': 'A long caption ' * 30}]},
  'content-pillars': {'pillars': [{'id': 1, 'name': 'Education'}]},
  'products': {'products': []},
  'home-summary': {'summary': {'needsAttention': {}, 'goals': [], 'upcomingPosts': [], 'ads': None}},
}

# Is the bottom-most control of the open popup reachable? Scroll the popup body to its end, then check that the last button is fully inside both the popup and the screen.
def popup_reachable(page, label, last_button_text):
    panel = page.locator('[data-modal-panel]').first
    panel.wait_for(timeout=10000)
    vh = page.evaluate('window.innerHeight')
    box = panel.bounding_box()
    check(box['y'] >= -0.5 and box['y'] + box['height'] <= vh + 0.5, f'{label}: the popup fits on the screen (top {box["y"]:.0f}, bottom {box["y"]+box["height"]:.0f}, screen {vh})')
    body = page.locator('[data-modal-body]').first
    m = body.evaluate('e => ({client: e.clientHeight, scroll: e.scrollHeight, oy: getComputedStyle(e).overflowY})')
    check(m['oy'] in ('auto', 'scroll'), f'{label}: the popup body scrolls ({m["oy"]})')
    body.evaluate('e => { e.scrollTop = e.scrollHeight }'); page.wait_for_timeout(200)
    btn = page.locator('[data-modal-body] button, [data-modal-body] a').filter(has_text=re.compile(last_button_text)).last
    bb = btn.bounding_box()
    check(bb is not None and bb['y'] >= 0 and bb['y'] + bb['height'] <= vh + 0.5, f'{label}: "{last_button_text}" is on screen after scrolling to the end (bottom {bb and bb["y"]+bb["height"]:.0f} of {vh})')
    check(page.locator('[data-modal-panel] button[aria-label="Close"]').is_visible(), f'{label}: the close button stays visible while scrolled')
    # a real touch-style scroll, not just scrollTop
    body.evaluate('e => { e.scrollTop = 0 }'); page.mouse.move(box['x'] + box['width'] / 2, box['y'] + box['height'] / 2); page.mouse.wheel(0, 4000); page.wait_for_timeout(300)
    check(body.evaluate('e => e.scrollTop') > 0 or m['scroll'] <= m['client'], f'{label}: scrolling inside the popup moves it')
    check(noscroll(page), f'{label}: no sideways scroll')
    return m

with sync_playwright() as p:
    b = p.chromium.launch()
    for name, vp in (('small phone', {'width': 360, 'height': 480}), ('phone landscape', {'width': 640, 'height': 300}), ('desktop', {'width': 1280, 'height': 800})):
        print(name)
        ctx = b.new_context(viewport=vp, bypass_csp=True, has_touch=vp['width'] < 700); mock(ctx, DATA); page = ctx.new_page()
        page.goto(BASE + '/content-calendar'); page.wait_for_selector('h1:has-text("Content calendar")'); page.wait_for_timeout(800)
        # 1. Generate automatically
        page.click('button:has-text("Generate automatically")'); page.wait_for_selector('[data-modal-panel]')
        popup_reachable(page, f'{name}: Generate automatically', r'Generate|Create|Start')
        page.keyboard.press('Escape'); page.wait_for_timeout(300)
        # 2. Add to a date (the + button must also be visible without hover on a phone)
        add = page.locator('button[aria-label^="Add entry on"]').first
        if vp['width'] < 700: check(float(add.evaluate('e => getComputedStyle(e).opacity')) > 0.5, f'{name}: the + button on a day is visible without hovering')
        add.click(force=True); page.wait_for_selector('[data-modal-panel]')
        popup_reachable(page, f'{name}: Add to date', r'Add|Save|Create')
        page.keyboard.press('Escape'); page.wait_for_timeout(300)
        # 3. Entry details
        page.locator('div[draggable="true"]').first.click(); page.wait_for_selector('[data-modal-panel]')
        popup_reachable(page, f'{name}: Entry details', r'Close|Save|Delete|Generate|Schedule|Open|Edit|Remove')
        page.screenshot(path=f'/tmp/claude-0/modal_{name.replace(" ", "_")}.png')
        ctx.close()
    # the mobile navigation drawer and the attention panel also have to fit a short screen
    print('drawer and attention panel on a short screen')
    ctx = b.new_context(viewport={'width': 360, 'height': 420}, bypass_csp=True, has_touch=True); mock(ctx, DATA); page = ctx.new_page()
    page.goto(BASE + '/content-calendar'); page.wait_for_selector('h1:has-text("Content calendar")')
    page.click('button[aria-label="Open navigation"]'); page.wait_for_selector('#mobile-navigation'); page.wait_for_timeout(300)
    nav = page.locator('#mobile-navigation nav[aria-label="Main"]')
    check(nav.evaluate('e => getComputedStyle(e).overflowY') in ('auto', 'scroll'), 'the navigation list scrolls on a short screen')
    nb = page.locator('#mobile-navigation').bounding_box(); check(nb['y'] >= 0 and nb['y'] + nb['height'] <= 420.5, 'the drawer fits the screen')
    ctx.close(); b.close()
print(f'\n{checks} checks, {len(fails)} failed')
sys.exit(1 if fails else 0)
