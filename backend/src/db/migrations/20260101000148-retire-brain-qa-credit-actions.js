'use strict';

// The Business Brain question cards and "ask" box were removed (nothing else ever read their answers). Their prices stay in the table so past
// charges in the credit history keep their label, but they are switched off, so nothing can charge them again.
const KEYS = ['brain_answer', 'brain_ask'];

module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.bulkUpdate('credit_actions', { is_active: false }, { action_key: { [Sequelize.Op.in]: KEYS } });
  },
  down: async (queryInterface, Sequelize) => {
    await queryInterface.bulkUpdate('credit_actions', { is_active: true }, { action_key: { [Sequelize.Op.in]: KEYS } });
  },
};
