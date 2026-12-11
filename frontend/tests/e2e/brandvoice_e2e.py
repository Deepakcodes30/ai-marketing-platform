# Real-browser check of the simplified Brand voice view: create in one click, approve a draft, three inputs up front, Fine-tune folded away, suggestions from results.
# Run against `next start -p 3100` (API mocked, with a small stateful fake for the brand-voice endpoints). Usage: python3 tests/e2e/brandvoice_e2e.py http://localhost:3100
import sys, json, re
from playwright.sync_api import sync_playwright
src = open(__file__.replace('brandvoice_e2e.py', 'home_e2e.py')).read().split("with sync_playwright() as p:")[0]
sys.argv = sys.argv[:2] if len(sys.argv) > 1 else ['x']
exec(src)  # BASE, CORS, check, mock, noscroll, text, fails, checks

DATA = {'home-summary': {'summary': {'needsAttention': {}, 'goals': [], 'upcomingPosts': [], 'ads': None}}, 'brand-setup': {'items': []}}
DRAFT = {'id': 1, 'status': 'draft', 'source': 'ai', 'tones': ['Warm', 'Witty'], 'wordsToUse': ['handmade'], 'wordsToAvoid': ['cheap'], 'neverRules': ['Never promise next-day delivery'],
         'sentenceStyle': 'Short and chatty', 'emotionalTone': 'Upbeat', 'formattingRules': [], 'alwaysRules': ['Mention care'], 'voiceSamples': None}
SUG = [{'learningId': 7, 'dimension': 'captionLength', 'value': 'short', 'title': 'Keep captions short', 'rule': 'Keep captions short (your short captions perform best)', 'evidence': 'Short captions get more saves'},
       {'learningId': 8, 'dimension': 'hookAngle', 'value': 'curiosity', 'title': 'Open with a curiosity hook', 'rule': 'x', 'evidence': 'Curiosity hooks work'}]

def fake_voice(ctx):
    st = {'profile': None, 'sug': list(SUG), 'calls': []}
    def ok(route, d): route.fulfill(status=200, content_type='application/json', body=json.dumps({'success': True, 'data': d}), headers=CORS)
    def h(route):
        req = route.request; path = re.sub(r'^.*?/api/v1', '', req.url.split('?')[0])
        if not re.search(r'/brand-voice', path): return route.fallback()
        if req.method == 'OPTIONS': return route.fulfill(status=204, headers={**CORS, 'access-control-allow-headers': '*', 'access-control-allow-methods': '*'})
        body = json.loads(req.post_data) if req.post_data else None
        st['calls'].append((req.method, re.sub(r'^/organizations/\d+', '', path), body))
        if path.endswith('/brand-voice/suggestions'): return ok(route, {'suggestions': st['sug'] if st['profile'] else []})
        m = re.search(r'/suggestions/(\d+)/(apply|dismiss)$', path)
        if m:
            st['sug'] = [s for s in st['sug'] if s['learningId'] != int(m.group(1))]
            if m.group(2) == 'apply': st['profile']['alwaysRules'] = st['profile']['alwaysRules'] + ['Keep captions short (your short captions perform best)']
            return ok(route, {'profile': st['profile']})
        if path.endswith('/generate'):
            st['profile'] = {**DRAFT, 'status': 'approved' if body and body.get('voiceSamples') else 'draft', 'voiceSamples': (body or {}).get('voiceSamples')}
            return ok(route, {'profile': st['profile']})
        if req.method == 'PUT': st['profile'] = {**(st['profile'] or DRAFT), **body}; return ok(route, {'profile': st['profile']})
        return ok(route, {'profile': st['profile']})
    ctx.route('**/api/v1/**/brand-voice**', h)
    return st

def last(st, method, suffix): return [c for c in st['calls'] if c[0] == method and c[1].endswith(suffix)][-1]

with sync_playwright() as p:
    b = p.chromium.launch()
    for name, vp in (('phone', {'width': 390, 'height': 760}), ('desktop', {'width': 1280, 'height': 900})):
        print(name)
        ctx = b.new_context(viewport=vp, bypass_csp=True, has_touch=vp['width'] < 700); mock(ctx, DATA); st = fake_voice(ctx); page = ctx.new_page(); errs = []; page.on('pageerror', lambda e: errs.append(str(e)))
        page.goto(BASE + '/settings?view=voice'); page.wait_for_selector('#voice-empty', timeout=20000); page.wait_for_selector('#create-voice', timeout=20000)
        check(page.locator('#voice-tones').count() == 0 and page.locator('#create-voice').is_visible(), f'{name}: with no voice there is one button, not a form')
        check(noscroll(page), f'{name}: empty state has no sideways scroll')
        page.click('#create-voice'); page.wait_for_selector('#voice-draft', timeout=10000)
        check(last(st, 'POST', '/brand-voice/generate')[2] in ({}, None), f'{name}: create sends nothing the person had to type')
        check(page.locator('#voice-draft:has-text("We drafted this")').is_visible(), f'{name}: the draft is announced with an approve button')
        # three inputs up front
        check(all(page.locator(s).is_visible() for s in ('#voice-tones', '#voice-never', '#voice-samples')), f'{name}: tone, never say and sounds-like-us are on screen')
        check(page.locator('#sentenceStyle').count() == 0 and page.locator('#emotionalTone').count() == 0, f'{name}: the AI-written fields are folded away')
        on = page.locator('button[data-tone][aria-pressed="true"]'); check(on.count() == 2, f'{name}: the drafted tones are selected (Warm, Witty)')
        page.click('button[data-tone="Bold"]'); check(page.locator('button[data-tone][aria-pressed="true"]').count() == 3, f'{name}: a third tone can be picked')
        others = page.locator('button[data-tone][aria-pressed="false"]'); check(all(others.nth(i).is_disabled() for i in range(others.count())), f'{name}: after three, the rest are disabled')
        page.click('button[data-tone="Warm"]'); check(page.locator('button[data-tone][aria-pressed="true"]').count() == 2 and not page.locator('button[data-tone="Calm"]').is_disabled(), f'{name}: removing one frees the others')
        page.click('button[data-tone="Warm"]')
        nv = page.locator('#voice-never'); check('cheap' in nv.inner_text() and 'Never promise next-day delivery' in nv.inner_text(), f'{name}: both old never-lists show as one')
        # fine-tune
        page.click('button:has-text("Fine-tune")'); page.wait_for_selector('#sentenceStyle'); check(page.locator('#sentenceStyle').input_value() == 'Short and chatty' and page.locator('text=Words to use').is_visible(), f'{name}: Fine-tune opens with the AI-written parts')
        # add a never word, approve
        page.fill('#voice-never input', 'free shipping'); page.keyboard.press('Enter')
        page.click('#approve-voice'); page.wait_for_selector('#voice-draft', state='detached', timeout=10000)
        put = last(st, 'PUT', '/brand-voice')[2]
        check(put['status'] == 'approved' and sorted(put['tones']) == ['Bold', 'Warm', 'Witty'] and 'free shipping' in put['wordsToAvoid'] and put['neverRules'] == ['Never promise next-day delivery'] and 'source' not in put and 'suggestionLog' not in put, f'{name}: "Looks good" saves everything, approved, never-say split back, nothing forbidden sent ({put["tones"]})')
        check(page.locator('text=Approved. The AI will write in this voice.').is_visible(), f'{name}: the person is told it is approved')
        # suggestions
        page.wait_for_selector('#voice-suggestions'); check(page.locator('[data-suggestion]').count() == 2, f'{name}: two suggestions from results are shown')
        page.locator('[data-suggestion-add]').first.click(); page.wait_for_function("document.querySelectorAll('[data-suggestion]').length === 1")
        check(any(c[0] == 'POST' and c[1].endswith('/suggestions/7/apply') for c in st['calls']), f'{name}: "Add to my voice" applies suggestion 7')
        page.locator('[data-suggestion-skip]').first.click(); page.wait_for_selector('#voice-suggestions', state='detached')
        check(any(c[0] == 'POST' and c[1].endswith('/suggestions/8/dismiss') for c in st['calls']), f'{name}: "Not now" dismisses suggestion 8')
        # samples
        btn = page.locator('#learn-style'); check(btn.is_disabled(), f'{name}: "Learn my style" waits for a real sample')
        page.fill('#voiceSamples', 'Monday mood: coffee first, plans later.'); check(not btn.is_disabled(), f'{name}: it unlocks with a sample')
        btn.click(); page.wait_for_selector('text=Done. The AI-written parts now follow'); gen = last(st, 'POST', '/brand-voice/generate')[2]
        check(gen == {'voiceSamples': 'Monday mood: coffee first, plans later.'}, f'{name}: only the sample posts are sent')
        # the whole thing fits the width, and the save button is reachable by scrolling the page
        check(noscroll(page), f'{name}: no sideways scroll'); sb = page.locator('button[type="submit"]:has-text("Save changes")'); sb.scroll_into_view_if_needed(); bb = sb.bounding_box()
        check(bb is not None and bb['y'] >= 0 and bb['y'] + bb['height'] <= vp['height'] + 0.5, f'{name}: the Save button can be scrolled into view')
        check(not page.get_by_text('Words to avoid').count() and not errs, f'{name}: no leftover old label, no page errors {errs[:1]}')
        page.screenshot(path=f'/tmp/claude-0/voice_{name}.png', full_page=True)
        ctx.close()
    b.close()
print(f'\n{checks} checks, {len(fails)} failed')
sys.exit(1 if fails else 0)
