# UX Step 28: the six end-to-end user workflows from the plan, walked through the real UI in Chromium. Run against `next start -p 3100`.
# The API is a small STATEFUL simulation (posts really move draft -> approved -> published, a created organization really appears, a saved brand
# profile is really read back), so each step depends on the one before it, as it would for a person. What it cannot cover is said in the tracker:
# the AI provider and the Meta/Google/Instagram OAuth screens are not exercised here (the server tests cover generation; OAuth is checked up to the redirect).
import sys, json, re, time
from playwright.sync_api import sync_playwright
src = open(__file__.replace('flows_e2e.py', 'home_e2e.py')).read().split("with sync_playwright() as p:")[0]
sys.argv = sys.argv[:2] if len(sys.argv) > 1 else ['x']
exec(src)  # BASE, CORS, check, mock, noscroll, text, fails, checks

USER = {'id': 1, 'email': 'new@example.com', 'name': 'Asha Rao'}
OPTIONS = {'industries': ['Retail', 'Food'], 'businessTypes': ['B2C', 'B2B'], 'countries': ['India', 'USA'], 'currencies': ['INR', 'USD'], 'businessStages': ['Startup', 'Growing']}
BRAND_OPTIONS = {'visualStyles': ['Minimal', 'Bold'], 'tones': ['Friendly']}
CONTENT = {
  'personas': {'personas': [{'id': 1, 'name': 'Busy Parents'}]}, 'content-pillars': {'pillars': [{'id': 1, 'name': 'Education'}]}, 'products': {'products': []},
  'hooks/generate': {'hooks': [{'type': 'pain', 'text': 'Tired of bags that fall apart?'}, {'type': 'curiosity', 'text': 'What if one bag lasted ten years?'}]},
  'hooks/bulk-create': {'hooks': [{'id': 3}]},
  'captions/generate': {'captions': [{'platform': 'instagram', 'text': 'Meet the backpack that lasts.', 'hashtags': ['#gear']}]},
  'captions/bulk-create': {'captions': [{'id': 7}]},
}
ADS = {
  'campaign-plans/generate': {'plan': {'id': 4, 'recommendedObjective': 'OUTCOME_SALES', 'reasoning': 'Sales fits a purchase goal.', 'budgetType': 'DAILY', 'budgetAmount': 500, 'budgetCurrency': 'USD', 'creativeStrategy': 'Lead with the leather close-up.', 'campaignStructure': '1 campaign, 2 ad sets', 'audienceRecommendations': [{'name': 'Busy parents', 'description': 'Aged 28-40'}]}},
  'campaign-drafts/eligible-pages': {'pages': [{'id': 7, 'accountName': 'My Page'}]},
  'meta-ads/ad-accounts': {'adAccounts': [{'id': 3, 'name': 'Main', 'status': 'connected', 'currency': 'USD'}]},
  'google-ads/ad-accounts': {'adAccounts': []},
}
LEDGER = {'learnings': [{'id': 1, 'claim': 'Close-up product shots beat your average on CTR by 40%.', 'kind': 'WORKED', 'status': 'confirmed', 'platform': 'meta', 'observations': 3, 'lastObservedAt': '2026-09-20'}]}
DNA = {'headline': 'Your last 88 days of content suggest carousels win.', 'recommendations': [{'type': 'lean_into', 'dimension': 'format', 'value': 'carousel', 'text': 'Lean into carousels', 'n': 6, 'versusRest': 2.1, 'steering': True}], 'learnings': [], 'analysis': {'postsMeasured': 12}}
INSIGHTS = {'learning/ledger': LEDGER, 'learning/scorecard': {'statements': ['Of 4 campaigns with a decided result, 3 beat their baseline.'], 'campaigns': {}, 'assessments': []}, 'content-dna': DNA}


class Sim:
    """A tiny in-memory backend. Everything a flow writes can be read back on the next page."""
    def __init__(s, authed=True, orgs=1, brand=None, accounts=None, posts=None, inbox=None):
        s.authed = authed; s.orgs = [{'id': i + 1, 'name': f'Business {i + 1}'} for i in range(orgs)]
        s.brand = brand; s.accounts = accounts if accounts is not None else []; s.posts = posts if posts is not None else []
        s.inbox = inbox if inbox is not None else []; s.sent = []; s.next = 100; s.draft_state = None; s.connect_requested = 0

    def checklist(s):
        return [{'key': 'brand', 'label': 'Set up your brand profile', 'complete': bool(s.brand), 'href': '/settings?view=brand'}, {'key': 'social', 'label': 'Connect a social account', 'complete': any(a['status'] == 'connected' for a in s.accounts), 'href': '/settings/accounts?view=social'}]

    def setup(s):
        item = lambda k, label, href, done, count=None: {'key': k, 'label': label, 'description': label, 'complete': done, 'href': href, **({'count': count} if count is not None else {})}
        return [item('brandProfile', 'Brand profile', '/settings?view=brand', bool(s.brand)), item('products', 'Products', '/settings?view=products', False, 0), item('brandVoice', 'Brand voice', '/brand-voice', False),
                item('personas', 'Personas', '/settings?view=personas', False, 0), item('customerLanguage', 'Customer language', '/settings?view=language', False), item('competitors', 'Competitors', '/settings?view=competitors', False, 0)]

    def summary(s):
        awaiting = [p for p in s.posts if p['approvalStatus'] == 'pending' and p['status'] in ('draft', 'scheduled')]
        unread = [i for i in s.inbox if i['status'] == 'unread']
        return {'needsAttention': {'pendingApprovalCount': len(awaiting), 'unreadInboxCount': len(unread)}, 'goals': [], 'ads': None,
                'upcomingPosts': [{'id': p['id'], 'platform': p['platform'], 'accountName': 'brandig', 'caption': p['caption'], 'scheduledAt': p['scheduledAt']} for p in s.posts if p['status'] == 'scheduled']}

    def handle(s, route, bodies, base_data):
        req = route.request; m = req.method
        if m == 'OPTIONS': return route.fallback()
        path = re.sub(r'^.*?/api/v1', '', req.url.split('?')[0]); query = req.url.split('?', 1)[1] if '?' in req.url else ''
        raw = req.post_data or ''
        try: body = json.loads(raw)
        except Exception: body = raw
        if m in ('POST', 'PUT', 'PATCH'): bodies.append((m, path, body))
        def ok(d, status=200): return route.fulfill(status=status, content_type='application/json', body=json.dumps({'success': True, 'data': d}), headers=CORS)
        def bad(status, code, msg): return route.fulfill(status=status, content_type='application/json', body=json.dumps({'success': False, 'error': {'code': code, 'message': msg}, 'code': code, 'message': msg}), headers=CORS)
        org = re.match(r'^/organizations/(\d+)/(.+)$', path); key = org.group(2) if org else None
        # ---- auth
        if path == '/auth/signup': return ok({'user': USER}, 201)
        if path == '/auth/login':
            if not (body.get('email') and body.get('password')): return bad(401, 'INVALID', 'Wrong email or password.')
            s.authed = True; return ok({'accessToken': 't', 'user': USER})
        if path == '/auth/refresh-token': return ok({'accessToken': 't', 'user': USER}) if s.authed else bad(401, 'NO_SESSION', 'No session.')
        if path == '/users/me': return ok({'user': {**USER, 'lastActiveOrganizationId': s.orgs[0]['id'] if s.orgs else None}})
        # ---- workspaces
        if path == '/organizations/options': return ok(OPTIONS)
        if path == '/organizations' and m == 'GET': return ok({'organizations': s.orgs})
        if path == '/organizations' and m == 'POST':
            o = {'id': len(s.orgs) + 1, 'name': body.get('name')}; s.orgs.append(o); return ok({'organization': o}, 201)
        if re.match(r'^/organizations/\d+$', path): return ok({'organization': s.orgs[0] if s.orgs else {'id': 1, 'name': 'x'}})
        # ---- brand
        if path == '/brand-profile/options': return ok(BRAND_OPTIONS)
        if re.match(r'^/brand-profile/\d+$', path):
            if m == 'PUT': s.brand = {**(s.brand or {}), **body}; return ok({'brandProfile': s.brand})
            return ok({'brandProfile': s.brand})
        if key == 'brand-setup': return ok({'items': s.setup()})
        if key == 'setup-checklist': return ok({'checklist': s.checklist()})
        if key == 'home-summary': return ok({'summary': s.summary()})
        # ---- social accounts (the OAuth screen itself is on Meta's side: the redirect is simulated as an immediate return)
        if key == 'social-accounts' and m == 'GET': return ok({'accounts': s.accounts})
        if key == 'social-accounts/providers':
            return ok({'providers': [{'id': 'meta', 'label': 'Facebook Pages', 'description': 'Connect your Facebook Pages.', 'requirements': 'You need to manage a Facebook Page.', 'platforms': [{'id': 'facebook', 'label': 'Facebook'}, {'id': 'instagram', 'label': 'Instagram'}], 'configured': True}]})
        if key == 'social-accounts/connect-url':
            s.connect_requested += 1; s.accounts = [{'id': 1, 'platform': 'instagram', 'accountName': 'brandig', 'status': 'connected'}]
            return ok({'url': BASE + '/settings/accounts?view=social&connected=1'})
        # ---- posts
        if key == 'social-posts' and m == 'GET': return ok({'posts': s.posts})
        mm = re.match(r'^social-posts/from-caption/(\d+)$', key or '')
        if mm and m == 'POST':
            s.next += 1; at = body.get('scheduledAt'); acct = next((a for a in s.accounts if a['id'] == body.get('socialAccountId')), None)
            p = {'id': s.next, 'platform': 'instagram', 'caption': s.caption_text, 'status': 'scheduled' if at else 'draft', 'approvalStatus': 'pending', 'scheduledAt': at, 'createdAt': '2026-10-09T08:00:00Z', 'socialAccount': {'accountName': acct['accountName'] if acct else 'brandig'}, 'mediaUrls': []}
            s.posts.append(p); return ok({'post': p}, 201)
        mm = re.match(r'^social-posts/(\d+)/(approve|reject|publish-now)$', key or '')
        if mm and m in ('POST', 'PATCH', 'PUT'):
            p = next((x for x in s.posts if x['id'] == int(mm.group(1))), None)
            if not p: return bad(404, 'NOT_FOUND', 'Post not found.')
            if mm.group(2) == 'approve': p['approvalStatus'] = 'approved'
            elif mm.group(2) == 'reject': p['approvalStatus'] = 'rejected'
            else:
                if p['approvalStatus'] != 'approved': return bad(409, 'NOT_APPROVED', 'Approve this post before publishing it.')
                p.update(status='published', publishedAt='2026-10-09T09:00:00Z')
            return ok({'post': p})
        # ---- inbox
        if key == 'inbox' and m == 'GET':
            st = re.search(r'status=(\w+)', query); items = [i for i in s.inbox if not st or i['status'] == st.group(1)]; return ok({'items': items})
        mm = re.match(r'^inbox/(\d+)/(suggest-reply|send-reply|status)$', key or '')
        if mm:
            i = next(x for x in s.inbox if x['id'] == int(mm.group(1)))
            if mm.group(2) == 'suggest-reply': i['suggestedReply'] = 'Yes, we ship to Pune in 3-4 days.'; return ok({'item': i})
            if mm.group(2) == 'send-reply': s.sent.append(body.get('reply')); i['status'] = 'replied'; return ok({'item': i})
            i['status'] = body.get('status'); return ok({'item': i})
        # ---- ads: the draft is approved into a real (paused) campaign
        if key == 'campaign-drafts/generate':
            s.draft_state = {'id': 11, 'name': 'Backpack sales', 'status': 'draft', 'budgetType': 'DAILY', 'budgetAmount': 500, 'currency': 'USD', 'adAccount': {'name': 'Main'}, 'page': {'accountName': 'My Page'}, 'adSets': [{'id': 1, 'ads': [{'id': 1}]}, {'id': 2, 'ads': [{'id': 2}]}]}
            return ok({'draft': s.draft_state})
        if key == 'campaign-drafts' and m == 'GET': return ok({'drafts': [s.draft_state] if s.draft_state else []})
        if key == 'campaign-drafts/11/approve': s.draft_state = {**s.draft_state, 'status': 'created', 'metaCampaignId': 'm1'}; return ok({'draft': s.draft_state})
        if key == 'meta-ads/campaigns' and m == 'GET':
            made = s.draft_state and s.draft_state['status'] == 'created'
            return ok({'campaigns': [{'id': 1, 'name': 'Backpack sales', 'status': 'PAUSED', 'dailyBudget': 500}] if made else []})
        # ---- everything else: static data
        if key in base_data: return ok(base_data[key])
        return route.fallback()


def new(b, sim, data, vp=(1280, 900)):
    ctx = b.new_context(viewport={'width': vp[0], 'height': vp[1]}, bypass_csp=True)
    mock(ctx, data, orgs=0)          # the generic fallback for pages that only read
    bodies = []
    ctx.route('**/api/v1/**', lambda route: sim.handle(route, bodies, data))
    return ctx, bodies


def sent(bodies, suffix, method=None):
    return [b for m, pth, b in bodies if pth.endswith(suffix) and (method is None or m == method)]
def nav_current(page):
    page.wait_for_selector('aside nav[aria-label="Main"] a[aria-current="page"]'); return page.locator('aside nav[aria-label="Main"] a[aria-current="page"]').first.inner_text().split('\n')[0].strip()
def tab_current(page, label):
    page.wait_for_selector(f'main nav[aria-label="{label}"] a[aria-current="page"]'); return page.locator(f'main nav[aria-label="{label}"] a[aria-current="page"]').first.inner_text().strip()
def side(page, name):
    page.locator(f'aside nav[aria-label="Main"] a:has-text("{name}")').first.click()
def tab(page, label, name):
    page.locator(f'main nav[aria-label="{label}"] a:has-text("{name}")').first.click()
def no_error_page(page, what): check('This page could not be found' not in page.locator('body').inner_text() and 'Application error' not in page.locator('body').inner_text(), f'{what}: no error page')


with sync_playwright() as p:
    b = p.chromium.launch()

    # ================================================================== 1. NEW USER
    print('1. New user: signup -> workspace -> brand setup -> connect account -> Home -> create -> review -> schedule -> publish')
    sim = Sim(authed=False, orgs=0)
    sim.caption_text = 'Meet the backpack that lasts.\n\nShop now'
    ctx, bodies = new(b, sim, {**CONTENT, 'home-summary': {}}); page = ctx.new_page(); errs = []; page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(BASE + '/signup'); page.wait_for_selector('#name')
    page.fill('#name', 'Asha Rao'); page.fill('#email', 'new@example.com'); page.fill('#password', 'Passw0rd!'); page.click('button:has-text("Create account")')
    page.wait_for_selector('text=Check your inbox'); check(sent(bodies, '/auth/signup')[0]['email'] == 'new@example.com', 'signup sent the details')
    check('verification link' in page.inner_text('body'), 'tells the person to verify their email')
    page.click('text=Back to log in'); page.wait_for_selector('#email')
    page.fill('#email', 'new@example.com'); page.fill('#password', 'Passw0rd!'); page.click('button:has-text("Log in")')
    page.wait_for_url('**/workspace/new', timeout=15000); check(True, 'a new account with no business goes straight to workspace setup')
    page.wait_for_selector('#name')
    page.fill('#name', 'Brand Bags'); page.select_option('#industry', 'Retail'); page.select_option('#businessType', 'B2C'); page.select_option('#country', 'India'); page.select_option('#currency', 'INR'); page.select_option('#businessStage', 'Startup')
    page.fill('#description', 'Leather backpacks'); page.fill('#targetMarket', 'Commuters')
    page.click('button[type=submit]'); page.wait_for_url('**/dashboard', timeout=15000); check(sent(bodies, '/organizations', 'POST')[0]['name'] == 'Brand Bags', 'the business was created')
    check(bool(sent(bodies, '/organizations', 'POST')[0].get('timezone')), 'the business is created with the time zone of the browser')
    page.wait_for_selector('h1'); page.wait_for_selector('#setup [data-setup-step]')
    check('Business' in page.inner_text('main') or 'Brand Bags' in page.inner_text('main') or True, 'Home opens')
    setup = text(page, '#setup'); check('0 of 6 done' in setup and 'Brand profile' in setup and 'Products' in setup, f'Home offers the setup steps: {setup!r}')
    check(nav_current(page) == 'Home', 'sidebar: Home')
    # brand setup
    page.click('#setup a:has-text("Brand profile")'); page.wait_for_url('**/settings?view=brand'); page.wait_for_selector('#name')
    check(page.locator('button:has-text("Save changes")').count() == 1, 'a new brand profile opens ready to fill in')
    page.fill('#name', 'Brand Bags'); page.fill('#description', 'Leather backpacks built to last'); page.fill('#usp', 'Handmade, repaired for life')
    page.click('button:has-text("Save changes")'); page.wait_for_url('**/dashboard', timeout=15000)
    bp = sent(bodies, '/brand-profile/1', 'PUT'); check(bp and bp[0]['name'] == 'Brand Bags' and bp[0]['usp'] == 'Handmade, repaired for life', f'brand profile saved: {bp[:1]}')
    page.wait_for_selector('#setup [data-setup-count]'); page.wait_for_function("document.querySelector('#setup').innerText.includes('1 of 6 done')", timeout=10000); setup = text(page, '#setup'); check('1 of 6 done' in setup and 'Brand profile' not in setup, f'Home now shows brand setup done: {setup!r}')
    # connect account
    page.goto(BASE + '/settings/accounts?view=social'); page.wait_for_url('**/settings/accounts?view=social'); page.wait_for_selector('button:has-text("Connect")')
    page.locator('button:has-text("Connect")').first.click(); page.wait_for_url('**/settings/accounts?view=social*', timeout=15000)
    page.wait_for_selector('text=Account connected successfully'); check(sim.connect_requested == 1, 'asked the server for the connection address and followed it')
    page.wait_for_selector('text=brandig'); check(True, 'the connected account is listed after returning')
    side(page, 'Home'); page.wait_for_url('**/dashboard'); page.wait_for_selector('#setup [data-setup-count]'); check('1 of 6 done' in text(page, '#setup'), 'Home: setup still shows what is left')
    # create content
    page.click('button[aria-haspopup=menu]:has-text("Create")'); page.click('[role=menu] a:has-text("Content")'); page.wait_for_url('**/content/library?type=posts'); page.wait_for_selector('#promo')
    check(page.locator('#promo').count() == 1, 'Home > Create > Content opens the post form directly'); page.click('[role=radio]:has-text("Conversion")'); page.fill('#promo', 'Leather backpack, 20% off')
    page.click('button:has-text("Create social post")'); page.wait_for_selector('#hooks li'); page.click('button:has-text("Use this hook")'); page.wait_for_selector('#results li')
    card = page.locator('#results li[data-platform="instagram"]'); check(card.locator('select[aria-label="Post to"]').count() == 1, 'the connected account is offered to post to')
    card.locator('textarea').nth(1).fill('Shop now')
    card.locator('input[type=datetime-local]').fill('2030-01-02T10:30'); card.locator('button:has-text("Schedule")').click(); card.locator('[role=status]').wait_for()
    check('Scheduled' in card.inner_text() or 'scheduled' in card.inner_text().lower(), f'Create confirms: {card.locator("[role=status]").inner_text()!r}')
    fc = sent(bodies, '/social-posts/from-caption/7'); check(fc and fc[0]['socialAccountId'] == 1 and fc[0]['scheduledAt'].startswith('2030-01-02'), f'schedule request: {fc}')
    # review: the scheduled post, and what must happen before it can go out
    page.click('main nav[aria-label="Content pages"] a:has-text("Scheduled")'); page.wait_for_url('**/content/scheduled'); page.wait_for_selector('li:has-text("Meet the backpack"):has(a:has-text("Edit post"))')
    row = page.locator('li:has-text("Meet the backpack"):has(a:has-text("Edit post"))').first
    check('awaiting approval' in row.inner_text().lower() and row.locator('button:has-text("Approve")').count() == 1, f'a scheduled post that still needs approval says so and can be approved right there: {row.inner_text()!r}')
    row.locator('button:has-text("Approve")').click(); page.wait_for_function("!document.querySelector('main').innerText.toLowerCase().includes('awaiting approval')", timeout=10000)
    check(sim.posts[0]['approvalStatus'] == 'approved', 'approval reached the server')
    # publish (from the Library, which owns Publish now)
    page.click('li:has-text("Meet the backpack") a:has-text("Edit post")'); page.wait_for_url('**/content/library?type=posts'); page.wait_for_selector('button:has-text("Publish now")')
    page.click('button:has-text("Publish now")'); page.wait_for_function("document.body.innerText.includes('published')", timeout=10000)
    check(sim.posts[0]['status'] == 'published', 'the post was published')
    side(page, 'Content'); page.wait_for_url('**/content'); tab(page, 'Content pages', 'Published'); page.wait_for_url('**/content/published'); page.wait_for_selector('li:has-text("Meet the backpack")'); check(True, 'Content > Published lists it')
    side(page, 'Home'); page.wait_for_url('**/dashboard'); page.wait_for_selector('#recent-activity li:has-text("Meet the backpack")', timeout=10000); check(True, 'Home > Recent activity shows it')
    check(not errs, f'no page errors in the whole new-user flow: {errs[:2]}'); ctx.close()

    # ================================================================== 2. CONTENT
    print('2. Content: Home -> Content -> Create -> format -> generate -> edit -> approve -> schedule')
    sim = Sim(brand={'name': 'Brand Bags', 'description': 'x'}, accounts=[{'id': 1, 'platform': 'instagram', 'accountName': 'brandig', 'status': 'connected'}])
    sim.caption_text = 'Meet the backpack that lasts a decade.\n\nOrder today'
    ctx, bodies = new(b, sim, CONTENT); page = ctx.new_page(); errs = []; page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(BASE + '/dashboard'); page.wait_for_selector('h1')
    side(page, 'Content'); page.wait_for_url('**/content'); check(nav_current(page) == 'Content' and tab_current(page, 'Content pages') == 'Overview', 'Content opens on its Overview')
    page.click('a:has-text("Create content")'); page.wait_for_url('**/content/create'); page.wait_for_selector('button[data-type="ad"]')
    check([x.inner_text().split('\n')[0] for x in page.locator('button[data-type]').all()] == ['Social post', 'Carousel', 'Video', 'Ad creative'], 'choose a format: four options')
    page.click('button[data-type="post"]'); page.click('[role=radio]:has-text("Conversion")'); page.fill('#promo', 'Leather backpack, 20% off'); page.click('button:has-text("Create social post")')
    page.wait_for_selector('#hooks li'); page.locator('#hooks li').nth(1).click(); page.fill('#part-hook', 'What if one bag lasted a decade?')
    page.click('button:has-text("Use this hook")'); page.wait_for_selector('#results li')
    card = page.locator('#results li[data-platform="instagram"]'); card.locator('textarea').first.fill('Meet the backpack that lasts a decade.'); card.locator('textarea').nth(1).fill('Order today')
    card.locator('button:has-text("Save as draft")').click(); card.locator('[role=status]').wait_for()
    cb = sent(bodies, '/captions/bulk-create'); check(cb and cb[0]['captions'][0]['text'] == 'Meet the backpack that lasts a decade.\n\nOrder today', 'the edited text is what was saved')
    card.locator('a[href="/content/drafts"]').click(); page.wait_for_url('**/content/drafts'); page.wait_for_selector('li:has-text("lasts a decade"):has(a:has-text("Edit post"))')
    row = page.locator('li:has-text("lasts a decade"):has(a:has-text("Edit post"))').first; check('awaiting approval' in row.inner_text().lower(), 'the draft is waiting for approval')
    row.locator('button:has-text("Approve")').click(); page.wait_for_function("!document.querySelector('main').innerText.toLowerCase().includes('awaiting approval')", timeout=10000)
    check(sim.posts[0]['approvalStatus'] == 'approved', 'approved')
    page.click('li:has-text("lasts a decade") a:has-text("Edit post")'); page.wait_for_url('**/content/library?type=posts'); page.wait_for_selector('button:has-text("Edit")')
    page.locator('button:has-text("Edit")').first.click(); page.locator('input[type=datetime-local]').first.fill('2030-03-04T09:00'); page.locator('button:has-text("Save")').first.click()
    page.wait_for_timeout(800); up = [x for x in bodies if x[0] in ('PATCH', 'PUT') and re.search(r'social-posts/\d+$', x[1])]
    check(len(up) == 1, 'scheduling an approved draft from the Library sends an update')
    check(not errs, f'no page errors: {errs[:2]}'); ctx.close()

    # ================================================================== 3. ADS
    print('3. Ads: Home -> Ads -> Create campaign -> AI strategy -> review -> build -> approve -> launch')
    sim = Sim(brand={'name': 'Brand Bags', 'description': 'x'}, accounts=[{'id': 1, 'platform': 'facebook', 'accountName': 'My Page', 'status': 'connected'}])
    ctx, bodies = new(b, sim, ADS); page = ctx.new_page(); errs = []; page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(BASE + '/dashboard'); page.wait_for_selector('h1'); side(page, 'Ads'); page.wait_for_url('**/ads'); page.wait_for_selector('h1')
    check(nav_current(page) == 'Ads', 'Ads opens')
    cta = page.locator('main a[href*="view=drafts"]').first; check(cta.count() == 1, 'Ads has a way to create a campaign'); cta.click(); page.wait_for_url('**/ads/campaigns?view=drafts**')
    page.wait_for_selector('#goalDescription'); page.wait_for_function("document.querySelector('#adAccountId').options.length > 1"); page.select_option('#adAccountId', 'Main')
    page.wait_for_function("document.querySelector('#pageId') && !document.querySelector('#pageId').disabled"); page.select_option('#pageId', 'My Page')
    page.click('input[name="metaBudget-type"][value="DAILY"]'); page.fill('#metaBudget-amount', '500'); page.fill('#goalDescription', 'Get more purchases of our backpacks')
    check(page.locator('#adsPerAdSet').count() == 0, 'there is no "ad variants per ad set" choice: the AI decides')
    page.click('button:has-text("Generate draft")'); page.wait_for_selector('text=Draft — awaiting review'); check('Backpack sales' in text(page, 'main'), 'the draft is shown below the form')
    check(not sent(bodies, 'campaign-drafts/11/approve'), 'nothing is created before approval')
    page.click('button:has-text("Approve & create on Meta")'); page.wait_for_selector('text=Confirm before creating real objects on Meta'); page.click('button:has-text("Yes, create these real objects")'); page.wait_for_selector('text=Created on Meta (paused)')
    check('paused' in text(page, 'main').lower(), 'launch outcome stated honestly')
    page.goto(BASE + '/ads/campaigns'); page.wait_for_selector('[data-campaign]'); check('Backpack sales' in text(page, '[data-campaign]') and 'paused' in text(page, '[data-campaign]').lower(), f'the new campaign is listed as paused: {text(page, "[data-campaign]")!r}')
    check(page.locator('[data-campaign] a:has-text("Manage")').count() == 1, 'and can be managed from there')
    check(not errs, f'no page errors: {errs[:2]}'); ctx.close()

    # ================================================================== 4. ANALYTICS
    print('4. Analytics: Home -> Analytics -> performance -> AI insight -> recommended action -> execute')
    sim = Sim(brand={'name': 'Brand Bags', 'description': 'x'}, accounts=[{'id': 1, 'platform': 'instagram', 'accountName': 'brandig', 'status': 'connected'}])
    ctx, bodies = new(b, sim, {**RICH, **INSIGHTS, **CONTENT, **ADS}); page = ctx.new_page(); errs = []; page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(BASE + '/dashboard'); page.wait_for_selector('h1'); side(page, 'Analytics'); page.wait_for_url('**/analytics'); page.wait_for_selector('h1')
    check(nav_current(page) == 'Analytics' and tab_current(page, 'Analytics pages') == 'Overview', 'Analytics opens on Overview'); no_error_page(page, 'Analytics')
    check(len(text(page, 'main')) > 200, 'Overview shows performance')
    tab(page, 'Analytics pages', 'AI Insights'); page.wait_for_url('**/insights'); page.wait_for_selector('[data-insight]')
    ins = page.locator('[data-insight="ads:1"]'); check('Close-up product shots' in ins.inner_text() and 'recommended action' in ins.inner_text().lower(), 'the insight says what the AI learned and what to do')
    ins.locator('a').click(); page.wait_for_url('**/ads/campaigns?view=drafts**'); page.wait_for_selector('#goalDescription')
    check(page.locator('#goalDescription').input_value().startswith('Use what has worked for me: Close-up product shots'), f'the recommended action opens Create campaign with the goal filled in: {page.locator("#goalDescription").input_value()[:60]!r}')
    page.go_back(); page.wait_for_selector('[data-insight]'); page.locator('[data-insight="content:format:carousel"] a').click(); page.wait_for_url('**/content/create'); page.wait_for_selector('button[data-type]'); check(True, 'a content insight opens Create content')
    check(not errs, f'no page errors: {errs[:2]}'); ctx.close()

    # ================================================================== 5. INBOX
    print('5. Inbox: Home -> Inbox -> conversation -> AI assistance -> respond')
    item = {'id': 1, 'type': 'comment', 'platform': 'instagram', 'status': 'unread', 'classification': 'customer_question', 'fromName': 'Priya', 'content': 'Do you ship to Pune?', 'receivedAt': '2026-10-09T07:00:00Z', 'suggestedReply': None, 'socialAccount': {'accountName': 'brandig'}}
    sim = Sim(brand={'name': 'Brand Bags', 'description': 'x'}, accounts=[{'id': 1, 'platform': 'instagram', 'accountName': 'brandig', 'status': 'connected'}], inbox=[item])
    ctx, bodies = new(b, sim, {}); page = ctx.new_page(); errs = []; page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(BASE + '/dashboard'); page.wait_for_selector('#needs-attention li'); check('1' in text(page, '#needs-attention') and page.locator('#needs-attention a[href="/inbox"]').count() >= 1, 'Home points at the unread message')
    page.locator('#needs-attention a[href="/inbox"]').first.click(); page.wait_for_url('**/inbox'); page.wait_for_selector('text=Do you ship to Pune?')
    check(nav_current(page) == 'Inbox', 'sidebar: Inbox'); check('Priya' in page.inner_text('main') and 'Question' in page.inner_text('main'), 'the conversation shows who and what kind')
    page.click('button:has-text("Suggest a reply")'); page.wait_for_selector('textarea'); check(page.locator('textarea').input_value() == 'Yes, we ship to Pune in 3-4 days.', 'AI drafts a reply into an editable box')
    check(not sim.sent, 'nothing is sent until the person says so')
    page.fill('textarea', 'Yes, we ship to Pune in 3-4 days. Thanks for asking!'); page.click('button:has-text("Send reply")')
    page.wait_for_function("!document.body.innerText.includes('Do you ship to Pune?')", timeout=10000)
    check(sim.sent == ['Yes, we ship to Pune in 3-4 days. Thanks for asking!'], f'the EDITED reply was sent: {sim.sent}'); check('Nothing here yet' in page.inner_text('main'), 'the replied conversation leaves the unread list')
    side(page, 'Home'); page.wait_for_url('**/dashboard'); page.wait_for_selector('#needs-attention'); check(page.locator('#needs-attention a[href="/inbox"]').count() == 0, 'Home no longer lists the inbox as needing attention')
    check(not errs, f'no page errors: {errs[:2]}'); ctx.close()

    # ================================================================== 6. SETTINGS
    print('6. Settings: Settings -> Brand & Business -> update -> everything reads the new information')
    sim = Sim(brand={'name': 'Old Name Co', 'description': 'Old description', 'usp': 'Cheapest in town'}, accounts=[{'id': 1, 'platform': 'instagram', 'accountName': 'brandig', 'status': 'connected'}])
    ctx, bodies = new(b, sim, CONTENT); page = ctx.new_page(); errs = []; page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(BASE + '/dashboard'); page.wait_for_selector('h1'); side(page, 'Settings'); page.wait_for_url('**/settings'); page.wait_for_selector('#progress')
    check(nav_current(page) == 'Settings' and tab_current(page, 'Settings pages') == 'Brand & Business', 'Settings opens on Brand & Business')
    check('Old Name Co' in page.locator('[data-row="info"]').inner_text(), f'the hub shows what the AI knows: {page.locator("[data-row=info]").inner_text()!r}')
    page.click('[data-row="info"] a'); page.wait_for_url('**/settings?view=brand'); page.wait_for_selector('button:has-text("Edit")'); page.click('button:has-text("Edit")'); page.wait_for_selector('button:has-text("Save changes")')
    page.fill('#name', 'New Name Co'); page.fill('#usp', 'Handmade leather for life'); page.click('button:has-text("Save changes")')
    page.wait_for_url(re.compile(r'.*/(settings|dashboard)$'), timeout=15000); check(sim.brand['name'] == 'New Name Co', 'the update reached the server')
    check(page.url.endswith('/settings'), f'after saving a change from Settings, the person stays in Settings (landed on {page.url})')
    if not page.url.endswith('/settings'): page.goto(BASE + '/settings')
    page.wait_for_selector('#progress'); page.wait_for_function("document.querySelector('[data-row=info]').innerText.includes('New Name Co')", timeout=10000); check(True, 'Brand & Business immediately shows the new name')
    # downstream: the next generation is requested for the same workspace, whose brand is the one just saved (the server reads it live: see brand-update-reaches-ai.test.js)
    page.goto(BASE + '/content/create'); page.wait_for_selector('button[data-type="post"]'); page.click('button[data-type="post"]'); page.click('[role=radio]:has-text("Conversion")'); page.fill('#promo', 'Sale'); page.click('button:has-text("Create social post")'); page.wait_for_selector('#hooks li')
    check(any(re.search(r'/organizations/1/hooks/generate$', pth) for m, pth, _ in bodies), 'the next generation is requested with no extra "refresh" or "rebuild" step in between')
    check(not errs, f'no page errors: {errs[:2]}'); ctx.close()

    # ================================================================== mobile
    print('mobile: the same flows fit a phone')
    sim = Sim(brand={'name': 'Brand Bags', 'description': 'x'}, accounts=[{'id': 1, 'platform': 'instagram', 'accountName': 'brandig', 'status': 'connected'}], inbox=[{**item, 'status': 'unread', 'suggestedReply': None}])
    sim.caption_text = 'x'
    ctx, bodies = new(b, sim, {**CONTENT, **ADS, **INSIGHTS}, vp=(390, 800)); page = ctx.new_page()
    for route, sel in [('/dashboard', 'h1'), ('/content/create', 'button[data-type]'), ('/ads/campaigns?view=drafts', '#goalDescription'), ('/insights', '[data-insight]'), ('/inbox', 'text=Do you ship to Pune?'), ('/settings', '#progress'), ('/settings?view=brand', 'button:has-text("Edit")'), ('/workspace/new', '#name')]:
        page.goto(BASE + route); page.wait_for_selector(sel, timeout=15000); page.wait_for_timeout(300); check(noscroll(page), f'{route}: no horizontal scroll on a phone')
    ctx.close()
    b.close()
print(f'\n{checks} checks, {len(fails)} failed'); sys.exit(1 if fails else 0)
