import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const t = await import('../src/utils/team.js');
const SRC = join(import.meta.dirname, '..', 'src');
const read = (p) => readFileSync(join(SRC, p), 'utf8');
const m = (role, isYou = false) => ({ userId: 5, role, isYou });

describe('who may do what with the team (the same rules the server applies)', () => {
  test('the roles a person can give', () => {
    assert.deepEqual(t.assignableRoles('owner'), ['admin', 'editor', 'viewer']); assert.deepEqual(t.assignableRoles('Admin'), ['editor', 'viewer']);
    assert.deepEqual(t.assignableRoles('editor'), []); assert.deepEqual(t.assignableRoles('viewer'), []); assert.deepEqual(t.assignableRoles(undefined), []);
    assert.equal(t.canManageTeam('owner'), true); assert.equal(t.canManageTeam('admin'), true); assert.equal(t.canManageTeam('editor'), false);
  });
  test('changing someone\'s role', () => {
    assert.equal(t.canChangeRole('owner', m('editor')), true); assert.equal(t.canChangeRole('owner', m('admin')), true);
    assert.equal(t.canChangeRole('owner', m('owner')), false); assert.equal(t.canChangeRole('owner', m('editor', true)), false, 'not your own');
    assert.equal(t.canChangeRole('admin', m('viewer')), true); assert.equal(t.canChangeRole('admin', m('admin')), false); assert.equal(t.canChangeRole('admin', m('owner')), false);
    assert.equal(t.canChangeRole('editor', m('viewer')), false); assert.equal(t.canChangeRole('viewer', m('viewer')), false);
  });
  test('removing and leaving', () => {
    assert.equal(t.canRemove('owner', m('admin')), true); assert.equal(t.canRemove('owner', m('owner')), false);
    assert.equal(t.canRemove('admin', m('editor')), true); assert.equal(t.canRemove('admin', m('admin')), false);
    assert.equal(t.canRemove('viewer', m('viewer', true)), true, 'anyone but an owner can leave'); assert.equal(t.canRemove('owner', m('owner', true)), false, 'an owner cannot leave');
    assert.equal(t.canRemove('editor', m('viewer')), false);
  });
});

describe('messages and addresses', () => {
  test('what to say after sending', () => { assert.match(t.sentMessage({ emailSent: true }, 'a@b.com'), /Invitation sent to a@b.com/); assert.match(t.sentMessage({ emailSent: false }, 'a@b.com'), /could not be sent/); });
  test('email check', () => { assert.equal(t.validEmail('a@b.co'), true); assert.equal(t.validEmail(' a@b.co '), true); assert.equal(t.validEmail('a@b'), false); assert.equal(t.validEmail('nope'), false); assert.equal(t.validEmail(''), false); });
  test('role words and help', () => { for (const r of ['owner', 'admin', 'editor', 'viewer']) { assert.ok(t.roleLabel(r)); assert.ok(t.ROLE_HELP[r].length > 20); } assert.equal(t.roleLabel('weird'), ''); });
  test('open invitations and their status words', () => { assert.equal(t.isOpen({ status: 'pending' }), true); assert.equal(t.isOpen({ status: 'expired' }), false); assert.equal(t.invitationStatusText({ status: 'expired' }), 'Expired'); assert.match(t.invitationStatusText({ status: 'pending' }), /Waiting/); });
  test('reasons an invitation cannot be used', () => { for (const s of ['expired', 'revoked', 'accepted']) assert.ok(t.inviteProblem(s)); assert.equal(t.inviteProblem('pending'), ''); });
});

describe('the remembered invitation', () => {
  const store = {}; globalThis.window = { localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } } };
  test('kept until used, and sign-in goes there first', () => {
    assert.equal(t.afterLoginPath(), '/dashboard'); t.rememberInvite('abc 123'); assert.equal(t.pendingInvite(), 'abc 123'); assert.equal(t.afterLoginPath(), '/accept-invite?token=abc%20123');
    t.forgetInvite(); assert.equal(t.pendingInvite(), ''); assert.equal(t.afterLoginPath(), '/dashboard'); t.rememberInvite(''); assert.equal(t.pendingInvite(), '');
  });
  test('blocked storage does not break anything', () => { const keep = globalThis.window; globalThis.window = { get localStorage() { throw new Error('blocked'); } }; assert.equal(t.pendingInvite(), ''); t.rememberInvite('x'); t.forgetInvite(); globalThis.window = keep; });
});

describe('the screens use them', () => {
  test('the Team section and the Workspace page', () => {
    const s = read('components/settings/TeamSection.js'); for (const k of ['useGetMembersQuery', 'useInviteMemberMutation', 'useChangeMemberRoleMutation', 'useRemoveMemberMutation', 'useResendInvitationMutation', 'useRevokeInvitationMutation', 'canChangeRole', 'canRemove', 'id="invite-form"', 'id="team-members"', 'id="team-invitations"']) assert.ok(s.includes(k), k);
    const w = read('pages/settings/workspace.js'); assert.match(w, /<TeamSection organizationId=\{organizationId\} myRole=\{organization\.role\}/); assert.ok(!/not available yet/.test(w));
  });
  test('the invitation page, sign-in carry-through and the view-only notice', () => {
    const a = read('pages/accept-invite.js'); for (const k of ['useGetInvitationPreviewQuery', 'useAcceptInvitationMutation', 'rememberInvite', 'forgetInvite', 'INVITATION_WRONG_ACCOUNT', 'switchOrganization', 'id="accept-invite"']) assert.ok(a.includes(k), k);
    assert.match(read('pages/login.js'), /afterLoginPath\(\)/); assert.match(read('pages/signup.js'), /pendingInvite/);
    assert.match(read('components/layout/AppLayout.js'), /<ViewerNotice \/>/); assert.match(read('components/layout/ViewerNotice.js'), /view-only/);
    assert.match(read('store/api/baseApi.js'), /'Team'/);
  });
});
