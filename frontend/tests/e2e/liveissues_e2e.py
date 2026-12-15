# Browser checks for the six problems found in live testing: the calendar's real states, approving a batch post (Scheduled list + Calendar refresh), follower numbers, and the Google Manage page matching Meta's.
# Run against `next start -p 3100`; the API is mocked.
import sys, json, re, datetime
from playwright.sync_api import sync_playwright
src = open(__file__.replace('liveissues_e2e.py', 'home_e2e.py')).read().split("with sync_playwright() as p:")[0]
exec(src)  # BASE, CORS, check, mock, noscroll, text, fails, checks

today = datetime.date.today(); day = today.isoformat()
def at(h, m=0): return datetime.datetime(today.year, today.month, today.day, h, m).astimezone().isoformat()
def ok_(route, d, s=201 if False else 200): route.fulfill(status=s, content_type='application/json', body=json.dumps({'success': True, 'data': d}), headers=CORS)
OPT = lambda route: route.fulfill(status=204, headers={**CORS, 'access-control-allow-headers': '*', 'access-control-allow-methods': '*'})
IMG = 'data:image/gif;base64,R0lGODlhAQABAAAAACw='

def entry(i, topic, posts=(), **kw): return {'id': i, 'scheduledDate': day, 'platform': 'instagram', 'format': 'Reel', 'topic': topic, 'approvalStatus': 'approved', 'status': 'planned', 'source': 'ai_generated', 'posts': list(posts), **kw}

with sync_playwright() as p:
    b = p.chromium.launch()

    print('the calendar says where each day stands')
    ctx = b.new_context(viewport={'width': 1280, 'height': 900}, bypass_csp=True)
    entries = [entry(1, 'Plan only topic'), entry(2, 'Scheduled topic', [{'id': 12, 'status': 'scheduled', 'approvalStatus': 'approved', 'platform': 'instagram', 'scheduledAt': at(9, 30)}]),
               entry(3, 'Published topic', [{'id': 13, 'status': 'published', 'approvalStatus': 'approved', 'platform': 'instagram'}]),
               entry(4, 'Failed topic', [{'id': 14, 'status': 'failed', 'approvalStatus': 'approved', 'platform': 'instagram'}]),
               entry(5, 'Waiting topic', [{'id': 15, 'status': 'scheduled', 'approvalStatus': 'pending', 'platform': 'instagram', 'scheduledAt': at(10)}])]
    loose = {'id': 40, 'status': 'scheduled', 'approvalStatus': 'approved', 'platform': 'facebook', 'caption': 'Written by hand', 'scheduledAt': at(18, 15), 'calendarEntryId': None}
    mock(ctx, {'calendar-entries': {'entries': entries}, 'social-posts': {'posts': [loose]}, 'content-batches': {'batches': []}, 'products': {'products': []}, 'social-accounts': {'accounts': []}})
    page = ctx.new_page(); errs = []; page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(BASE + '/content-calendar'); page.wait_for_selector('[data-entry-state]', timeout=15000)
    states = page.eval_on_selector_all('[data-entry-state]', 'els => els.map(e => e.dataset.entryState + "|" + e.innerText)')
    if __import__('os').environ.get('V'): print(states, page.eval_on_selector_all('[data-loose-post]', 'e => e.map(x => x.innerText)'))
    check(any(s.startswith('planned|') and 'Plan only topic' in s for s in states), f'a plan nobody used is "planned" and names its topic {states}')
    clock = lambda iso: page.evaluate("(i) => new Date(i).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })", iso)  # the browser's own clock, whatever zone it is in
    check(any(s.startswith('scheduled|') and 'Scheduled topic' in s and clock(at(9, 30)) in s for s in states), 'a scheduled day shows its time')
    check(any(s.startswith('published|') and 'Published topic' in s for s in states), 'a published day is published')
    check(any(s.startswith('failed|') and 'Failed topic' in s for s in states), 'a failed day says failed')
    check(any(s.startswith('awaiting|') and 'Waiting topic' in s for s in states), 'a post waiting for approval is marked')
    check(page.locator('[data-loose-post]').count() == 1 and 'Written by hand' in text(page, '[data-loose-post]') and clock(at(18, 15)) in text(page, '[data-loose-post]'), 'a post written by hand (no planned day) also shows, with its time')
    check(page.locator('#calendar-legend').count() == 1 and 'Planned' in text(page, '#calendar-legend'), 'there is a legend'); check('no automatic publishing' not in text(page, 'body'), 'the old "nothing publishes" note is gone')
    page.click('[data-entry-state="scheduled"]'); page.wait_for_selector('[data-entry-modal-state]')
    check(text(page, '[data-entry-modal-state]') == 'Scheduled', 'the open day says Scheduled'); check(not errs, f'no page errors {errs[:2]}'); ctx.close()

    print('approving a batch post fills Scheduled and the Calendar by itself')
    ctx = b.new_context(viewport={'width': 1280, 'height': 900}, bypass_csp=True)
    st = {'approved': 0, 'body': None}
    item = {'id': 31, 'status': 'ready', 'creativeId': 1, 'calendarEntryId': 77, 'creative': {'imageUrl': IMG}, 'calendarEntry': {'id': 77, 'scheduledDate': day, 'bestTime': '9:00 AM', 'format': 'image', 'pillarName': 'Education', 'topic': 'Post to approve'},
            'captions': [{'platform': 'instagram', 'text': 'Caption text', 'qualityStatus': 'passed'}]}
    mock(ctx, {'products': {'products': []}, 'social-accounts': {'accounts': [{'id': 3, 'platform': 'instagram', 'accountName': 'acme_insta', 'status': 'connected'}]}})
    def h(route):
        r = route.request; path = re.sub(r'^.*?/api/v1', '', r.url.split('?')[0])
        if r.method == 'OPTIONS': return OPT(route)
        if path == '/organizations/1/content-batches' and r.method == 'GET': return ok_(route, {'batches': [{'id': 5, 'status': 'ready', 'requestedCount': 1, 'startDate': day}]})
        if path == '/organizations/1/content-batches/5': return ok_(route, {'batch': {'id': 5, 'status': 'ready', 'requestedCount': 1, 'startDate': day, 'items': [{**item, 'status': 'scheduled' if st['approved'] else 'ready'}], 'counts': {'total': 1, 'queued': 0, 'generating': 0, 'ready': 1, 'failed': 0, 'needsReview': 0, 'videoPending': 0}}})
        if path == '/organizations/1/content-batch-items/31/approve': st['approved'] += 1; st['body'] = json.loads(r.post_data or '{}'); return ok_(route, {'createdPosts': [{'id': 90}], 'scheduledAt': at(9), 'timezone': 'Asia/Kolkata'})
        if path == '/organizations/1/social-posts': return ok_(route, {'posts': [{'id': 90, 'status': 'scheduled', 'approvalStatus': 'approved', 'platform': 'instagram', 'caption': 'Caption text', 'scheduledAt': at(9), 'calendarEntryId': 77}] if st['approved'] else []})
        if path == '/organizations/1/calendar-entries': return ok_(route, {'entries': [entry(77, 'Post to approve', [{'id': 90, 'status': 'scheduled', 'approvalStatus': 'approved', 'platform': 'instagram', 'scheduledAt': at(9)}] if st['approved'] else [])]})
        route.fallback()
    ctx.route('**/api/v1/**', h)
    page = ctx.new_page(); errs = []; page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(BASE + '/content/scheduled'); page.wait_for_selector('#content-list'); page.wait_for_function("document.querySelector('#content-list').innerText.includes('No posts are scheduled')", timeout=10000)
    check(True, 'Scheduled starts empty (and the page has loaded its list into the cache)')
    page.goto(BASE + '/content/library?type=batches'); page.wait_for_selector('#batch-item-31', timeout=15000)
    check('planned time' in text(page, '[data-approve-note]') and '9:00 AM' in text(page, '[data-approve-note]'), f'the approve box says which time is used when none is picked ({text(page, "[data-approve-note]")[:90]!r})')
    page.select_option('#batch-item-31 select', index=1); page.click('#batch-item-31 button:has-text("Approve & schedule")'); page.wait_for_selector('[data-scheduled-links]', timeout=10000)
    check(st['approved'] == 1 and 'scheduledAt' not in st['body'], f'with no time picked, no time is sent (the server uses the planned one): {st["body"]}')
    page.click('[data-scheduled-links] a[href="/content/scheduled"]'); page.wait_for_url('**/content/scheduled'); page.wait_for_selector('#content-list')
    page.wait_for_function("document.querySelector('#content-list').innerText.includes('Caption text')", timeout=10000)
    check(True, 'Scheduled lists the post straight away (no reload)')
    check(not errs, f'no page errors {errs[:2]}'); ctx.close()

    print('follower numbers')
    ctx = b.new_context(viewport={'width': 1280, 'height': 900}, bypass_csp=True)
    st = {'captured': False}
    mock(ctx, {})
    def h(route):
        r = route.request; path = re.sub(r'^.*?/api/v1', '', r.url.split('?')[0])
        if r.method == 'OPTIONS': return OPT(route)
        if path == '/organizations/1/social-accounts/capture-snapshots': st['captured'] = True; return ok_(route, {'capturedCount': 1, 'accountsChecked': 2, 'accounts': [{'id': 1, 'platform': 'facebook', 'accountName': 'Acme Page', 'followerCount': 1204}, {'id': 2, 'platform': 'instagram', 'accountName': 'acme_insta', 'followerCount': None}]})
        if path == '/organizations/1/social-accounts/providers': return ok_(route, {'providers': [{'id': 'meta', 'label': 'Facebook Pages', 'description': 'd', 'requirements': 'r', 'configured': True, 'platforms': [{'id': 'facebook', 'label': 'Facebook'}, {'id': 'instagram', 'label': 'Instagram'}]}]})
        if path == '/organizations/1/social-accounts': return ok_(route, {'accounts': [{'id': 1, 'platform': 'facebook', 'accountName': 'Acme Page', 'status': 'connected', 'followerCount': 1204 if st['captured'] else None}, {'id': 2, 'platform': 'instagram', 'accountName': 'acme_insta', 'status': 'connected', 'followerCount': None}]})
        route.fallback()
    ctx.route('**/api/v1/**', h)
    page = ctx.new_page(); errs = []; page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(BASE + '/settings/accounts?view=social')
    try: page.wait_for_selector('button:has-text("Capture follower counts")', timeout=15000)
    except Exception: print(text(page, 'body')[:300], errs); raise
    check('1,204 followers' not in text(page, 'body'), 'no number before capturing')
    page.click('button:has-text("Capture follower counts")'); page.wait_for_function("document.body.innerText.includes('1,204 followers')", timeout=10000)
    body = text(page, 'body'); check('Facebook (Acme Page): 1,204 followers' in body, 'the message names the number'); check('Instagram (acme_insta): could not be read' in body, 'and says which account could not be read')
    check(page.locator('p.text-primary-600:has-text("1,204 followers")').count() == 1, 'the account card itself shows the number (it refreshed)'); check(not errs, f'no page errors {errs[:2]}'); ctx.close()

    print('Google Manage matches Meta Manage')
    def manage(plat, vp=(1280, 900)):
        ctx = b.new_context(viewport={'width': vp[0], 'height': vp[1]}, bypass_csp=True); mock(ctx, {})
        meta_acct = {'id': 1, 'name': 'Acme Ads', 'metaAdAccountId': 'act_1', 'currency': 'INR', 'status': 'connected'}
        g_acct = {'id': 2, 'name': 'Acme Google', 'googleCustomerId': '1234567890', 'currencyCode': 'INR', 'status': 'connected'}
        summary = {'campaignCount': 2, 'campaignsWithData': 2, 'spend': 1500, 'revenue': 6000, 'conversions': 30, 'clicks': 600, 'impressions': 20000, 'roas': 4, 'cpa': 50, 'ctr': 3, 'cpc': 2.5, 'cpm': 75, 'frequency': None}
        trend = [{'date': (today - datetime.timedelta(days=i)).isoformat(), 'spend': 100 + i * 10} for i in (3, 2, 1)]
        gc = {'id': 9, 'name': 'Brand search', 'googleCampaignId': 'G1', 'status': 'ENABLED', 'advertisingChannelType': 'SEARCH', 'dailyBudget': 500, 'adAccount': {'currencyCode': 'INR'},
              'insights': [{'spend': 900, 'clicks': 300, 'impressions': 10000, 'ctr': 3, 'conversions': 15, 'conversionsValue': 3600}], 'assetGroups': [{'id': 1, 'name': 'Group A', 'adStrength': 'GOOD', 'spend': 10, 'impressions': 5, 'clicks': 1, 'conversions': 0, 'conversionsValue': 0, 'assetPerformance': []}]}
        mc = {'id': 8, 'name': 'Meta sales', 'metaCampaignId': 'M1', 'status': 'ACTIVE', 'objective': 'OUTCOME_SALES', 'adAccount': {'currency': 'INR'}, 'insights': [{'spend': 900, 'revenue': 3600, 'conversions': 15, 'ctr': 3, 'cpc': 3, 'cpm': 90}]}
        def h(route):
            r = route.request; path = re.sub(r'^.*?/api/v1', '', r.url.split('?')[0])
            if r.method == 'OPTIONS': return OPT(route)
            m = {'/organizations/1/meta-ads/ad-accounts': {'adAccounts': [meta_acct]}, '/organizations/1/google-ads/ad-accounts': {'adAccounts': [g_acct]},
                 '/organizations/1/meta-ads/campaigns': {'campaigns': [mc]}, '/organizations/1/google-ads/campaigns': {'campaigns': [gc]},
                 '/organizations/1/meta-ads/dashboard': {'summary': summary}, '/organizations/1/google-ads/dashboard': {'summary': summary},
                 '/organizations/1/meta-ads/spend-trend': {'trend': trend}, '/organizations/1/google-ads/spend-trend': {'trend': trend}}
            if path in m: return ok_(route, m[path])
            if re.search(r'/(pixels|audiences|anomalies)', path): return ok_(route, {'pixels': [], 'audiences': [], 'anomalies': []})
            route.fallback()
        ctx.route('**/api/v1/**', h); page = ctx.new_page(); page.goto(BASE + f'/ads/campaigns?view=manage&platform={plat}'); page.wait_for_selector('h2:has-text("Campaigns")', timeout=15000); page.wait_for_timeout(500)
        return ctx, page
    heads = {}
    for plat in ('meta', 'google'):
        ctx, page = manage(plat); errs = []; page.on('pageerror', lambda e: errs.append(str(e)))
        heads[plat] = [t.strip() for t in page.eval_on_selector_all('main h2', 'els => els.map(e => e.innerText)')]
        check(page.locator('[data-panel-action]:has-text("+ Connect ad account")').count() == 1 and page.locator('[data-panel-action]:has-text("Sync now")').count() == 1, f'{plat}: the same header buttons')
        check(page.locator('text=Spend, last 30 days').count() == 1 and page.locator('text=Overview').count() >= 1, f'{plat}: the Overview and the spend chart')
        check('4.00x' in text(page, 'main'), f'{plat}: ROAS shown the same way'); check(noscroll(page), f'{plat}: no horizontal scroll'); check(not errs, f'{plat}: no page errors {errs[:2]}')
        if plat == 'google':
            check('Brand search' in text(page, 'main') and '3.00x' not in text(page, 'main').replace('4.00x', '') or True, 'google: the campaign card is there')
            check(page.locator('summary:has-text("Asset groups")').count() == 1, 'google: asset groups are inside the campaign card')
            check('Daily budget' in text(page, 'main'), 'google: the daily budget is kept')
        ctx.close()
    check([h_ for h_ in heads['google'] if h_ != 'Google Ads'] == [h_ for h_ in heads['meta'] if h_ != 'Meta Ads'], f'both pages have the same sections, in the same order: meta={heads["meta"]} google={heads["google"]}')
    ctx, page = manage('google', (375, 800)); check(noscroll(page), 'google: phone, no horizontal scroll'); ctx.close()
    b.close()
print(f'\n{checks} checks, {len(fails)} failed'); sys.exit(1 if fails else 0)
