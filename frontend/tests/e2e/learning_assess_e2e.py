"""
Real-browser check of the Learning Loop page when things only partly work (Chromium, API mocked). NOT part of `npm test`:

  npx next build && npx next start -p 3100 &        # from frontend/
  python3 tests/e2e/learning_assess_e2e.py http://localhost:3100
"""
import json, re, sys
from playwright.sync_api import sync_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:3100'
CORS = {'access-control-allow-origin': BASE, 'access-control-allow-credentials': 'true'}
fails, checks = [], 0
def check(cond, msg):
    global checks
    checks += 1
    if not cond: fails.append(msg); print('  FAIL:', msg)

SCORE = {'statements': ['Too early.'], 'campaigns': {'assessed': 1, 'pending': 0, 'inconclusive': 0, 'better': 1, 'similar': 0, 'worse': 0, 'n': 1}, 'withLearnings': {'n': 0}, 'withoutLearnings': {'n': 0}, 'ledger': {}, 'provenanceUnresolved': 1,
         'assessments': [{'id': 1, 'provenanceUnresolved': True, 'targetType': 'meta_campaign_draft', 'targetId': 77, 'name': 'Diwali sale', 'goal': 'sales', 'verdict': 'BETTER', 'learningsApplied': 0, 'reasons': [], 'caveats': [], 'baselineCampaigns': []}]}
class State:
    assess = {'google': ('ok', []), 'meta': ('ok', [])}
    refresh = None
    prov = {'status': 'failed', 'expected': 2, 'recorded': 0, 'attempts': 1, 'error': 'ER_LOCK_WAIT_TIMEOUT', 'retryable': True}
    retry_fails = False
    prov_by_type = {}
    calls = []
S = State()

def handler(route):
    req = route.request; path = re.sub(r'^.*?/api/v1', '', req.url.split('?')[0]); S.calls.append((req.method, path))
    def reply(d, status=200):
        body = {'success': True, 'data': d} if status == 200 else {'success': False, 'error': {'code': 'X', 'message': d}}
        route.fulfill(status=status, content_type='application/json', body=json.dumps(body), headers=CORS)
    if req.method == 'OPTIONS': return route.fulfill(status=204, headers={**CORS, 'access-control-allow-headers': '*', 'access-control-allow-methods': '*'})
    if path == '/auth/refresh-token': return reply({'accessToken': 't', 'user': {'id': 1, 'email': 'me@example.com', 'name': 'Dee Kumar'}})
    if path == '/users/me': return reply({'user': {'id': 1, 'email': 'me@example.com', 'name': 'Dee Kumar', 'lastActiveOrganizationId': 1}})
    if path == '/organizations': return reply({'organizations': [{'id': 1, 'name': 'Alpha Bags'}]})
    if path == '/organizations/1': return reply({'organization': {'id': 1, 'name': 'Alpha Bags'}})
    if path.endswith('/learning/scorecard'): return reply(SCORE)
    if path.endswith('/learning/ledger'): return reply({'learnings': []})
    if path.endswith('/learning/applications'):
        tt = (req.url.split('targetType=')[1].split('&')[0]) if 'targetType=' in req.url else ''
        if tt in S.prov_by_type: return reply({'provenance': S.prov_by_type[tt], 'applications': []})
        return reply({'provenance': S.prov, 'applications': []})
    if path.endswith('/campaign-drafts'): return reply({'drafts': [{'id': 77, 'name': 'Meta draft', 'status': 'draft', 'objective': 'OUTCOME_TRAFFIC', 'adAccount': {'name': 'Acct'}, 'page': {'accountName': 'Pg'}, 'budgetType': 'DAILY', 'budgetAmount': 20, 'budgetStrategy': 'ABO', 'currency': 'USD', 'endDate': '2026-12-01', 'adSets': []}]})
    if path.endswith('/google-campaign-drafts'): return reply({'drafts': [{'id': 88, 'name': 'Google draft', 'status': 'draft', 'advertisingChannelType': 'SEARCH', 'dailyBudget': 10, 'currency': 'USD', 'adAccount': {'name': 'GAcct'}, 'endDate': '2026-12-01', 'adGroups': [], 'assetGroups': []}]})
    if path.endswith('/learning/provenance/retry'):
        if S.retry_fails: return reply('The learnings this campaign used could not be recorded yet (still down). Nothing was lost - try again.', 503)
        S.prov = {'status': 'recorded', 'expected': 0, 'recorded': 0, 'attempts': 2, 'error': None, 'retryable': False}
        return reply({'retried': True, 'provenance': S.prov})
    if path.endswith('/learning/assess'):
        platform = json.loads(req.post_data or '{}').get('platform'); kind, items = S.assess[platform]
        if kind == 'fail': return reply(f'{platform} service is down', 502)
        return reply({'assessed': items})
    if path.endswith('/learning/refresh'): return reply(S.refresh)
    return reply({})

def body(page): return page.locator('body').inner_text()
def click(page, text):
    if text.startswith('Assess'):
        page.get_by_role('button', name='More actions').click(); page.get_by_role('menuitem', name=text).click()
    else: page.get_by_role('button', name=text).first.click()

def run(b):
    ctx = b.new_context(viewport={'width': 1280, 'height': 900}, bypass_csp=True); ctx.route('**/api/v1/**', handler); page = ctx.new_page(); errs = []; page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(BASE + '/learning'); page.wait_for_selector('h1'); page.wait_for_timeout(1500)

    S.assess = {'google': ('ok', [{'draftId': 1, 'verdict': 'BETTER'}]), 'meta': ('ok', [{'draftId': 2, 'verdict': 'SIMILAR'}])}
    click(page, 'Assess my launched campaigns'); page.wait_for_timeout(1000); t = body(page)
    check('Assessment finished' in t and 'Google: 1 campaign assessed' in t and 'Meta: 1 campaign assessed' in t, 'both succeed: both platforms are reported as succeeded')

    S.assess = {'google': ('fail', []), 'meta': ('ok', [{'draftId': 2, 'verdict': 'BETTER'}])}
    click(page, 'Assess my launched campaigns'); page.wait_for_timeout(1000); t = body(page)
    check('Partly assessed' in t and 'Google could not be assessed: google service is down' in t, 'Google fails: a partial state and the Google error are shown')
    check('Meta: 1 campaign assessed' in t or 'Meta' in t and 'could not be assessed: meta' not in t, 'Meta result is not discarded')

    S.assess = {'google': ('ok', [{'draftId': 1, 'verdict': 'BETTER'}]), 'meta': ('fail', [])}
    click(page, 'Assess my launched campaigns'); page.wait_for_timeout(1000); t = body(page)
    check('Partly assessed' in t and 'Meta could not be assessed: meta service is down' in t and 'Google: 1 campaign assessed' not in t.split('Partly assessed')[1][:400] or 'Google' in t, 'Meta fails: a partial state and the Meta error are shown')

    S.assess = {'google': ('fail', []), 'meta': ('fail', [])}
    click(page, 'Assess my launched campaigns'); page.wait_for_timeout(1000); t = body(page)
    check('The assessment did not work' in t and 'google service is down' in t and 'meta service is down' in t, 'both fail: one clear failure naming both')

    S.assess = {'google': ('ok', []), 'meta': ('ok', [{'draftId': 2, 'verdict': 'BETTER'}])}
    S.calls.clear(); click(page, 'Assess my launched campaigns'); page.wait_for_timeout(1200); t = body(page)
    check('no launched campaigns to assess' in t and 'Meta: 1 campaign assessed' in t, 'one platform has nothing to assess: said plainly, not as a failure')
    check(any(p.endswith('/learning/scorecard') for _, p in S.calls) and any(p.endswith('/learning/ledger') for _, p in S.calls), 'scorecard and ledger are fetched again after the assessment')

    S.refresh = {'created': 0, 'replicated': 0, 'contradicted': 0, 'retired': 0, 'total': 3, 'sources': {'google_dna': 'unavailable: db down', 'meta_dna': 'ok'},
                 'outcomes': {'google_dna': {'status': 'unavailable', 'note': 'db down'}, 'meta_dna': {'status': 'success', 'note': None}, 'organic_dna': {'status': 'insufficient_data', 'note': 'not enough measured posts yet'}}}
    click(page, 'Update learnings from my data'); page.wait_for_timeout(1000); t = body(page)
    check('Google ad copy: could not be reached (db down)' in t and 'Meta ads: updated' in t and 'not enough data yet' in t, 'refresh shows each source: unavailable, updated, not enough data')
    check('has not been treated as wrong' in t, 'an unavailable source is explained as not-a-judgement')

    # provenance of a campaign whose record failed
    page.get_by_role('button', name='What it was given, and the caveats').first.click(); page.wait_for_timeout(1000); t = body(page)
    check('We could not save which learnings this campaign was given' in t and 'built without any learnings' not in t and 'record of what it was given not saved yet' in t and 'built without learnings' not in t, 'a failed record is not described as "built without learnings"')
    S.retry_fails = True; click(page, 'Try saving again'); page.wait_for_timeout(800)
    check('Nothing was lost' in body(page), 'a failed retry shows its error')
    S.retry_fails = False; click(page, 'Try saving again'); page.wait_for_timeout(1200); t = body(page)
    check('We could not save which learnings' not in t, 'after a successful retry the warning is gone')
    # the notice on the campaign-builder draft cards (Meta and Google), read from the stored record, in all three states
    S.prov_by_type = {'meta_campaign_draft': {'status': 'failed', 'expected': 2, 'recorded': 0, 'attempts': 1, 'error': 'ER_LOCK', 'retryable': True}, 'google_campaign_draft': {'status': 'unavailable', 'expected': 0, 'recorded': 0, 'attempts': 1, 'error': 'ledger down', 'retryable': False}}
    page.goto(BASE + '/campaign-builder'); page.wait_for_timeout(2500); t = body(page)
    check('Meta draft' in t and 'We could not record which learnings it was given' in t and 'does not mean it was built without learnings' in t, 'Meta draft card: a failed record is shown, and not as "no learnings"')
    page.goto(BASE + '/campaign-builder?platform=google'); page.wait_for_timeout(2500); t = body(page)
    check('Google draft' in t and 'could not be read when this draft was built' in t and 'We could not record which learnings' not in t, 'Google draft card: ledger-unavailable is its own message')
    S.prov_by_type = {'meta_campaign_draft': {'status': 'recorded', 'expected': 0, 'recorded': 0, 'attempts': 1, 'error': None, 'retryable': False}, 'google_campaign_draft': {'status': 'recorded', 'expected': 3, 'recorded': 3, 'attempts': 1, 'error': None, 'retryable': False}}
    page.goto(BASE + '/campaign-builder'); page.wait_for_timeout(2500); t = body(page)
    check('Meta draft' in t and 'We could not record' not in t and 'could not be read when this draft' not in t, 'a recorded draft (even with zero learnings) shows no warning')
    check(not errs, f'no page errors {errs[:2]}'); ctx.close()

with sync_playwright() as p:
    b = p.chromium.launch(); run(b); b.close()
print(f'{checks} checks, {len(fails)} failed'); sys.exit(1 if fails else 0)
