const { Script, Hook } = require('../models');
const { assertMembership } = require('./organizationAccess.service');
const AppError = require('../errors/AppError');

const EDITOR_ROLES = ['owner', 'admin', 'editor'];

const createScript = async (organizationId, userId, data) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  return Script.create({ ...data, organizationId, source: data.source || 'manual' });
};

const listScripts = async (organizationId, userId) => {
  await assertMembership(organizationId, userId);
  return Script.findAll({
    where: { organizationId },
    include: [{ model: Hook, as: 'linkedHook', attributes: ['id', 'text', 'hookType'] }],
    order: [['createdAt', 'DESC']],
  });
};

const updateScript = async (organizationId, userId, scriptId, data) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const script = await Script.findOne({ where: { id: scriptId, organizationId } });
  if (!script) throw new AppError('Script not found.', 404, 'NOT_FOUND');
  await script.update(data);
  return script;
};

const deleteScript = async (organizationId, userId, scriptId) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const script = await Script.findOne({ where: { id: scriptId, organizationId } });
  if (!script) throw new AppError('Script not found.', 404, 'NOT_FOUND');
  await script.destroy();
};

module.exports = { createScript, listScripts, updateScript, deleteScript };
