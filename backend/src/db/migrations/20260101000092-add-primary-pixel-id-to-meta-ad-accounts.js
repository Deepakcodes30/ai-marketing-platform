'use strict';

module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.addColumn('meta_ad_accounts', 'primary_pixel_id', {
      type: Sequelize.STRING,
      allowNull: true, // nullable until the user explicitly chooses one
    });
  },

  down: async (queryInterface) => {
    await queryInterface.removeColumn('meta_ad_accounts', 'primary_pixel_id');
  },
};
