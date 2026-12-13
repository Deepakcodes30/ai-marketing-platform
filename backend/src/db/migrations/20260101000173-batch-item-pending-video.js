'use strict';

// A video made for a batch post can still be rendering when the post is otherwise done. The post now remembers WHICH video it is waiting for, so when that video finishes it joins the
// post (and when it fails the post says so) instead of being an orphan in the Videos library.
module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.addColumn('content_batch_items', 'pending_video_id', { type: Sequelize.INTEGER, allowNull: true });
    await queryInterface.addIndex('content_batch_items', ['pending_video_id'], { name: 'content_batch_items_pending_video_idx' });
  },
  down: async (queryInterface) => {
    await queryInterface.removeIndex('content_batch_items', 'content_batch_items_pending_video_idx');
    await queryInterface.removeColumn('content_batch_items', 'pending_video_id');
  },
};
