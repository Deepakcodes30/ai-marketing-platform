const { ContentPillar } = require('../models');
const { assertMembership } = require('./organizationAccess.service');
const AppError = require('../errors/AppError');

const EDITOR_ROLES = ['owner', 'admin', 'editor'];

const createPillar = async (organizationId, userId, data) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  return ContentPillar.create({ ...data, organizationId, source: data.source || 'manual' });
};

const listPillars = async (organizationId, userId) => {
  await assertMembership(organizationId, userId);
  return ContentPillar.findAll({ where: { organizationId }, order: [['createdAt', 'DESC']] });
};

const getPillar = async (organizationId, userId, pillarId) => {
  await assertMembership(organizationId, userId);
  const pillar = await ContentPillar.findOne({ where: { id: pillarId, organizationId } });
  if (!pillar) throw new AppError('Content pillar not found.', 404, 'NOT_FOUND');
  return pillar;
};

const updatePillar = async (organizationId, userId, pillarId, data) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const pillar = await ContentPillar.findOne({ where: { id: pillarId, organizationId } });
  if (!pillar) throw new AppError('Content pillar not found.', 404, 'NOT_FOUND');
  await pillar.update(data);
  return pillar;
};

const deletePillar = async (organizationId, userId, pillarId) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const pillar = await ContentPillar.findOne({ where: { id: pillarId, organizationId } });
  if (!pillar) throw new AppError('Content pillar not found.', 404, 'NOT_FOUND');
  await pillar.destroy();
};

module.exports = { createPillar, listPillars, getPillar, updatePillar, deletePillar };
