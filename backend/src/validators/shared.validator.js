// Accepts a bare domain ("example.com") or a full URL with protocol.
// normalizeWebsite.util.js adds the protocol back before saving to the DB.
const websitePattern = /^(https?:\/\/)?([\w-]+\.)+[a-zA-Z]{2,}([/?#]\S*)?$/;
const websiteMessage = 'Enter a valid website address, e.g. example.com';

module.exports = { websitePattern, websiteMessage };
