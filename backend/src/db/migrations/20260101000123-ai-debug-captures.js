// Holding area for raw AI responses, used ONLY when AI_DEBUG_CAPTURE=true. The text is encrypted (AES-256-GCM, the same key as stored OAuth tokens) and every
// row carries an expiry, so nothing here lives longer than the debugging session it was turned on for.
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable('ai_debug_captures', {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true },
      request_id: { type: Sequelize.STRING(80), allowNull: false },
      operation: { type: Sequelize.STRING(80), allowNull: false },
      provider: { type: Sequelize.STRING(40), allowNull: true },
      model: { type: Sequelize.STRING(120), allowNull: true },
      kind: { type: Sequelize.STRING(40), allowNull: false },
      response_chars: { type: Sequelize.INTEGER, allowNull: false },
      truncated: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: false },
      payload: { type: 'MEDIUMTEXT', allowNull: false }, // encrypted
      expires_at: { type: Sequelize.DATE, allowNull: false },
      created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('CURRENT_TIMESTAMP') },
      updated_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('CURRENT_TIMESTAMP') },
    });
    await queryInterface.addIndex('ai_debug_captures', ['request_id']);
    await queryInterface.addIndex('ai_debug_captures', ['expires_at']);
  },
  async down(queryInterface) {
    await queryInterface.dropTable('ai_debug_captures');
  },
};
