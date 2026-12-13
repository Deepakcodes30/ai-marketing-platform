'use strict';

// 1. Reporting a store's purchases to Meta and to Google is something the owner turns on, platform by platform, after reading what is sent: both switches now start OFF, and who turned each
//    on, and when, is written down. Connections made before this had no such record, so they are switched off too; the owner turns them on again after reading the notice.
// 2. The plans' product-import limit (the plan table already holds seats, ad accounts and workspaces).
const PRODUCT_IMPORT = { trial: 5, starter: 5, growth: 10, pro: 15, agency: 20 };

module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.sequelize.query('ALTER TABLE store_connections ALTER COLUMN send_to_meta SET DEFAULT 0');
    await queryInterface.sequelize.query('ALTER TABLE store_connections ALTER COLUMN send_to_google SET DEFAULT 0');
    await queryInterface.addColumn('store_connections', 'meta_consent_at', { type: Sequelize.DATE, allowNull: true });
    await queryInterface.addColumn('store_connections', 'meta_consent_by_user_id', { type: Sequelize.INTEGER, allowNull: true });
    await queryInterface.addColumn('store_connections', 'google_consent_at', { type: Sequelize.DATE, allowNull: true });
    await queryInterface.addColumn('store_connections', 'google_consent_by_user_id', { type: Sequelize.INTEGER, allowNull: true });
    await queryInterface.sequelize.query('UPDATE store_connections SET send_to_meta = 0, send_to_google = 0');
    for (const [slug, n] of Object.entries(PRODUCT_IMPORT)) {
      await queryInterface.sequelize.query(
        "UPDATE plans SET limits = JSON_SET(COALESCE(limits, JSON_OBJECT()), '$.productImport', ?) WHERE slug = ?",
        { replacements: [n, slug] }
      );
    }
  },
  down: async (queryInterface) => {
    await queryInterface.sequelize.query("UPDATE plans SET limits = JSON_REMOVE(limits, '$.productImport') WHERE limits IS NOT NULL");
    for (const c of ['google_consent_by_user_id', 'google_consent_at', 'meta_consent_by_user_id', 'meta_consent_at']) await queryInterface.removeColumn('store_connections', c);
    await queryInterface.sequelize.query('ALTER TABLE store_connections ALTER COLUMN send_to_google SET DEFAULT 1');
    await queryInterface.sequelize.query('ALTER TABLE store_connections ALTER COLUMN send_to_meta SET DEFAULT 1');
  },
};
