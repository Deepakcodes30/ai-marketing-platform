// Content Memory: the generation layer's view of what has already been said. Business Brain says who the business is; this says what it has recently done with it.
const env = require('../../config/env');
const { loadMemory } = require('./load');
const { renderMemory } = require('./render');

// Returns { memory, text }. Off, or nothing to remember: text is ''.
const forOrg = async (organizationId, { purpose = 'piece', excludeEntryIds = [] } = {}) => {
  if (!env.contentMemory.enabled) return { memory: { items: [], visuals: [] }, text: '' };
  const memory = await loadMemory(organizationId, { excludeEntryIds });
  return { memory, text: renderMemory(memory, purpose) };
};

// For services that take an optional pre-built memory block: undefined means "load it yourself", anything else (including '') is used as given.
const textFor = async (organizationId, given, opts) => (given === undefined ? (await forOrg(organizationId, opts)).text : given || '');

module.exports = { forOrg, textFor, loadMemory, renderMemory };
