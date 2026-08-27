const catchAsync = require('../utils/catchAsync.util');
const { success } = require('../utils/apiResponse.util');
const personaService = require('../services/persona.service');
const { generatePersonaSuggestions } = require('../services/personaGeneration.service');

const create = catchAsync(async (req, res) => {
  const persona = await personaService.createPersona(req.params.organizationId, req.user.id, req.body);
  return success(res, { persona }, null, 201);
});

const list = catchAsync(async (req, res) => {
  const personas = await personaService.listPersonas(req.params.organizationId, req.user.id);
  return success(res, { personas });
});

const getOne = catchAsync(async (req, res) => {
  const persona = await personaService.getPersona(req.params.organizationId, req.user.id, req.params.personaId);
  return success(res, { persona });
});

const update = catchAsync(async (req, res) => {
  const persona = await personaService.updatePersona(
    req.params.organizationId,
    req.user.id,
    req.params.personaId,
    req.body
  );
  return success(res, { persona });
});

const remove = catchAsync(async (req, res) => {
  await personaService.deletePersona(req.params.organizationId, req.user.id, req.params.personaId);
  return success(res, { message: 'Persona deleted.' });
});

const generate = catchAsync(async (req, res) => {
  const personas = await generatePersonaSuggestions(req.params.organizationId, req.user.id);
  return success(res, { personas });
});

const bulkCreate = catchAsync(async (req, res) => {
  const created = [];
  for (const p of req.body.personas) {
    const persona = await personaService.createPersona(req.params.organizationId, req.user.id, {
      ...p,
      source: 'ai_generated',
    });
    created.push(persona);
  }
  return success(res, { personas: created }, null, 201);
});

module.exports = { create, list, getOne, update, remove, generate, bulkCreate };
