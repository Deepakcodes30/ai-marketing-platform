// The protected place for raw AI responses. Only reached when AI_DEBUG_CAPTURE=true. Protections: encrypted at rest with the app's encryption key, a
// hard expiry on every row (expired rows are deleted on each write and by `npm run ai-debug -- purge`), a size cap, no HTTP route that can read it (it is
// read with a script run on the server, which needs both server access and the key), and it never throws into the request that triggered it.
const { Op } = require('sequelize');
const env = require('../config/env');
const { encrypt, decrypt } = require('../utils/tokenEncryption.util');

const purgeExpired = () => require('../models').AiDebugCapture.destroy({ where: { expiresAt: { [Op.lt]: new Date() } } });

const capture = async ({ requestId, operation, provider, model, kind, raw }) => {
  const { AiDebugCapture } = require('../models');
  const cap = env.ai.debugCaptureMaxChars;
  const truncated = raw.length > cap;
  const row = await AiDebugCapture.create({
    requestId: String(requestId).slice(0, 80),
    operation: String(operation).slice(0, 80),
    provider: provider ? String(provider).slice(0, 40) : null,
    model: model ? String(model).slice(0, 120) : null,
    kind: String(kind).slice(0, 40),
    responseChars: raw.length,
    truncated,
    payload: encrypt(truncated ? raw.slice(0, cap) : raw),
    expiresAt: new Date(Date.now() + env.ai.debugCaptureTtlHours * 3600 * 1000),
  });
  await purgeExpired().catch(() => {});
  console.error(JSON.stringify({ event: 'ai_debug_capture_stored', requestId, operation, captureId: row.id, expiresAt: row.expiresAt }));
  return row.id;
};

// For the operator script and tests. Expired rows are treated as gone even if the purge has not run yet.
const read = async (requestId) => {
  const { AiDebugCapture } = require('../models');
  const rows = await AiDebugCapture.findAll({ where: { requestId, expiresAt: { [Op.gt]: new Date() } }, order: [['id', 'ASC']] });
  return rows.map((r) => ({ id: r.id, requestId: r.requestId, operation: r.operation, provider: r.provider, model: r.model, kind: r.kind, responseChars: r.responseChars, truncated: r.truncated, expiresAt: r.expiresAt, raw: decrypt(r.payload) }));
};

const list = async () => {
  const { AiDebugCapture } = require('../models');
  return AiDebugCapture.findAll({ where: { expiresAt: { [Op.gt]: new Date() } }, attributes: ['id', 'requestId', 'operation', 'kind', 'responseChars', 'expiresAt', 'createdAt'], order: [['id', 'DESC']], limit: 50 });
};

module.exports = { capture, read, list, purgeExpired };
