'use strict';

// One persona can be marked as the main audience. At most one per business is enforced when it is set (services/persona.service); nothing is marked by
// this migration, so every existing business behaves exactly as before until its owner picks one.
module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.addColumn('personas', 'is_primary', { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: false });
  },
  down: async (queryInterface) => {
    await queryInterface.removeColumn('personas', 'is_primary');
  },
};
