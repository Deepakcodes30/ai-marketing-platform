module.exports = (sequelize, DataTypes) => {
  const OrganizationMember = sequelize.define(
    'OrganizationMember',
    {
      id: {
        type: DataTypes.INTEGER,
        primaryKey: true,
        autoIncrement: true,
      },
      organizationId: {
        type: DataTypes.INTEGER,
        allowNull: false,
        field: 'organization_id',
      },
      userId: {
        type: DataTypes.INTEGER,
        allowNull: false,
        field: 'user_id',
      },
      role: {
        type: DataTypes.ENUM('owner', 'admin', 'editor', 'viewer'),
        allowNull: false,
        defaultValue: 'owner',
      },
    },
    {
      tableName: 'organization_members',
      underscored: true,
      timestamps: true,
    }
  );

  return OrganizationMember;
};
