'use strict';

// A content batch now runs in the background: the request only creates it, a worker generates the items one by one. So a batch and an item each need a place to say
// "waiting", who is working on it (a lease that a crashed worker loses), how often it was tried, and - for the batch - that it ended with some items failed ("partial").
module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.sequelize.query("ALTER TABLE content_batches MODIFY COLUMN status ENUM('generating','ready','partial','failed') NOT NULL DEFAULT 'generating'");
    await queryInterface.sequelize.query("ALTER TABLE content_batch_items MODIFY COLUMN status ENUM('queued','generating','ready','approved','scheduled','failed') NOT NULL DEFAULT 'generating'");
    await queryInterface.addColumn('content_batches', 'runner_token', { type: Sequelize.STRING(40), allowNull: true });
    await queryInterface.addColumn('content_batches', 'runner_until', { type: Sequelize.DATE, allowNull: true });
    await queryInterface.addColumn('content_batches', 'error_message', { type: Sequelize.TEXT, allowNull: true });
    await queryInterface.addColumn('content_batch_items', 'attempts', { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 });
    await queryInterface.addColumn('content_batch_items', 'claimed_until', { type: Sequelize.DATE, allowNull: true });
    await queryInterface.addColumn('content_batch_items', 'needs_review', { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: false });
    // a batch that was still "generating" belongs to the old, in-request way of running: its request is long gone, so it never finishes. It is closed, not restarted - restarting it would
    // spend credits nobody asked for today.
    await queryInterface.sequelize.query("UPDATE content_batch_items SET status = 'failed', error_message = 'This post was interrupted before it finished.' WHERE status = 'generating'");
    await queryInterface.sequelize.query("UPDATE content_batches b SET b.status = IF(EXISTS (SELECT 1 FROM content_batch_items i WHERE i.batch_id = b.id AND i.status <> 'failed'), 'partial', 'failed') WHERE b.status = 'generating'");
    await queryInterface.addIndex('content_batches', ['status', 'runner_until'], { name: 'content_batches_status_runner' });
    await queryInterface.addIndex('content_batch_items', ['batch_id', 'status'], { name: 'content_batch_items_batch_status' });
  },
  down: async (queryInterface) => {
    await queryInterface.removeIndex('content_batch_items', 'content_batch_items_batch_status');
    await queryInterface.removeIndex('content_batches', 'content_batches_status_runner');
    for (const c of ['needs_review', 'claimed_until', 'attempts']) await queryInterface.removeColumn('content_batch_items', c);
    for (const c of ['error_message', 'runner_until', 'runner_token']) await queryInterface.removeColumn('content_batches', c);
    await queryInterface.sequelize.query("UPDATE content_batch_items SET status = 'failed' WHERE status = 'queued'");
    await queryInterface.sequelize.query("UPDATE content_batches SET status = 'ready' WHERE status = 'partial'");
    await queryInterface.sequelize.query("ALTER TABLE content_batch_items MODIFY COLUMN status ENUM('generating','ready','approved','scheduled','failed') NOT NULL DEFAULT 'generating'");
    await queryInterface.sequelize.query("ALTER TABLE content_batches MODIFY COLUMN status ENUM('generating','ready','failed') NOT NULL DEFAULT 'generating'");
  },
};
