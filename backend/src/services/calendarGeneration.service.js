const aiLog = require('../utils/aiLog.util');
const { ContentPillar, CalendarEntry } = require('../models');
const { currentContent } = require('./strategy.service');
const { assertMembership } = require('./organizationAccess.service');
const { buildContext, formatContextAsText } = require('./businessBrain.service');
const { parseAiJson } = require('../utils/parseAiJson.util');
const aiProvider = require('./ai');
const schemas = require('./ai/schemas');
const AppError = require('../errors/AppError');
const env = require('../config/env');
const contentMemory = require('./contentMemory');
const dnaGuidance = require('./contentDna/guidance');
const { checkPlan } = require('./contentMemory/diversity');
const { renderMemory } = require('./contentMemory/render');
const { semanticMatches } = require('./contentMemory/sameness');
const { clean, hookShape } = require('./contentMemory/shape');

const EDITOR_ROLES = ['owner', 'admin', 'editor'];
const MAX_ENTRIES_PER_GENERATION = 20;

const CALENDAR_SYSTEM_PROMPT = `You are a content calendar planner. Create a realistic content calendar for the given date range, using the content pillars and content strategy provided below. Every entry's "pillar" field must exactly match one of the given pillar names — never invent a pillar that wasn't provided. If a content strategy is available, follow its frequency, platform plans, and content mix; if not, use reasonable judgment based on business context and note that a content strategy would sharpen this. Keep every field grounded in the actual business — not generic filler. Do not exceed ${MAX_ENTRIES_PER_GENERATION} entries total, even for longer date ranges — space entries out realistically rather than posting every single day if that isn't a sensible cadence.

Respond with ONLY a JSON object, no other text, no markdown fences, matching exactly this shape:
{
  "entries": [
    {
      "date": "YYYY-MM-DD",
      "pillar": "string, must match a given pillar name",
      "platform": "string",
      "format": "string (e.g. Reel, Carousel, Blog post, Email)",
      "topic": "string (the specific subject of this piece)",
      "objective": "string (what this piece aims to achieve, e.g. drive engagement, build trust, drive traffic)",
      "hook": "string (the opening line/hook)",
      "cta": "string (the call to action)",
      "contentConcept": "string (a fuller description of the content idea)",
      "hashtags": ["string", ...],
      "bestTime": "string"
    }
  ]
}`;

const REGENERATE_SYSTEM_PROMPT = `You are refreshing a single content calendar entry. Keep the same platform, format, and pillar as given, but generate a fresh topic, objective, hook, CTA, content concept, hashtags, and best time — grounded in the business context below. Don't repeat the existing content verbatim.

Respond with ONLY a JSON object, no other text, no markdown fences:
{
  "topic": "string",
  "objective": "string",
  "hook": "string",
  "cta": "string",
  "contentConcept": "string",
  "hashtags": ["string", ...],
  "bestTime": "string"
}`;

// A long range is planned in windows of at most WINDOW_DAYS days, one call each (a call is capped at MAX_ENTRIES_PER_GENERATION entries). Each window is told what the
// earlier windows already planned, so a 30-day calendar is varied across its whole length, not only inside each half.
const WINDOW_DAYS = 15;

const isoDay = (v) => (v instanceof Date ? v.toISOString() : String(v)).slice(0, 10); // the endpoint's validator hands over a Date
const addDays = (startDate, n) => { const d = new Date(`${isoDay(startDate)}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const asItem = (e) => ({ source: 'calendar', topic: clean(e.topic, 160), format: clean(e.format, 40), platform: clean(e.platform, 30), hook: clean(e.hook, 160), cta: clean(e.cta, 100), concept: clean(e.contentConcept, 240), shape: hookShape(e.hook), at: Date.now() });

const issueNote = (e, idx, m, pool, planned) => {
  const against = m.withRecent !== null ? `recent content (${clean(pool[m.withRecent] && pool[m.withRecent].topic, 60)})` : `entry ${m.withNew + 1}`;
  const what = { topic: 'covers the same subject as', argument: 'makes the same point as', hook: 'opens the same way as', cta: 'ends with the same call to action as' }[m.kind];
  const fix = { topic: 'choose a different subject', argument: 'argue something different', hook: 'write a different opening line', cta: 'use a different, specific call to action' }[m.kind];
  return `Entry ${idx + 1} (${clean(e.topic, 60)}) ${what} ${against}; ${fix}.`;
};

// Rules first, then (when enabled) a model's read for sameness the rules cannot see. Returns the issues; `semantic` says whether the model could answer.
const inspect = async (entries, memory) => {
  const issues = checkPlan(entries, memory);
  let semantic = false;
  if (env.contentMemory.semantic) {
    const res = await semanticMatches({ ai: aiProvider, candidates: entries.map(asItem), recent: memory.items });
    if (res.status === 'ok') {
      semantic = true;
      const have = new Set(issues.filter((i) => i.index !== undefined && /^topic/.test(i.code)).map((i) => i.index));
      for (const m of res.matches) {
        if (m.kind === 'topic' && have.has(m.index)) continue;
        issues.push({ code: `semantic_${m.kind}`, index: m.index, note: issueNote(entries[m.index], m.index, m, memory.items) });
      }
    }
  }
  return { issues, semantic };
};

const planWindow = async ({ organizationId, startDate, days, context, contextText, latestStrategy, memory, planned, dna }) => {
  const endDate = addDays(startDate, days - 1);
  const dateRangeText = `${startDate} to ${endDate} (${days} days)`;
  // what is already planned in earlier windows counts as the newest history
  const pool = { items: [...planned.map(asItem).reverse(), ...memory.items], visuals: memory.visuals };
  const memoryText = env.contentMemory.enabled ? renderMemory(pool, 'plan') : '';
  const promptParts = [
    `Date range to plan: ${dateRangeText}`,
    `\n\nBusiness context (includes content pillar names and objectives — use those exact names):\n${contextText}`,
    latestStrategy
      ? `\n\nContent strategy to follow:\n${JSON.stringify(latestStrategy.strategy, null, 2)}`
      : '\n\nNo content strategy generated yet — use reasonable judgment, and this could be sharpened by generating one first.',
  ];
  if (memoryText) promptParts.push(`\n\n${memoryText}`);
  // what this brand's own published posts showed works; about one entry in N is told to step outside it so new ideas keep getting tested
  if (dna && dna.text) promptParts.push(`\n\n${dna.text}\n\nUse this when choosing each entry's hook style, format, call to action and visual idea. About one entry in every ${env.contentDna.exploreEvery} should deliberately NOT follow it (an exploration entry): pick a hook style or format that is not among the ones above.`);

  const ask = async (extra = '') => {
    let raw;
    try {
      raw = await aiProvider.generateText({
        json: true,
        schema: schemas.calendarPlan,
        system: CALENDAR_SYSTEM_PROMPT,
        prompt: promptParts.join('') + extra,
        // Each entry carries 8 fields (format/topic/objective/hook/cta/contentConcept/hashtags/bestTime), tuned for 20 entries
        maxTokens: 10000,
      });
    } catch (err) {
      console.error('[calendarGeneration] AI failed:', err);
      throw new AppError('Could not generate a calendar right now. Please try again.', 502, 'AI_PROVIDER_ERROR');
    }
    const parsed = parseAiJson(raw);
    if (!parsed?.entries) {
      aiLog.failure({ operation: 'calendarGeneration', kind: 'parse_failure', raw });
      throw new AppError('Could not parse the generated calendar. Please try again.', 502, 'AI_PARSE_ERROR');
    }
    return parsed.entries.filter((e) => e && typeof e === 'object').slice(0, MAX_ENTRIES_PER_GENERATION);
  };

  let entries = await ask();
  if (!env.contentMemory.enabled) return { entries, diversity: null };
  let { issues, semantic } = await inspect(entries, pool);
  const first = issues.length;
  let replanned = false;
  if (issues.length) {
    try {
      const again = await ask(`\n\nEDITOR'S NOTES ON YOUR PREVIOUS CALENDAR (fix every one; keep the entries that already work and the same dates):\n${issues.slice(0, 8).map((i) => `- ${i.note}`).join('\n')}`);
      const second = await inspect(again, pool);
      replanned = true;
      if (second.issues.length < issues.length) { entries = again; issues = second.issues; semantic = second.semantic; }
    } catch (err) {
      // the first plan stands
    }
  }
  return { entries, diversity: { issues: issues.slice(0, 8).map(({ code, note }) => ({ code, note })), replanned, issuesBefore: first, semantic } };
};

// Returns { entries, diversity }: the planned entries, and what the sameness checks found. A window with problems is planned once more with the problems named;
// the version with fewer problems is kept.
const generateCalendarPlan = async (organizationId, userId, startDate, days) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);

  const pillars = await ContentPillar.findAll({ where: { organizationId } });
  if (pillars.length === 0) {
    throw new AppError(
      'Add at least one content pillar before generating a calendar — visit Content Pillars first.',
      400,
      'VALIDATION_ERROR'
    );
  }

  const latestStrategy = await currentContent(organizationId); // the content section of the business's one Strategy
  const context = await buildContext(organizationId);
  const contextText = formatContextAsText(context);
  const memory = env.contentMemory.enabled ? (await contentMemory.forOrg(organizationId, { purpose: 'plan' })).memory : { items: [], visuals: [] };
  const dna = await dnaGuidance.forOrg(organizationId);

  const windows = [];
  for (let off = 0; off < days; off += WINDOW_DAYS) windows.push({ start: addDays(startDate, off), days: Math.min(WINDOW_DAYS, days - off) });

  const planned = [];
  const report = { issues: [], replanned: false, issuesBefore: 0, semantic: false, windows: windows.length };
  let any = false;
  for (const w of windows) {
    const r = await planWindow({ organizationId, startDate: w.start, days: w.days, context, contextText, latestStrategy, memory, planned, dna });
    planned.push(...r.entries);
    if (r.diversity) {
      any = true;
      report.issues.push(...r.diversity.issues); report.replanned = report.replanned || r.diversity.replanned;
      report.issuesBefore += r.diversity.issuesBefore; report.semantic = report.semantic || r.diversity.semantic;
    }
  }
  report.issues = report.issues.slice(0, 8);
  return { entries: planned, diversity: any ? report : null };
};

const generateCalendarEntries = async (organizationId, userId, startDate, days) => (await generateCalendarPlan(organizationId, userId, startDate, days)).entries;

// Real Step 17 requirement: regenerate a single existing entry's content
// in place, rather than creating new entries. Keeps date/platform/format/
// pillar, refreshes everything else, and resets approval to pending since
// it's new AI content that hasn't been reviewed yet.
const regenerateEntry = async (organizationId, userId, entryId) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);

  const entry = await CalendarEntry.findOne({ where: { id: entryId, organizationId } });
  if (!entry) throw new AppError('Calendar entry not found.', 404, 'NOT_FOUND');

  const context = await buildContext(organizationId);
  const contextText = formatContextAsText(context);

  const { text: memoryText } = await contentMemory.forOrg(organizationId, { purpose: 'plan', excludeEntryIds: [entry.id] });
  const dna = await dnaGuidance.forOrg(organizationId, { explore: dnaGuidance.isExploreSlot(entry.id - 1) });
  const promptParts = [
    `Business context:\n${contextText}`,
    memoryText ? `\n\n${memoryText}` : '',
    dna.text ? `\n\n${dna.text}` : '',
    `\n\nEntry to refresh:\nDate: ${entry.scheduledDate}\nPlatform: ${entry.platform}\nFormat: ${entry.format}\nPillar: ${entry.pillarName || 'none specified'}`,
    entry.topic ? `\nCurrent topic (avoid repeating): ${entry.topic}` : '',
  ];

  let raw;
  try {
    raw = await aiProvider.generateText({
      json: true,
      schema: schemas.calendarEntry,
      system: REGENERATE_SYSTEM_PROMPT,
      prompt: promptParts.join(''),
      maxTokens: 1200,
    });
  } catch (err) {
    console.error('[calendarGeneration] regenerate failed:', err);
    throw new AppError('Could not regenerate this entry right now. Please try again.', 502, 'AI_PROVIDER_ERROR');
  }

  const parsed = parseAiJson(raw);
  if (!parsed) {
    aiLog.failure({ operation: 'calendarGeneration.regenerate', kind: 'parse_failure', raw });
    throw new AppError('Could not parse the regenerated content. Please try again.', 502, 'AI_PARSE_ERROR');
  }

  await entry.update({ ...parsed, source: 'ai_generated', approvalStatus: 'pending' });
  return entry;
};

module.exports = { generateCalendarEntries, generateCalendarPlan, regenerateEntry };
