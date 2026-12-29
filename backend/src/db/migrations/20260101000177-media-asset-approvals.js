'use strict';

// Quality state per asset VERSION, and an append-only approval audit trail. Deliberately no foreign keys to creatives / carousels: the history must survive deleting the asset.
const exists = async (q, name) => (await q.showAllTables()).map((t) => String(t.tableName || t)).includes(name);

module.exports = {
  up: async (queryInterface, Sequelize) => {
    const id = { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true };
    const int = { type: Sequelize.INTEGER, allowNull: false };
    const str = (n, allowNull = false) => ({ type: Sequelize.STRING(n), allowNull });
    const when = { type: Sequelize.DATE, allowNull: false };
    if (!(await exists(queryInterface, 'media_asset_versions'))) {
      await queryInterface.createTable('media_asset_versions', {
        id, organization_id: int, asset_type: str(20), asset_id: int, slide_key: str(20), version: int,
        image_url: { type: Sequelize.TEXT, allowNull: false }, content_sha256: str(64, true),
        quality_state: str(20), reason_codes: { type: Sequelize.JSON, allowNull: true }, findings: { type: Sequelize.JSON, allowNull: true },
        reviewed_at: { type: Sequelize.DATE, allowNull: true }, review_model: str(100, true), created_at: when, updated_at: when,
      });
      await queryInterface.addIndex('media_asset_versions', ['organization_id', 'asset_type', 'asset_id', 'slide_key', 'version'], { unique: true, name: 'media_asset_versions_key' });
      await queryInterface.addIndex('media_asset_versions', ['organization_id', 'content_sha256'], { name: 'media_asset_versions_sha' });
    }
    if (!(await exists(queryInterface, 'media_asset_approvals'))) {
      await queryInterface.createTable('media_asset_approvals', {
        id, organization_id: int, version_id: int, asset_type: str(20), asset_id: int, slide_key: str(20), version: int,
        user_id: int, action: str(10), quality_state: str(20), findings: { type: Sequelize.JSON, allowNull: true }, created_at: when,
      });
      await queryInterface.addIndex('media_asset_approvals', ['organization_id', 'version_id'], { name: 'media_asset_approvals_version' });
    }
    const posts = await queryInterface.describeTable('social_posts');
    if (!posts.asset_refs) await queryInterface.addColumn('social_posts', 'asset_refs', { type: Sequelize.JSON, allowNull: true });
    if (!posts.hold_reason) await queryInterface.addColumn('social_posts', 'hold_reason', { type: Sequelize.TEXT, allowNull: true });
  },
  down: async (queryInterface) => {
    await queryInterface.removeColumn('social_posts', 'hold_reason');
    await queryInterface.removeColumn('social_posts', 'asset_refs');
    await queryInterface.dropTable('media_asset_approvals');
    await queryInterface.dropTable('media_asset_versions');
  },
};
