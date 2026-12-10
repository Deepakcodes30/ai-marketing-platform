const aiLog = require('../utils/aiLog.util');
const { BrandVoiceProfile, BrandProfile, MarketingLearning } = require('../models');
const { cleanTones, TONES } = require('./brandVoiceTones');
const { HUMAN } = require('./contentDna/tags');
const { assertMembership } = require('./organizationAccess.service');
const { buildContext, formatContextAsText } = require('./businessBrain.service');
const { parseAiJson } = require('../utils/parseAiJson.util');
const aiProvider = require('./ai');
const schemas = require('./ai/schemas');
const AppError = require('../errors/AppError');

const EDITOR_ROLES = ['owner', 'admin', 'editor'];

const VOICE_SYSTEM_PROMPT = `You are a brand voice strategist. Study the business context below — including any existing website copy, real customer language, and competitor content style already included in it — and define a clear, actionable brand voice profile. Ground this in what's actually given — reference real recurring words or phrases from the customer language or website copy where relevant, rather than inventing generic voice descriptions. Where competitor content style is included, use it to differentiate this brand (note what to move away from), not to imitate it.

Also define the brand's rules: things content should always do, and things it should never say or do.

Pick up to 3 tones, only from this list: ${TONES.join(', ')}.

If the context includes "Posts the owner likes" (examples of writing they want to sound like), treat those as the strongest evidence of the voice: match their rhythm, sentence length, vocabulary, punctuation and emoji habits, and write the sentence style and rules from what you see in them.

Respond with ONLY a JSON object, no other text, no markdown fences, matching exactly this shape:
{
  "tones": ["string", ...],
  "wordsToUse": ["string", ...],
  "wordsToAvoid": ["string", ...],
  "sentenceStyle": "string",
  "emotionalTone": "string",
  "formattingRules": ["string", ...],
  "alwaysRules": ["string", ...],
  "neverRules": ["string", ...]
}`;

const getBrandVoice = async (organizationId, userId) => {
  await assertMembership(organizationId, userId);
  return BrandVoiceProfile.findOne({ where: { organizationId } });
};

const upsertBrandVoice = async (organizationId, userId, data) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  return saveVoice(organizationId, data, { person: true });
};

// One place that writes a voice. A person saving is always approving what they see (unless they say otherwise); the platform's own draft is marked 'draft' / 'ai' until they do.
const saveVoice = async (organizationId, data, { person = false, source } = {}) => {
  const payload = { ...data };
  if (payload.tones) payload.tones = cleanTones(payload.tones);
  if (person) {
    payload.status = payload.status || 'approved';
    payload.source = source || 'manual';
  } else {
    payload.status = payload.status || 'draft';
    payload.source = source || 'ai';
  }
  const [profile, created] = await BrandVoiceProfile.findOrCreate({
    where: { organizationId },
    defaults: { organizationId, ...payload },
  });
  if (!created) {
    // a person editing a voice the AI wrote keeps 'ai' as its origin; only a brand-new manual voice is 'manual'
    if (person && !source) delete payload.source;
    await profile.update(payload);
  }
  return profile;
};

const unionList = (a, b) => {
  const seen = new Set();
  const out = [];
  for (const item of [...(Array.isArray(a) ? a : []), ...(Array.isArray(b) ? b : [])]) {
    const key = String(item || '').trim().toLowerCase();
    if (key && !seen.has(key)) { seen.add(key); out.push(String(item).trim()); }
  }
  return out;
};

// Asks the AI for a voice from the business information (and the posts the owner likes, when given). Returns the cleaned fields, never saves.
const writeVoice = async (organizationId, voiceSamples) => {
  const context = await buildContext(organizationId);
  let contextText = formatContextAsText(context);
  const samples = String(voiceSamples || '').trim();
  if (samples) contextText += `\n\nPosts the owner likes (write the voice to sound like these):\n${samples.slice(0, 6000)}`;

  let raw;
  try {
    raw = await aiProvider.generateText({
      json: true,
      schema: schemas.brandVoice,
      system: VOICE_SYSTEM_PROMPT,
      prompt: contextText,
      maxTokens: 3000,
    });
  } catch (err) {
    console.error('[brandVoice] AI generation failed:', err);
    throw new AppError('AI brand voice generation failed. Please try again in a moment.', 502, 'AI_PROVIDER_ERROR');
  }

  const parsed = parseAiJson(raw);
  if (!parsed) {
    aiLog.failure({ operation: 'brandVoice', kind: 'parse_failure', raw });
    throw new AppError('Could not parse the generated brand voice. Please try again.', 502, 'AI_PARSE_ERROR');
  }
  return { ...parsed, tones: cleanTones(parsed.tones) };
};

// Note: buildContext() already includes any existing brand voice, website
// copy, customer language, and competitor style in the assembled context.
// When generating for the first time, that section is simply empty/absent
// — no circular dependency, just reading current state.
// "Create / rewrite my voice". What the person wrote themselves is never thrown away: the things they said never to say (both lists) are kept and merged with anything new; tones they picked stay unless the AI found some for a voice with none.
const generateBrandVoice = async (organizationId, userId, { voiceSamples } = {}) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);

  const existing = await BrandVoiceProfile.findOne({ where: { organizationId } });
  const samples = voiceSamples !== undefined ? voiceSamples : existing && existing.voiceSamples;
  const written = await writeVoice(organizationId, samples);

  const data = { ...written, status: 'approved' };
  if (voiceSamples !== undefined) data.voiceSamples = String(voiceSamples || '').trim() || null;
  if (existing) {
    data.wordsToAvoid = unionList(existing.wordsToAvoid, written.wordsToAvoid);
    data.neverRules = unionList(existing.neverRules, written.neverRules);
    if (existing.tones && existing.tones.length && existing.status === 'approved' && existing.source !== 'ai') data.tones = existing.tones;
  }
  return saveVoice(organizationId, data, { person: true, source: 'ai' });
};

// ------------------------------------------------------------ the platform's own first draft

const inFlight = new Set();

// A voice can be drafted once the business has said something about itself: a name plus a description, mission, positioning or website.
const hasEnoughToDraft = (bp) => !!(bp && String(bp.name || '').trim() && ['description', 'mission', 'positioning', 'website', 'targetCustomer'].some((k) => String(bp[k] || '').trim()));

// Writes a first voice as a 'draft' the owner approves with one click. Does nothing when a voice already exists or there is not enough to go on. Free of credits on purpose: the owner did not ask for it, and the voice is what every later piece of writing is shaped by.
const ensureDraftVoice = async (organizationId, userId) => {
  const key = String(organizationId);
  if (inFlight.has(key)) return { created: false, reason: 'in_progress' };
  inFlight.add(key);
  try {
    if (await BrandVoiceProfile.findOne({ where: { organizationId } })) return { created: false, reason: 'exists' };
    const bp = await BrandProfile.findOne({ where: { organizationId } });
    if (!hasEnoughToDraft(bp)) return { created: false, reason: 'not_enough_info' };
    if (userId) await assertMembership(organizationId, userId, EDITOR_ROLES);
    const written = await writeVoice(organizationId, '');
    const profile = await saveVoice(organizationId, written, { person: false, source: 'ai' });
    return { created: true, profile };
  } finally {
    inFlight.delete(key);
  }
};

// Fire-and-forget for the places that save the brand profile: a failure must never break the save.
const draftVoiceInBackground = (organizationId, userId) => {
  if (process.env.NODE_ENV === 'test') return;
  ensureDraftVoice(organizationId, userId).catch((err) => console.error(`[brandVoice] draft for org ${organizationId} failed:`, err.message));
};

// ------------------------------------------------------------ voice suggestions from results

const VOICE_DIMENSIONS = ['captionLength', 'hookAngle', 'ctaCategory'];

const suggestionText = (dimension, value) => {
  const v = HUMAN[value] || value;
  if (dimension === 'captionLength') {
    if (value === 'short') return { title: 'Keep captions short', rule: 'Keep captions short (your short captions perform best)' };
    if (value === 'long') return { title: 'Write longer captions', rule: 'Write fuller, longer captions (your long captions perform best)' };
    return { title: 'Keep captions a medium length', rule: 'Keep captions a medium length (your medium-length captions perform best)' };
  }
  if (dimension === 'hookAngle') return { title: `Open with a ${v} hook`, rule: `Open with a ${v} hook (your ${v} hooks perform best)` };
  return { title: `End with a "${v}" call to action`, rule: `End with a "${v}" call to action (those perform best)` };
};

// What the brand's own results say about how it should write: only organic learnings that held up (supported / confirmed), only about caption length, hook style and call to action, minus anything already added or dismissed.
const listVoiceSuggestions = async (organizationId, userId) => {
  await assertMembership(organizationId, userId);
  const voice = await BrandVoiceProfile.findOne({ where: { organizationId } });
  if (!voice) return { suggestions: [] };
  const log = voice.suggestionLog || {};
  const done = new Set([...(log.applied || []), ...(log.dismissed || [])]);
  const rows = await MarketingLearning.findAll({
    where: { organizationId, platform: 'organic', kind: 'WORKED', status: ['supported', 'confirmed'], dimension: VOICE_DIMENSIONS },
    order: [['lastObservedAt', 'DESC']],
  });
  const have = new Set((voice.alwaysRules || []).map((r) => String(r).toLowerCase()));
  const suggestions = rows
    .filter((r) => !done.has(r.id))
    .map((r) => ({ learningId: r.id, dimension: r.dimension, value: r.value, status: r.status, evidence: r.claim, ...suggestionText(r.dimension, r.value) }))
    .filter((s) => !have.has(s.rule.toLowerCase()));
  return { suggestions: suggestions.slice(0, 3) };
};

const findSuggestion = async (organizationId, learningId) => {
  const row = await MarketingLearning.findOne({ where: { id: learningId, organizationId, platform: 'organic', dimension: VOICE_DIMENSIONS } });
  if (!row) throw new AppError('That suggestion is no longer available.', 404, 'NOT_FOUND');
  return row;
};

const logSuggestion = async (voice, bucket, learningId) => {
  const log = { applied: [], dismissed: [], ...(voice.suggestionLog || {}) };
  if (!log[bucket].includes(learningId)) log[bucket] = [...log[bucket], learningId];
  voice.suggestionLog = log;
  voice.changed('suggestionLog', true);
};

// Adds the suggestion as an "Always" rule. No AI involved: the rule is the plain sentence shown on the card.
const applyVoiceSuggestion = async (organizationId, userId, learningId) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const voice = await BrandVoiceProfile.findOne({ where: { organizationId } });
  if (!voice) throw new AppError('Create your brand voice first.', 404, 'NOT_FOUND');
  const row = await findSuggestion(organizationId, learningId);
  const { rule } = suggestionText(row.dimension, row.value);
  voice.alwaysRules = unionList(voice.alwaysRules, [rule]);
  await logSuggestion(voice, 'applied', row.id);
  await voice.save();
  return voice;
};

const dismissVoiceSuggestion = async (organizationId, userId, learningId) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const voice = await BrandVoiceProfile.findOne({ where: { organizationId } });
  if (!voice) throw new AppError('Create your brand voice first.', 404, 'NOT_FOUND');
  const row = await findSuggestion(organizationId, learningId);
  await logSuggestion(voice, 'dismissed', row.id);
  await voice.save();
  return voice;
};

module.exports = { getBrandVoice, upsertBrandVoice, generateBrandVoice, ensureDraftVoice, draftVoiceInBackground, hasEnoughToDraft, listVoiceSuggestions, applyVoiceSuggestion, dismissVoiceSuggestion };
