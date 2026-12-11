# Browser checks for the team (Settings > Workspace) and the invitation page. Run against `next start -p 3100`; the API is mocked.
import sys, json, re
from playwright.sync_api import sync_playwright
_here = __file__; __file__ = _here.replace('team_e2e.py', 'create_e2e.py')
src = open(__file__).read().split("\nwith sync_playwright() as p:\n")[0]
exec(src); __file__ = _here  # BASE, check, mock, noscroll, text, fails, checks, CORS

def member(uid, name, role, you=False): return {'userId': uid, 'name': name, 'email': f'{name.lower().replace(" ", ".")}@example.com', 'role': role, 'joinedAt': '2026-01-01', 'isYou': you}
def inv(i, email, role, status='pending'): return {'id': i, 'email': email, 'role': role, 'status': status, 'expiresAt': '2027-01-01'}

def setup(b, role='owner', vp=(1280, 900), mode='ok'):
    ctx = b.new_context(viewport={'width': vp[0], 'height': vp[1]}, bypass_csp=True); mock(ctx, {})
    me = {'owner': 1, 'admin': 2, 'editor': 3, 'viewer': 4}[role]
    st = {'members': [member(1, 'Olivia Owner', 'owner', me == 1), member(2, 'Adam Admin', 'admin', me == 2), member(3, 'Eve Editor', 'editor', me == 3), member(4, 'Vic Viewer', 'viewer', me == 4)], 'invites': [inv(10, 'new@example.com', 'editor')], 'calls': [], 'emailSent': True}
    def h(route):
        r = route.request; path = re.sub(r'^.*?/api/v1', '', r.url.split('?')[0])
        if r.method == 'OPTIONS': return route.fulfill(status=204, headers={**CORS, 'access-control-allow-headers': '*', 'access-control-allow-methods': '*'})
        def ok(d): route.fulfill(status=200, content_type='application/json', body=json.dumps({'success': True, 'data': d}), headers=CORS)
        def bad(status, code, msg): route.fulfill(status=status, content_type='application/json', body=json.dumps({'success': False, 'error': {'code': code, 'message': msg}}), headers=CORS)
        if path == '/organizations/1' and r.method == 'GET': return ok({'organization': {'id': 1, 'name': 'Acme Bags', 'industry': 'Retail', 'country': 'India', 'role': role}})
        if path == '/organizations': return ok({'organizations': [{'id': 1, 'name': 'Acme Bags', 'role': role}]})
        if path == '/organizations/1/members' and r.method == 'GET': return ok({'members': st['members']})
        if path == '/organizations/1/invitations' and r.method == 'GET': return ok({'invitations': st['invites']})
        body = json.loads(r.post_data or '{}') if r.post_data else {}
        if path == '/organizations/1/invitations' and r.method == 'POST':
            st['calls'].append(('invite', body))
            if mode == 'dup': return bad(409, 'ALREADY_MEMBER', 'That person is already in this business.')
            st['invites'].append(inv(11, body['email'], body['role'])); return route.fulfill(status=201, content_type='application/json', body=json.dumps({'success': True, 'data': {'invitation': inv(11, body['email'], body['role']), 'emailSent': st['emailSent']}}), headers=CORS)
        m = re.match(r'^/organizations/1/invitations/(\d+)(/resend)?$', path)
        if m and r.method == 'POST': st['calls'].append(('resend', int(m.group(1)))); return ok({'invitation': inv(int(m.group(1)), 'new@example.com', 'editor'), 'emailSent': True})
        if m and r.method == 'DELETE': st['calls'].append(('revoke', int(m.group(1)))); st['invites'] = [i for i in st['invites'] if i['id'] != int(m.group(1))]; return ok({'revoked': True})
        m = re.match(r'^/organizations/1/members/(\d+)$', path)
        if m and r.method == 'PATCH':
            st['calls'].append(('role', int(m.group(1)), body['role']))
            for x in st['members']:
                if x['userId'] == int(m.group(1)): x['role'] = body['role']
            return ok({'member': {'userId': int(m.group(1)), 'role': body['role']}})
        if m and r.method == 'DELETE': st['calls'].append(('remove', int(m.group(1)))); st['members'] = [x for x in st['members'] if x['userId'] != int(m.group(1))]; return ok({'removed': True})
        route.fallback()
    ctx.route('**/api/v1/**', h)
    return ctx, st

def invite_ctx(b, state='pending', signed_in=False, wrong=False, vp=(1280, 900)):
    ctx = b.new_context(viewport={'width': vp[0], 'height': vp[1]}, bypass_csp=True); mock(ctx, {}); seen = []
    def h(route):
        r = route.request; path = re.sub(r'^.*?/api/v1', '', r.url.split('?')[0])
        if r.method == 'OPTIONS': return route.fulfill(status=204, headers={**CORS, 'access-control-allow-headers': '*', 'access-control-allow-methods': '*'})
        def ok(d): route.fulfill(status=200, content_type='application/json', body=json.dumps({'success': True, 'data': d}), headers=CORS)
        if path == '/auth/refresh-token' and not signed_in: return route.fulfill(status=401, content_type='application/json', body=json.dumps({'success': False, 'error': {'code': 'NO_SESSION', 'message': 'no'}}), headers=CORS)
        if path == '/invitations/preview':
            if 'bad' in r.url: return route.fulfill(status=404, content_type='application/json', body=json.dumps({'success': False, 'error': {'code': 'INVITATION_INVALID', 'message': 'This invitation link is not valid.'}}), headers=CORS)
            return ok({'invitation': {'organizationName': 'Acme Bags', 'inviterName': 'Olivia Owner', 'role': 'editor', 'state': state, 'emailHint': 'g***@example.com'}})
        if path == '/invitations/accept':
            seen.append(json.loads(r.post_data or '{}'))
            if wrong: return route.fulfill(status=403, content_type='application/json', body=json.dumps({'success': False, 'error': {'code': 'INVITATION_WRONG_ACCOUNT', 'message': 'This invitation was sent to g***@example.com. Sign in with that address to accept it.'}}), headers=CORS)
            return ok({'organizationId': 2, 'organizationName': 'Acme Bags', 'role': 'editor', 'alreadyMember': False})
        if path == '/organizations': return ok({'organizations': [{'id': 1, 'name': 'Mine'}, {'id': 2, 'name': 'Acme Bags'}]})
        route.fallback()
    ctx.route('**/api/v1/**', h)
    return ctx, seen

with sync_playwright() as p:
    b = p.chromium.launch()

    print('an owner sees the team and manages it')
    ctx, st = setup(b); page = ctx.new_page(); errs = []; page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(BASE + '/settings/workspace'); page.wait_for_selector('#team-members li')
    check(page.locator('#team-members li').count() == 4 and 'Team (4)' in text(page, '#team'), 'four people are listed, owner first'); check('You' in page.locator('[data-member="1"]').inner_text(), 'you are marked')
    check(page.locator('[data-member="1"] select').count() == 0 and page.locator('[data-member="1"] [data-role-badge]').count() == 1, 'the owner row has a badge, not a role picker'); check(page.locator('[data-member="1"] button:has-text("Leave")').count() == 0, 'an owner cannot leave')
    sel = page.locator('[aria-label="Role for Eve Editor"]'); check(sel.count() == 1 and [o.text_content() for o in sel.locator('option').all()] == ['Admin', 'Editor', 'Viewer'], 'an owner can set admin, editor or viewer')
    sel.select_option('viewer'); page.wait_for_selector('#team-note'); check(('role', 3, 'viewer') in st['calls'] and 'viewer' in text(page, '#team-note'), 'changing a role is sent and confirmed')
    page.click('[aria-label="Remove Vic Viewer"]'); check('Remove Vic Viewer?' in text(page, '[data-member="4"]'), 'removing asks first'); page.click('[data-member="4"] button:has-text("Keep")'); check(('remove', 4) not in st['calls'], 'keeping does nothing')
    page.click('[aria-label="Remove Vic Viewer"]'); page.click('[data-member="4"] button:text-is("Remove")'); page.wait_for_function("document.querySelectorAll('#team-members li').length === 3"); check(('remove', 4) in st['calls'], 'a confirmed removal is sent and the person leaves the list')

    print('inviting')
    check(page.locator('#invite-role option').count() == 3, 'the owner can invite admin, editor or viewer'); page.fill('#invite-email', 'nope'); page.click('button:has-text("Send invitation")'); check('Enter the email address' in text(page, '#invite-form') and not [c for c in st['calls'] if c[0] == 'invite'], 'a bad address is refused on the page')
    page.fill('#invite-email', 'guest@example.com'); page.select_option('#invite-role', 'viewer'); check('cannot change' in text(page, '#invite-role-help'), 'the role is explained as you choose'); page.click('button:has-text("Send invitation")'); page.wait_for_selector('#team-note')
    check(('invite', {'email': 'guest@example.com', 'role': 'viewer'}) in st['calls'] and 'Invitation sent to guest@example.com' in text(page, '#team-note'), 'the invitation is sent and confirmed'); page.wait_for_selector('[data-invitation="11"]'); check(page.locator('#team-invitations li').count() == 2, 'it appears under open invitations')
    page.click('[data-invitation="10"] button:has-text("Send again")'); page.wait_for_function("document.querySelector('#team-note') && document.querySelector('#team-note').innerText.includes('new@example.com')"); check(('resend', 10) in st['calls'], 'sending again works')
    page.click('[data-invitation="10"] button:has-text("Cancel")'); page.wait_for_function("document.querySelectorAll('#team-invitations li').length === 1"); check(('revoke', 10) in st['calls'], 'cancelling removes it')
    st['emailSent'] = False; page.fill('#invite-email', 'late@example.com'); page.click('button:has-text("Send invitation")'); page.wait_for_function("document.querySelector('#team-note') && document.querySelector('#team-note').innerText.includes('could not be sent')"); check(True, 'if the email could not go, the person is told and can send again')
    check(not errs, f'no page errors {errs[:2]}'); ctx.close()
    ctx, st = setup(b, mode='dup'); page = ctx.new_page(); page.goto(BASE + '/settings/workspace'); page.wait_for_selector('#invite-form'); page.fill('#invite-email', 'eve.editor@example.com'); page.click('button:has-text("Send invitation")'); page.wait_for_selector('text=already in this business'); check(True, 'the server reason is shown'); ctx.close()

    print('an admin')
    ctx, st = setup(b, role='admin'); page = ctx.new_page(); page.goto(BASE + '/settings/workspace'); page.wait_for_selector('#team-members li')
    check(page.locator('#invite-role option').count() == 2 and 'Admin' not in page.locator('#invite-role').inner_text(), 'an admin can invite editors and viewers only')
    check(page.locator('[data-member="3"] select').count() == 1 and page.locator('[data-member="2"] select').count() == 0 and page.locator('[data-member="1"] select').count() == 0, 'an admin changes editors and viewers, not themselves or the owner')
    check(page.locator('[aria-label="Remove Eve Editor"]').count() == 1 and page.locator('[aria-label="Remove Olivia Owner"]').count() == 0 and page.locator('[aria-label="Leave this business"]').count() == 1, 'an admin can remove an editor and can leave, but cannot remove the owner'); ctx.close()

    print('an editor and a viewer')
    for role in ('editor', 'viewer'):
        ctx, st = setup(b, role=role); page = ctx.new_page(); page.goto(BASE + '/settings/workspace'); page.wait_for_selector('#team-members li')
        check(page.locator('#invite-form').count() == 0 and page.locator('#team-invitations').count() == 0 and page.locator('select').count() == 0 and 'owner or admin' in text(page, '#team-note-readonly'), f'{role}: sees the team, cannot manage it, is told why')
        check(page.locator('[aria-label="Leave this business"]').count() == 1, f'{role}: can leave'); check(not [c for c in st['calls']], f'{role}: nothing was sent')
        if role == 'viewer': page.goto(BASE + '/dashboard'); page.wait_for_selector('#viewer-notice'); check('view-only' in text(page, '#viewer-notice'), 'a viewer is told they have view-only access')
        ctx.close()
    ctx, st = setup(b, role='editor'); page = ctx.new_page(); page.goto(BASE + '/dashboard'); page.wait_for_selector('h1, h2'); check(page.locator('#viewer-notice').count() == 0, 'an editor gets no view-only notice'); ctx.close()
    ctx, st = setup(b); page = ctx.new_page(); page.goto(BASE + '/settings/workspace'); page.wait_for_selector('#role-help'); page.click('#role-help summary'); check('approving ad spend' in text(page, '#role-help'), 'what each role can do is written out'); ctx.close()

    print('the invitation page: not signed in')
    ctx, seen = invite_ctx(b); page = ctx.new_page(); page.goto(BASE + '/accept-invite?token=tok123'); page.wait_for_selector('#invite-open')
    check('Acme Bags' in text(page, '#invite-org') and text(page, '#invite-role') == 'editor' and 'g***@example.com' in text(page, '#invite-open'), 'it says who invited you, to what, as what, and which address')
    check(page.locator('#invite-login').count() == 1 and page.locator('#invite-signup').count() == 1 and page.locator('#accept-invite').count() == 0, 'not signed in: log in or create an account')
    check(page.evaluate("window.localStorage.getItem('pendingInviteToken')") == 'tok123', 'the link is remembered in this browser'); page.goto(BASE + '/signup'); page.wait_for_selector('#invite-notice'); check(True, 'the sign-up page mentions the waiting invitation'); ctx.close()
    ctx, seen = invite_ctx(b); page = ctx.new_page(); page.goto(BASE + '/accept-invite?token=bad'); page.wait_for_selector('text=not valid'); check(True, 'a link that is not valid says so'); ctx.close()
    for state in ('expired', 'revoked', 'accepted'):
        ctx, seen = invite_ctx(b, state=state); page = ctx.new_page(); page.goto(BASE + '/accept-invite?token=tok123'); page.wait_for_selector('#invite-closed'); check(page.locator('#accept-invite').count() == 0 and len(text(page, '#invite-closed')) > 20, f'{state}: told plainly, nothing to accept'); check(page.evaluate("window.localStorage.getItem('pendingInviteToken')") is None, f'{state}: nothing is kept'); ctx.close()

    print('the invitation page: signed in')
    ctx, seen = invite_ctx(b, signed_in=True); page = ctx.new_page(); page.goto(BASE + '/accept-invite?token=tok123'); page.wait_for_selector('#accept-invite'); page.click('#accept-invite'); page.wait_for_selector('#accepted')
    check(seen == [{'token': 'tok123'}], 'accepting sends the token'); check('joined Acme Bags as editor' in text(page, '#accepted'), 'it says what happened'); page.wait_for_url('**/dashboard'); check(page.evaluate("window.localStorage.getItem('pendingInviteToken')") is None, 'and then opens the business'); ctx.close()
    ctx, seen = invite_ctx(b, signed_in=True, wrong=True); page = ctx.new_page(); page.goto(BASE + '/accept-invite?token=tok123'); page.wait_for_selector('#accept-invite'); page.click('#accept-invite'); page.wait_for_selector('#wrong-account')
    check('Sign in with that address' in text(page, '#wrong-account') and 'different account' in text(page, '#wrong-account'), 'the wrong account is told, with a way to switch'); ctx.close()

    print('phone')
    ctx, st = setup(b, vp=(375, 700)); page = ctx.new_page(); page.goto(BASE + '/settings/workspace'); page.wait_for_selector('#team-members li'); check(noscroll(page), 'phone: the team list fits'); page.locator('#invite-form').scroll_into_view_if_needed(); check(noscroll(page), 'phone: the invite form fits')
    page.screenshot(path='/tmp/team_phone.png', full_page=True); ctx.close()
    ctx, seen = invite_ctx(b, vp=(375, 700)); page = ctx.new_page(); page.goto(BASE + '/accept-invite?token=tok123'); page.wait_for_selector('#invite-open'); check(noscroll(page), 'phone: the invitation page fits'); ctx.close()
    b.close()
print(f'\n{checks} checks, {len(fails)} failed'); sys.exit(1 if fails else 0)
