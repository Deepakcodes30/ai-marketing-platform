module.exports = (sequelize, DataTypes) => {
  const InboxItem = sequelize.define(
    'InboxItem',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      organizationId: { type: DataTypes.INTEGER, allowNull: false, field: 'organization_id' },
      socialAccountId: { type: DataTypes.INTEGER, allowNull: false, field: 'social_account_id' },
      type: { type: DataTypes.ENUM('comment', 'message', 'mention'), allowNull: false },
      platform: { type: DataTypes.ENUM('facebook', 'instagram'), allowNull: false },
      externalId: { type: DataTypes.STRING, allowNull: false, field: 'external_id' },
      fromName: { type: DataTypes.STRING, allowNull: true, field: 'from_name' },
      fromPlatformId: { type: DataTypes.STRING, allowNull: true, field: 'from_platform_id' },
      content: { type: DataTypes.TEXT, allowNull: true },
      sourcePostId: { type: DataTypes.STRING, allowNull: true, field: 'source_post_id' },
      permalink: { type: DataTypes.TEXT, allowNull: true },
      classification: {
        type: DataTypes.ENUM('customer_question', 'complaint', 'lead', 'spam', 'praise', 'purchase_intent'),
        allowNull: true,
      },
      status: {
        type: DataTypes.ENUM('unread', 'read', 'replied', 'archived'),
        allowNull: false,
        defaultValue: 'unread',
      },
      receivedAt: { type: DataTypes.DATE, allowNull: true, field: 'received_at' },
      suggestedReply: { type: DataTypes.TEXT, allowNull: true, field: 'suggested_reply' },
      severity: { type: DataTypes.ENUM('low', 'medium', 'high'), allowNull: true },
      escalated: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
      importedToLanguageIntel: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false, field: 'imported_to_language_intel' },
    },
    {
      tableName: 'inbox_items',
      underscored: true,
      timestamps: true,
    }
  );

  return InboxItem;
};
