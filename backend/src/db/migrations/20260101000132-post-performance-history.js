// Content DNA from posts that were published OUTSIDE this platform: a performance row no longer needs a social post of ours behind it.
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.changeColumn('post_performance', 'social_post_id', { type: Sequelize.INTEGER, allowNull: true });
    await queryInterface.addColumn('post_performance', 'source', { type: Sequelize.STRING(10), allowNull: false, defaultValue: 'platform' });
    await queryInterface.addColumn('post_performance', 'caption', { type: Sequelize.TEXT, allowNull: true });
    await queryInterface.addColumn('post_performance', 'permalink', { type: Sequelize.STRING(500), allowNull: true });
    await queryInterface.addColumn('post_performance', 'media_type', { type: Sequelize.STRING(12), allowNull: true });
    // one row per post on an account, however it got here
    await queryInterface.addIndex('post_performance', ['social_account_id', 'platform_post_id'], { name: 'uq_post_performance_account_post', unique: true });
  },
  async down(queryInterface) {
    await queryInterface.removeIndex('post_performance', 'uq_post_performance_account_post');
    await queryInterface.removeColumn('post_performance', 'media_type');
    await queryInterface.removeColumn('post_performance', 'permalink');
    await queryInterface.removeColumn('post_performance', 'caption');
    await queryInterface.removeColumn('post_performance', 'source');
    await queryInterface.sequelize.query('DELETE FROM post_performance WHERE social_post_id IS NULL');
    await queryInterface.changeColumn('post_performance', 'social_post_id', { type: Sequelize.INTEGER, allowNull: false });
  },
};
