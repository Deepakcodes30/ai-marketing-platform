module.exports = (sequelize, DataTypes) => {
  const Carousel = sequelize.define(
    'Carousel',
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      organizationId: { type: DataTypes.INTEGER, allowNull: false, field: 'organization_id' },
      topic: { type: DataTypes.STRING, allowNull: false },
      pillarName: { type: DataTypes.STRING, allowNull: true, field: 'pillar_name' },
      coverHeadline: { type: DataTypes.STRING, allowNull: true, field: 'cover_headline' },
      coverSubtext: { type: DataTypes.STRING, allowNull: true, field: 'cover_subtext' },
      coverImageUrl: { type: DataTypes.STRING, allowNull: true, field: 'cover_image_url' },
      sourceProductId: { type: DataTypes.INTEGER, allowNull: true, field: 'source_product_id' },
      cta: { type: DataTypes.STRING, allowNull: true },
      slides: { type: DataTypes.JSON, allowNull: true },
      // v2: the whole story plan (concept, format, visual theme, design system, per-slide role/words/visual/layout/transition, warnings)
      plan: { type: DataTypes.JSON, allowNull: true },
      engineVersion: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 1, field: 'engine_version' },
      archetype: { type: DataTypes.STRING, allowNull: true },
      opportunityId: { type: DataTypes.INTEGER, allowNull: true, field: 'opportunity_id' },
      // sent with every carousel so the screen never keeps its own copy of the number
      slideRegenerationLimit: { // the service sets this from the published credit rules before returning a carousel
        type: DataTypes.VIRTUAL,
        get() { return this.getDataValue('slideRegenerationLimit') ?? require('../config/creditRules')().slideRegenerations; },
      },
      status: {
        type: DataTypes.ENUM('pending', 'completed', 'failed'),
        allowNull: false,
        defaultValue: 'pending',
      },
      errorMessage: { type: DataTypes.TEXT, allowNull: true, field: 'error_message' },
      source: {
        type: DataTypes.ENUM('manual', 'ai_generated'),
        allowNull: false,
        defaultValue: 'ai_generated',
      },
    },
    {
      tableName: 'carousels',
      underscored: true,
      timestamps: true,
    }
  );

  // What a browser gets: the product photo behind the slides is private when the person uploaded it, so it goes out as a signed link that runs out.
  const plain = Carousel.prototype.toJSON;
  Carousel.prototype.toJSON = function toJSON() {
    const out = plain.call(this);
    if (!out.plan?.productPhotoUrl && !out.plan?.references) return out;
    const { show } = require('../services/referencePhotos.service');
    return { ...out, plan: { ...out.plan, productPhotoUrl: show(out.organizationId, out.plan.productPhotoUrl), references: (out.plan.references || []).map(({ url, ...r }) => r) } };
  };

  return Carousel;
};
