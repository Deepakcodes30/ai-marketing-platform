// Administrators, their invitations and their admin sessions (Admin Phase 3).
module.exports = (sequelize, D) => {
  const id = { type: D.INTEGER, primaryKey: true, autoIncrement: true };
  // The primary owner is always an active Super Admin and stays the owner. The services refuse such a change with an explanation; this is the last line, for any code
  // that forgets to. Access is therefore changed one member at a time, never in bulk.
  const refuse = (why) => { throw new Error(why); };
  const guard = {
    beforeUpdate: (x) => {
      if (x.changed('isPrimaryOwner') && x.previous('isPrimaryOwner')) refuse('The primary owner cannot be changed.');
      if (x.isPrimaryOwner && (x.role !== 'super_admin' || x.status !== 'active')) refuse('The primary owner stays an active Super Admin.');
    },
    beforeDestroy: (x) => { if (x.isPrimaryOwner) refuse('The primary owner cannot be removed.'); },
    beforeBulkUpdate: ({ attributes }) => { if (['isPrimaryOwner', 'role', 'status', 'userId'].some((f) => f in attributes)) refuse('Change administrators one at a time.'); },
    beforeBulkDestroy: () => refuse('Administrators are not deleted.'),
  };
  const AdminMember = sequelize.define('AdminMember', {
    id, isPrimaryOwner: D.BOOLEAN, userId: D.INTEGER, role: D.STRING(30), status: D.STRING(12), grantedBy: D.INTEGER,
    totpSecret: D.TEXT, totpEnabledAt: D.DATE, totpLastStep: D.BIGINT, recoveryCodes: D.JSON,
  }, {
    tableName: 'admin_members', underscored: true, timestamps: true, hooks: guard,
    defaultScope: { attributes: { exclude: ['totpSecret', 'recoveryCodes'] } }, // secrets only where a service asks for them
    scopes: { withSecrets: { attributes: {} } },
  });
  const AdminInvitation = sequelize.define('AdminInvitation', {
    id, email: D.STRING, role: D.STRING(30), tokenHash: D.STRING(64), invitedBy: D.INTEGER, expiresAt: D.DATE,
    acceptedAt: D.DATE, acceptedBy: D.INTEGER, revokedAt: D.DATE, revokedBy: D.INTEGER,
  }, { tableName: 'admin_invitations', underscored: true, timestamps: true, updatedAt: false });
  const AdminSession = sequelize.define('AdminSession', {
    id, memberId: D.INTEGER, userId: D.INTEGER, tokenHash: D.STRING(64), passwordMark: D.STRING(64), mfa: D.BOOLEAN,
    expiresAt: D.DATE, lastSeenAt: D.DATE, revokedAt: D.DATE, ip: D.STRING(64), userAgent: D.STRING,
  }, { tableName: 'admin_sessions', underscored: true, timestamps: true, updatedAt: false });
  return { AdminMember, AdminInvitation, AdminSession };
};
