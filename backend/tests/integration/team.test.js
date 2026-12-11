const h = require('../helpers/db');
const { start } = require('../helpers/http');
const { test, describe, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const email = require('../../src/services/email.service');
const { hashToken } = require('../../src/utils/generateToken.util');

let srv; let sent; let sendOk = true;
before(async () => { srv = await start(); });
after(async () => { await srv.close(); await h.sequelize.close(); });
beforeEach(() => { sent = []; sendOk = true; email.sendInvitationEmail = async (m) => { if (!sendOk) throw new Error('smtp down'); sent.push(m); return { success: true }; }; });

const inv = (ws, token, body) => srv.call('POST', `/organizations/${ws.org}/invitations`, { token, body });
const members = async (ws, token = ws.owner.token) => (await srv.call('GET', `/organizations/${ws.org}/members`, { token })).json.data.members;
const roleOf = async (ws, userId) => (await members(ws)).find((m) => m.userId === userId)?.role;
const accept = (token, raw) => srv.call('POST', '/invitations/accept', { token, body: { token: raw } });
const addr = () => `guest-${h.unique()}@example.com`;
const newUser = (email_ = addr(), verified = true) => h.makeUser({ email: email_, is_email_verified: verified ? 1 : 0 });
const emailOf = async (u) => (await h.models.User.findByPk(u.id)).email;

describe('inviting', () => {
  test('the owner invites; an email goes out with a link token, only its hash is stored', async () => {
    const ws = await h.makeWorkspace(); const to = addr();
    const r = await inv(ws, ws.owner.token, { email: to.toUpperCase(), role: 'editor' });
    assert.equal(r.status, 201); assert.equal(r.json.data.emailSent, true); assert.equal(r.json.data.invitation.status, 'pending'); assert.equal(r.json.data.invitation.role, 'editor');
    assert.equal(sent.length, 1); assert.equal(sent[0].to, to); assert.match(sent[0].rawToken, /^[0-9a-f]{64}$/);
    const row = await h.models.OrganizationInvitation.scope('withSecrets').findOne({ where: { organizationId: ws.org, email: to } });
    assert.equal(row.tokenHash, hashToken(sent[0].rawToken)); assert.notEqual(row.tokenHash, sent[0].rawToken);
    assert.ok(!JSON.stringify(r.json).includes(row.tokenHash), 'the hash never reaches a client');
  });
  test('who may invite whom', async () => {
    const ws = await h.makeWorkspace(); const admin = await ws.withRole('admin'); const editor = await ws.withRole('editor'); const viewer = await ws.withRole('viewer');
    assert.equal((await inv(ws, admin.token, { email: addr(), role: 'admin' })).status, 403);
    assert.equal((await inv(ws, admin.token, { email: addr(), role: 'viewer' })).status, 201);
    assert.equal((await inv(ws, ws.owner.token, { email: addr(), role: 'admin' })).status, 201);
    assert.equal((await inv(ws, editor.token, { email: addr(), role: 'viewer' })).status, 403);
    assert.equal((await inv(ws, viewer.token, { email: addr(), role: 'viewer' })).status, 403);
    assert.equal((await inv(ws, ws.owner.token, { email: addr(), role: 'owner' })).status, 422, 'nobody is invited as an owner');
    assert.equal((await inv(ws, ws.owner.token, { email: 'not-an-email', role: 'viewer' })).status, 422);
  });
  test('someone already in the business cannot be invited; inviting twice sends a new link and keeps one open invitation', async () => {
    const ws = await h.makeWorkspace(); const member = await ws.withRole('viewer'); const to = addr();
    const known = addr(); await h.models.User.update({ email: known }, { where: { id: member.id } });
    assert.equal((await inv(ws, ws.owner.token, { email: known, role: 'editor' })).status, 409);
    await inv(ws, ws.owner.token, { email: to, role: 'viewer' }); const again = await inv(ws, ws.owner.token, { email: to, role: 'editor' });
    assert.equal(again.status, 201); assert.equal(again.json.data.invitation.role, 'editor'); assert.equal(sent.length, 2); assert.notEqual(sent[0].rawToken, sent[1].rawToken);
    const list = (await srv.call('GET', `/organizations/${ws.org}/invitations`, { token: ws.owner.token })).json.data.invitations; assert.equal(list.length, 1);
    assert.equal((await accept((await newUser(to)).token, sent[0].rawToken)).status, 404, 'the first link no longer works');
  });
  test('if the email cannot be sent the invitation is still saved and the answer says so; it can be sent again', async () => {
    const ws = await h.makeWorkspace(); sendOk = false;
    const r = await inv(ws, ws.owner.token, { email: addr(), role: 'viewer' }); assert.equal(r.status, 201); assert.equal(r.json.data.emailSent, false);
    sendOk = true; const id = r.json.data.invitation.id;
    const again = await srv.call('POST', `/organizations/${ws.org}/invitations/${id}/resend`, { token: ws.owner.token }); assert.equal(again.status, 200); assert.equal(again.json.data.emailSent, true); assert.equal(sent.length, 1);
  });
  test('only owners and admins see the open invitations; every member sees the team', async () => {
    const ws = await h.makeWorkspace(); const editor = await ws.withRole('editor'); const viewer = await ws.withRole('viewer');
    assert.equal((await srv.call('GET', `/organizations/${ws.org}/invitations`, { token: editor.token })).status, 403);
    const team = await members(ws, viewer.token); assert.equal(team.length, 3); assert.equal(team[0].role, 'owner'); assert.ok(team.find((m) => m.isYou).userId === viewer.id); assert.ok(team.every((m) => m.email && m.name !== undefined));
  });
  test('another business cannot see or change this team', async () => {
    const a = await h.makeWorkspace(); const b = await h.makeWorkspace();
    assert.equal((await srv.call('GET', `/organizations/${a.org}/members`, { token: b.owner.token })).status, 404);
    assert.equal((await srv.call('POST', `/organizations/${a.org}/invitations`, { token: b.owner.token, body: { email: addr(), role: 'viewer' } })).status, 404);
  });
});

describe('accepting', () => {
  const invited = async (ws, role = 'editor', to = addr()) => { await inv(ws, ws.owner.token, { email: to, role }); return { to, raw: sent[sent.length - 1].rawToken }; };

  test('the preview needs no login and shows the business, inviter and role, but not the full address', async () => {
    const ws = await h.makeWorkspace(); const { to, raw } = await invited(ws, 'viewer');
    const r = await srv.call('GET', `/invitations/preview?token=${raw}`); assert.equal(r.status, 200);
    const p = r.json.data.invitation; assert.equal(p.role, 'viewer'); assert.equal(p.state, 'pending'); assert.ok(p.organizationName); assert.ok(!JSON.stringify(p).includes(to)); assert.match(p.emailHint, /^.\*+@example\.com$/);
    assert.equal((await srv.call('GET', '/invitations/preview?token=nonsense-token-value')).status, 404);
  });
  test('the person it was sent to accepts and joins with that role', async () => {
    const ws = await h.makeWorkspace(); const { to, raw } = await invited(ws, 'editor'); const user = await newUser(to);
    const r = await accept(user.token, raw); assert.equal(r.status, 200); assert.equal(r.json.data.organizationId, ws.org); assert.equal(r.json.data.role, 'editor');
    assert.equal(await roleOf(ws, user.id), 'editor');
    assert.equal((await srv.call('GET', `/invitations/preview?token=${raw}`)).json.data.invitation.state, 'accepted');
    const again = await accept(user.token, raw); assert.equal(again.status, 200); assert.equal(again.json.data.alreadyMember, true); assert.equal((await members(ws)).length, 2, 'accepting twice adds nobody twice');
  });
  test('a different account cannot use the link, and the link stays usable for the right one', async () => {
    const ws = await h.makeWorkspace(); const { to, raw } = await invited(ws); const other = await newUser();
    const r = await accept(other.token, raw); assert.equal(r.status, 403); assert.equal(r.json.error.code, 'INVITATION_WRONG_ACCOUNT');
    assert.equal(await roleOf(ws, other.id), undefined); assert.equal((await accept((await newUser(to)).token, raw)).status, 200);
  });
  test('an account that has not verified its email cannot accept', async () => {
    const ws = await h.makeWorkspace(); const { to, raw } = await invited(ws); const u = await newUser(to, false);
    const r = await h.models.User.findByPk(u.id); assert.equal(r.isEmailVerified, false);
    const res = await accept(u.token, raw); assert.ok([403].includes(res.status), String(res.status)); assert.equal(await roleOf(ws, u.id), undefined);
  });
  test('expired, cancelled and used links are refused with a clear reason', async () => {
    const ws = await h.makeWorkspace();
    const a = await invited(ws); await h.models.OrganizationInvitation.update({ expiresAt: new Date(Date.now() - 1000) }, { where: { organizationId: ws.org, email: a.to } });
    const ua = await newUser(a.to); const ra = await accept(ua.token, a.raw); assert.equal(ra.status, 410); assert.equal(ra.json.error.code, 'INVITATION_EXPIRED');
    assert.equal((await srv.call('GET', `/invitations/preview?token=${a.raw}`)).json.data.invitation.state, 'expired');
    const b = await invited(ws); const list = (await srv.call('GET', `/organizations/${ws.org}/invitations`, { token: ws.owner.token })).json.data.invitations; const idB = list.find((i) => i.email === b.to).id;
    assert.equal((await srv.call('DELETE', `/organizations/${ws.org}/invitations/${idB}`, { token: ws.owner.token })).status, 200);
    const rb = await accept((await newUser(b.to)).token, b.raw); assert.equal(rb.status, 410); assert.equal(rb.json.error.code, 'INVITATION_REVOKED');
  });
  test('accepting needs a login', async () => { assert.equal((await srv.call('POST', '/invitations/accept', { body: { token: 'x'.repeat(64) } })).status, 401); });
  test('two people racing for one link: exactly one membership', async () => {
    const ws = await h.makeWorkspace(); const { to, raw } = await invited(ws); const u = await newUser(to);
    const rs = await Promise.all([accept(u.token, raw), accept(u.token, raw), accept(u.token, raw)]);
    assert.ok(rs.every((r) => [200, 410].includes(r.status)), rs.map((r) => r.status).join()); assert.equal((await members(ws)).filter((m) => m.userId === u.id).length, 1);
  });
});

describe('changing roles and removing people', () => {
  test('the owner changes roles; an admin only between editor and viewer; nobody changes an owner or themselves', async () => {
    const ws = await h.makeWorkspace(); const admin = await ws.withRole('admin'); const editor = await ws.withRole('editor'); const viewer = await ws.withRole('viewer');
    const ch = (token, id, role) => srv.call('PATCH', `/organizations/${ws.org}/members/${id}`, { token, body: { role } });
    assert.equal((await ch(ws.owner.token, editor.id, 'admin')).status, 200); assert.equal(await roleOf(ws, editor.id), 'admin');
    assert.equal((await ch(admin.token, viewer.id, 'editor')).status, 200); assert.equal(await roleOf(ws, viewer.id), 'editor');
    assert.equal((await ch(admin.token, viewer.id, 'admin')).status, 403, 'an admin cannot make an admin');
    assert.equal((await ch(admin.token, editor.id, 'viewer')).status, 403, 'an admin cannot demote another admin');
    assert.equal((await ch(admin.token, ws.owner.id, 'viewer')).status, 403); assert.equal((await ch(ws.owner.token, ws.owner.id, 'viewer')).status, 400); assert.equal((await ch(admin.token, admin.id, 'editor')).status, 400);
    assert.equal((await ch(viewer.token, editor.id, 'viewer')).status, 403); assert.equal(await roleOf(ws, ws.owner.id), 'owner');
  });
  test('a new role applies on the very next request', async () => {
    const ws = await h.makeWorkspace(); const u = await ws.withRole('editor');
    const make = () => srv.call('POST', `/organizations/${ws.org}/personas`, { token: u.token, body: { name: 'P' } });
    assert.notEqual((await make()).status, 403);
    await srv.call('PATCH', `/organizations/${ws.org}/members/${u.id}`, { token: ws.owner.token, body: { role: 'viewer' } });
    assert.equal((await make()).status, 403);
  });
  test('removing: owner removes anyone but an owner; an admin removes editors and viewers; a removed person is locked out at once', async () => {
    const ws = await h.makeWorkspace(); const admin = await ws.withRole('admin'); const admin2 = await ws.withRole('admin'); const editor = await ws.withRole('editor'); const viewer = await ws.withRole('viewer');
    const rm = (token, id) => srv.call('DELETE', `/organizations/${ws.org}/members/${id}`, { token });
    assert.equal((await rm(admin.token, admin2.id)).status, 403); assert.equal((await rm(admin.token, ws.owner.id)).status, 403); assert.equal((await rm(viewer.token, editor.id)).status, 403);
    assert.equal((await rm(admin.token, editor.id)).status, 200);
    assert.equal((await srv.call('GET', `/organizations/${ws.org}`, { token: editor.token })).status, 404, 'the removed person can no longer see the business');
    assert.equal((await rm(ws.owner.token, admin2.id)).status, 200); assert.equal((await members(ws)).length, 3);
    assert.equal((await rm(ws.owner.token, 999999)).status, 404);
  });
  test('anyone but an owner can leave; the owner cannot', async () => {
    const ws = await h.makeWorkspace(); const viewer = await ws.withRole('viewer'); await h.models.User.update({ lastActiveOrganizationId: ws.org }, { where: { id: viewer.id } });
    const rm = (token, id) => srv.call('DELETE', `/organizations/${ws.org}/members/${id}`, { token });
    assert.equal((await rm(ws.owner.token, ws.owner.id)).status, 403);
    const r = await rm(viewer.token, viewer.id); assert.equal(r.status, 200); assert.equal(r.json.data.left, true);
    assert.equal((await h.models.User.findByPk(viewer.id)).lastActiveOrganizationId, null);
    assert.equal((await members(ws)).length, 1);
  });
});
