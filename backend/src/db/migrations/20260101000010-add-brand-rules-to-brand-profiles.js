'use strict';

module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.addColumn('brand_profiles', 'always_rules', {
      type: Sequelize.JSON,
      allowNull: true,
    });
    await queryInterface.addColumn('brand_profiles', 'never_rules', {
      type: Sequelize.JSON,
      allowNull: true,
    });
  },

  down: async (queryInterface) => {
    await queryInterface.removeColumn('brand_profiles', 'always_rules');
    await queryInterface.removeColumn('brand_profiles', 'never_rules');
  },
};
