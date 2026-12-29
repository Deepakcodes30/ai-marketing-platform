// Reference roles, limits and placement. Pure rules.
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { buildManifest, referenceBlock, RULES } = require('../../src/services/creativeDirection/referenceManifest');
const { PLACEMENTS, resolvePlacement, placementBlock } = require('../../src/services/creativeDirection/placement');
const { generateCreativeSchema } = require('../../src/validators/creative.validator');

const ref = (role, n = role) => ({ role, buffer: Buffer.from(n), mimeType: 'image/png', sourceUrl: `https://x.test/${n}.png` });

describe('reference manifest', () => {
  test('every entry carries the recorded fields and only product and model pictures preserve identity', () => {
    const { manifest } = buildManifest([{ ...ref('product_identity'), productId: 7 }, ref('brand_style')], { limit: 3 });
    assert.deepEqual(Object.keys(manifest[0]).sort(), ['allowedModifications', 'excludedReason', 'included', 'mimeType', 'preserveIdentity', 'productId', 'referenceId', 'role', 'sourceUrl']);
    assert.deepEqual(manifest.map((m) => [m.role, m.preserveIdentity, m.productId]), [['product_identity', true, 7], ['brand_style', false, null]]);
  });

  test('over the limit: the product photo is never the one left out, and the reason is given', () => {
    const items = [ref('brand_style'), ref('layout'), ref('scene'), ref('model_identity'), ref('product_identity', 'main'), ref('product_identity', 'angle')];
    const { used, manifest } = buildManifest(items, { limit: 3 });
    assert.deepEqual(used.map((u) => u.role), ['product_identity', 'model_identity', 'brand_style']);
    const out = manifest.filter((m) => !m.included);
    assert.deepEqual(out.map((m) => m.role), ['scene', 'layout', 'product_identity']);
    assert.ok(out.every((m) => /accepts 3/.test(m.excludedReason)));
    assert.equal(buildManifest(items, { limit: 1 }).used[0].sourceUrl, 'https://x.test/main.png');
  });

  test('a style or layout picture is never described as the product', () => {
    const text = referenceBlock(buildManifest([ref('product_identity'), ref('brand_style'), ref('layout')]).used);
    assert.match(text, /Image 1 is PRODUCT IDENTITY\./); assert.match(text, /Image 2 is BRAND STYLE ONLY\..*Do NOT copy/); assert.match(text, /Image 3 is LAYOUT ONLY\./);
    assert.match(text, /PRODUCT IDENTITY OVERRIDES/);
    assert.ok(!RULES.brand_style.preserveIdentity);
  });
});

describe('placement', () => {
  test('each option changes all six parts of the composition', () => {
    for (const part of ['framing', 'scale', 'position', 'environment', 'interaction']) {
      assert.equal(new Set(Object.values(PLACEMENTS).map((p) => p[part])).size, Object.keys(PLACEMENTS).length, part);
    }
    assert.match(placementBlock('close_up'), /Camera framing: macro[\s\S]*Product scale: very large[\s\S]*Product position:[\s\S]*Environment:[\s\S]*Interaction:/);
    assert.match(placementBlock('supporting', { textZone: { position: 'right', sizePercent: 40 } }), /right 40% of the frame calm/);
  });

  test('AI decides uses category, objective, format, audience and text space', () => {
    const pick = (c) => resolvePlacement('auto', c).chosen;
    assert.equal(pick({ creativeType: 'banner' }), 'supporting');
    assert.equal(pick({ creativeType: 'social_post', category: 'Skincare' }), 'close_up');
    assert.equal(pick({ creativeType: 'social_post', category: 'Fashion' }), 'human_interaction');
    assert.equal(pick({ creativeType: 'social_post', objective: 'summer brand story' }), 'contextual');
    assert.equal(pick({ creativeType: 'ad_creative', objective: 'sale offer' }), 'hero');
    assert.equal(pick({ creativeType: 'social_post', audience: 'fitness runners', aspectRatio: '9:16' }), 'human_interaction');
    assert.notEqual(pick({ creativeType: 'social_post', category: 'Skincare', textZone: { position: 'left' } }), 'close_up');
    assert.equal(pick({ creativeType: 'banner', hasModelReference: true }), 'human_interaction');
    assert.equal(resolvePlacement('hero', { creativeType: 'banner' }).chosen, 'hero', 'an explicit choice always wins');
    assert.ok(resolvePlacement('auto', { creativeType: 'banner' }).reasons.length);
  });

  test('the request accepts known placements and roles only', () => {
    const base = { creativeType: 'social_post', prompt: 'a bottle' };
    assert.deepEqual(generateCreativeSchema.validate({ ...base, placement: 'hero', referenceRoles: 'product_identity,brand_style' }).value.referenceRoles, ['product_identity', 'brand_style']);
    assert.ok(generateCreativeSchema.validate({ ...base, placement: 'floating' }).error);
    assert.ok(generateCreativeSchema.validate({ ...base, referenceRoles: 'edit_base' }).error);
  });
});
