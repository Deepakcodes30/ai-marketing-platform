const { Caption, Hook } = require('../models');
const { assertMembership } = require('./organizationAccess.service');
const AppError = require('../errors/AppError');

const EDITOR_ROLES = ['owner', 'admin', 'editor'];

const createCaption = async (organizationId, userId, data) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  return Caption.create({ ...data, organizationId, source: data.source || 'manual' });
};

const listCaptions = async (organizationId, userId) => {
  await assertMembership(organizationId, userId);
  return Caption.findAll({
    where: { organizationId },
    include: [{ model: Hook, as: 'hook', attributes: ['id', 'text', 'hookType'] }],
    order: [['createdAt', 'DESC']],
  });
};

const updateCaption = async (organizationId, userId, captionId, data) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const caption = await Caption.findOne({ where: { id: captionId, organizationId } });
  if (!caption) throw new AppError('Caption not found.', 404, 'NOT_FOUND');
  const updates = { ...data };
  // Edited copy must be read again, and is re-checked for promises the business never made (see contentPipeline.statusAfterEdit).
  const pipeline = require('./contentPipeline.service');
  // Saving the same words again is not an edit: a caption that was blocked stays blocked until its text really changes.
  if (caption.qualityStatus && typeof data.text === 'string' && !pipeline.sameWords(data.text, caption.text)) {
    updates.qualityStatus = await pipeline.statusAfterEdit({ organizationId, previousStatus: caption.qualityStatus, provenance: caption.generationProvenance, text: data.text });
    updates.generationProvenance = { ...(caption.generationProvenance || {}), editedAfterCheck: true };
  }
  await caption.update(updates);
  return caption;
};

const deleteCaption = async (organizationId, userId, captionId) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const caption = await Caption.findOne({ where: { id: captionId, organizationId } });
  if (!caption) throw new AppError('Caption not found.', 404, 'NOT_FOUND');
  await caption.destroy();
};

module.exports = { createCaption, listCaptions, updateCaption, deleteCaption };
