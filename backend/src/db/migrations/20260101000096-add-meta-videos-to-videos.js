'use strict';

module.exports = {
  up: async (queryInterface, Sequelize) => {
    // Per-ad-account cache of this video's Meta upload: { "<act_id>": { videoId, ready, thumbnailUrl } }.
    // Keyed by ad account because a video is uploaded into a specific
    // account's library. Lets a retry after a still-processing timeout
    // resume instead of uploading the same file again.
    await queryInterface.addColumn('videos', 'meta_videos', {
      type: Sequelize.JSON,
      allowNull: true,
    });
  },

  down: async (queryInterface) => {
    await queryInterface.removeColumn('videos', 'meta_videos');
  },
};
