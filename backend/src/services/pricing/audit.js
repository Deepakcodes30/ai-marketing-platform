const { AdminAuditLog } = require('../../models');

// Written in the same transaction as the change it records. There is no update or delete.
const record = ({ actorUserId = null, actorLabel, actorRole = null, action, entityType, entityId = null, previous = null, next = null, reason = null, ip = null, session = null, organizationId = null, targetUserId = null }, options = {}) => AdminAuditLog.create(
  { actorUserId, actorLabel, actorRole, action, entityType, entityId: entityId == null ? null : String(entityId), previousValue: previous, newValue: next, reason, ip, session, organizationId, targetUserId },
  options
);

module.exports = { record };
