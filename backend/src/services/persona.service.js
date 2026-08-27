const { Persona } = require('../models');
const { assertMembership } = require('./organizationAccess.service');
const AppError = require('../errors/AppError');

const EDITOR_ROLES = ['owner', 'admin', 'editor'];

const createPersona = async (organizationId, userId, data) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  return Persona.create({ ...data, organizationId, source: data.source || 'manual' });
};

const listPersonas = async (organizationId, userId) => {
  await assertMembership(organizationId, userId);
  return Persona.findAll({ where: { organizationId }, order: [['createdAt', 'DESC']] });
};

const getPersona = async (organizationId, userId, personaId) => {
  await assertMembership(organizationId, userId);
  const persona = await Persona.findOne({ where: { id: personaId, organizationId } });
  if (!persona) throw new AppError('Persona not found.', 404, 'NOT_FOUND');
  return persona;
};

const updatePersona = async (organizationId, userId, personaId, data) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const persona = await Persona.findOne({ where: { id: personaId, organizationId } });
  if (!persona) throw new AppError('Persona not found.', 404, 'NOT_FOUND');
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
