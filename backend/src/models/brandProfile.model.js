module.exports = (sequelize, DataTypes) => {
  const BrandProfile = sequelize.define(
    'BrandProfile',
    {
      id: {
        type: DataTypes.INTEGER,
        primaryKey: true,
        autoIncrement: true,
      },
      organizationId: {
        type: DataTypes.INTEGER,
        allowNull: false,
        unique: true,
        field: 'organization_id',
      },
      name: { type: DataTypes.STRING, allowNull: true },
      logoUrl: { type: DataTypes.STRING, allowNull: true, field: 'logo_url' },
      website: { type: DataTypes.STRING, allowNull: true },
      description: { type: DataTypes.TEXT, allowNull: true },
      mission: { type: DataTypes.TEXT, allowNull: true },
      vision: { type: DataTypes.TEXT, allowNull: true },
      values: { type: DataTypes.JSON, allowNull: true },
      toneOfVoice: { type: DataTypes.JSON, allowNull: true, field: 'tone_of_voice' },
      toneNotes: { type: DataTypes.TEXT, allowNull: true, field: 'tone_notes' },
      targetCustomer: { type: DataTypes.TEXT, allowNull: true, field: 'target_customer' },
      positioning: { type: DataTypes.TEXT, allowNull: true },
      usp: { type: DataTypes.TEXT, allowNull: true },
      products: { type: DataTypes.TEXT, allowNull: true },
      pricing: { type: DataTypes.TEXT, allowNull: true },
      competitors: { type: DataTypes.TEXT, allowNull: true },
      brandColors: { type: DataTypes.JSON, allowNull: true, field: 'brand_colors' },
      headingFont: { type: DataTypes.STRING, allowNull: true, field: 'heading_font' },
      bodyFont: { type: DataTypes.STRING, allowNull: true, field: 'body_font' },
      visualStyle: { type: DataTypes.STRING, allowNull: true, field: 'visual_style' },
      alwaysRules: { type: DataTypes.JSON, allowNull: true, field: 'always_rules' },
      neverRules: { type: DataTypes.JSON, allowNull: true, field: 'never_rules' },
    },
    {
      tableName: 'brand_profiles',
      underscored: true,
      timestamps: true,
    }
  );

  return BrandProfile;
};
