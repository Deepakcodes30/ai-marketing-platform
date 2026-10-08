// Content Memory: posts the business published elsewhere (pasted in, or pulled from a connected Facebook page / Instagram account), so the generators avoid repeating them too.
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable('external_posts', {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false },
      organization_id: { type: Sequelize.INTEGER, allowNull: false },
      platform: { type: Sequelize.STRING(30), allowNull: false },
      text: { type: Sequelize.TEXT, allowNull: false },
      topic: { type: Sequelize.STRING(200), allowNull: true },
      url: { type: Sequelize.STRING(500), allowNull: true },
      platform_post_id: { type: Sequelize.STRING(100), allowNull: true },
      source: { type: Sequelize.ENUM('import', 'sync'), allowNull: false, defaultValue: 'import' },
      published_at: { type: Sequelize.DATE, allowNull: true },
      created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('CURRENT_TIMESTAMP') },
      updated_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('CURRENT_TIMESTAMP') },
    });
    await queryInterface.addIndex('external_posts', ['organization_id', 'published_at'], { name: 'idx_external_posts_org_published' });
    await queryInterface.addIndex('external_posts', ['organization_id', 'platform', 'platform_post_id'], { name: 'uq_external_posts_platform_post', unique: true });
  },
  async down(queryInterface) {
    await queryInterface.dropTable('external_posts');
  },
};
