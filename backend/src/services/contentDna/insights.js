// Measure: reads how each published post actually performed from Meta, and keeps it next to the post's tags.
//
// What Graph can give differs by platform and changes over time, so every read is separate and a metric that is not available is stored as unknown (null) - never as zero.
// Engagement is likes + comments + shares + saves; the RATE divides it by reach when Meta reports reach, otherwise by the account's follower count (the `basis` says which); see basis.js.
// Rates on different bases are never compared with each other.
const axios = require('axios');
const { logHttpError } = require('../../utils/httpErrorLog.util');
const { Op } = require('sequelize');
const { SocialPost, SocialAccount, SocialAccountSnapshot, PostPerformance } = require('../../models');
const { decrypt } = require('../../utils/tokenEncryption.util');
const { isMetaRevokedTokenError } = require('../../utils/metaErrors.util');
const env = require('../../config/env');
const { tagPost } = require('./tags');
const basisLib = require('./basis');
const { colorFamilyOfUrl } = require('./image');
const { graphBaseFor } = require('../social/graphBase');
const platforms = require('../social/platforms');
const lineageLib = require('./lineage');

const GRAPH_BASE = `https://graph.facebook.com/${env.meta.graphApiVersion}`; // the default host; an account connected with Instagram Login uses its own (see social/graphBase.js)
const DAY = 864e5;
const WINDOW = { MIN_AGE_HOURS: 2, FINAL_AFTER_DAYS: 7, LOOKBACK_DAYS: 45, MAX_PER_RUN: 60 };

const intOrNull = (v) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Math.max(0, Math.round(Number(v))));
const insightValue = (data, name) => {
  const row = (data || []).find((r) => r && r.name === name);
  const v = row && row.values && row.values[0] ? row.values[0].value : row && row.total_value ? row.total_value.value : null;
  return intOrNull(v);
};
// a metric Meta does not offer for this post is not an error worth stopping for - a revoked token is
const tolerant = async (fn) => {
  try { return await fn(); } catch (err) { if (isMetaRevokedTokenError(err)) throw err; return null; }
};

const fetchFacebook = async (post, token, host = GRAPH_BASE) => {
  const base = await axios.get(`${host}/${post.platformPostId}`, { params: { fields: 'reactions.summary(total_count).limit(0),comments.summary(total_count).limit(0),shares', access_token: token }, timeout: 15000 });
  const d = base.data || {};
  const ins = await tolerant(() => axios.get(`${host}/${post.platformPostId}/insights`, { params: { metric: 'post_impressions_unique', access_token: token }, timeout: 15000 }));
  return {
    likes: intOrNull(d.reactions && d.reactions.summary && d.reactions.summary.total_count), comments: intOrNull(d.comments && d.comments.summary && d.comments.summary.total_count),
    shares: intOrNull(d.shares && d.shares.count) ?? 0, saves: null, reach: ins ? insightValue(ins.data && ins.data.data, 'post_impressions_unique') : null,
  };
};

const fetchInstagram = async (post, token, host = GRAPH_BASE) => {
  const base = await axios.get(`${host}/${post.platformPostId}`, { params: { fields: 'like_count,comments_count', access_token: token }, timeout: 15000 });
  const d = base.data || {};
  const ins = await tolerant(() => axios.get(`${host}/${post.platformPostId}/insights`, { params: { metric: 'reach,saved,shares', access_token: token }, timeout: 15000 }));
  const rows = ins && ins.data && ins.data.data;
  return { likes: intOrNull(d.like_count), comments: intOrNull(d.comments_count), shares: insightValue(rows, 'shares'), saves: insightValue(rows, 'saved'), reach: insightValue(rows, 'reach') };
};

// Impressions (views), asked for only when reach is missing: a separate call, so an unsupported metric can never cost the reach.
const readImpressions = async (platform, id, token, host = GRAPH_BASE) => {
  const metric = platform === 'instagram' ? 'views' : 'post_impressions';
  const ins = await tolerant(() => axios.get(`${host}/${id}/insights`, { params: { metric, access_token: token }, timeout: 15000 }));
  return ins ? insightValue(ins.data && ins.data.data, metric) : null;
};

// Pure: raw counts -> engagements and a rate on a stated basis (reach, else impressions, else followers) with the number it was divided by. Unknown stays unknown.
const rateOf = ({ likes, comments, shares, saves, reach, impressions }, followers) => {
  const none = { engagements: null, engagementRate: null, basis: null, denominator: null };
  if (likes === null && comments === null) return none;
  const engagements = (likes || 0) + (comments || 0) + (shares || 0) + (saves || 0);
  for (const [basis, d] of [['reach', reach], ['impressions', impressions], ['followers', followers]]) {
    if (d && d > 0) return { engagements, engagementRate: Math.min(1, engagements / d), basis, denominator: Math.round(d) };
  }
  return { ...none, engagements };
};

// the stored form of a rate: the denominator is kept under the column's own name
const rateFields = ({ denominator, ...rest }) => ({ ...rest, rateDenominator: denominator });

const isFinal = (perf, publishedAt) => !!perf && !!perf.metricsSyncedAt && new Date(perf.metricsSyncedAt) - new Date(publishedAt) >= WINDOW.FINAL_AFTER_DAYS * DAY && perf.engagementRate !== null;

const firstImage = (post) => (post.mediaType === 'image' && Array.isArray(post.mediaUrls) && post.mediaUrls[0]) || null;

// One organisation. A failure on one post never stops the rest; a revoked token stops that account (every read would fail) and says so.
const syncOrg = async (organizationId, { now = new Date() } = {}) => {
  const out = { synced: 0, final: 0, skipped: 0, failed: 0, unavailable: 0, accountsNeedingReconnect: [] };
  const newest = new Date(now.getTime() - WINDOW.MIN_AGE_HOURS * 3600 * 1000);
  const oldest = new Date(now.getTime() - WINDOW.LOOKBACK_DAYS * DAY);
  const posts = await SocialPost.findAll({ where: { organizationId, status: 'published', platformPostId: { [Op.ne]: null }, publishedAt: { [Op.between]: [oldest, newest] } }, order: [['publishedAt', 'DESC']], limit: WINDOW.MAX_PER_RUN });
  if (!posts.length) return out;
  const accounts = await SocialAccount.unscoped().findAll({ where: { organizationId, status: 'connected' } });
  const byId = new Map(accounts.map((a) => [a.id, a]));
  const stopped = new Set();
  for (const post of posts) {
    const account = byId.get(post.socialAccountId);
    if (!account || stopped.has(account.id)) { out.skipped += 1; continue; }
    // a platform whose adapter cannot report post results is skipped, never mis-read as a Facebook post
    if (!platforms.supports(post.platform, 'insights')) { out.skipped += 1; continue; }
    const perf = await PostPerformance.findOne({ where: { socialPostId: post.id } });
    if (isFinal(perf, post.publishedAt)) { out.skipped += 1; continue; }
    try {
      const token = decrypt(account.accessToken);
      const base = graphBaseFor(account);
      const adapter = platforms.get(post.platform);
      const raw = post.platform === 'instagram' ? await fetchInstagram(post, token, base)
        : post.platform === 'facebook' ? await fetchFacebook(post, token, base)
          : await adapter.fetchInsights(post, account, token);
      const snap = await SocialAccountSnapshot.findOne({ where: { socialAccountId: account.id }, order: [['capturedAt', 'DESC']] });
      if (raw.reach === null) raw.impressions = await readImpressions(post.platform, post.platformPostId, token, base);
      const rate = rateOf(raw, snap ? snap.followerCount : null);
      if (rate.engagements === null) {
        out.unavailable += 1;
        // a read that gave nothing never wipes numbers already known
        if (perf && perf.engagements !== null) continue;
      }
      // reach known before and missing now: keep the better measurement
      if (perf && perf.engagementRate !== null && rate.basis && basisLib.rank(rate.basis) > basisLib.rank(perf.basis)) { out.skipped += 1; continue; }
      const fields = { ...raw, ...rateFields(rate), metricsSyncedAt: now };
      if (perf) {
        await perf.update(fields);
      } else {
        // tagged once, when first measured: the lineage and the picture are as they were when the post went out
        const lineage = await lineageLib.resolve(post);
        const color = await colorFamilyOfUrl(firstImage(post));
        await PostPerformance.create({ organizationId, socialPostId: post.id, socialAccountId: account.id, platform: post.platform, platformPostId: post.platformPostId, publishedAt: post.publishedAt, attributes: tagPost({ post, lineage, colorFamily: color }), lineage: lineageLib.summary(lineage), mediaUrl: firstImage(post), ...fields });
      }
      out.synced += 1;
    } catch (err) {
      if (isMetaRevokedTokenError(err)) { stopped.add(account.id); out.accountsNeedingReconnect.push(account.id); } else out.failed += 1;
      logHttpError(`[contentDna] post ${post.id} metrics failed:`, err);
    }
  }
  return out;
};

module.exports = { syncOrg, rateOf, rateFields, readImpressions, isFinal, intOrNull, insightValue, tolerant, GRAPH_BASE, WINDOW };
