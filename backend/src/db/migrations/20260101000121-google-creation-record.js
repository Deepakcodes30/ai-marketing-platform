// What a Google Search creation has already applied (callout/snippet asset links, negative keywords, location criteria), so a retry never re-applies something
// the person has since edited or removed on Google. Assets cannot be edited in Google Ads (an "edit" is a new asset), so text cannot identify them later.
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.addColumn('google_campaign_drafts', 'google_creation_record', { type: Sequelize.JSON, allowNull: true });
  },
  async down(queryInterface) {
    await queryInterface.removeColumn('google_campaign_drafts', 'google_creation_record');
  },
};
