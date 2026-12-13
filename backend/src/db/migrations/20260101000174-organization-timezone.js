'use strict';

// The business's own time zone (an IANA name such as "Asia/Kolkata"): "post at 9:00 AM" means 9:00 AM there, whatever zone the server runs in.
// Existing businesses are filled in only where the country has exactly one zone; the others are asked (scheduling says so) or follow their ad account's zone.
const SINGLE = { India: 'Asia/Kolkata', 'Sri Lanka': 'Asia/Colombo', Bangladesh: 'Asia/Dhaka', Pakistan: 'Asia/Karachi', Nepal: 'Asia/Kathmandu', Singapore: 'Asia/Singapore', Japan: 'Asia/Tokyo', 'United Arab Emirates': 'Asia/Dubai', 'United Kingdom': 'Europe/London' };

module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.addColumn('organizations', 'timezone', { type: Sequelize.STRING(64), allowNull: true });
    for (const [country, zone] of Object.entries(SINGLE)) {
      await queryInterface.sequelize.query('UPDATE organizations SET timezone = ? WHERE country = ? AND timezone IS NULL', { replacements: [zone, country] });
    }
  },
  down: async (queryInterface) => { await queryInterface.removeColumn('organizations', 'timezone'); },
};
