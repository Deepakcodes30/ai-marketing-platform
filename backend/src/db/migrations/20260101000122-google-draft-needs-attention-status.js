// A third approved state for Google campaign drafts: created and PAUSED, but something that changes how it spends (conversion goal, AI Max, asset automation)
// is not configured yet. Existing approved drafts that are in that state are moved to it, so none of them keeps reading as fully approved.
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.sequelize.query("ALTER TABLE google_campaign_drafts MODIFY COLUMN status ENUM('draft','approved','approved_needs_attention','failed') NOT NULL DEFAULT 'draft'");
    const j = (col, path) => `JSON_UNQUOTE(JSON_EXTRACT(${col}, '${path}'))`;
    await queryInterface.sequelize.query(`
      UPDATE google_campaign_drafts SET status = 'approved_needs_attention'
      WHERE status = 'approved' AND google_campaign_id IS NOT NULL AND (
        (conversion_setup IS NOT NULL AND COALESCE(JSON_LENGTH(JSON_EXTRACT(conversion_setup, '$.actions')), 0) > 0 AND COALESCE(${j('conversion_setup', '$.status')}, '') <> 'configured')
        OR (ai_max IS NOT NULL AND ${j('ai_max', '$.choice')} IS NOT NULL AND COALESCE(${j('ai_max', '$.status')}, '') <> 'configured')
        OR (advertising_channel_type = 'PERFORMANCE_MAX' AND asset_automation IS NOT NULL AND ${j('asset_automation', '$.choice')} IS NOT NULL AND COALESCE(${j('asset_automation', '$.status')}, '') <> 'configured')
      )`);
  },
  async down(queryInterface) {
    await queryInterface.sequelize.query("UPDATE google_campaign_drafts SET status = 'approved' WHERE status = 'approved_needs_attention'");
    await queryInterface.sequelize.query("ALTER TABLE google_campaign_drafts MODIFY COLUMN status ENUM('draft','approved','failed') NOT NULL DEFAULT 'draft'");
  },
};
