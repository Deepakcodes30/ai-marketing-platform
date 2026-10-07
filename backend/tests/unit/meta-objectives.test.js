require('../helpers/env');
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const b = require('../../src/services/campaignBuilder.service');

describe('Meta objective -> optimization goal -> billing event -> promoted object', () => {
  test('every objective the app offers has a deterministic configuration and a rules entry', () => {
    assert.deepEqual([...b.VALID_OBJECTIVES].sort(), Object.keys(b.META_CAMPAIGN_RULES).sort());
    for (const objective of b.VALID_OBJECTIVES) {
      const cfg = b.getMetaConfigForObjective(objective);
      assert.ok(cfg.optimizationGoal && cfg.billingEvent, objective);
    }
  });

  test('the config the app picks is always inside what Meta allows for that objective', () => {
    for (const objective of b.VALID_OBJECTIVES) {
      const cfg = b.getMetaConfigForObjective(objective);
      const rules = b.META_CAMPAIGN_RULES[objective];
      assert.ok(rules.allowedOptimizationGoals.includes(cfg.optimizationGoal), `${objective}: ${cfg.optimizationGoal}`);
      assert.ok(rules.allowedBillingEvents.includes(cfg.billingEvent), `${objective}: ${cfg.billingEvent}`);
    }
  });

  test('an unknown objective is refused, never guessed', () => {
    assert.throws(() => b.getMetaConfigForObjective('OUTCOME_MAGIC'), /No deterministic Meta configuration/);
    assert.throws(() => b.validateMetaCampaignConfig('OUTCOME_MAGIC', 'REACH', 'IMPRESSIONS', {}), /no entry in META_CAMPAIGN_RULES/);
  });

  test('a valid combination passes', () => {
    assert.doesNotThrow(() => b.validateMetaCampaignConfig('OUTCOME_TRAFFIC', 'LINK_CLICKS', 'IMPRESSIONS', { page_id: '1' }));
    assert.doesNotThrow(() => b.validateMetaCampaignConfig('OUTCOME_AWARENESS', 'REACH', 'IMPRESSIONS', {}));
  });

  const incompatible = [
    ['OUTCOME_SALES', 'LINK_CLICKS'], // sales must optimise for conversions
    ['OUTCOME_SALES', 'REACH'],
    ['OUTCOME_TRAFFIC', 'POST_ENGAGEMENT'],
    ['OUTCOME_TRAFFIC', 'OFFSITE_CONVERSIONS'],
    ['OUTCOME_AWARENESS', 'LINK_CLICKS'],
    ['OUTCOME_AWARENESS', 'OFFSITE_CONVERSIONS'],
    ['OUTCOME_ENGAGEMENT', 'LEAD_GENERATION'],
  ];
  for (const [objective, goal] of incompatible) {
    test(`${objective} cannot optimise for ${goal}`, () => {
      assert.throws(() => b.validateMetaCampaignConfig(objective, goal, 'IMPRESSIONS', { pixel_id: '1', custom_event_type: 'PURCHASE', page_id: '1' }), /not valid for objective/);
    });
  }

  test('only IMPRESSIONS billing is accepted - legacy per-action billing is refused', () => {
    for (const ev of ['LINK_CLICKS', 'POST_ENGAGEMENT', 'APP_INSTALLS', 'CLICKS', '']) {
      assert.throws(() => b.validateMetaCampaignConfig('OUTCOME_TRAFFIC', 'LINK_CLICKS', ev, {}), /billing_event/);
    }
  });

  describe('pixel and Page requirements follow the optimisation goal', () => {
    test('conversion goals need a pixel and an event type', () => {
      assert.throws(() => b.validateMetaCampaignConfig('OUTCOME_SALES', 'OFFSITE_CONVERSIONS', 'IMPRESSIONS', { page_id: '1' }), /pixel_id, custom_event_type/);
      assert.throws(() => b.validateMetaCampaignConfig('OUTCOME_SALES', 'OFFSITE_CONVERSIONS', 'IMPRESSIONS', { pixel_id: '9' }), /custom_event_type/);
      assert.throws(() => b.validateMetaCampaignConfig('OUTCOME_SALES', 'OFFSITE_CONVERSIONS', 'IMPRESSIONS', null), /pixel_id/);
      assert.throws(() => b.validateMetaCampaignConfig('OUTCOME_SALES', 'OFFSITE_CONVERSIONS', 'IMPRESSIONS', { pixel_id: null, custom_event_type: 'PURCHASE' }), /pixel_id/);
      assert.doesNotThrow(() => b.validateMetaCampaignConfig('OUTCOME_SALES', 'OFFSITE_CONVERSIONS', 'IMPRESSIONS', { pixel_id: '9', custom_event_type: 'PURCHASE' }));
    });
    test('lead-form goals need a Page', () => {
      assert.throws(() => b.validateMetaCampaignConfig('OUTCOME_LEADS', 'LEAD_GENERATION', 'IMPRESSIONS', {}), /page_id/);
      assert.doesNotThrow(() => b.validateMetaCampaignConfig('OUTCOME_LEADS', 'LEAD_GENERATION', 'IMPRESSIONS', { page_id: '1' }));
    });
    test('sales and leads objectives are configured to need a pixel; the rest are not', () => {
      assert.equal(b.getMetaConfigForObjective('OUTCOME_SALES').needsPixel, true);
      assert.equal(b.getMetaConfigForObjective('OUTCOME_SALES').pixelEventType, 'PURCHASE');
      assert.equal(b.getMetaConfigForObjective('OUTCOME_LEADS').needsPixel, true);
      for (const o of ['OUTCOME_AWARENESS', 'OUTCOME_TRAFFIC', 'OUTCOME_ENGAGEMENT']) assert.equal(b.getMetaConfigForObjective(o).needsPixel, false);
    });
    test('every lead event offered is a real Meta standard event', () => {
      assert.deepEqual(Object.keys(b.LEAD_EVENT_OPTIONS).sort(), ['COMPLETE_REGISTRATION', 'CONTACT', 'LEAD', 'SCHEDULE', 'SUBMIT_APPLICATION']);
    });
  });
});
