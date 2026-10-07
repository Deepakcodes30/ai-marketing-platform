// Resumable Google campaign creation: the real keyword ids created for each ad group are kept (budget, campaign, ad group and ad ids were already saved).
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.addColumn('google_campaign_draft_ad_groups', 'google_keyword_ids', { type: Sequelize.JSON, allowNull: true });
  },
  async down(queryInterface) {
    await queryInterface.removeColumn('google_campaign_draft_ad_groups', 'google_keyword_ids');
  },
};
