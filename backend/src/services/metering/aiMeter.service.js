// Records what each paid provider call used. MEASUREMENT ONLY - it never blocks, slows, fails or charges anything:
//   * recording happens after the call, in the background, and any failure is swallowed (and logged as a shape-only line);
//   * only numbers and names are stored - never a prompt, an output or any content;
//   * who it was for comes from the request/job context (utils/requestContext.util), so no call site has to pass a business around.
const env = require('../../config/env');
const { getRequestId, getActor, getContextFingerprint } = require('../../utils/requestContext.util');

const pending = new Set();
// Only text calls are written from the Brain text; a picture or video call in the same request is not.
const kindUsesContext = (kind) => !kind || kind === 'text';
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
      contextFingerprint: kindUsesContext(call.kind) ? getContextFingerprint() : null,
      durationMs: int(call.durationMs),
      servedModel: typeof usage.servedModel === 'string' ? usage.servedModel.slice(0, 80) : null,
    };
    // the usage is saved even if its cost cannot be worked out just now: the panel can fill it in later
    work = require('./costing').book().then((prices) => prices.costOf(row, new Date())).catch((err) => {
      console.error(JSON.stringify({ event: 'ai_cost_failed', errorType: err && err.name }));
      return {};
    }).then((cost) => AiUsageEvent.create({ ...row, ...cost })).then(() => true, (err) => {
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
// It protects the margin from a runaway job. The count is one database row per business per day, taken under a row lock, so every server instance shares the same ceiling and two
// calls at the same instant cannot both take the last slot. Customer actions are never limited here; they are paid for with credits. If the counter cannot be read the call is
// refused (upkeep can wait; an unmetered runaway cannot).
const utcDay = () => new Date().toISOString().slice(0, 10);
const assertSystemBudget = async () => {
  const cap = env.billing && env.billing.systemAiDailyCap;
  if (!cap) return;
  const actor = getActor();
  if (actor.source !== 'system' || actor.organizationId == null) return;
  const { sequelize } = require('../../models');
  const AppError = require('../../errors/AppError');
  const orgId = Number(actor.organizationId); const day = utcDay();
  let allowed;
  try {
    // created outside the locking transaction: two racers inserting inside one can deadlock on the gap
    await sequelize.query('INSERT IGNORE INTO system_ai_daily (organization_id, day, calls) VALUES (?, ?, 0)', { replacements: [orgId, day] });
    allowed = await sequelize.transaction(async (t) => {
      const [[row]] = await sequelize.query('SELECT calls FROM system_ai_daily WHERE organization_id = ? AND day = ? FOR UPDATE', { replacements: [orgId, day], transaction: t });
      if (row.calls >= cap) return false;
      await sequelize.query('UPDATE system_ai_daily SET calls = calls + 1 WHERE organization_id = ? AND day = ?', { replacements: [orgId, day], transaction: t });
      return true;
    });
  } catch (err) {
    console.error(JSON.stringify({ event: 'system_ai_cap_unavailable', errorType: err && err.name }));
    throw new AppError('Automatic AI work is paused for a moment. It will retry later.', 503, 'SYSTEM_AI_CAP_UNAVAILABLE');
  }
  if (!allowed) throw new AppError('Automatic AI work for this business has reached its daily limit; it will resume tomorrow.', 429, 'SYSTEM_AI_CAP');
};
// for tests: forget today's counts
const resetSystemBudget = async () => { const { sequelize } = require('../../models'); await sequelize.query('DELETE FROM system_ai_daily WHERE day = ?', { replacements: [utcDay()] }); };

// Resolves when every recording started so far has finished (for tests and for a clean shutdown).
const flush = () => Promise.all([...pending]);

module.exports = { record, flush, assertSystemBudget, resetSystemBudget };
