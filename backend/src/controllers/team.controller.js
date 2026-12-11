const catchAsync = require('../utils/catchAsync.util');
const { success } = require('../utils/apiResponse.util');
const team = require('../services/team.service');

const members = catchAsync(async (req, res) => success(res, { members: await team.listMembers(req.params.organizationId, req.user.id) }));
const invitations = catchAsync(async (req, res) => success(res, { invitations: await team.listInvitations(req.params.organizationId, req.user.id) }));
const invite = catchAsync(async (req, res) => success(res, await team.invite(req.params.organizationId, req.user.id, req.body), null, 201));
const resend = catchAsync(async (req, res) => success(res, await team.resendInvitation(req.params.organizationId, req.user.id, req.params.invitationId)));
const revoke = catchAsync(async (req, res) => success(res, await team.revokeInvitation(req.params.organizationId, req.user.id, req.params.invitationId)));
const changeRole = catchAsync(async (req, res) => success(res, { member: await team.changeRole(req.params.organizationId, req.user.id, req.params.memberUserId, req.body.role) }));
const remove = catchAsync(async (req, res) => success(res, await team.removeMember(req.params.organizationId, req.user.id, req.params.memberUserId)));
const preview = catchAsync(async (req, res) => success(res, { invitation: await team.preview(req.query.token) }));
const accept = catchAsync(async (req, res) => success(res, await team.accept(req.user.id, req.body.token)));

module.exports = { members, invitations, invite, resend, revoke, changeRole, remove, preview, accept };
