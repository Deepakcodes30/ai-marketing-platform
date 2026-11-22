const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
require('../helpers/env');
const schemas = require('../../src/services/ai/schemas');
const { CONTENT_METRICS } = require('../../src/services/qualityJudge/rubrics');

const ALLOWED = new Set(['type', 'properties', 'required', 'items', 'enum']);

// every schema, built with sample arguments where it takes some
const ALL = {
  hooks: schemas.hooks, captions: schemas.captions, hookRewrite: schemas.hookRewrite,
  contentJudge: schemas.contentJudge(Object.keys(CONTENT_METRICS), ['topic', 'hook']),
  adCopy: schemas.adCopy, videoScript: schemas.videoScript, calendarPlan: schemas.calendarPlan, calendarEntry: schemas.calendarEntry,
  contentStrategy: schemas.contentStrategy, contentPillars: schemas.contentPillars, personas: schemas.personas, brandVoice: schemas.brandVoice,
  contentOpportunities: schemas.contentOpportunities({ contentTypes: ['a'], emotions: ['b'], formats: ['c'], archetypes: ['d'] }),
  campaignPlan: schemas.campaignPlan(['OUTCOME_SALES']),
  googleKeywordGroups: schemas.googleKeywordGroups(), googleCampaignPlan: schemas.googleCampaignPlan({ channelTypes: ['SEARCH', 'PERFORMANCE_MAX'], matchTypes: ['BROAD'] }),
  googleSearchCampaign: schemas.googleSearchCampaign, googlePmaxCampaign: schemas.googlePmaxCampaign,
  googleCopySuggestions: schemas.googleCopySuggestions, googleConversionPick: schemas.googleConversionPick,
};

// every field name a schema defines, at any depth
const fieldNames = (node, out = new Set()) => {
  if (!node || typeof node !== 'object') return out;
  if (node.properties) for (const [k, v] of Object.entries(node.properties)) { out.add(k); fieldNames(v, out); }
  if (node.items) fieldNames(node.items, out);
  return out;
};

// a small validator for the keywords used here, so sample replies can be checked without a dependency
const validate = (node, value, at = '$') => {
  const errors = [];
  const type = node.type;
  const ok = type === 'string' ? typeof value === 'string' : type === 'number' ? typeof value === 'number' : type === 'integer' ? Number.isInteger(value)
    : type === 'array' ? Array.isArray(value) : type === 'object' ? value && typeof value === 'object' && !Array.isArray(value) : true;
  if (!ok) return [`${at}: expected ${type}`];
  if (node.enum && !node.enum.includes(value)) errors.push(`${at}: ${JSON.stringify(value)} not in enum`);
  if (type === 'array') value.forEach((v, i) => errors.push(...validate(node.items, v, `${at}[${i}]`)));
  if (type === 'object') {
    for (const k of node.required || []) if (value[k] === undefined) errors.push(`${at}.${k}: required`);
    for (const [k, sub] of Object.entries(node.properties || {})) if (value[k] !== undefined) errors.push(...validate(sub, value[k], `${at}.${k}`));
  }
  return errors;
};

describe('every schema is well formed', () => {
  for (const [name, schema] of Object.entries(ALL)) {
    test(`${name}: basic keywords only, every required key is defined, every array has items`, () => {
      const walk = (node, where) => {
        if (!node || typeof node !== 'object') return;
        for (const k of Object.keys(node)) assert.ok(ALLOWED.has(k), `${where}: unexpected keyword ${k}`);
        assert.ok(['object', 'array', 'string', 'number', 'integer'].includes(node.type), `${where}: type`);
        if (node.type === 'array') { assert.ok(node.items, `${where}: array without items`); walk(node.items, `${where}[]`); }
        if (node.type === 'object') {
          for (const r of node.required || []) assert.ok(node.properties && r in node.properties, `${where}: required "${r}" is not a property`);
          for (const [k, v] of Object.entries(node.properties || {})) walk(v, `${where}.${k}`);
        }
      };
      assert.equal(schema.type, 'object', 'a root object, which is what the retry checks required keys on');
      walk(schema, name);
    });
  }
});

// A schema that leaves out a field the prompt asks for would make the model stop writing it, with no error anywhere. So the real prompts are read from the
// services and every field they name in their example JSON must be a field of the schema.
describe('no schema drops a field its prompt asks for', () => {
  const dir = path.join(__dirname, '../../src/services');
  const cases = [
    ['calendarGeneration', 'CALENDAR_SYSTEM_PROMPT', 'calendarPlan'], ['calendarGeneration', 'REGENERATE_SYSTEM_PROMPT', 'calendarEntry'],
    ['campaignPlanner', 'SYSTEM_PROMPT', 'campaignPlan'], ['googleCampaignPlanner', 'SYSTEM_PROMPT', 'googleCampaignPlan'],
    ['adCopyGeneration', 'AD_COPY_SYSTEM_PROMPT', 'adCopy'], ['scriptGeneration', 'SCRIPT_SYSTEM_PROMPT', 'videoScript'],
    ['contentStrategy', 'STRATEGY_SYSTEM_PROMPT', 'contentStrategy'], ['contentPillarGeneration', 'PILLAR_GENERATION_SYSTEM_PROMPT', 'contentPillars'],
    ['personaGeneration', 'PERSONA_GENERATION_SYSTEM_PROMPT', 'personas'], ['brandVoice', 'VOICE_SYSTEM_PROMPT', 'brandVoice'],
    ['contentOpportunity', 'SYSTEM_PROMPT', 'contentOpportunities'],
    ['googleCampaignBuilder', 'SYSTEM_PROMPT', 'googleSearchCampaign'], ['googleCampaignBuilder', 'PMAX_SYSTEM_PROMPT', 'googlePmaxCampaign'],
    ['googleKeywords', 'PROPOSE_SYSTEM', 'googleKeywordGroups'], ['googleCopySuggestions', 'SYSTEM', 'googleCopySuggestions'], ['googleConversionSetup', 'RECOMMEND_SYSTEM', 'googleConversionPick'],
    ['hookGeneration', 'HOOK_SYSTEM_PROMPT', 'hooks'], ['captionGeneration', 'CAPTION_SYSTEM_PROMPT', 'captions'],
  ];
  const promptFieldNames = (file, constName) => {
    const src = fs.readFileSync(path.join(dir, `${file}.service.js`), 'utf8');
    const m = src.match(new RegExp(`const ${constName} = (?:\\([^)]*\\) => )?\`((?:[^\`\\\\]|\\\\.)*)\``));
    assert.ok(m, `${file}: prompt ${constName} not found`);
    // the shape example is everything from the answer instruction on; rules above it may quote words
    const body = m[1].slice(Math.max(0, m[1].search(/Respond with/)));
    return [...body.matchAll(/\\?"(\w+)\\?"\s*:/g)].map((x) => x[1]);
  };
  for (const [file, constName, schemaName] of cases) {
    test(`${file}.${constName} -> ${schemaName}`, () => {
      const fromPrompt = promptFieldNames(file, constName);
      assert.ok(fromPrompt.length > 0, 'found no fields in the prompt: this check would pass for the wrong reason');
      const defined = fieldNames(ALL[schemaName]);
      const missing = [...new Set(fromPrompt)].filter((k) => !defined.has(k));
      assert.deepEqual(missing, [], `the prompt asks for ${missing.join(', ')} but the schema would not produce it`);
    });
  }
  test('the judge schema covers every metric in the rubric', () => {
    const defined = fieldNames(ALL.contentJudge);
    for (const k of Object.keys(CONTENT_METRICS)) assert.ok(defined.has(k), k);
  });
});

describe('replies shaped like the prompts ask are accepted; broken ones are not', () => {
  test('a calendar entry may omit hashtags and best time but not its topic', () => {
    const entry = { date: '2026-12-01', pillar: 'Education', platform: 'instagram', format: 'Reel', topic: 'x', objective: 'o', hook: 'h', cta: 'c', contentConcept: 'cc' };
    assert.deepEqual(validate(schemas.calendarPlan, { entries: [entry] }), []);
    assert.deepEqual(validate(schemas.calendarPlan, { entries: [{ ...entry, hashtags: ['#a'], bestTime: '6pm' }] }), []);
    assert.ok(validate(schemas.calendarPlan, { entries: [{ ...entry, topic: undefined }] }).length);
    assert.ok(validate(schemas.calendarPlan, { entries: [{ ...entry, hashtags: 'nope' }] }).length);
  });
  test('the Meta plan accepts only the objectives it is given', () => {
    const plan = { recommendedObjective: 'OUTCOME_SALES', campaignStructure: 's', budgetAllocation: [{ label: 'Prospecting', percentage: 60 }], audienceRecommendations: [{ name: 'n', description: 'd' }], placements: 'p', creativeStrategy: 'c', testingStrategy: 't', reasoning: 'r' };
    const schema = schemas.campaignPlan(['OUTCOME_SALES', 'OUTCOME_LEADS']);
    assert.deepEqual(validate(schema, plan), []);
    assert.ok(validate(schema, { ...plan, recommendedObjective: 'OUTCOME_FUN' }).length);
    assert.ok(validate(schema, { ...plan, budgetAllocation: [{ label: 'x', percentage: '60' }] }).length);
  });
  test('a Performance Max plan may have no keyword groups', () => {
    const schema = schemas.googleCampaignPlan({ channelTypes: ['SEARCH', 'PERFORMANCE_MAX'], matchTypes: ['BROAD', 'PHRASE', 'EXACT'] });
    const plan = { recommendedChannelType: 'PERFORMANCE_MAX', adGroupStructure: 'a', budgetAllocation: [{ label: 'All', percentage: 100 }], keywordGroups: [], adCopyStrategy: 'c', testingStrategy: 't', reasoning: 'r' };
    assert.deepEqual(validate(schema, plan), []);
    const search = { ...plan, recommendedChannelType: 'SEARCH', keywordGroups: [{ adGroupName: 'g', intent: 'BRAND', keywords: [{ text: 'k', matchType: 'EXACT' }] }] };
    assert.deepEqual(validate(schema, search), []);
    assert.ok(validate(schema, { ...search, keywordGroups: [{ adGroupName: 'g', keywords: [{ text: 'k', matchType: 'LOOSE' }] }] }).length);
  });
  test('optional parts the prompts allow to be left out can be', () => {
    assert.deepEqual(validate(schemas.googleSearchCampaign, { campaignName: 'n', adGroups: [{ name: 'a', headlines: ['h'], descriptions: ['d'] }] }), []);
    assert.deepEqual(validate(schemas.videoScript, { hook: 'h', scenes: [{ visual: 'v', duration: '0-3s' }], cta: 'c' }), []);
    assert.deepEqual(validate(schemas.contentOpportunities({}), { opportunities: [{ contentType: 'a', audience: 'b', painPoint: 'c', insight: 'd', angle: 'e' }] }), []);
    assert.deepEqual(validate(schemas.googleSearchCampaign, { campaignName: 'n' }).length > 0, true, 'ad groups are required');
  });
  test('the judge reply needs every metric, and repeats only when asked for', () => {
    const keys = Object.keys(CONTENT_METRICS);
    const metrics = Object.fromEntries(keys.map((k) => [k, { score: 7, reason: 'r', fix: 'f' }]));
    const reply = { metrics, generic: { score: 2, reason: 'r' } };
    assert.deepEqual(validate(schemas.contentJudge(keys), reply), []);
    assert.ok(validate(schemas.contentJudge(keys, ['topic']), reply).length, 'repeats required when a repeat check is asked for');
    assert.deepEqual(validate(schemas.contentJudge(keys, ['topic']), { ...reply, repeats: [{ index: 1, kind: 'topic' }] }), []);
    const short = { ...reply, metrics: { ...metrics, cta: undefined } };
    assert.ok(validate(schemas.contentJudge(keys), short).length);
  });
});
