const h = require('../helpers/db');
const { test, describe, after } = require('node:test');
const assert = require('node:assert/strict');
const env = require('../../src/config/env');
const pipeline = require('../../src/services/contentPipeline.service');
const { buildPack } = require('../../src/services/contextPack.service');

after(async () => { await h.sequelize.close(); });

// With the quality judge switched off nothing is sent to an AI: the draft is only claim-checked, which is the part that decides "failed" for a promise nobody backed.
const review = async (draft) => {
  const ws = await h.makeWorkspace();
  const saved = env.quality.enabled; env.quality.enabled = false;
  try {
    const pack = await buildPack({ organizationId: ws.org, task: 'social_post', request: { topic: 'Commuter bags', platforms: ['instagram', 'facebook'] } });
    return await pipeline.reviewPost({ organizationId: ws.org, userId: ws.owner.id, pack, entry: { topic: 'Commuter bags', pillar: 'Education', cta: 'Shop now' }, platforms: ['instagram', 'facebook'], draft, memoryText: '', memory: null, source: 'batch', subjectType: 'batch_item', subjectId: null });
  } finally { env.quality.enabled = saved; }
};
const cap = (platform, text) => ({ platform, text, hashtags: [] });

describe('each caption is judged on its own words', () => {
  test('a promise in the Facebook caption blocks the Facebook caption only; the Instagram caption just needs a read', async () => {
    const r = await review({ hookText: 'Built for the commute', captions: [cap('instagram', 'A bag built for the daily commute.'), cap('facebook', 'Today only: 50% off every bag.')] });
    assert.equal(r.quality.status, 'failed', 'the post as a whole is flagged');
    assert.deepEqual(r.captionStatuses, ['needs_review', 'failed']);
  });

  test('a promise only in the opening line blocks no caption, because the opening line is not what is posted', async () => {
    const r = await review({ hookText: 'Free shipping on everything', captions: [cap('instagram', 'A bag built for the daily commute.'), cap('facebook', 'Fresh bags this week.')] });
    assert.equal(r.quality.status, 'failed');
    assert.deepEqual(r.captionStatuses, ['needs_review', 'needs_review']);
  });

  test('a post with no problem keeps its status for every caption', async () => {
    const r = await review({ hookText: 'Built for the commute', captions: [cap('instagram', 'A bag built for the daily commute.'), cap('facebook', 'Fresh bags this week.')] });
    assert.deepEqual(r.captionStatuses, [r.quality.status, r.quality.status]); assert.notEqual(r.quality.status, 'failed');
  });

  test('both captions making the promise are both blocked', async () => {
    const r = await review({ hookText: 'x', captions: [cap('instagram', '50% off today'), cap('facebook', 'Get 50% off today')] });
    assert.deepEqual(r.captionStatuses, ['failed', 'failed']);
  });

  test('statusForCaption: a reviewer\'s rejection blocks every caption, a passed post stays passed', () => {
    assert.equal(pipeline.statusForCaption({ status: 'failed', rejected: true, text: 'Plain words', facts: {} }), 'failed');
    assert.equal(pipeline.statusForCaption({ status: 'passed', rejected: false, text: '50% off', facts: {} }), 'passed');
    assert.equal(pipeline.statusForCaption({ status: 'failed', rejected: false, text: 'Plain words', facts: {} }), 'needs_review');
  });

  test('sameWords ignores spacing and line breaks only', () => {
    assert.equal(pipeline.sameWords('Hello  world\n', 'Hello world'), true);
    assert.equal(pipeline.sameWords('Hello world', 'Hello worlds'), false);
  });
});
