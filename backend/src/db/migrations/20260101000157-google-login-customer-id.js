'use strict';

// A Google Ads client account that is reached through a manager (MCC) account needs the manager's id sent as the login-customer-id header on every call.
// It is kept on the ad account row; accounts opened directly have none (NULL) and behave exactly as before.
module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.addColumn('google_ad_accounts', 'login_customer_id', { type: Sequelize.STRING, allowNull: true });
  },
  down: async (queryInterface) => {
    await queryInterface.removeColumn('google_ad_accounts', 'login_customer_id');
  },
};
