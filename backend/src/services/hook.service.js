const { Hook } = require('../models');
const { assertMembership } = require('./organizationAccess.service');
const AppError = require('../errors/AppError');

const EDITOR_ROLES = ['owner', 'admin', 'editor'];

const createHook = async (organizationId, userId, data) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  return Hook.create({ ...data, organizationId, source: data.source || 'manual' });
};

const listHooks = async (organizationId, userId) => {
  await assertMembership(organizationId, userId);
  return Hook.findAll({ where: { organizationId }, order: [['createdAt', 'DESC']] });
};

const updateHook = async (organizationId, userId, hookId, data) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const hook = await Hook.findOne({ where: { id: hookId, organizationId } });
  if (!hook) throw new AppError('Hook not found.', 404, 'NOT_FOUND');
  await hook.update(data);
  return hook;
};

const deleteHook = async (organizationId, userId, hookId) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const hook = await Hook.findOne({ where: { id: hookId, organizationId } });
  if (!hook) throw new AppError('Hook not found.', 404, 'NOT_FOUND');
  await hook.destroy();
};

module.exports = { createHook, listHooks, updateHook, deleteHook };
