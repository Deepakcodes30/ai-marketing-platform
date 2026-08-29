const { AdCopy, Hook } = require('../models');
const { assertMembership } = require('./organizationAccess.service');
const AppError = require('../errors/AppError');

const EDITOR_ROLES = ['owner', 'admin', 'editor'];

const createAdCopy = async (organizationId, userId, data) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  return AdCopy.create({ ...data, organizationId, source: data.source || 'manual' });
};

const listAdCopies = async (organizationId, userId) => {
  await assertMembership(organizationId, userId);
  return AdCopy.findAll({
    where: { organizationId },
    include: [{ model: Hook, as: 'hook', attributes: ['id', 'text', 'hookType'] }],
    order: [['createdAt', 'DESC']],
  });
};

const updateAdCopy = async (organizationId, userId, adCopyId, data) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const adCopy = await AdCopy.findOne({ where: { id: adCopyId, organizationId } });
  if (!adCopy) throw new AppError('Ad copy not found.', 404, 'NOT_FOUND');
  await adCopy.update(data);
  return adCopy;
};

const deleteAdCopy = async (organizationId, userId, adCopyId) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const adCopy = await AdCopy.findOne({ where: { id: adCopyId, organizationId } });
  if (!adCopy) throw new AppError('Ad copy not found.', 404, 'NOT_FOUND');
  await adCopy.destroy();
};

module.exports = { createAdCopy, listAdCopies, updateAdCopy, deleteAdCopy };
