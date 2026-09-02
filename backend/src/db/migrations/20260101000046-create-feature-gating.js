'use strict';

// The full current feature registry, seeded as real rows (not hardcoded
// in application logic) so assigning/reassigning features to plans is a
// pure data operation later - "add a 6th feature to a plan" means one
// INSERT into plan_features, not a code change.
const FEATURES = [
  { key: 'product_catalog', name: 'Product Catalog', category: 'Foundation' },
  { key: 'website_import', name: 'Website Import', category: 'Foundation' },
  { key: 'business_brain', name: 'Business Brain', category: 'Market Intelligence' },
  { key: 'competitor_research', name: 'Competitor Research', category: 'Market Intelligence' },
  { key: 'personas', name: 'Personas', category: 'Market Intelligence' },
  { key: 'customer_language_intelligence', name: 'Customer Language Intelligence', category: 'Market Intelligence' },
  { key: 'marketing_audit', name: 'Marketing Audit', category: 'Marketing Strategy' },
  { key: 'marketing_strategy', name: 'Marketing Strategy', category: 'Marketing Strategy' },
  { key: 'marketing_goals', name: 'Marketing Goals', category: 'Marketing Strategy' },
  { key: 'content_pillars', name: 'Content Pillars', category: 'Content Strategy' },
  { key: 'content_strategy', name: 'Content Strategy', category: 'Content Strategy' },
  { key: 'content_calendar', name: 'Content Calendar', category: 'Content Strategy' },
  { key: 'brand_voice', name: 'Brand Voice', category: 'Copywriter' },
  { key: 'hooks', name: 'Hook Generator', category: 'Copywriter' },
  { key: 'captions', name: 'Social Captions', category: 'Copywriter' },
  { key: 'scripts', name: 'Script Generator', category: 'Copywriter' },
  { key: 'ad_copy', name: 'Ad Copy Generator', category: 'Copywriter' },
  { key: 'variant_testing', name: 'Variant Testing', category: 'Copywriter' },
  { key: 'creative_studio', name: 'Creative Studio', category: 'Creative Studio' },
  { key: 'carousel_generator', name: 'Carousel Generator', category: 'Creative Studio' },
  { key: 'video_generator', name: 'Video Generator', category: 'Creative Studio' },
  { key: 'social_accounts', name: 'Social Account Connections', category: 'Social Media' },
  { key: 'social_scheduler', name: 'Social Scheduler', category: 'Social Media' },
  { key: 'social_inbox', name: 'Social Inbox', category: 'Social Media' },
  { key: 'ai_social_assistant', name: 'AI Social Assistant', category: 'Social Media' },
];

module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.createTable('features', {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true },
      key: { type: Sequelize.STRING, allowNull: false, unique: true },
      name: { type: Sequelize.STRING, allowNull: false },
      description: { type: Sequelize.TEXT, allowNull: true },
      category: { type: Sequelize.STRING, allowNull: true },
      created_at: { type: Sequelize.DATE, allowNull: false },
      updated_at: { type: Sequelize.DATE, allowNull: false },
    });

    await queryInterface.createTable('plans', {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true },
      name: { type: Sequelize.STRING, allowNull: false },
      description: { type: Sequelize.TEXT, allowNull: true },
      price_monthly: { type: Sequelize.DECIMAL(10, 2), allowNull: true },
      is_active: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: true },
      created_at: { type: Sequelize.DATE, allowNull: false },
      updated_at: { type: Sequelize.DATE, allowNull: false },
    });

    await queryInterface.createTable('plan_features', {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true },
      plan_id: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: { model: 'plans', key: 'id' },
        onDelete: 'CASCADE',
      },
      feature_id: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: { model: 'features', key: 'id' },
        onDelete: 'CASCADE',
      },
      created_at: { type: Sequelize.DATE, allowNull: false },
      updated_at: { type: Sequelize.DATE, allowNull: false },
    });
    await queryInterface.addConstraint('plan_features', {
      fields: ['plan_id', 'feature_id'],
      type: 'unique',
      name: 'unique_feature_per_plan',
    });

    // Nullable by design - an organization with no plan assigned gets
    // unrestricted access (see requireFeature middleware). This is what
    // makes it safe to wire this system onto real routes immediately
    // without disrupting any current usage: nothing is actually gated
    // until a plan is deliberately assigned.
    await queryInterface.addColumn('organizations', 'plan_id', {
      type: Sequelize.INTEGER,
      allowNull: true,
      references: { model: 'plans', key: 'id' },
      onDelete: 'SET NULL',
    });

    const now = new Date();
    await queryInterface.bulkInsert(
      'features',
      FEATURES.map((f) => ({ ...f, description: null, created_at: now, updated_at: now }))
    );

    // Named, empty containers ready to be configured - matches "if I want
    // 3 subscriptions" without deciding what's actually in them, which is
    // explicitly left for later.
    await queryInterface.bulkInsert('plans', [
      { name: 'Starter', description: null, price_monthly: null, is_active: true, created_at: now, updated_at: now },
      { name: 'Growth', description: null, price_monthly: null, is_active: true, created_at: now, updated_at: now },
      { name: 'Pro', description: null, price_monthly: null, is_active: true, created_at: now, updated_at: now },
    ]);
  },

  down: async (queryInterface) => {
    await queryInterface.removeColumn('organizations', 'plan_id');
    await queryInterface.dropTable('plan_features');
    await queryInterface.dropTable('plans');
    await queryInterface.dropTable('features');
  },
};
