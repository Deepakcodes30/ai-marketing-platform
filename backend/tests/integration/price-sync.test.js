// The one price file and the database. Each test puts the database back.
const h = require('../helpers/db');
const { test, describe, after, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const file = require('../../src/config/creditPrices.json');
const sync = require('../../src/services/priceSync.service');
const credits = require('../../src/services/credit.service');

const copy = () => JSON.parse(JSON.stringify(file));
afterEach(async () => { await sync.apply(file); });
after(() => h.sequelize.close());

describe('price file', () => {
  test('matches a freshly migrated database, so running it first changes no price', async () => {
    const { changes, errors, notInFile } = await sync.compare(file);
    assert.deepEqual([changes, errors, notInFile], [[], [], []]);
  });

  test('comparing writes nothing; applying changes what the app charges and sells', async () => {
    const next = copy();
    next.actions.carousel_generate.credits = 30; next.plans.starter.pricePaise = 109900; next.packs.pack_100.credits = 120;
    const preview = await sync.compare(next);
    assert.equal(preview.changes.length, 3); assert.equal(await credits.priceOf('carousel_generate'), 10);
    assert.equal((await sync.apply(next)).applied, 3);
    assert.equal(await credits.priceOf('carousel_generate'), 30);
    assert.equal((await h.models.Plan.findOne({ where: { slug: 'starter' } })).pricePaise, 109900);
    assert.equal((await h.models.CreditPack.findOne({ where: { slug: 'pack_100' } })).credits, 120);
    assert.equal((await sync.compare(next)).changes.length, 0, 'safe to run again');
  });

  test('a mistake anywhere in the file changes nothing', async () => {
    for (const spoil of [(f) => { f.actions.caption_generate.credits = 0; }, (f) => { f.plans.pro.monthlyCredits = '1000'; }, (f) => { f.packs.pack_999 = { credits: 1, pricePaise: 1 }; }]) {
      const next = copy(); next.actions.carousel_generate.credits = 30; spoil(next);
      const result = await sync.apply(next);
      assert.ok(result.errors.length); assert.equal(result.applied, 0);
      assert.equal(await credits.priceOf('carousel_generate'), 10);
    }
  });

  test('the regeneration limit comes from the same file and is sent with each carousel', () => {
    assert.equal(h.models.Carousel.build({}).toJSON().slideRegenerationLimit, file.limits.carouselSlideRegenerations);
  });
});
