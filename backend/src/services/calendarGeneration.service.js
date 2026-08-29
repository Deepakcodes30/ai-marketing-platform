const { ContentPillar, ContentStrategy, CalendarEntry } = require('../models');
const { assertMembership } = require('./organizationAccess.service');
const { buildContext, formatContextAsText } = require('./businessBrain.service');
const { parseAiJson } = require('../utils/parseAiJson.util');
const aiProvider = require('./ai');
const AppError = require('../errors/AppError');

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

const generateCalendarEntries = async (organizationId, userId, startDate, days) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);

  const pillars = await ContentPillar.findAll({ where: { organizationId } });
  if (pillars.length === 0) {
    throw new AppError(
      'Add at least one content pillar before generating a calendar — visit Content Pillars first.',
      400,
      'VALIDATION_ERROR'
    );
  }

  const latestStrategy = await ContentStrategy.findOne({ where: { organizationId }, order: [['createdAt', 'DESC']] });
  const context = await buildContext(organizationId);
  const contextText = formatContextAsText(context);

  const pillarList = pillars.map((p) => `- ${p.name}: ${p.objective || 'no stated objective'}`).join('\n');

  const endDate = new Date(startDate);
  endDate.setDate(endDate.getDate() + days - 1);
  const dateRangeText = `${startDate} to ${endDate.toISOString().slice(0, 10)} (${days} days)`;

  const promptParts = [
    `Date range to plan: ${dateRangeText}`,
    `\n\nBusiness context:\n${contextText}`,
    `\n\nContent pillars (use these exact names):\n${pillarList}`,
    latestStrategy
      ? `\n\nContent strategy to follow:\n${JSON.stringify(latestStrategy.strategy, null, 2)}`
      : '\n\nNo content strategy generated yet — use reasonable judgment, and this could be sharpened by generating one first.',
  ];

  let raw;
  try {
    raw = await aiProvider.generateText({
      system: CALENDAR_SYSTEM_PROMPT,
      prompt: promptParts.join(''),
      // Each entry now carries 8 fields (format/topic/objective/hook/cta/
      // contentConcept/hashtags/bestTime) instead of the previous 5 - raised
      // proportionally from the 8000 that was already tuned for 20 entries
      // at the smaller field count.
      maxTokens: 10000,
    });
  } catch (err) {
    console.error('[calendarGeneration] AI failed:', err);
    throw new AppError('Could not generate a calendar right now. Please try again.', 502, 'AI_PROVIDER_ERROR');
  }

  const parsed = parseAiJson(raw);
  if (!parsed?.entries) {
    console.error('[calendarGeneration] could not parse AI response. Raw:', raw);
    throw new AppError('Could not parse the generated calendar. Please try again.', 502, 'AI_PARSE_ERROR');
  }

  return parsed.entries.slice(0, MAX_ENTRIES_PER_GENERATION);
};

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

  const promptParts = [
    `Business context:\n${contextText}`,
    `\n\nEntry to refresh:\nDate: ${entry.scheduledDate}\nPlatform: ${entry.platform}\nFormat: ${entry.format}\nPillar: ${entry.pillarName || 'none specified'}`,
    entry.topic ? `\nCurrent topic (avoid repeating): ${entry.topic}` : '',
  ];

  let raw;
  try {
    raw = await aiProvider.generateText({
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
    console.error('[calendarGeneration] could not parse regenerate response. Raw:', raw);
    throw new AppError('Could not parse the regenerated content. Please try again.', 502, 'AI_PARSE_ERROR');
  }

  await entry.update({ ...parsed, source: 'ai_generated', approvalStatus: 'pending' });
  return entry;
};

module.exports = { generateCalendarEntries, regenerateEntry };
