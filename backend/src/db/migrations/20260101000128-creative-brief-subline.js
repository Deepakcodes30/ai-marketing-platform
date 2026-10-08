// The supporting line a creative brief proposes to print under the headline (grounded in the business facts by the server).
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.addColumn('creative_briefs', 'subline', { type: Sequelize.STRING(300), allowNull: true });
  },
  async down(queryInterface) {
    await queryInterface.removeColumn('creative_briefs', 'subline');
  },
};
