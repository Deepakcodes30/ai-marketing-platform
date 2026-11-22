'use strict';

// Phase 3.
//   creative_asset_profiles: ONE structured record per generated asset (a creative, a carousel or a video): what it is about (product, audience, pillar, the
//     content opportunity it came from), what it is for (objective, funnel stage, placements) and how good it is (quality status, score, product accuracy). Ad
//     asset selection reads these instead of a one-line label.
//   videos.quality / quality_status: the video-specific review (script coverage, hook timing, pacing, caption alignment, measured duration and audio).
//   videos.opportunity_id and scripts.opportunity_id: the content opportunity a script/video was built from.
// Nothing is backfilled here: profiles are created when an asset completes, and built on demand for older assets (creativeAssetProfile.service).
const ASSET_TYPES = ['creative', 'carousel', 'video'];
const QUALITY = ['passed', 'needs_review', 'unjudged', 'failed'];

module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.createTable('creative_asset_profiles', {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true },
      organization_id: { type: Sequelize.INTEGER, allowNull: false },
      asset_type: { type: Sequelize.ENUM(...ASSET_TYPES), allowNull: false },
      asset_id: { type: Sequelize.INTEGER, allowNull: false },
      product_id: { type: Sequelize.INTEGER, allowNull: true },
      persona_id: { type: Sequelize.INTEGER, allowNull: true },
      pillar_name: { type: Sequelize.STRING(100), allowNull: true },
      opportunity_id: { type: Sequelize.INTEGER, allowNull: true },
      objective: { type: Sequelize.STRING(300), allowNull: true },
      funnel_stage: { type: Sequelize.STRING(30), allowNull: true },
      hook: { type: Sequelize.TEXT, allowNull: true },
      angle: { type: Sequelize.TEXT, allowNull: true },
      offer: { type: Sequelize.STRING(300), allowNull: true },
      aspect_ratio: { type: Sequelize.STRING(20), allowNull: true },
      placements: { type: Sequelize.JSON, allowNull: true },
      visual_summary: { type: Sequelize.TEXT, allowNull: true },
      brief: { type: Sequelize.JSON, allowNull: true },
      brand_compliance: { type: Sequelize.JSON, allowNull: true },
      product_accuracy: { type: Sequelize.JSON, allowNull: true },
      quality_score: { type: Sequelize.DECIMAL(4, 2), allowNull: true },
      quality_status: { type: Sequelize.ENUM(...QUALITY), allowNull: false, defaultValue: 'unjudged' },
      quality_notes: { type: Sequelize.JSON, allowNull: true },
      approval_status: { type: Sequelize.ENUM('unreviewed', 'approved', 'rejected'), allowNull: false, defaultValue: 'unreviewed' },
      performance: { type: Sequelize.JSON, allowNull: true },
      asset_created_at: { type: Sequelize.DATE, allowNull: true },
      created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('CURRENT_TIMESTAMP') },
      updated_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('CURRENT_TIMESTAMP') },
    });
    await queryInterface.addIndex('creative_asset_profiles', ['organization_id', 'asset_type', 'asset_id'], { unique: true, name: 'creative_asset_profiles_asset_unique' });
    await queryInterface.addIndex('creative_asset_profiles', ['organization_id', 'quality_status'], { name: 'creative_asset_profiles_quality' });
    await queryInterface.addIndex('creative_asset_profiles', ['organization_id', 'product_id'], { name: 'creative_asset_profiles_product' });

    await queryInterface.addColumn('videos', 'quality_status', { type: Sequelize.ENUM('passed', 'needs_review', 'failed'), allowNull: true });
    await queryInterface.addColumn('videos', 'quality', { type: Sequelize.JSON, allowNull: true });
    await queryInterface.addColumn('videos', 'opportunity_id', { type: Sequelize.INTEGER, allowNull: true });
    await queryInterface.addColumn('scripts', 'opportunity_id', { type: Sequelize.INTEGER, allowNull: true });
  },
  down: async (queryInterface) => {
    await queryInterface.removeColumn('scripts', 'opportunity_id');
    await queryInterface.removeColumn('videos', 'opportunity_id');
    await queryInterface.removeColumn('videos', 'quality');
    await queryInterface.removeColumn('videos', 'quality_status');
    await queryInterface.dropTable('creative_asset_profiles');
  },
};
