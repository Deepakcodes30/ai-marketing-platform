const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
require('../helpers/env');
const { buildConfig } = require('../../src/services/ai/gemini.provider');

describe('Gemini thinking config', () => {
  test('Gemini 3 Flash gets a thinking level and room for the thinking on top of the answer budget', () => {
    const c = buildConfig({ model: 'gemini-3.6-flash', system: 's', maxTokens: 300, defaultLevel: 'low' });
    assert.deepEqual(c.thinkingConfig, { thinkingLevel: 'low' });
    assert.equal(c.maxOutputTokens, 300 + 1500);
    assert.equal(c.systemInstruction, 's');
  });

  test('minimal adds no headroom; higher levels add more', () => {
    assert.equal(buildConfig({ model: 'gemini-3.6-flash', maxTokens: 100, thinking: 'minimal' }).maxOutputTokens, 100);
    assert.equal(buildConfig({ model: 'gemini-3.6-flash', maxTokens: 100, thinking: 'medium' }).maxOutputTokens, 3100);
    assert.equal(buildConfig({ model: 'gemini-3.6-flash', maxTokens: 100, thinking: 'high' }).maxOutputTokens, 6100);
  });

  test('a per-call level wins over the default; an invalid one falls back to the default, then to low', () => {
    assert.equal(buildConfig({ model: 'gemini-3.6-flash', maxTokens: 1, thinking: 'high', defaultLevel: 'minimal' }).thinkingConfig.thinkingLevel, 'high');
    assert.equal(buildConfig({ model: 'gemini-3.6-flash', maxTokens: 1, thinking: 'bogus', defaultLevel: 'medium' }).thinkingConfig.thinkingLevel, 'medium');
    assert.equal(buildConfig({ model: 'gemini-3.6-flash', maxTokens: 1, thinking: 'bogus', defaultLevel: 'bogus' }).thinkingConfig.thinkingLevel, 'low');
  });

  test('Gemini 3 Pro cannot go below low', () => {
    assert.equal(buildConfig({ model: 'gemini-3-pro-preview', maxTokens: 1, thinking: 'minimal' }).thinkingConfig.thinkingLevel, 'low');
    assert.equal(buildConfig({ model: 'gemini-3.1-pro', maxTokens: 1, thinking: 'minimal' }).thinkingConfig.thinkingLevel, 'low');
  });

  test('Gemini 2.5 takes a token budget instead; 2.5 Pro cannot turn thinking off', () => {
    const flash = buildConfig({ model: 'gemini-2.5-flash', maxTokens: 500, thinking: 'minimal' });
    assert.deepEqual(flash.thinkingConfig, { thinkingBudget: 0 });
    assert.equal(flash.maxOutputTokens, 500);
    const pro = buildConfig({ model: 'gemini-2.5-pro', maxTokens: 500, thinking: 'minimal' });
    assert.deepEqual(pro.thinkingConfig, { thinkingBudget: 128 });
    assert.equal(pro.maxOutputTokens, 628);
    assert.deepEqual(buildConfig({ model: 'gemini-2.5-flash', maxTokens: 500, thinking: 'low' }).thinkingConfig, { thinkingBudget: 1024 });
  });

  test('a model without thinking is left exactly as it was', () => {
    const c = buildConfig({ model: 'gemini-2.0-flash', system: 's', maxTokens: 700 });
    assert.equal(c.thinkingConfig, undefined);
    assert.equal(c.maxOutputTokens, 700);
  });
});
