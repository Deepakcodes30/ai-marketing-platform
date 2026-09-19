const crypto = require('crypto');

// Every upload filename across the app needs a genuinely unguessable
// component - a sequential ID plus a millisecond timestamp (the
// previous pattern) is a search space of at most a few million values
// per plausible time window, trivially brute-forceable against a
// publicly-served /uploads directory. This adds real entropy that
// can't be narrowed down by knowing the organization, product, or
// rough upload time.
const randomFilenameToken = () => crypto.randomBytes(16).toString('hex');

module.exports = { randomFilenameToken };
