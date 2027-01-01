'use strict';

// Admin Phase 3: who is an administrator, their invitations and their admin sign-in sessions. Additive only.
const tables = (S) => {
  const int = (allowNull = false) => ({ type: S.INTEGER, allowNull });
  const str = (n, allowNull = false) => ({ type: S.STRING(n), allowNull });
  const when = (allowNull = true) => ({ type: S.DATE, allowNull });
  return {
    admin_members: {
      user_id: int(), role: str(30), status: str(12), granted_by: int(true),
      totp_secret: { type: S.TEXT, allowNull: true }, totp_enabled_at: when(), totp_last_step: { type: S.BIGINT, allowNull: true }, recovery_codes: { type: S.JSON, allowNull: true },
      created_at: when(false), updated_at: when(false),
    },
    admin_invitations: {
      email: str(255), role: str(30), token_hash: str(64), invited_by: int(), expires_at: when(false),
      accepted_at: when(), accepted_by: int(true), revoked_at: when(), revoked_by: int(true), created_at: when(false),
    },
    admin_sessions: {
      member_id: int(), user_id: int(), token_hash: str(64), password_mark: str(64), mfa: { type: S.BOOLEAN, allowNull: false },
      expires_at: when(false), last_seen_at: when(false), revoked_at: when(), ip: str(64, true), user_agent: str(255, true), created_at: when(false),
    },
  };
};

const { assertBackup } = require('../../services/rollbackGuard.service');

module.exports = {
  up: async (q, S) => {
    const have = (await q.showAllTables()).map((t) => String(t.tableName || t));
    for (const [name, columns] of Object.entries(tables(S))) {
      if (!have.includes(name)) await q.createTable(name, { id: { type: S.INTEGER, primaryKey: true, autoIncrement: true }, ...columns });
    }
    const index = (t, cols, opts) => q.addIndex(t, cols, opts).catch((e) => { if (!/Duplicate/i.test(e.message)) throw e; });
    await index('admin_members', ['user_id'], { unique: true, name: 'am_user' });
    await index('admin_invitations', ['token_hash'], { unique: true, name: 'ai_token' });
    await index('admin_invitations', ['email'], { name: 'ai_email' });
    await index('admin_sessions', ['token_hash'], { unique: true, name: 'as_token' });
    await index('admin_sessions', ['member_id'], { name: 'as_member' });
  },
  down: async (q, S) => {
    await assertBackup(q.sequelize, [['administrator(s) with their roles and two-factor sign-in', 'SELECT COUNT(*) AS n FROM admin_members'], ['invitation(s)', 'SELECT COUNT(*) AS n FROM admin_invitations']]);
    for (const name of ['admin_sessions', 'admin_invitations', 'admin_members']) await q.dropTable(name);
  },
};
