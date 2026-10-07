'use strict';

// One explicit budget model: the PERSON chooses the type (DAILY or LIFETIME) and the amount; the AI only proposes how it is shared.
//   campaign_drafts.budget_amount            the person's amount: per day if DAILY, in total if LIFETIME
//   campaign_draft_ad_sets.budget_amount     each ad set's share, in the same terms (was the ambiguous "daily_budget")
//   campaign_draft_ad_sets.allocation_percent each ad set's share as a percentage; all of a campaign's shares add up to 100
//   campaign_plans.budget_type               so a plan states what its amount means
module.exports = {
  up: async (queryInterface, Sequelize) => {
    const q = queryInterface.sequelize;
    await queryInterface.addColumn('campaign_drafts', 'budget_amount', { type: Sequelize.DECIMAL(14, 2), allowNull: true });
    await queryInterface.renameColumn('campaign_draft_ad_sets', 'daily_budget', 'budget_amount');
    await queryInterface.addColumn('campaign_draft_ad_sets', 'allocation_percent', { type: Sequelize.DECIMAL(6, 2), allowNull: true });
    await queryInterface.addColumn('campaign_plans', 'budget_type', { type: Sequelize.STRING(10), allowNull: false, defaultValue: 'DAILY' });

    // Existing drafts: the campaign amount is what its ad sets already add up to; each share is its slice of that.
    await q.query(`UPDATE campaign_drafts d SET d.budget_amount = (SELECT COALESCE(SUM(a.budget_amount), 0) FROM campaign_draft_ad_sets a WHERE a.campaign_draft_id = d.id)`);
    await q.query(`UPDATE campaign_draft_ad_sets a JOIN campaign_drafts d ON d.id = a.campaign_draft_id SET a.allocation_percent = IF(d.budget_amount > 0, ROUND(a.budget_amount / d.budget_amount * 100, 2), NULL)`);
  },
  down: async (queryInterface) => {
    await queryInterface.removeColumn('campaign_plans', 'budget_type');
    await queryInterface.removeColumn('campaign_draft_ad_sets', 'allocation_percent');
    await queryInterface.renameColumn('campaign_draft_ad_sets', 'budget_amount', 'daily_budget');
    await queryInterface.removeColumn('campaign_drafts', 'budget_amount');
  },
};
