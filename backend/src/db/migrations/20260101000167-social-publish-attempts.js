'use strict';

// A social post is public the moment the platform accepts it, so before the last call that makes it public the app writes down that it is about to try (and, for Instagram, which
// prepared container it is publishing). If the answer is then lost (timeout, crash) the app knows the outcome is unknown and checks with the platform instead of posting again.
module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.addColumn('social_posts', 'publish_attempt_at', { type: Sequelize.DATE, allowNull: true });
    await queryInterface.addColumn('social_posts', 'publish_container_id', { type: Sequelize.STRING(100), allowNull: true });
  },
  down: async (queryInterface) => {
    await queryInterface.removeColumn('social_posts', 'publish_attempt_at');
    await queryInterface.removeColumn('social_posts', 'publish_container_id');
  },
};
