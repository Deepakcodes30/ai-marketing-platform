module.exports = (sequelize, DataTypes) => {
  const User = sequelize.define(
    'User',
    {
      id: {
        type: DataTypes.INTEGER,
        primaryKey: true,
        autoIncrement: true,
      },
      name: {
        type: DataTypes.STRING,
        allowNull: false,
      },
      email: {
        type: DataTypes.STRING,
        allowNull: false,
        unique: true,
        validate: { isEmail: true },
      },
      passwordHash: {
        type: DataTypes.STRING,
        allowNull: true, // null for future OAuth-only users (Google/Apple/Microsoft)
        field: 'password_hash',
      },
      authProvider: {
        type: DataTypes.ENUM('local', 'google', 'apple', 'microsoft'),
        allowNull: false,
        defaultValue: 'local',
        field: 'auth_provider',
      },
      isPlatformAdmin: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: false,
        field: 'is_platform_admin',
      },
      isEmailVerified: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: false,
        field: 'is_email_verified',
      },
      emailVerificationTokenHash: {
        type: DataTypes.STRING,
        allowNull: true,
        field: 'email_verification_token_hash',
      },
      emailVerificationExpiresAt: {
        type: DataTypes.DATE,
        allowNull: true,
        field: 'email_verification_expires_at',
      },
      passwordResetTokenHash: {
        type: DataTypes.STRING,
        allowNull: true,
        field: 'password_reset_token_hash',
      },
      passwordResetExpiresAt: {
        type: DataTypes.DATE,
        allowNull: true,
        field: 'password_reset_expires_at',
      },
      lastLoginAt: {
        type: DataTypes.DATE,
        allowNull: true,
        field: 'last_login_at',
      },
      lastActiveOrganizationId: {
        type: DataTypes.INTEGER,
        allowNull: true,
        field: 'last_active_organization_id',
      },
      status: { type: DataTypes.STRING(12), allowNull: false, defaultValue: 'active' }, // active | suspended, see accountStatus.service
      suspendedAt: { type: DataTypes.DATE, allowNull: true, field: 'suspended_at' },
    },
    {
      tableName: 'users',
      underscored: true,
      timestamps: true,
      // Secrets are excluded by default on every query. Use
      // User.scope('withSecrets') explicitly wherever a hash is needed
      // (login, password reset, etc.) so they never leak into an API response.
      defaultScope: {
        attributes: {
          exclude: [
            'passwordHash',
            'emailVerificationTokenHash',
            'passwordResetTokenHash',
          ],
        },
      },
      scopes: {
        withSecrets: {
          attributes: {},
        },
      },
    }
  );

  return User;
};
