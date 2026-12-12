// Catalog sales on Meta (Advantage+ catalog ads). Reads the product catalogs and product sets the business already has in Meta - the ones Shopify's Facebook & Instagram
// app (or any feed) keeps up to date - and chooses what a campaign promotes.
//   - The platform never invents a catalog or a set: the choice must be an id Meta itself listed for this ad account.
//   - The AI only chooses between the real sets by the campaign's goal; anything it names that is not on the list is ignored and the rules choose instead.
//   - A person's own choice always wins.
const axios = require('axios');
const env = require('../config/env');
const AppError = require('../errors/AppError');
const ai = require('./ai');
const { logHttpError } = require('../utils/httpErrorLog.util');

const MARKETING_BASE = `https://graph.facebook.com/${env.meta.marketingApiVersion}`;
const CACHE_MS = 10 * 60 * 1000;
const MAX_CATALOGS = 10;
const MAX_SETS = 40;
const cache = new Map();
const clearCache = () => cache.clear();

const get = async (path, params, accessToken) => (await axios.get(`${MARKETING_BASE}/${path}`, { params: { ...params, access_token: accessToken } })).data;

// The catalogs this ad account's business owns or has been given, each with its product sets. Only catalogs for products that can be sold online, and with something in them.
// Throws a plain error when Meta cannot be reached - callers decide whether that stops them.
// `fresh` skips the remembered answer (a person who has just connected a catalog and asks again must see it, not a stale "none").
const list = async (adAccount, accessToken, { fresh = false } = {}) => {
  const key = String(adAccount.id || adAccount.metaAdAccountId);
  const hit = cache.get(key);
  if (!fresh && hit && Date.now() - hit.at < CACHE_MS) return hit.value;
  let value;
  try {
    const business = (await get(adAccount.metaAdAccountId, { fields: 'business' }, accessToken)).business;
    if (!business?.id) { value = []; } else {
      const seen = new Map();
      for (const edge of ['owned_product_catalogs', 'client_product_catalogs']) {
        let rows = [];
        try { rows = (await get(`${business.id}/${edge}`, { fields: 'id,name,product_count,vertical', limit: MAX_CATALOGS }, accessToken)).data || []; } catch (err) { if (edge === 'owned_product_catalogs') throw err; }
        rows.forEach((c) => { if (!seen.has(c.id)) seen.set(c.id, c); });
      }
      const catalogs = [...seen.values()]
        .filter((c) => (!c.vertical || String(c.vertical).toLowerCase() === 'commerce') && Number(c.product_count) > 0)
        .slice(0, MAX_CATALOGS);
      value = [];
      for (const c of catalogs) {
        const sets = ((await get(`${c.id}/product_sets`, { fields: 'id,name,product_count', limit: MAX_SETS }, accessToken)).data || [])
          .filter((s) => Number(s.product_count) > 0)
          .map((s) => ({ id: String(s.id), name: String(s.name || 'Product set'), productCount: Number(s.product_count) }));
        if (sets.length) value.push({ id: String(c.id), name: String(c.name || 'Catalog'), productCount: Number(c.product_count), productSets: sets });
      }
    }
  } catch (err) {
    logHttpError('[metaCatalog] could not read the catalogs', err);
    throw new AppError('Could not read your product catalogs from Meta right now. Try again in a moment.', 502, 'META_API_ERROR');
  }
  if (value.length) cache.set(key, { at: Date.now(), value }); else cache.delete(key); // "none found" is never remembered
  return value;
};

// The set that holds everything: Meta names it "All products". Failing that, the biggest.
const wholeCatalogSet = (sets) => sets.find((s) => /^all products$/i.test(s.name.trim())) || [...sets].sort((a, b) => b.productCount - a.productCount)[0];

const parse = (raw) => {
  try { return JSON.parse(String(raw).replace(/^```(?:json)?/i, '').replace(/```$/i, '').trim()); } catch (e) { return null; }
};

const askAi = async (goal, catalog) => {
  const raw = await ai.generateText({
    json: true,
    system: 'You choose which product set of a store catalog an ad campaign should promote. Choose ONE set from the list by its id, judging by the campaign goal. If the goal is about the whole shop or no set clearly fits, choose the set that holds everything. Reply with ONLY JSON: {"productSetId":"<an id from the list>","why":"one short sentence"}.',
    prompt: `Campaign goal: ${goal}\n\nProduct sets in "${catalog.name}":\n${catalog.productSets.map((s) => `- id ${s.id}: ${s.name} (${s.productCount} products)`).join('\n')}`,
    maxTokens: 300,
  });
  return parse(raw) || {};
};

// What this campaign promotes: { catalog, productSet, reason } or null when there is nothing to promote. `want` carries a person's choice ({catalogId, productSetId}).
// A catalog or set the person names that Meta did not list is an error (they chose something that is not there); the AI's answer is only ever a suggestion.
const choose = async (catalogs, goal, want = {}) => {
  if (!catalogs.length) return null;
  let catalog;
  if (want.catalogId) {
    catalog = catalogs.find((c) => c.id === String(want.catalogId));
    if (!catalog) throw new AppError('That product catalog is not available to this ad account. Pick one from the list.', 400, 'VALIDATION_ERROR');
  } else {
    catalog = [...catalogs].sort((a, b) => b.productCount - a.productCount)[0];
  }
  const lines = [`Promoting products from the catalog "${catalog.name}" (${catalog.productCount} products).`];
  if (want.productSetId) {
    const set = catalog.productSets.find((s) => s.id === String(want.productSetId));
    if (!set) throw new AppError('That product set is not in the chosen catalog. Pick one from the list.', 400, 'VALIDATION_ERROR');
    return { catalog, productSet: set, reason: { source: 'person', lines: [...lines, `You chose the product set "${set.name}" (${set.productCount} products).`], aiWhy: null } };
  }
  const whole = wholeCatalogSet(catalog.productSets);
  if (catalog.productSets.length === 1) return { catalog, productSet: whole, reason: { source: 'rules', lines: [...lines, `It has one product set, "${whole.name}".`], aiWhy: null } };
  let said = {};
  try { said = await askAi(goal, catalog); } catch (err) { console.error('[metaCatalog] the AI could not choose a product set, using the whole catalog:', err.message); }
  const picked = catalog.productSets.find((s) => s.id === String(said.productSetId));
  if (picked) return { catalog, productSet: picked, reason: { source: 'ai', lines: [...lines, `The AI chose the product set "${picked.name}" (${picked.productCount} products) for this goal.`], aiWhy: typeof said.why === 'string' ? said.why.slice(0, 300) : null } };
  return { catalog, productSet: whole, reason: { source: 'rules', lines: [...lines, `Promoting "${whole.name}" (${whole.productCount} products), the set that holds everything.`], aiWhy: null } };
};

// Re-checked right before a campaign is created: the set must still exist and still have products in it.
const stillUsable = async (adAccount, accessToken, productSetId) => {
  try {
    const set = await get(String(productSetId), { fields: 'id,name,product_count' }, accessToken);
    return Number(set.product_count) > 0 ? { ok: true, productCount: Number(set.product_count) } : { ok: false, reason: 'empty' };
  } catch (err) {
    logHttpError('[metaCatalog] could not re-check the product set', err);
    return { ok: false, reason: 'missing' };
  }
};

// The ad itself: Meta fills the product's name and picture in, so what the person writes is the message and where it leads.
const templateData = ({ message, link, ctaType }) => ({
  multi_share_end_card: false,
  name: '{{product.name}}',
  message: String(message || '').slice(0, 2000),
  link,
  call_to_action: { type: ctaType === 'LEARN_MORE' ? 'LEARN_MORE' : 'SHOP_NOW' },
});

module.exports = { list, choose, stillUsable, templateData, wholeCatalogSet, clearCache };
