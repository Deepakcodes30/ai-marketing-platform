// A Meta draft shows the ACCOUNT's own currency: when it was never saved it is read from Meta now, never assumed. Meta is the in-memory fake.
const h = require('../helpers/db');
const fake = require('../helpers/fakeMeta');
const { test, describe, after, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const b = require('../../src/services/campaignBuilder.service');
const ai = require('../../src/services/ai');

let meta;
const realGenerate = ai.generateText;
afterEach(() => { if (meta) meta.restore(); meta = null; ai.generateText = realGenerate; });
after(() => h.sequelize.close());

const q = async (sql, rep = []) => (await h.sequelize.query(sql, { replacements: rep }))[0];
const setup = async (currency) => {
  const ws = await h.makeWorkspace();
  const basics = await h.makeMetaBasics(ws.org, ws.owner.id);
  // the fake answers reads of an `act_<digits>` id
  await q('UPDATE meta_ad_accounts SET currency = ?, meta_ad_account_id = ? WHERE id = ?', [currency, `act_${Date.now()}${Math.floor(Math.random() * 1000)}`, basics.acct]);
  meta = fake.create({ eligiblePages: [basics.pagePlatformId] });
  return { ws, basics };
};
const ensure = async (basics) => b.ensureMetaAccountCurrency(await h.models.MetaAdAccount.unscoped().findByPk(basics.acct));

describe('a Meta ad account with no saved currency', () => {
  test('it is read from Meta and saved', async () => {
    const { basics } = await setup(null);
    await ensure(basics);
    assert.equal((await q('SELECT currency FROM meta_ad_accounts WHERE id = ?', [basics.acct]))[0].currency, 'INR');
  });
  test('a saved currency is kept and Meta is not asked', async () => {
    const { basics } = await setup('EUR');
    await ensure(basics);
    assert.equal((await q('SELECT currency FROM meta_ad_accounts WHERE id = ?', [basics.acct]))[0].currency, 'EUR');
    assert.equal(meta.state.gets.filter((g) => /fields/.test(JSON.stringify(g.params || {})) && /currency/.test(JSON.stringify(g.params || {}))).length, 0);
  });
  test('if Meta cannot be read, the draft is refused (retryable) instead of guessing', async () => {
    const { basics } = await setup(null);
    const realGet = require('axios').get; require('axios').get = async () => { const e = new Error('Meta is down'); e.response = { status: 500, data: { error: { code: 2 } } }; throw e; };
    try { await assert.rejects(() => ensure(basics), (e) => e.statusCode === 502 && /currency/.test(e.message)); } finally { require('axios').get = realGet; }
  });
});
