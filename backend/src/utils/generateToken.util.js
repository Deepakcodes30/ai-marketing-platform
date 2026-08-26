const crypto = require('crypto');

// Generates the token emailed to the user.
const generateRawToken = () => crypto.randomBytes(32).toString('hex');

// Only the hash is ever stored in the database, so a leaked DB row can't be
// used to verify an email or reset a password on its own.
const hashToken = (rawToken) => crypto.createHash('sha256').update(rawToken).digest('hex');

module.exports = { generateRawToken, hashToken };
