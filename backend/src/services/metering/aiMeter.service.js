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

// Resolves when every recording started so far has finished (for tests and for a clean shutdown).
const flush = () => Promise.all([...pending]);

module.exports = { record, flush };
