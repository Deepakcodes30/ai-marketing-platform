# Counts the "boxes" on a page: elements that have a shadow, or a visible border together with a filled background. Used by density_e2e.py and for before/after numbers.
import sys, json, re
from playwright.sync_api import sync_playwright
src = open(__import__('os').path.join(__import__('os').path.dirname(__import__('os').path.abspath(__file__)), 'home_e2e.py')).read().split("with sync_playwright() as p:")[0]
sys.argv = sys.argv[:2] if len(sys.argv) > 1 else ['x']
exec(src)
PROBE = """() => { const main = document.querySelector('main') || document.body; let boxes = 0, shadows = 0, pills = 0, buttons = 0;
  for (const el of main.querySelectorAll('*')) { const cs = getComputedStyle(el); if (cs.display === 'none') continue; const r = el.getBoundingClientRect(); if (r.width < 24 || r.height < 16) continue;
    const bw = parseFloat(cs.borderTopWidth) + parseFloat(cs.borderBottomWidth) + parseFloat(cs.borderLeftWidth) + parseFloat(cs.borderRightWidth); const bg = cs.backgroundColor; const filled = bg !== 'rgba(0, 0, 0, 0)' && bg !== 'transparent';
    const shadow = cs.boxShadow !== 'none'; const rounded = parseFloat(cs.borderTopLeftRadius) >= 8;
    if (shadow && rounded) shadows++; if (rounded && ((bw > 0 && filled) || shadow || (filled && !['BUTTON','A','INPUT','SELECT','TEXTAREA'].includes(el.tagName) && r.height > 40))) boxes++;
    if (parseFloat(cs.borderTopLeftRadius) >= 999 && filled && r.height < 32 && el.tagName !== 'BUTTON') pills++; }
  return { boxes, shadows, pills }; }"""
def measure(page): return page.evaluate(PROBE)

# ---- the checks (run this file directly): boxes per page must stay low. Before Step 19 the same pages measured: Analytics Overview 10, Analytics Ads 13, Home 6,
# Strategy 4, Creative 4, Reports 3, AI Insights 2 (counted the same way, with rich data).
CAPS = {'/dashboard': 3, '/content': 2, '/content/strategy': 1, '/ads': 2, '/ads/campaigns': 2, '/ads/creative': 2, '/ads/insights': 2, '/analytics': 2, '/analytics/content': 2, '/analytics/ads': 2, '/analytics/audience': 2, '/analytics/reports': 2, '/insights': 1}
if True:
    if True:
        with sync_playwright() as p:
            b = p.chromium.launch(); ctx = b.new_context(viewport={'width': 1280, 'height': 900}, bypass_csp=True); mock(ctx, RICH); page = ctx.new_page()
            for r, cap in CAPS.items():
                page.goto(BASE + r); page.wait_for_selector('header[data-page-header]'); page.wait_for_timeout(900); m = measure(page)
                check(m['boxes'] <= cap, f'{r}: {m["boxes"]} boxes (cap {cap})'); check(m['shadows'] <= 1, f'{r}: {m["shadows"]} shadows'); check(m['pills'] <= 3, f'{r}: {m["pills"]} pills')
            page.goto(BASE + '/analytics'); page.wait_for_selector('#overview-tiles [data-tile]')
            t = page.locator('#overview-tiles [data-tile]').first; check(page.evaluate("(e) => getComputedStyle(e).boxShadow === 'none' && getComputedStyle(e).borderTopWidth === '0px'", t.element_handle()), 'a figure has no box of its own')
            check(page.locator('[data-deeper]').count() == 4 and page.evaluate("document.querySelector('[data-deeper]').getBoundingClientRect().height < 40"), '"Go deeper" is four one-line links')
            ctx.close(); ctx = b.new_context(viewport={'width': 375, 'height': 800}, bypass_csp=True); mock(ctx, RICH); page = ctx.new_page()
            for r in ['/analytics', '/analytics/ads', '/analytics/reports', '/insights', '/dashboard', '/ads', '/content/strategy']:
                page.goto(BASE + r); page.wait_for_selector('header[data-page-header]'); page.wait_for_timeout(700); check(noscroll(page), f'{r}: no horizontal scroll on a phone')
            page.goto(BASE + '/analytics'); page.wait_for_selector('#overview-tiles'); page.screenshot(path='/tmp/claude-0/density_m.png', full_page=True); b.close()
        print(f'\n{checks} checks, {len(fails)} failed'); sys.exit(1 if fails else 0)
