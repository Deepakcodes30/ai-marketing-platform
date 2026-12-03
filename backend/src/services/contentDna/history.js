// Import: the posts a brand already has on Instagram and Facebook, with their real results, so Content DNA starts with months of evidence instead of an empty page.
//
//   Meta -> read (paged, newest first, back to a cut-off date) -> normalise -> skip what this platform published itself (it is measured the ordinary way) -> tag
//   -> store next to the platform's own posts in post_performance (source 'imported') -> the same analysis, ledger and guidance as everything else.
//
// Imported posts are plain history: they are never published, edited or reposted. They also join Content Memory (what has already been said), so new content avoids
// repeating them. What cannot be read is left unknown: a post whose like count Instagram hides has no usable rate and is counted but not compared.
const axios = require('axios');
const { SocialAccount, SocialPost, SocialAccountSnapshot, PostPerformance, ExternalPost } = require('../../models');
const { assertMembership } = require('../organizationAccess.service');
const { decrypt } = require('../../utils/tokenEncryption.util');
const { isMetaRevokedTokenError } = require('../../utils/metaErrors.util');
const { logHttpError } = require('../../utils/httpErrorLog.util');
const { clean } = require('../contentMemory/shape');
const external = require('../contentMemory/external');
const basisLib = require('./basis');
const { tagPost, ctaCategory } = require('./tags');
const { colorFamilyOfUrl } = require('./image');
const { intOrNull, insightValue, tolerant, rateOf, rateFields, readImpressions, isFinal } = require('./insights');
const { graphBaseFor } = require('../social/graphBase');
const platforms = require('../social/platforms');

const EDITOR_ROLES = ['owner', 'admin', 'editor'];
const DAY = 864e5;
const LIMITS = { FIRST_DAYS: 90, TOPUP_DAYS: 30, MAX_DAYS: 180, MAX_POSTS: 120, PAGE: 50, MAX_PAGES: 6, MIN_AGE_HOURS: 2 };

// ------------------------------------------------------------------ normalise (pure)

const when = (v) => { const d = v ? new Date(v) : null; return d && !Number.isNaN(d.getTime()) ? d : null; };
const firstLine = (text) => clean(String(text || '').split(/\n|(?<=[.!?])\s/)[0], 160);
// a call to action is only read when the closing lines contain one; "no call to action" is not a category worth comparing
const tailCta = (text) => {
  const tail = String(text || '').replace(/#\S+/g, ' ').split(/\n+/).map((l) => l.trim()).filter(Boolean).slice(-2).join(' ');
  const c = tail ? ctaCategory(tail) : null;
  return c && c !== 'other' ? tail : null;
};

const normaliseInstagram = (m) => {
  const frames = m.children && Array.isArray(m.children.data) && m.children.data.length ? m.children.data.length : 1;
  const hidden = m.like_count === undefined || m.like_count === null;
  return {
    platformPostId: String(m.id), caption: clean(m.caption || '', 3000), publishedAt: when(m.timestamp), permalink: clean(m.permalink || '', 500) || null,
    mediaType: m.media_type === 'VIDEO' || m.media_product_type === 'REELS' ? 'video' : 'image', frames, mediaUrl: m.thumbnail_url || m.media_url || null,
    // a hidden like count would make the engagement look far smaller than it was: better unknown than wrong
    counts: hidden ? { likes: null, comments: null, shares: null, saves: null } : { likes: intOrNull(m.like_count), comments: intOrNull(m.comments_count), shares: null, saves: null }, hiddenLikes: hidden,
  };
};

const normaliseFacebook = (p) => {
  const att = p.attachments && p.attachments.data && p.attachments.data[0];
  const subs = att && att.subattachments && att.subattachments.data ? att.subattachments.data.length : 0;
  const isVideo = att && /video/i.test(att.media_type || '');
  return {
    platformPostId: String(p.id), caption: clean(p.message || '', 3000), publishedAt: when(p.created_time), permalink: clean(p.permalink_url || '', 500) || null,
    mediaType: att ? (isVideo ? 'video' : 'image') : null, frames: subs > 1 ? subs : att ? 1 : 0, mediaUrl: p.full_picture || null,
    counts: { likes: intOrNull(p.reactions && p.reactions.summary && p.reactions.summary.total_count), comments: intOrNull(p.comments && p.comments.summary && p.comments.summary.total_count), shares: intOrNull(p.shares && p.shares.count) ?? 0, saves: null },
    hiddenLikes: false,
  };
};

// ------------------------------------------------------------------ read from Meta

const IG_FIELDS = 'id,caption,media_type,media_product_type,media_url,thumbnail_url,permalink,timestamp,like_count,comments_count,children{id}';
const FB_FIELDS = 'id,message,created_time,permalink_url,full_picture,attachments{media_type,subattachments{media_type}},shares,reactions.summary(total_count).limit(0),comments.summary(total_count).limit(0)';

// Pages newest-first until the cut-off date or the cap. Returns normalised posts inside the window.
const readPosts = async (account, token, { cutoff, max }) => {
  const isIg = account.platform === 'instagram';
  const url = `${graphBaseFor(account)}/${account.platformAccountId}/${isIg ? 'media' : 'posts'}`;
  const out = []; let after = null;
  for (let page = 0; page < LIMITS.MAX_PAGES && out.length < max; page += 1) {
    const r = await axios.get(url, { params: { fields: isIg ? IG_FIELDS : FB_FIELDS, limit: LIMITS.PAGE, access_token: token, ...(after ? { after } : {}) }, timeout: 20000 });
    const rows = (r.data && r.data.data) || [];
    let reachedCutoff = false;
    for (const row of rows) {
      const n = isIg ? normaliseInstagram(row) : normaliseFacebook(row);
      if (!n.publishedAt) continue;
      if (n.publishedAt < cutoff) { reachedCutoff = true; continue; }
      out.push(n);
    }
    after = r.data && r.data.paging && r.data.paging.next && r.data.paging.cursors ? r.data.paging.cursors.after : null;
    if (reachedCutoff || !after || !rows.length) break;
  }
  return out.slice(0, max);
};

const readReach = async (account, token, post) => {
  if (account.platform === 'instagram') {
    const ins = await tolerant(() => axios.get(`${graphBaseFor(account)}/${post.platformPostId}/insights`, { params: { metric: 'reach,saved,shares', access_token: token }, timeout: 15000 }));
    const rows = ins && ins.data && ins.data.data;
    return { reach: insightValue(rows, 'reach'), saves: insightValue(rows, 'saved'), shares: insightValue(rows, 'shares') };
  }
  const ins = await tolerant(() => axios.get(`${graphBaseFor(account)}/${post.platformPostId}/insights`, { params: { metric: 'post_impressions_unique', access_token: token }, timeout: 15000 }));
  return { reach: ins ? insightValue(ins.data && ins.data.data, 'post_impressions_unique') : null, saves: null, shares: undefined };
};

// ------------------------------------------------------------------ import

const importAccount = async (account, { organizationId, now, days, max }) => {
  const res = { accountId: account.id, platform: account.platform, name: account.accountName, found: 0, imported: 0, updated: 0, skippedOwn: 0, skippedFinal: 0, tooNew: 0, noRate: 0, hiddenLikes: 0, ok: true, needsReconnect: false };
  const token = decrypt(account.accessToken);
  const cutoff = new Date(now.getTime() - days * DAY);
  const posts = await readPosts(account, token, { cutoff, max });
  res.found = posts.length;
  if (!posts.length) return res;
  const ids = posts.map((p) => p.platformPostId);
  const ours = new Set((await SocialPost.findAll({ where: { organizationId, platformPostId: ids }, attributes: ['platformPostId'] })).map((x) => x.platformPostId));
  const have = new Map((await PostPerformance.findAll({ where: { socialAccountId: account.id, platformPostId: ids } })).map((x) => [x.platformPostId, x]));
  const snap = await SocialAccountSnapshot.findOne({ where: { socialAccountId: account.id }, order: [['capturedAt', 'DESC']] });
  const newest = new Date(now.getTime() - LIMITS.MIN_AGE_HOURS * 3600 * 1000);
  const memoryRows = [];

  for (const p of posts) {
    if (ours.has(p.platformPostId)) { res.skippedOwn += 1; continue; }
    if (p.publishedAt > newest) { res.tooNew += 1; continue; }
    const existing = have.get(p.platformPostId);
    if (existing && isFinal(existing, p.publishedAt)) { res.skippedFinal += 1; continue; }
    if (p.hiddenLikes) res.hiddenLikes += 1;
    const extra = p.hiddenLikes ? { reach: null, saves: null, shares: null } : await readReach(account, token, p);
    const raw = { likes: p.counts.likes, comments: p.counts.comments, shares: extra.shares === undefined ? p.counts.shares : extra.shares, saves: extra.saves, reach: extra.reach };
    if (!p.hiddenLikes && raw.reach === null) raw.impressions = await readImpressions(account.platform, p.platformPostId, token, graphBaseFor(account));
    const rate = p.hiddenLikes ? { engagements: null, engagementRate: null, basis: null, denominator: null } : rateOf(raw, snap ? snap.followerCount : null);
    if (rate.engagementRate === null) res.noRate += 1;
    const fields = { ...raw, ...rateFields(rate), metricsSyncedAt: now };
    if (existing) {
      const worse = existing.engagementRate !== null && rate.basis && basisLib.rank(rate.basis) > basisLib.rank(existing.basis);
      if (!worse && (rate.engagements !== null || existing.engagements === null)) await existing.update(fields);
      res.updated += 1;
    } else {
      const attributes = tagPost({
        post: { caption: p.caption, mediaType: p.mediaType, mediaUrls: p.frames > 0 ? Array(p.frames).fill(p.mediaUrl || 'media') : null },
        colorFamily: p.mediaType === 'image' ? await colorFamilyOfUrl(p.mediaUrl) : null,
        text: { hook: firstLine(p.caption), cta: tailCta(p.caption) },
      });
      try {
        await PostPerformance.create({ organizationId, socialPostId: null, socialAccountId: account.id, platform: account.platform, platformPostId: p.platformPostId, publishedAt: p.publishedAt, attributes, lineage: { steered: false, imported: true }, source: 'imported', caption: p.caption.slice(0, 2000) || null, permalink: p.permalink, mediaType: p.mediaType, mediaUrl: /^https?:\/\//i.test(p.mediaUrl || '') ? p.mediaUrl : null, ...fields });
        res.imported += 1;
      } catch (err) {
        if (err && err.name === 'SequelizeUniqueConstraintError') res.skippedFinal += 1; else throw err; // an overlapping run got there first
      }
    }
    if (p.caption.length >= 5) memoryRows.push(external.toRow(organizationId, { platform: account.platform, text: p.caption, publishedAt: p.publishedAt, url: p.permalink, platformPostId: p.platformPostId }, 'sync'));
  }
  // history also becomes memory: what was already said is not said again
  const rows = memoryRows.filter(Boolean);
  if (rows.length) {
    const seen = new Set((await ExternalPost.findAll({ where: { organizationId, platformPostId: rows.map((r) => r.platformPostId) }, attributes: ['platformPostId'] })).map((e) => e.platformPostId));
    const fresh = rows.filter((r) => !seen.has(r.platformPostId));
    if (fresh.length) { await ExternalPost.bulkCreate(fresh); await external.trim(organizationId); }
  }
  return res;
};

// Every connected account. One failing account never stops the others; a revoked token is reported so the person can reconnect.
// An account with nothing imported yet reads the last 90 days; one that has been imported before only tops up the last 30.
const importOrg = async (organizationId, { now = new Date(), days, maxPerAccount = LIMITS.MAX_POSTS, accountId } = {}) => {
  const accounts = await SocialAccount.unscoped().findAll({ where: { organizationId, status: 'connected', ...(accountId ? { id: accountId } : {}) }, order: [['id', 'ASC']] });
  const out = { accounts: [], imported: 0, updated: 0, found: 0 };
  for (const account of accounts) {
    // history is read only for platforms whose adapter can (Facebook and Instagram today); others are left alone
    if (!platforms.supports(account.platform, 'importPosts')) continue;
    const first = (await PostPerformance.count({ where: { socialAccountId: account.id, source: 'imported' } })) === 0;
    const window = Math.min(LIMITS.MAX_DAYS, Math.max(1, Number(days) || (first ? LIMITS.FIRST_DAYS : LIMITS.TOPUP_DAYS)));
    try {
      const r = await importAccount(account, { organizationId, now, days: window, max: Math.min(LIMITS.MAX_POSTS, Math.max(1, Number(maxPerAccount) || LIMITS.MAX_POSTS)) });
      out.accounts.push({ ...r, days: window });
      out.imported += r.imported; out.updated += r.updated; out.found += r.found;
    } catch (err) {
      const revoked = isMetaRevokedTokenError(err);
      logHttpError(`[contentDna] history import failed for account ${account.id}:`, err);
      out.accounts.push({ accountId: account.id, platform: account.platform, name: account.accountName, ok: false, needsReconnect: revoked, days: window, found: 0, imported: 0, updated: 0 });
    }
  }
  return out;
};

const importHistory = async (organizationId, userId, opts = {}) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  return importOrg(organizationId, opts);
};

module.exports = { importOrg, importHistory, importAccount, normaliseInstagram, normaliseFacebook, tailCta, firstLine, LIMITS };
