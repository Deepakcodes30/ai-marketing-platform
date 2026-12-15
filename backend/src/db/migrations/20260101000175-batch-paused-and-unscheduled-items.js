'use strict';

// 1. A batch can be paused: the status gains 'paused'.
// 2. Posts that were marked "scheduled" with NO post behind them (approving without choosing an account used to do that, so nothing was ever scheduled or published) go back to "ready":
//    they show up again where they can be approved properly. A post is "behind" an item when a social post exists for the item's planned day. Idempotent.
module.exports = {
  up: async (queryInterface) => {
    await queryInterface.sequelize.query("ALTER TABLE content_batches MODIFY COLUMN status ENUM('generating','paused','ready','partial','failed') NOT NULL DEFAULT 'generating'");
    await queryInterface.sequelize.query(
      `UPDATE content_batch_items i
          SET i.status = 'ready'
        WHERE i.status = 'scheduled'
          AND i.calendar_entry_id IS NOT NULL
          AND NOT EXISTS (SELECT 1 FROM social_posts p WHERE p.calendar_entry_id = i.calendar_entry_id)`
    );
  },
  down: async (queryInterface) => {
    await queryInterface.sequelize.query("UPDATE content_batches SET status = 'ready' WHERE status = 'paused'");
    await queryInterface.sequelize.query("ALTER TABLE content_batches MODIFY COLUMN status ENUM('generating','ready','partial','failed') NOT NULL DEFAULT 'generating'");
  },
};
