'use strict';

// Meta bidding (how the campaign bids, a conversion window, the languages the ads are for) is chosen per campaign, and each carousel card can have its own link.
// Existing drafts keep today's behaviour: highest volume, Meta's own conversion window, no language limit, every card on the ad's link.
module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.addColumn('campaign_drafts', 'bid_strategy', { type: Sequelize.STRING(40), allowNull: false, defaultValue: 'HIGHEST_VOLUME' });
    await queryInterface.addColumn('campaign_drafts', 'bid_amount', { type: Sequelize.DECIMAL(12, 2), allowNull: true });
    await queryInterface.addColumn('campaign_drafts', 'roas_floor', { type: Sequelize.DECIMAL(6, 2), allowNull: true });
    await queryInterface.addColumn('campaign_drafts', 'attribution_window', { type: Sequelize.STRING(40), allowNull: true });
    await queryInterface.addColumn('campaign_drafts', 'languages', { type: Sequelize.JSON, allowNull: true });
    await queryInterface.addColumn('campaign_drafts', 'bidding_reason', { type: Sequelize.JSON, allowNull: true });
    await queryInterface.addColumn('campaign_draft_ads', 'card_links', { type: Sequelize.JSON, allowNull: true });
  },
  down: async (queryInterface) => {
    for (const c of ['bid_strategy', 'bid_amount', 'roas_floor', 'attribution_window', 'languages', 'bidding_reason']) await queryInterface.removeColumn('campaign_drafts', c);
    await queryInterface.removeColumn('campaign_draft_ads', 'card_links');
  },
};
