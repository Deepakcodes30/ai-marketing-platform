const { Persona, sequelize } = require('../models');
const { assertMembership } = require('./organizationAccess.service');
const AppError = require('../errors/AppError');

const EDITOR_ROLES = ['owner', 'admin', 'editor'];

const createPersona = async (organizationId, userId, data) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  return Persona.create({ ...data, organizationId, source: data.source || 'manual' });
};

const listPersonas = async (organizationId, userId) => {
  await assertMembership(organizationId, userId);
  // the main audience (if one is chosen) first, then newest first
  return Persona.findAll({ where: { organizationId }, order: [['isPrimary', 'DESC'], ['createdAt', 'DESC'], ['id', 'DESC']] });
};

const getPersona = async (organizationId, userId, personaId) => {
  await assertMembership(organizationId, userId);
  const persona = await Persona.findOne({ where: { id: personaId, organizationId } });
  if (!persona) throw new AppError('Persona not found.', 404, 'NOT_FOUND');
  return persona;
};

// At most one main audience per business: marking one clears the others in the same transaction. The business's persona rows are locked first so
// two people marking different personas at once cannot both end up primary.
const setPrimary = (organizationId, persona, data) => sequelize.transaction(async (transaction) => {
  await Persona.findAll({ where: { organizationId }, attributes: ['id'], lock: transaction.LOCK.UPDATE, transaction });
  await Persona.update({ isPrimary: false }, { where: { organizationId }, transaction });
  await persona.update(data, { transaction });
  return persona;
});

const updatePersona = async (organizationId, userId, personaId, data) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const persona = await Persona.findOne({ where: { id: personaId, organizationId } });
  if (!persona) throw new AppError('Persona not found.', 404, 'NOT_FOUND');
  if (data.isPrimary === true) return setPrimary(organizationId, persona, data);
  await persona.update(data);
  return persona;
};

const deletePersona = async (organizationId, userId, personaId) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const persona = await Persona.findOne({ where: { id: personaId, organizationId } });
  if (!persona) throw new AppError('Persona not found.', 404, 'NOT_FOUND');
  await persona.destroy();
};

module.exports = { createPersona, listPersonas, getPersona, updatePersona, deletePersona };
