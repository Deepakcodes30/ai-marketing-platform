// Content Generation V2, steps 1 and 2.
//   content_opportunities - structured marketing ideas (audience, pain point, insight, angle, emotion, objective, format)
//   creative_briefs       - the structured brief an image model receives instead of a plain prompt
//   creatives.creative_brief_id - which brief a creative was made from (so "regenerate" reuses it)
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable('content_opportunities', {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true },
      organization_id: { type: Sequelize.INTEGER, allowNull: false },
      content_type: { type: Sequelize.STRING(40), allowNull: false },
      audience: { type: Sequelize.STRING(300), allowNull: false },
      pain_point: { type: Sequelize.TEXT, allowNull: false },
      insight: { type: Sequelize.TEXT, allowNull: false },
      angle: { type: Sequelize.TEXT, allowNull: false },
      desired_emotion: { type: Sequelize.STRING(60), allowNull: false },
      business_objective: { type: Sequelize.STRING(300), allowNull: false },
      format: { type: Sequelize.STRING(40), allowNull: false },
      evidence: { type: Sequelize.JSON, allowNull: true }, // which business facts the idea rests on
      product_name: { type: Sequelize.STRING(255), allowNull: true },
      pillar_name: { type: Sequelize.STRING(100), allowNull: true },
      fingerprint: { type: Sequelize.STRING(64), allowNull: false }, // dedupe key: same idea is not stored twice
      status: { type: Sequelize.ENUM('suggested', 'approved', 'used', 'dismissed'), allowNull: false, defaultValue: 'suggested' },
      created_by_user_id: { type: Sequelize.INTEGER, allowNull: true },
      created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('CURRENT_TIMESTAMP') },
      updated_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('CURRENT_TIMESTAMP') },
    });
    await queryInterface.addIndex('content_opportunities', ['organization_id', 'status']);
    await queryInterface.addIndex('content_opportunities', ['organization_id', 'fingerprint'], { unique: true, name: 'uq_content_opportunities_org_fingerprint' });

    await queryInterface.createTable('creative_briefs', {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true },
      organization_id: { type: Sequelize.INTEGER, allowNull: false },
      opportunity_id: { type: Sequelize.INTEGER, allowNull: true },
      creative_type: { type: Sequelize.STRING(40), allowNull: false },
      aspect_ratio: { type: Sequelize.STRING(10), allowNull: true },
      product_name: { type: Sequelize.STRING(255), allowNull: true },
      concept: { type: Sequelize.TEXT, allowNull: false },
      story_arc: { type: Sequelize.TEXT, allowNull: false },
      hook: { type: Sequelize.TEXT, allowNull: false },
      visual_direction: { type: Sequelize.JSON, allowNull: false },
      typography: { type: Sequelize.JSON, allowNull: false },
      brand: { type: Sequelize.JSON, allowNull: false }, // built by the server from the brand profile, never by the AI
      created_by_user_id: { type: Sequelize.INTEGER, allowNull: true },
      created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('CURRENT_TIMESTAMP') },
      updated_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('CURRENT_TIMESTAMP') },
    });
    await queryInterface.addIndex('creative_briefs', ['organization_id']);
    await queryInterface.addIndex('creative_briefs', ['opportunity_id']);

    await queryInterface.addColumn('creatives', 'creative_brief_id', { type: Sequelize.INTEGER, allowNull: true });
  },
  async down(queryInterface) {
    await queryInterface.removeColumn('creatives', 'creative_brief_id');
    await queryInterface.dropTable('creative_briefs');
    await queryInterface.dropTable('content_opportunities');
  },
};
