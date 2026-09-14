'use strict';

module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.addColumn('calendar_entries', 'creative_id', {
      type: Sequelize.INTEGER,
      allowNull: true,
      references: { model: 'creatives', key: 'id' },
      onDelete: 'SET NULL',
    });
    await queryInterface.addColumn('calendar_entries', 'video_id', {
      type: Sequelize.INTEGER,
      allowNull: true,
      references: { model: 'videos', key: 'id' },
      onDelete: 'SET NULL',
    });
  },

  down: async (queryInterface) => {
    await queryInterface.removeColumn('calendar_entries', 'creative_id');
    await queryInterface.removeColumn('calendar_entries', 'video_id');
  },
};
