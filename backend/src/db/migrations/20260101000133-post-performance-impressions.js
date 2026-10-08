// A rate says what it is a rate OF: reach, impressions or followers. This stores the impressions that were read and the number the rate was divided by.
module.exports = {
  async up(queryInterface, Sequelize) {
    // 'impressions' is longer than the 10 characters the first version allowed for the basis
    await queryInterface.changeColumn('post_performance', 'basis', { type: Sequelize.STRING(12), allowNull: true });
    await queryInterface.addColumn('post_performance', 'impressions', { type: Sequelize.INTEGER, allowNull: true });
    await queryInterface.addColumn('post_performance', 'rate_denominator', { type: Sequelize.INTEGER, allowNull: true });
    // rows measured by reach already know their denominator
    await queryInterface.sequelize.query("UPDATE post_performance SET rate_denominator = reach WHERE basis = 'reach' AND reach IS NOT NULL");
  },
  async down(queryInterface) {
    await queryInterface.sequelize.query("UPDATE post_performance SET basis = NULL, engagement_rate = NULL WHERE basis = 'impressions'");
    await queryInterface.changeColumn('post_performance', 'basis', { type: Sequelize.STRING(10), allowNull: true });
    await queryInterface.removeColumn('post_performance', 'rate_denominator');
    await queryInterface.removeColumn('post_performance', 'impressions');
  },
};
