// Records what each paid provider call used. MEASUREMENT ONLY - it never blocks, slows, fails or charges anything:
//   * recording happens after the call, in the background, and any failure is swallowed (and logged as a shape-only line);
//   * only numbers and names are stored - never a prompt, an output or any content;
//   * who it was for comes from the request/job context (utils/requestContext.util), so no call site has to pass a business around.
const env = require('../../config/env');
const { getRequestId, getActor } = require('../../utils/requestContext.util');

const pending = new Set();
const int = (n) => (Number.isFinite(n) && n >= 0 ? Math.round(n) : null);

// record({ kind, provider, model, operation, status, durationMs, usage: { inputTokens, outputTokens, cachedTokens, images, videos, characters } })
const record = (call) => {
  if (!env.metering.enabled) return Promise.resolve(false);
  let work;
  try {
    const { AiUsageEvent } = require('../../models');
    const actor = getActor();
    const usage = call.usage || {};
    const row = {
      organizationId: actor.organizationId,
      userId: actor.userId,
      source: actor.source,
      job: actor.job,
      route: actor.route,
      actionKey: actor.actionKey ? String(actor.actionKey).slice(0, 60) : null,
      requestId: String(getRequestId()).slice(0, 80),
      kind: String(call.kind || 'text').slice(0, 8),
      operation: call.operation ? String(call.operation).slice(0, 80) : null,
      provider: call.provider ? String(call.provider).slice(0, 30) : null,
      model: call.model ? String(call.model).slice(0, 80) : null,
      status: call.status === 'error' ? 'error' : 'ok',
      inputTokens: int(usage.inputTokens),
      outputTokens: int(usage.outputTokens),
      cachedTokens: int(usage.cachedTokens),
      images: int(usage.images),
      videos: int(usage.videos),
      characters: int(usage.characters),
      durationMs: int(call.durationMs),
    };
    work = AiUsageEvent.create(row).then(() => true, (err) => {
      console.error(JSON.stringify({ event: 'ai_usage_record_failed', errorType: err && err.name }));
      return false;
    });
  } catch (err) {
    console.error(JSON.stringify({ event: 'ai_usage_record_failed', errorType: err && err.name }));
    return Promise.resolve(false);
  }
  pending.add(work);
  work.finally(() => pending.delete(work));
  return work;
};

// A ceiling on what the system's OWN upkeep (learning refreshes, syncs, safety checks - work no customer asked for, so no credits are charged) may spend per business per day.
// It protects the margin from a runaway job. It counts in this process (seeded from today's recorded calls the first time a business is seen), so with several workers the
// real ceiling can be a little higher - it is a safety stop, not an accounting figure. Customer actions are never limited here; they are paid for with credits.
const dayCounts = new Map();
const utcDay = () => new Date().toISOString().slice(0, 10);
const assertSystemBudget = async () => {
  const cap = env.billing && env.billing.systemAiDailyCap;
  if (!cap) return;
  const actor = getActor();
  if (actor.source !== 'system' || actor.organizationId == null) return;
  const key = `${actor.organizationId}:${utcDay()}`;
  let n = dayCounts.get(key);
  if (n === undefined) {
    if (dayCounts.size > 5000) dayCounts.clear();
    n = 0;
    try {
      const { AiUsageEvent } = require('../../models');
      const { Op } = require('sequelize');
      const start = new Date(`${utcDay()}T00:00:00.000Z`);
      n = await AiUsageEvent.count({ where: { organizationId: actor.organizationId, source: 'system', createdAt: { [Op.gte]: start } } });
    } catch (err) { n = 0; }
  }
  if (n >= cap) {
    const AppError = require('../../errors/AppError');
    throw new AppError('Automatic AI work for this business has reached its daily limit; it will resume tomorrow.', 429, 'SYSTEM_AI_CAP');
  }
  dayCounts.set(key, n + 1);
};
const resetSystemBudget = () => dayCounts.clear();

// Resolves when every recording started so far has finished (for tests and for a clean shutdown).
const flush = () => Promise.all([...pending]);

module.exports = { record, flush, assertSystemBudget, resetSystemBudget };
