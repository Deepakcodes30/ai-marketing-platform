// Carousel archetypes: the Content Opportunity Engine chooses one per idea, and a carousel records the archetype it was built as.
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.addColumn('content_opportunities', 'archetype', { type: Sequelize.STRING(40), allowNull: true });
    await queryInterface.addColumn('carousels', 'archetype', { type: Sequelize.STRING(40), allowNull: true });
  },
  async down(queryInterface) {
    await queryInterface.removeColumn('carousels', 'archetype');
    await queryInterface.removeColumn('content_opportunities', 'archetype');
  },
};
