'use strict';

// Makes the social platform list open-ended and records HOW an account was connected.
//  - platform ENUM('facebook','instagram') -> VARCHAR(30) on accounts, posts and inbox items, so adding TikTok, LinkedIn or
//    YouTube later needs no schema change. Existing values are kept exactly as they are.
//  - social_accounts.connection_method: 'facebook_login' (every account that exists today) or 'instagram_login' (an Instagram
//    account connected directly, without a Facebook Page). It decides which API host and token an account uses.
//  - social_accounts.refresh_token / metadata: for platforms whose logins come with a refresh token (TikTok, LinkedIn, YouTube).
module.exports = {
  up: async (queryInterface, Sequelize) => {
    for (const table of ['social_accounts', 'social_posts', 'inbox_items']) {
      await queryInterface.changeColumn(table, 'platform', { type: Sequelize.STRING(30), allowNull: false });
    }
    await queryInterface.addColumn('social_accounts', 'connection_method', {
      type: Sequelize.STRING(30),
      allowNull: false,
      defaultValue: 'facebook_login',
    });
    await queryInterface.addColumn('social_accounts', 'refresh_token', { type: Sequelize.TEXT, allowNull: true });
    await queryInterface.addColumn('social_accounts', 'metadata', { type: Sequelize.JSON, allowNull: true });
  },

  down: async (queryInterface, Sequelize) => {
    await queryInterface.removeColumn('social_accounts', 'metadata');
    await queryInterface.removeColumn('social_accounts', 'refresh_token');
    await queryInterface.removeColumn('social_accounts', 'connection_method');
    // Only safe while every row is still facebook or instagram.
    for (const table of ['social_accounts', 'social_posts', 'inbox_items']) {
      await queryInterface.changeColumn(table, 'platform', { type: Sequelize.ENUM('facebook', 'instagram'), allowNull: false });
    }
  },
};
