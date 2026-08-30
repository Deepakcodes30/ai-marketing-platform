'use strict';

module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.changeColumn('social_accounts', 'profile_picture_url', {
      type: Sequelize.TEXT,
      allowNull: true,
    });
    // Same underlying risk: arbitrary external URLs a user provides can
    // carry long tracking/query parameters in the real world, unlike our
    // own storage-generated URLs (logoUrl, imageUrl, etc.) which are short
    // and controlled, and are left as-is.
    await queryInterface.changeColumn('products', 'url', {
      type: Sequelize.TEXT,
      allowNull: true,
    });
    await queryInterface.changeColumn('website_imports', 'source_url', {
      type: Sequelize.TEXT,
      allowNull: false,
    });
  },

  down: async (queryInterface, Sequelize) => {
    await queryInterface.changeColumn('social_accounts', 'profile_picture_url', {
      type: Sequelize.STRING,
      allowNull: true,
    });
    await queryInterface.changeColumn('products', 'url', {
      type: Sequelize.STRING,
      allowNull: true,
    });
    await queryInterface.changeColumn('website_imports', 'source_url', {
      type: Sequelize.STRING,
      allowNull: false,
    });
  },
};
