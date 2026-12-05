// Generate: turns what this brand's own posts showed into guidance for the content generators - and a record of exactly which learnings a piece was given.
//
// It reads only the ledger's 'organic' learnings, so the same evidence rules apply as everywhere else: only learnings that earned 'supported' or 'confirmed' steer, a
// single sighting is offered as "worth trying in one variation", and contradicted or retired ones are never used. The wording says "tends to" - an association, not a rule.
//
// EXPLORATION: if every piece followed the pattern, the brand could only ever confirm what it already does. Every Nth piece (default 4th) is an exploration slot: the
// generator is told the pattern but asked to deliberately step outside it. Those pieces are not recorded as following any learning, so later they can be compared fairly.
const env = require('../../config/env');
const { MarketingLearning } = require('../../models');
const ledger = require('../learningLedger.service');
const { DIMENSIONS } = require('./tags');
const { normalizeArchetype } = require('../carousel/archetypes');

const PLATFORM = 'organic';
const HEADER = "What this brand's OWN published posts show. These are associations measured on its real Instagram and Facebook results - not proven causes. Treat them as reference points, not rules, and never invent claims to fit them. Each claim names what its engagement rate is measured by (reach, impressions or followers): these are different measures and are never compared with each other. Claims about what a picture shows (product prominence, people, setting, style, shot) come from a vision model looking at the pictures that were actually published, not from what was planned:";
// the order a "tends to use" sentence reads in
const SENTENCE_ORDER = ['hookAngle', 'visualFraming', 'productPresence', 'shotDistance', 'setting', 'visualStyle', 'layout', 'slideBand', 'format', 'ctaCategory', 'offerType', 'captionLength', 'colorFamily', 'funnelStage'];
const plain = (row) => (row && row.get ? row.get({ plain: true }) : row);

const isExploreSlot = (index) => Number.isInteger(index) && index >= 0 && (index + 1) % env.contentDna.exploreEvery === 0;

// Pure: the strongest steering learning per quality, and the "tends to use" sentence.
const summarise = (selections, rowsById) => {
  const steer = {}; const avoid = [];
  for (const s of selections) {
    const row = rowsById.get(s.learningId);
    if (!row || !DIMENSIONS[row.dimension]) continue;
    if (s.mode === 'steer' && !steer[row.dimension]) steer[row.dimension] = row.value;
    if (s.mode === 'avoid') avoid.push({ dimension: row.dimension, value: row.value });
  }
  const parts = SENTENCE_ORDER.filter((d) => steer[d]).slice(0, 4).map((d) => DIMENSIONS[d].phrase(steer[d]));
  const sentence = parts.length ? `This brand's best-performing content tends to use ${parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}` : parts[0]}.` : null;
  return { steer, avoid, sentence };
};

const EXPLORE_TEXT = 'EXPLORATION SLOT: this piece is deliberately outside the pattern above. Do NOT copy those styles - choose a different hook style, visual approach, format or call to action from the ones listed, while staying true to the brand. The point is to find out what else might work.';

// { text, selections, steer, avoid, sentence, explore }. Nothing earned yet (or switched off): text is '' and there is nothing to record.
const forOrg = async (organizationId, { explore = false } = {}) => {
  const empty = { text: '', selections: [], steer: {}, avoid: [], sentence: null, explore: !!explore };
  if (!env.contentDna.enabled) return empty;
  try {
    const rows = (await MarketingLearning.findAll({ where: { organizationId, platform: PLATFORM } })).map(plain);
    const ctx = ledger.buildLearningContext(rows, PLATFORM, { header: HEADER });
    if (!ctx.text) return empty;
    const { steer, avoid, sentence } = summarise(ctx.selections, new Map(rows.map((r) => [r.id, r])));
    const text = [sentence, ctx.text, explore ? EXPLORE_TEXT : ''].filter(Boolean).join('\n\n');
    // an exploration piece followed none of it, and is recorded as such
    return { text, selections: explore ? [] : ctx.selections, steer: explore ? {} : steer, avoid: explore ? [] : avoid, sentence, explore: !!explore };
  } catch (err) {
    console.error(JSON.stringify({ event: 'content_dna_guidance_failed', errorType: err && err.name }));
    return empty;
  }
};

// For services that take an optional pre-built block: undefined means "load it yourself" (not an exploration slot), anything else is used as given.
const textFor = async (organizationId, given) => (given === undefined ? (await forOrg(organizationId)).text : given || '');

// The visual side of what has worked, as one short line for a picture or video prompt (framing, shot distance, setting, style, colours). Hooks and calls to action are
// left out: a video model cannot use them. '' when nothing visual has been learned yet (or this piece is an exploration slot, which steers nothing).
const VISUAL_ORDER = ['visualFraming', 'shotDistance', 'setting', 'visualStyle', 'colorFamily'];
const visualSentence = (guidance) => {
  const steer = (guidance && guidance.steer) || {};
  const parts = VISUAL_ORDER.filter((d) => steer[d] && DIMENSIONS[d]).slice(0, 3).map((d) => DIMENSIONS[d].phrase(steer[d]));
  if (!parts.length) return '';
  return `This brand's best-performing visuals tend to use ${parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}` : parts[0]}; lean towards that where it suits the product.`;
};

// The carousel style to default to when nobody chose one.
const archetypeFrom = (guidance) => normalizeArchetype(guidance && guidance.steer && guidance.steer.layout) || null;

module.exports = { forOrg, textFor, archetypeFrom, visualSentence, summarise, isExploreSlot, PLATFORM, HEADER };
