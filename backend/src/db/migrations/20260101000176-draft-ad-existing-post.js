'use strict';

// An ad can be built from a post that already exists on the business's Facebook Page or Instagram account (instead of a new creative). The post is stored on the draft ad as a small snapshot:
// { platform: 'facebook'|'instagram', id, pageId, instagramUserId, message, imageUrl, permalink, mediaType, createdAt }.
// When it is set, creative_source_type / creative_source_id are empty: the ad IS the post.
module.exports = {
  up: async (queryInterface, Sequelize) => {
    const table = await queryInterface.describeTable('campaign_draft_ads');
    if (!table.existing_post) await queryInterface.addColumn('campaign_draft_ads', 'existing_post', { type: Sequelize.JSON, allowNull: true });
  },
  down: async (queryInterface) => {
    const table = await queryInterface.describeTable('campaign_draft_ads');
    if (table.existing_post) await queryInterface.removeColumn('campaign_draft_ads', 'existing_post');
  },
};
