// What a published picture ACTUALLY shows, as read by a vision model - kept beside what the brief planned. `visual` holds the checked attributes, `visual_status` says
// whether the picture was read (read / unavailable / skipped), `media_url` is the picture that was (or will be) looked at.
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.addColumn('post_performance', 'visual', { type: Sequelize.JSON, allowNull: true });
    await queryInterface.addColumn('post_performance', 'visual_status', { type: Sequelize.STRING(12), allowNull: true });
    await queryInterface.addColumn('post_performance', 'visual_attempts', { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 });
    await queryInterface.addColumn('post_performance', 'visual_read_at', { type: Sequelize.DATE, allowNull: true });
    await queryInterface.addColumn('post_performance', 'media_url', { type: Sequelize.TEXT, allowNull: true });
    await queryInterface.addIndex('post_performance', ['organization_id', 'visual_status'], { name: 'idx_post_performance_org_visual' });
  },
  async down(queryInterface) {
    await queryInterface.removeIndex('post_performance', 'idx_post_performance_org_visual');
    for (const c of ['media_url', 'visual_read_at', 'visual_attempts', 'visual_status', 'visual']) await queryInterface.removeColumn('post_performance', c);
  },
};
