const express = require('express');
const controller = require('../controllers/team.controller');
const authenticate = require('../middlewares/authenticate.middleware');
const validate = require('../middlewares/validate.middleware');
const { authRateLimiter } = require('../middlewares/rateLimiter.middleware');
const { inviteSchema, roleSchema, tokenSchema } = require('../validators/team.validator');

// Mounted at /organizations (the team of a business) and at /invitations (the person who received a link).
const inBusiness = express.Router();
inBusiness.use(authenticate);
inBusiness.get('/:organizationId/members', controller.members);
inBusiness.patch('/:organizationId/members/:memberUserId', validate(roleSchema), controller.changeRole);
inBusiness.delete('/:organizationId/members/:memberUserId', controller.remove);
inBusiness.get('/:organizationId/invitations', controller.invitations);
inBusiness.post('/:organizationId/invitations', validate(inviteSchema), controller.invite);
inBusiness.post('/:organizationId/invitations/:invitationId/resend', controller.resend);
inBusiness.delete('/:organizationId/invitations/:invitationId', controller.revoke);

const forInvitee = express.Router();
forInvitee.get('/preview', authRateLimiter, controller.preview); // public: the token is the credential
forInvitee.post('/accept', authRateLimiter, authenticate, validate(tokenSchema), controller.accept);

module.exports = { inBusiness, forInvitee };
