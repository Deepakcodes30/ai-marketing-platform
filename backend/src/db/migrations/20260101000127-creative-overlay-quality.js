// Social posts built through the brief pipeline remember the text drawn on them and what the quality check found.
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.addColumn('creatives', 'overlay', { type: Sequelize.JSON, allowNull: true });
    await queryInterface.addColumn('creatives', 'quality', { type: Sequelize.JSON, allowNull: true });
  },
  async down(queryInterface) {
    await queryInterface.removeColumn('creatives', 'quality');
    await queryInterface.removeColumn('creatives', 'overlay');
  },
};
