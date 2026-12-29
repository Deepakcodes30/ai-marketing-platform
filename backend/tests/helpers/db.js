require('./env');
const crypto = require('crypto');
const models = require('../../src/models');
const { sequelize } = models;
const { signAccessToken } = require('../../src/utils/jwt.util');
const { encrypt } = require('../../src/utils/tokenEncryption.util');

sequelize.options.logging = false;

// Inserts a row, filling every required column it was not given (so tests state only what they care about).
const fkCache = {};
const foreignKeys = async (table) => {
  if (!fkCache[table]) {
    const [rows] = await sequelize.query(
      `SELECT column_name c, referenced_table_name t FROM information_schema.key_column_usage WHERE table_schema = DATABASE() AND table_name = ? AND referenced_table_name IS NOT NULL`,
      { replacements: [table] }
    );
    fkCache[table] = Object.fromEntries(rows.map((r) => [r.c, r.t]));
  }
  return fkCache[table];
};

const row = async (table, vals = {}, depth = 0) => {
  const fks = await foreignKeys(table);
  const [cols] = await sequelize.query(
    `SELECT column_name n, data_type t, is_nullable nl, column_default d, extra e, column_type ct FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = ?`,
    { replacements: [table] }
  );
  if (!cols.length) throw new Error(`no such table ${table}`);
  const rec = {};
  for (const c of cols) {
    if (c.n in vals) { rec[c.n] = vals[c.n]; continue; }
    if (c.e.includes('auto_increment') || c.nl === 'YES' || c.d !== null) continue;
    if (fks[c.n]) {
      if (depth > 3) throw new Error(`foreign key chain too deep at ${table}.${c.n}`);
      rec[c.n] = await row(fks[c.n], {}, depth + 1); // a required parent the test did not supply: make one
    } else if (/int|decimal|float|double/.test(c.t)) rec[c.n] = 0;
    else if (/datetime|timestamp/.test(c.t)) rec[c.n] = new Date();
    else if (c.t === 'date') rec[c.n] = '2026-01-01';
    else if (c.t === 'json') rec[c.n] = '{}';
    else if (c.t === 'enum') rec[c.n] = c.ct.match(/'([^']+)'/)[1];
    else rec[c.n] = `x${crypto.randomBytes(4).toString('hex')}`;
  }
  rec.created_at = rec.created_at || new Date();
  rec.updated_at = rec.updated_at || new Date();
  const keys = Object.keys(rec);
  const [id] = await sequelize.query(`INSERT INTO \`${table}\` (${keys.map((k) => `\`${k}\``).join(',')}) VALUES (${keys.map(() => '?').join(',')})`, { replacements: keys.map((k) => rec[k]) });
  return id;
};

const unique = () => crypto.randomBytes(5).toString('hex');

const makeUser = async (vals = {}) => {
  const id = await row('users', { email: `u-${unique()}@example.test`, is_email_verified: 1, ...vals });
  return { id, token: signAccessToken({ sub: id }) };
};
// New organizations get the plan with the most features, so a plan gate never answers in place of the permission check a test is about.
// (Pass plan_id: null to test the gate itself.)
let topPlanId;
const topPlan = async () => {
  if (!topPlanId) {
    const [r] = await sequelize.query('SELECT plan_id p FROM plan_features GROUP BY plan_id ORDER BY COUNT(*) DESC LIMIT 1');
    topPlanId = r[0]?.p ?? null;
  }
  return topPlanId;
};
const makeOrg = async (vals = {}) => row('organizations', { name: `Org ${unique()}`, country: 'India', website: 'https://shop.example.com', plan_id: await topPlan(), ...vals });
const addMember = (organizationId, userId, role) => row('organization_members', { organization_id: organizationId, user_id: userId, role });

// A workspace with its owner already a member. Returns { org, owner, ...} and helpers to add other roles.
const makeWorkspace = async (orgVals = {}) => {
  const org = await makeOrg(orgVals);
  const owner = await makeUser();
  await addMember(org, owner.id, 'owner');
  const withRole = async (role) => { const u = await makeUser(); await addMember(org, u.id, role); return u; };
  return { org, owner, withRole };
};

// A connected Meta ad account + Facebook Page + a completed image creative, ready for a draft.
// A picture that has been through the automated review and passed: what publishing and ads require.
const PASSED_QUALITY = { review: { status: 'ok', accepted: true, issues: [], score: 5 } };

// Marks a hand-made creative or carousel as having passed the review.
const passImages = async (org, sourceType, id) => {
  const gate = require('../../src/services/assetGate.service');
  for (const item of await gate.itemsFor(org, sourceType, id)) await gate.record(org, { ...item, quality: PASSED_QUALITY });
};

const makeMetaBasics = async (org, ownerId) => {
  const who = ownerId ? { connected_by_user_id: ownerId } : {};
  const acct = await row('meta_ad_accounts', { organization_id: org, status: 'connected', currency: 'INR', meta_ad_account_id: `act_${unique()}`, access_token: encrypt('meta-token'), ...who });
  const page = await row('social_accounts', { organization_id: org, platform: 'facebook', status: 'connected', platform_account_id: `PG${unique()}`, ...who });
  const creative = await row('creatives', { organization_id: org, status: 'completed', image_url: 'https://img.example.test/a.png', aspect_ratio: '1:1', reviewed: 1, quality: JSON.stringify(PASSED_QUALITY), ...(ownerId ? { created_by_user_id: ownerId } : {}) });
  const pageRow = await sequelize.query('SELECT platform_account_id p FROM social_accounts WHERE id = ?', { replacements: [page] });
  const acctRow = await sequelize.query('SELECT meta_ad_account_id a FROM meta_ad_accounts WHERE id = ?', { replacements: [acct] });
  return { acct, page, creative, pagePlatformId: pageRow[0][0].p, metaAccountId: acctRow[0][0].a };
};

// A campaign draft with `sets` ad sets of `ads` ads each.
const makeMetaDraft = async ({ org, owner, basics, sets = 2, ads = 2, vals = {} }) => {
  const end = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);
  const draft = await row('campaign_drafts', {
    organization_id: org, created_by_user_id: owner.id, ad_account_id: basics.acct, page_id: basics.page, status: 'draft', objective: 'OUTCOME_TRAFFIC',
    name: `Campaign ${unique()}`, end_date: end, budget_amount: 20 * sets, currency: 'USD', special_ad_category: 'NONE', budget_strategy: 'ABO', budget_type: 'DAILY', ...vals,
  });
  for (let s = 1; s <= sets; s++) {
    const adSet = await row('campaign_draft_ad_sets', {
      campaign_draft_id: draft, name: `Set ${s} ${unique()}`, budget_amount: 20, allocation_percent: Math.round(10000 / sets) / 100, targeting: JSON.stringify({ geo_locations: { countries: ['US'] }, age_min: 18, age_max: 65 }),
      optimization_goal: 'LINK_CLICKS', billing_event: 'IMPRESSIONS', placement: 'automatic',
    });
    for (let a = 1; a <= ads; a++) {
      await row('campaign_draft_ads', { campaign_draft_ad_set_id: adSet, name: `Ad ${a} ${unique()}`, creative_source_type: 'creative', creative_source_id: basics.creative, headline: 'Headline', primary_text: 'Body', cta_type: 'LEARN_MORE' });
    }
  }
  return draft;
};

// The platform counts evidence on real days (meta_campaign_daily_insights), while older fixtures describe a campaign through its monitoring snapshots. This rebuilds the real days
// from the snapshots - one per calendar day, each snapshot read as that day's results - so a fixture states its history once.
const mirrorDaily = async (metaCampaignId) => {
  const [rows] = await sequelize.query('SELECT spend, impressions, clicks, conversions, revenue, synced_at FROM meta_campaign_insights WHERE campaign_id = ? ORDER BY synced_at ASC', { replacements: [metaCampaignId] });
  await sequelize.query('DELETE FROM meta_campaign_daily_insights WHERE campaign_id = ?', { replacements: [metaCampaignId] });
  const byDay = new Map();
  for (const r of rows) byDay.set(new Date(r.synced_at).toISOString().slice(0, 10), r);
  for (const [date, r] of byDay) {
    await row('meta_campaign_daily_insights', { campaign_id: metaCampaignId, date, spend: r.spend || 0, impressions: r.impressions || 0, clicks: r.clicks || 0, purchases: r.conversions || 0, leads: 0, revenue: r.revenue || 0 });
  }
};

// Adds one Strategy version for a business the way the app would have saved it: `section` says which section it added, and the other section is
// carried over from the version before (so tests state only what is new). Dates default to now.
const addStrategy = async (organizationId, { section = 'marketing', marketing, content, goal = 'Grow sales', at = new Date() } = {}) => {
  const [[prev]] = await sequelize.query('SELECT * FROM strategies WHERE organization_id = ? ORDER BY version DESC LIMIT 1', { replacements: [organizationId] });
  const keep = (v) => (v == null ? null : typeof v === 'string' ? v : JSON.stringify(v));
  const isM = section === 'marketing';
  const mData = isM ? marketing : prev && prev.marketing;
  const cData = isM ? prev && prev.content : content;
  return row('strategies', {
    organization_id: organizationId,
    version: (prev ? prev.version : 0) + 1,
    marketing_version: isM ? ((prev && prev.marketing_version) || 0) + 1 : prev ? prev.marketing_version : null,
    content_version: isM ? (prev ? prev.content_version : null) : ((prev && prev.content_version) || 0) + 1,
    section,
    origin: 'generated',
    goal: isM ? goal : prev ? prev.goal : null,
    marketing: keep(mData),
    content: keep(cData),
    marketing_at: isM ? at : prev ? prev.marketing_at : null,
    content_at: isM ? (prev ? prev.content_at : null) : at,
    created_at: at,
    updated_at: at,
  });
};

module.exports = { passImages, PASSED_QUALITY, addStrategy, mirrorDaily, models, sequelize, row, unique, makeUser, makeOrg, addMember, makeWorkspace, makeMetaBasics, makeMetaDraft };
