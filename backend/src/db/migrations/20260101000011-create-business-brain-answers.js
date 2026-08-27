'use strict';

module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.createTable('business_brain_answers', {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true },
      organization_id: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: { model: 'organizations', key: 'id' },
        onDelete: 'CASCADE',
      },
      // null for free-form custom questions; set to a fixed key (e.g.
      // "sells", "tone") for the 7 standard questions, so those can be
      // looked up and overwritten instead of accumulating duplicates.
      question_key: { type: Sequelize.STRING, allowNull: true },
      question: { type: Sequelize.TEXT, allowNull: false },
      answer: { type: Sequelize.TEXT, allowNull: false },
      created_at: { type: Sequelize.DATE, allowNull: false },
      updated_at: { type: Sequelize.DATE, allowNull: false },
    });

    await queryInterface.addIndex('business_brain_answers', ['organization_id', 'question_key']);
  },

  down: async (queryInterface) => {
    await queryInterface.dropTable('business_brain_answers');
  },
};
