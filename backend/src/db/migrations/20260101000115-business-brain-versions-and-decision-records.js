'use strict';

// "Why did the AI make this recommendation?" needs two things the platform did not keep:
//   1. WHICH Business Brain / Creative DNA / strategy the AI was looking at. The Brain is assembled live, so it is snapshotted into
//      business_brain_versions (a new version only when its text actually changes), and every campaign stamps the versions it used.
//   2. A record of the decision itself. ai_decision_records holds goal, objective, audience, creative and budget with the reasons, the data used,
//      confidence and risks - one per campaign draft, written when the draft is generated.
module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.createTable('business_brain_versions', {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true },
      organization_id: { type: Sequelize.INTEGER, allowNull: false, references: { model: 'organizations', key: 'id' }, onDelete: 'CASCADE' },
      version: { type: Sequelize.INTEGER, allowNull: false },
      content_hash: { type: Sequelize.STRING(64), allowNull: false },
      context_text: { type: Sequelize.TEXT('long'), allowNull: false },
      summary: { type: Sequelize.JSON, allowNull: true },
      created_at: { type: Sequelize.DATE, allowNull: false },
      updated_at: { type: Sequelize.DATE, allowNull: false },
    });
    await queryInterface.addIndex('business_brain_versions', ['organization_id', 'version'], { unique: true, name: 'uq_brain_version_org_version' });
    await queryInterface.addIndex('business_brain_versions', ['organization_id', 'content_hash'], { name: 'idx_brain_version_org_hash' });

    await queryInterface.createTable('ai_decision_records', {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true },
      organization_id: { type: Sequelize.INTEGER, allowNull: false, references: { model: 'organizations', key: 'id' }, onDelete: 'CASCADE' },
      platform: { type: Sequelize.STRING(10), allowNull: false },
      subject_type: { type: Sequelize.STRING(32), allowNull: false },
      subject_id: { type: Sequelize.INTEGER, allowNull: false },
      business_brain_version: { type: Sequelize.INTEGER, allowNull: true },
      creative_dna_report_id: { type: Sequelize.INTEGER, allowNull: true },
      creative_dna_version: { type: Sequelize.INTEGER, allowNull: true },
      strategy_id: { type: Sequelize.INTEGER, allowNull: true },
      strategy_version: { type: Sequelize.INTEGER, allowNull: true },
      confidence_level: { type: Sequelize.STRING(8), allowNull: false },
      record: { type: Sequelize.JSON, allowNull: false },
      created_by_user_id: { type: Sequelize.INTEGER, allowNull: true },
      created_at: { type: Sequelize.DATE, allowNull: false },
      updated_at: { type: Sequelize.DATE, allowNull: false },
    });
    await queryInterface.addIndex('ai_decision_records', ['subject_type', 'subject_id'], { unique: true, name: 'uq_decision_record_subject' });
    await queryInterface.addIndex('ai_decision_records', ['organization_id', 'created_at'], { name: 'idx_decision_record_org' });

    for (const table of ['campaign_drafts', 'google_campaign_drafts']) {
      await queryInterface.addColumn(table, 'business_brain_version', { type: Sequelize.INTEGER, allowNull: true });
      await queryInterface.addColumn(table, 'creative_dna_version', { type: Sequelize.INTEGER, allowNull: true });
      await queryInterface.addColumn(table, 'strategy_version', { type: Sequelize.INTEGER, allowNull: true });
    }
    for (const table of ['campaign_plans', 'google_campaign_plans']) {
      await queryInterface.addColumn(table, 'business_brain_version', { type: Sequelize.INTEGER, allowNull: true });
      await queryInterface.addColumn(table, 'strategy_version', { type: Sequelize.INTEGER, allowNull: true });
    }
  },
  down: async (queryInterface) => {
    for (const table of ['campaign_plans', 'google_campaign_plans']) {
      await queryInterface.removeColumn(table, 'strategy_version');
      await queryInterface.removeColumn(table, 'business_brain_version');
    }
    for (const table of ['campaign_drafts', 'google_campaign_drafts']) {
      await queryInterface.removeColumn(table, 'strategy_version');
      await queryInterface.removeColumn(table, 'creative_dna_version');
      await queryInterface.removeColumn(table, 'business_brain_version');
    }
    await queryInterface.dropTable('ai_decision_records');
    await queryInterface.dropTable('business_brain_versions');
  },
};
