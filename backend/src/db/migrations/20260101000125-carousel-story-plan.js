// Carousel engine v2: a carousel is one planned story, so the whole plan (concept, format, theme, design system, every slide's role/words/visual/layout/
// transition) is stored with it. Rows made before this migration keep engine_version 1 and no plan.
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.addColumn('carousels', 'plan', { type: Sequelize.JSON, allowNull: true });
    await queryInterface.addColumn('carousels', 'engine_version', { type: Sequelize.INTEGER, allowNull: false, defaultValue: 1 });
    await queryInterface.addColumn('carousels', 'opportunity_id', { type: Sequelize.INTEGER, allowNull: true });
  },
  async down(queryInterface) {
    await queryInterface.removeColumn('carousels', 'opportunity_id');
    await queryInterface.removeColumn('carousels', 'engine_version');
    await queryInterface.removeColumn('carousels', 'plan');
  },
};
