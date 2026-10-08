// Content DNA: how each published post performed, and what it was made of. One row per published social post.
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable('post_performance', {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false },
      organization_id: { type: Sequelize.INTEGER, allowNull: false },
      social_post_id: { type: Sequelize.INTEGER, allowNull: false },
      social_account_id: { type: Sequelize.INTEGER, allowNull: false },
      platform: { type: Sequelize.STRING(20), allowNull: false },
      platform_post_id: { type: Sequelize.STRING(120), allowNull: true },
      published_at: { type: Sequelize.DATE, allowNull: true },
      reach: { type: Sequelize.INTEGER, allowNull: true },
      likes: { type: Sequelize.INTEGER, allowNull: true },
      comments: { type: Sequelize.INTEGER, allowNull: true },
      shares: { type: Sequelize.INTEGER, allowNull: true },
      saves: { type: Sequelize.INTEGER, allowNull: true },
      engagements: { type: Sequelize.INTEGER, allowNull: true },
      engagement_rate: { type: Sequelize.DECIMAL(9, 6), allowNull: true },
      basis: { type: Sequelize.STRING(10), allowNull: true },
      attributes: { type: Sequelize.JSON, allowNull: true },
      lineage: { type: Sequelize.JSON, allowNull: true },
      metrics_synced_at: { type: Sequelize.DATE, allowNull: true },
      assessed_at: { type: Sequelize.DATE, allowNull: true },
      verdict: { type: Sequelize.STRING(8), allowNull: true },
      created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('CURRENT_TIMESTAMP') },
      updated_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('CURRENT_TIMESTAMP') },
    });
    await queryInterface.addIndex('post_performance', ['social_post_id'], { name: 'uq_post_performance_post', unique: true });
    await queryInterface.addIndex('post_performance', ['organization_id', 'published_at'], { name: 'idx_post_performance_org_published' });
  },
  async down(queryInterface) {
    await queryInterface.dropTable('post_performance');
  },
};
