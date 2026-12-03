// Posts published outside this platform: pasted in by a person, or pulled from a connected Facebook page / Instagram account. They are only ever used as
// memory (what has already been said), never published or edited. Sync is idempotent: the platform's own post id is unique per workspace.
const axios = require('axios');
const env = require('../../config/env');
const { ExternalPost, SocialAccount, SocialPost } = require('../../models');
const AppError = require('../../errors/AppError');
const { assertMembership } = require('../organizationAccess.service');
const { decrypt } = require('../../utils/tokenEncryption.util');
const { isMetaRevokedTokenError } = require('../../utils/metaErrors.util');
const { clean } = require('./shape');
const { graphBaseFor } = require('../social/graphBase');
const platforms = require('../social/platforms');

const EDITOR_ROLES = ['owner', 'admin', 'editor'];
const MAX_IMPORT = 100;
const SYNC_LIMIT = 25;
const KEEP_PER_WORKSPACE = 500;

const when = (v) => { const d = v ? new Date(v) : null; return d && !Number.isNaN(d.getTime()) ? d : null; };
// the first sentence or line is the post's opening: what the generators compare hooks with
const topicOf = (text) => clean(String(text).split(/\n|(?<=[.!?])\s/)[0], 200);

const toRow = (organizationId, p, source) => {
  const text = clean(p.text, 3000);
  if (text.length < 5) return null;
  return {
    organizationId, platform: clean(p.platform, 30).toLowerCase() || 'other', text, topic: clean(p.topic, 200) || topicOf(text),
    url: clean(p.url, 500) || null, platformPostId: clean(p.platformPostId, 100) || null, source, publishedAt: when(p.publishedAt),
  };
};

const trim = async (organizationId) => {
  const extra = await ExternalPost.findAll({ where: { organizationId }, order: [['publishedAt', 'DESC'], ['id', 'DESC']], offset: KEEP_PER_WORKSPACE, attributes: ['id'] });
  if (extra.length) await ExternalPost.destroy({ where: { organizationId, id: extra.map((e) => e.id) } });
};

const importPosts = async (organizationId, userId, posts) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  if (!Array.isArray(posts) || !posts.length || posts.length > MAX_IMPORT) throw new AppError(`Send between 1 and ${MAX_IMPORT} posts.`, 422, 'VALIDATION_ERROR');
  const rows = posts.map((p) => toRow(organizationId, p, 'import')).filter(Boolean);
  const seen = new Set((await ExternalPost.findAll({ where: { organizationId }, attributes: ['platform', 'text'], limit: 1000 })).map((e) => `${e.platform}|${e.text}`));
  const fresh = rows.filter((r) => { const k = `${r.platform}|${r.text}`; if (seen.has(k)) return false; seen.add(k); return true; });
  const created = fresh.length ? await ExternalPost.bulkCreate(fresh) : [];
  await trim(organizationId);
  return { imported: created.length, skipped: posts.length - created.length };
};

const list = async (organizationId, userId, { limit = 50 } = {}) => {
  await assertMembership(organizationId, userId);
  return ExternalPost.findAll({ where: { organizationId }, order: [['publishedAt', 'DESC'], ['id', 'DESC']], limit: Math.min(200, Math.max(1, Number(limit) || 50)) });
};

const remove = async (organizationId, userId, id) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const row = await ExternalPost.findOne({ where: { id, organizationId } });
  if (!row) throw new AppError('Post not found.', 404, 'NOT_FOUND');
  await row.destroy();
};

const fetchPosts = async (account, token) => {
  if (account.platform === 'facebook') {
    const r = await axios.get(`${graphBaseFor(account)}/${account.platformAccountId}/posts`, { params: { fields: 'id,message,created_time,permalink_url', limit: SYNC_LIMIT, access_token: token } });
    return (r.data.data || []).map((p) => ({ platformPostId: p.id, text: p.message, publishedAt: p.created_time, url: p.permalink_url }));
  }
  if (account.platform !== 'instagram') {
    // a newer platform reads its own recent posts; one that cannot simply has none to remember
    const adapter = platforms.get(account.platform);
    return adapter && typeof adapter.fetchPosts === 'function' ? adapter.fetchPosts(account, token) : [];
  }
  const r = await axios.get(`${graphBaseFor(account)}/${account.platformAccountId}/media`, { params: { fields: 'id,caption,timestamp,permalink', limit: SYNC_LIMIT, access_token: token } });
  return (r.data.data || []).map((p) => ({ platformPostId: p.id, text: p.caption, publishedAt: p.timestamp, url: p.permalink }));
};

// Pulls recent posts of every connected account. One account failing does not stop the others; the result says which. Posts this platform published itself are
// already in memory as its own content, so they are skipped by their platform post id.
const sync = async (organizationId, userId) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const accounts = await SocialAccount.unscoped().findAll({ where: { organizationId, status: 'connected' } });
  const result = { added: 0, accounts: [] };
  for (const account of accounts) {
    try {
      const posts = await fetchPosts(account, decrypt(account.accessToken));
      const rows = posts.map((p) => toRow(organizationId, { ...p, platform: account.platform }, 'sync')).filter((r) => r && r.platformPostId);
      const have = new Set((await ExternalPost.findAll({ where: { organizationId, platform: account.platform, platformPostId: rows.map((r) => r.platformPostId) }, attributes: ['platformPostId'] })).map((e) => e.platformPostId));
      // posts this platform published itself are already memory (as calendar entries and carousels)
      const ours = new Set((await SocialPost.findAll({ where: { organizationId, platformPostId: rows.map((r) => r.platformPostId) }, attributes: ['platformPostId'] })).map((e) => e.platformPostId));
      const fresh = rows.filter((r) => !have.has(r.platformPostId) && !ours.has(r.platformPostId));
      if (fresh.length) await ExternalPost.bulkCreate(fresh);
      result.added += fresh.length;
      result.accounts.push({ platform: account.platform, name: account.accountName, added: fresh.length, ok: true });
    } catch (err) {
      if (isMetaRevokedTokenError(err) && account.status !== 'revoked') await account.update({ status: 'revoked' });
      result.accounts.push({ platform: account.platform, name: account.accountName, added: 0, ok: false });
    }
  }
  await trim(organizationId);
  return result;
};

module.exports = { importPosts, list, remove, sync, toRow, trim, MAX_IMPORT, topicOf };
