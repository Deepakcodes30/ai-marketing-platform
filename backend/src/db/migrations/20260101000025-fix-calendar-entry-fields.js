'use strict';

module.exports = {
  up: async (queryInterface, Sequelize) => {
    // content_type -> format, caption_idea -> content_concept: same underlying
    // purpose, renamed to match the roadmap's actual field names.
    await queryInterface.renameColumn('calendar_entries', 'content_type', 'format');
    await queryInterface.renameColumn('calendar_entries', 'caption_idea', 'content_concept');

    await queryInterface.addColumn('calendar_entries', 'topic', { type: Sequelize.STRING, allowNull: true });
    await queryInterface.addColumn('calendar_entries', 'objective', { type: Sequelize.STRING, allowNull: true });
    await queryInterface.addColumn('calendar_entries', 'hook', { type: Sequelize.TEXT, allowNull: true });
    await queryInterface.addColumn('calendar_entries', 'cta', { type: Sequelize.STRING, allowNull: true });

    // Separate from "status" (planned/published/skipped, which tracks real-world
    // execution) - this tracks the Step 17 review workflow (approve/reject)
    // before an entry is considered final.
    await queryInterface.addColumn('calendar_entries', 'approval_status', {
      type: Sequelize.ENUM('pending', 'approved', 'rejected'),
      allowNull: false,
      defaultValue: 'approved',
    });
  },

  down: async (queryInterface) => {
    await queryInterface.renameColumn('calendar_entries', 'format', 'content_type');
    await queryInterface.renameColumn('calendar_entries', 'content_concept', 'caption_idea');
    await queryInterface.removeColumn('calendar_entries', 'topic');
    await queryInterface.removeColumn('calendar_entries', 'objective');
    await queryInterface.removeColumn('calendar_entries', 'hook');
    await queryInterface.removeColumn('calendar_entries', 'cta');
    await queryInterface.removeColumn('calendar_entries', 'approval_status');
  },
};
