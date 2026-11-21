'use strict';

// Records, on each AI call, a short fingerprint of the Business Brain text the call was given (the first 16 characters of the same SHA-256 that names a
// saved Brain version). It answers "what did the AI know when it wrote this?" for every kind of output without adding a column to each content table.
// Only a hash is stored - never the text. Calls that were not given a Brain context, and every older row, stay empty.
module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.addColumn('ai_usage_events', 'context_fingerprint', { type: Sequelize.STRING(16), allowNull: true });
  },
  down: async (queryInterface) => {
    await queryInterface.removeColumn('ai_usage_events', 'context_fingerprint');
  },
};
