// What the credit rules start as on a new installation. They are written to the database once; from then on they are read from there and changed in the
// Admin panel (Credit Management, Credit rules). Also the answer for the moment before that first recording.
const env = require('./env');

module.exports = () => ({ topupValidDays: env.payments.topupValidDays, refundValidDays: 7, slideRegenerations: 2 });
