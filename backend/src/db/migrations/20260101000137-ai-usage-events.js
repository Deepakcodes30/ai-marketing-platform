'use strict';

// Why this table exists: before credits or subscriptions can be priced, we need to know what each kind of action really costs. Every paid provider call
// (AI text, images, video, speech) is recorded here with its REAL units (tokens, images, clips) and who/what it was for. Nothing is charged; this is measurement only.
// It never stores prompts, outputs or any content - only numbers and names. No foreign key on purpose: the cost record must outlive a deleted business.
module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.createTable('ai_usage_events', {
      id: { type: Sequelize.BIGINT, primaryKey: true, autoIncrement: true },
      organization_id: { type: Sequelize.INTEGER, allowNull: true }, // null = could not be attributed to a business (shown in the report so it can be fixed)
      user_id: { type: Sequelize.INTEGER, allowNull: true },
      source: { type: Sequelize.STRING(8), allowNull: false }, // request | system
      job: { type: Sequelize.STRING(60), allowNull: true }, // the scheduled job, for source = system
      route: { type: Sequelize.STRING(160), allowNull: true }, // the user action, e.g. POST /organizations/:organizationId/creatives
      request_id: { type: Sequelize.STRING(80), allowNull: true }, // groups the calls that one action made
      kind: { type: Sequelize.STRING(8), allowNull: false }, // text | image | video | speech
      operation: { type: Sequelize.STRING(80), allowNull: true }, // the feature that asked
      provider: { type: Sequelize.STRING(30), allowNull: true },
      model: { type: Sequelize.STRING(80), allowNull: true },
      status: { type: Sequelize.STRING(6), allowNull: false }, // ok | error
      input_tokens: { type: Sequelize.INTEGER, allowNull: true },
      output_tokens: { type: Sequelize.INTEGER, allowNull: true },
      cached_tokens: { type: Sequelize.INTEGER, allowNull: true },
      images: { type: Sequelize.INTEGER, allowNull: true },
      videos: { type: Sequelize.INTEGER, allowNull: true },
      characters: { type: Sequelize.INTEGER, allowNull: true }, // text-to-speech is billed by the character
      duration_ms: { type: Sequelize.INTEGER, allowNull: true },
      created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('CURRENT_TIMESTAMP') },
    });
    await queryInterface.addIndex('ai_usage_events', ['organization_id', 'created_at'], { name: 'ix_ai_usage_org_time' });
    await queryInterface.addIndex('ai_usage_events', ['created_at'], { name: 'ix_ai_usage_time' });
    await queryInterface.addIndex('ai_usage_events', ['request_id'], { name: 'ix_ai_usage_request' });
  },
  down: async (queryInterface) => {
    await queryInterface.dropTable('ai_usage_events');
  },
};
