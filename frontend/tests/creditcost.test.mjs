import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const c = await import('../src/utils/creditCost.js');
const SRC = join(import.meta.dirname, '..', 'src');
const read = (p) => readFileSync(join(SRC, p), 'utf8');
const walk = (d) => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : p.endsWith('.js') ? [p] : []; });

const PRICES = [{ action: 'hook_generate', label: 'Generate hooks', credits: 1 }, { action: 'caption_generate', label: 'Generate captions', credits: 1 }, { action: 'creative_generate', label: 'Generate a creative', credits: 8 },
  { action: 'content_batch_item', label: 'Content batch (per item)', credits: 12 }, { action: 'carousel_generate', label: 'Generate a carousel', credits: 10 }, { action: 'script_generate', label: 'Script', credits: 2 }, { action: 'video_generate', label: 'Video', credits: 50 }];

describe('when a price is shown', () => {
  test('only when this business is actually charged', () => {
    assert.equal(c.isCharging({ enabled: true, mode: 'enforce' }), true);
    assert.equal(c.isCharging({ enabled: true, mode: 'shadow' }), false);
    assert.equal(c.isCharging({ enabled: false, mode: 'off' }), false);
    assert.equal(c.isCharging(undefined), false);
  });
  test('unknown prices (still loading) show nothing; a free action shows nothing', () => {
    assert.equal(c.costOf(undefined, [{ action: 'hook_generate' }]), null); assert.equal(c.costText(null), '');
    assert.equal(c.costText(c.costOf(PRICES, [{ action: 'something_free' }])), '');
  });
});

describe('adding the price up', () => {
  test('one step, singular and plural', () => {
    assert.equal(c.costText(c.costOf(PRICES, [{ action: 'hook_generate' }])), 'Uses 1 credit');
    assert.equal(c.costText(c.costOf(PRICES, [{ action: 'creative_generate' }])), 'Uses 8 credits');
  });
  test('a variable amount of work is priced per unit, and is never less than one', () => {
    assert.equal(c.costOf(PRICES, [{ action: 'content_batch_item', units: 7 }]).total, 84);
    assert.equal(c.costOf(PRICES, [{ action: 'content_batch_item', units: 0 }]).total, 12);
    assert.equal(c.costOf(PRICES, [{ action: 'content_batch_item', units: '3' }]).total, 36);
  });
  test('says when there are not enough credits, with the number there is', () => {
    const cost = c.costOf(PRICES, [{ action: 'creative_generate' }]);
    assert.equal(c.costText(cost, 3), 'Uses 8 credits. You have 3.'); assert.equal(c.isShort(cost, 3), true);
    assert.equal(c.costText(cost, 8), 'Uses 8 credits'); assert.equal(c.isShort(cost, 8), false); assert.equal(c.isShort(cost, null), false);
  });
  test('a piece of Create content is priced step by step', () => {
    const post = c.costOf(PRICES, c.createSteps({ engine: 'hooks', imageMode: 'product' }));
    assert.equal(post.total, 10); assert.equal(c.breakdownText(post), 'hooks 1, caption 1, finished image 8');
    assert.equal(c.costOf(PRICES, c.createSteps({ engine: 'hooks', imageMode: 'off' })).total, 2);
    assert.equal(c.costOf(PRICES, c.createSteps({ engine: 'hooks', imageMode: 'nophoto' })).total, 2);
    assert.equal(c.costOf(PRICES, c.createSteps({ engine: 'captions', imageMode: 'asis' })).total, 1);
    assert.equal(c.costOf(PRICES, c.createSteps({ engine: 'carousels' })).total, 11);
    assert.equal(c.costOf(PRICES, c.createSteps({ engine: 'scripts' })).total, 52);
    assert.deepEqual(c.createSteps({ engine: 'nothing' }), []);
  });
});

// Every priced action is either shown on a screen or named here as having no button yet. A new priced action cannot be forgotten silently.
const NO_BUTTON = ['ad_copy_generate', 'ad_copy_variants', 'creative_brief', 'quality_judge', 'creative_analyze_one', 'google_creative_analyze_one', 'calendar_generate'];
describe('every price is shown where it is spent', () => {
  const file = join(SRC, '..', '..', 'backend', 'src', 'config', 'creditPrices.json');
  test('each priced action has a price label, or is listed as having no button', { skip: !existsSync(file) }, () => {
    const actions = Object.keys(JSON.parse(readFileSync(file, 'utf8')).actions);
    const code = walk(SRC).map((p) => readFileSync(p, 'utf8')).join('\n');
    const shown = (a) => new RegExp(`(action="${a}"|action: '${a}'|costOf\\('${a}'\\))`).test(code) || c.createSteps({ engine: 'hooks', imageMode: 'product' }).concat(c.createSteps({ engine: 'carousels' }), c.createSteps({ engine: 'scripts' })).some((s) => s.action === a);
    const missing = actions.filter((a) => !shown(a) && !NO_BUTTON.includes(a));
    assert.deepEqual(missing, [], `these priced actions show no price on any screen: ${missing.join(', ')}`);
    const stale = NO_BUTTON.filter((a) => shown(a) || !actions.includes(a));
    assert.deepEqual(stale, [], `listed as having no button, but they do (or no longer exist): ${stale.join(', ')}`);
  });
  test('the label is shared, hidden unless charged, and never changes a button\'s own text', () => {
    const comp = read('components/common/CreditCost.js');
    assert.match(comp, /isCharging/); assert.match(comp, /useGetCreditPricesQuery/); assert.match(comp, /data-credit-cost/);
    assert.match(read('components/common/PageHeader.js'), /primary\.cost/); assert.match(read('components/common/PanelHeader.js'), /a\.cost/);
  });
  test('the old hard-coded numbers are gone', () => {
    assert.doesNotMatch(read('components/content/create/DetailsStep.js'), /\(uses credits\)/);
    assert.doesNotMatch(read('components/content/create/IdeasPanel.js'), /uses credits\./);
    assert.doesNotMatch(read('components/common/CampaignReviewPanel.js'), /\d credits\)/);
  });
});
