const { Op } = require('sequelize');
const { SocialAccount, MetaAdAccount, GoogleAdAccount, MetaCampaign, GoogleCampaign, PostPerformance } = require('../models');

// What the business has actually connected, and how much real history exists.
// The AI used to be told "no ad account / no social accounts / no performance
// data" as a fixed sentence whatever was true, so a business with two years of
// ads was still handed a beginner's plan. These are live facts instead.

const day = (d) => (d ? new Date(d).toISOString().slice(0, 10) : null);
const newest = (...dates) => dates.filter(Boolean).map((d) => new Date(d)).sort((a, b) => b - a)[0] || null;

const gatherAvailability = async (organizationId) => {
  const [socialAccounts, metaAccounts, googleAccounts, postCount, latestPost] = await Promise.all([
    SocialAccount.findAll({ where: { organizationId, status: 'connected' }, attributes: ['platform', 'accountName', 'updatedAt'] }),
    MetaAdAccount.findAll({ where: { organizationId, status: 'connected' }, attributes: ['id', 'currency', 'lastSyncedAt'] }),
    GoogleAdAccount.findAll({ where: { organizationId, status: 'connected' }, attributes: ['id', 'currencyCode', 'lastSyncedAt'] }),
    PostPerformance.count({ where: { organizationId, metricsSyncedAt: { [Op.ne]: null } } }),
    PostPerformance.findOne({ where: { organizationId, metricsSyncedAt: { [Op.ne]: null } }, order: [['metricsSyncedAt', 'DESC']], attributes: ['metricsSyncedAt'] }),
  ]);

  const [metaCampaigns, googleCampaigns] = await Promise.all([
    metaAccounts.length ? MetaCampaign.count({ where: { adAccountId: metaAccounts.map((a) => a.id) } }) : 0,
    googleAccounts.length ? GoogleCampaign.count({ where: { adAccountId: googleAccounts.map((a) => a.id) } }) : 0,
  ]);

  return {
    social: { accounts: socialAccounts.map((a) => ({ platform: a.platform, name: a.accountName || null })) },
    posts: { withMetrics: postCount, lastSyncedAt: latestPost?.metricsSyncedAt || null },
    metaAds: { connected: metaAccounts.length > 0, accounts: metaAccounts.length, campaigns: metaCampaigns, currency: metaAccounts[0]?.currency || null, lastSyncedAt: newest(...metaAccounts.map((a) => a.lastSyncedAt)) },
    googleAds: { connected: googleAccounts.length > 0, accounts: googleAccounts.length, campaigns: googleCampaigns, currency: googleAccounts[0]?.currencyCode || null, lastSyncedAt: newest(...googleAccounts.map((a) => a.lastSyncedAt)) },
  };
};

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

// Plain statements the AI can rely on. Every line says what exists, or plainly that it does not.
const formatAvailability = (a) => {
  if (!a) return '';
  const lines = ['\nWhat is connected and what real data exists (live facts - trust these over any assumption):'];

  if (a.social.accounts.length) {
    const named = a.social.accounts.map((s) => `${s.platform}${s.name ? ` (${s.name})` : ''}`).join(', ');
    lines.push(`- Social accounts connected: ${named}.`);
  } else {
    lines.push('- Social accounts: none connected, so there is no real data on this audience or on when they are online.');
  }

  if (a.posts.withMetrics) {
    lines.push(`- Post results: ${plural(a.posts.withMetrics, 'published post')} with measured results${a.posts.lastSyncedAt ? `, last updated ${day(a.posts.lastSyncedAt)}` : ''}.`);
  } else {
    lines.push('- Post results: no measured post results yet.');
  }

  const ads = (label, x) => {
    if (!x.connected) { lines.push(`- ${label}: no ad account connected.`); return; }
    const bits = [plural(x.accounts, 'ad account'), x.campaigns ? `${plural(x.campaigns, 'campaign')} synced` : 'no campaigns synced yet'];
    if (x.currency) bits.push(`billed in ${x.currency}`);
    if (x.lastSyncedAt) bits.push(`last synced ${day(x.lastSyncedAt)}`);
    lines.push(`- ${label}: connected - ${bits.join(', ')}.`);
  };
  ads('Meta ads', a.metaAds);
  ads('Google ads', a.googleAds);

  const hasAdHistory = a.metaAds.campaigns > 0 || a.googleAds.campaigns > 0;
  if (!hasAdHistory && !a.posts.withMetrics) {
    lines.push('- So there is no past performance data of this business to learn from yet: present plans as reasoned starting points to test, not as results-backed.');
  }
  return lines.join('\n');
};

// Short clauses used inside the strategy prompts.
const adsSentence = (a) => {
  const parts = [];
  if (a.metaAds.connected) parts.push(`Meta ads is connected${a.metaAds.campaigns ? ` with ${plural(a.metaAds.campaigns, 'campaign')} synced` : ' but no campaigns are synced yet'}`);
  if (a.googleAds.connected) parts.push(`Google ads is connected${a.googleAds.campaigns ? ` with ${plural(a.googleAds.campaigns, 'campaign')} synced` : ' but no campaigns are synced yet'}`);
  if (!parts.length) return 'This business has no advertising account connected and no historical campaign performance data. Present the advertising strategy and budget allocation as a reasoned starting plan to test and refine, not as something backed by this business\'s own past results.';
  const history = a.metaAds.campaigns > 0 || a.googleAds.campaigns > 0;
  return `${parts.join('; ')}. ${history ? 'Use the real campaign history in the context to shape budget and channel choices, and say where the evidence is thin.' : 'There is no campaign history yet, so present the advertising strategy and budget allocation as a reasoned starting plan to test and refine.'}`;
};

const postingSentence = (a) => {
  if (!a.social.accounts.length) return 'No social media accounts are connected yet, so there is no real data on when this business\'s actual audience is online. Base "best times to post" on general platform best-practices for this type of business and audience, and note explicitly that it should be refined with real audience data once social accounts are connected.';
  const platforms = [...new Set(a.social.accounts.map((s) => s.platform))].join(' and ');
  if (a.posts.withMetrics) return `${platforms} ${a.social.accounts.length === 1 ? 'account is' : 'accounts are'} connected and ${plural(a.posts.withMetrics, 'published post')} have measured results. Use the real post results in the context to choose formats and times, and say where the evidence is thin; fall back on general best-practice only where there is no data.`;
  return `${platforms} ${a.social.accounts.length === 1 ? 'account is' : 'accounts are'} connected but there are no measured post results yet. Base "best times to post" on general platform best-practices for this type of business and audience, and note that it should be refined once post results build up.`;
};

module.exports = { gatherAvailability, formatAvailability, adsSentence, postingSentence };
