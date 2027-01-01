const { logHttpError } = require('../utils/httpErrorLog.util');
const { runAs } = require('../utils/requestContext.util');
const crypto = require('crypto');
const axios = require('axios');
const { Op } = require('sequelize');
const { InboxItem, SocialAccount } = require('../models');
const { assertMembership } = require('./organizationAccess.service');
const { runIdempotent } = require('./idempotency.service');
const { isMetaRevokedTokenError } = require('../utils/metaErrors.util');
const { graphBaseFor } = require('./social/graphBase');
const platforms = require('./social/platforms');
const { decrypt } = require('../utils/tokenEncryption.util');
const aiProvider = require('./ai');
const { wrapUntrusted, withUntrustedRule } = require('./ai/untrusted');
const { parseAiJson } = require('../utils/parseAiJson.util');
const { buildContext, formatContextAsText } = require('./businessBrain.service');
const EDITOR_ROLES = ['owner', 'admin', 'editor']; // a viewer can read the inbox but not answer, sort or escalate it
const AppError = require('../errors/AppError');
const { bulkCreateEntries } = require('./customerLanguage.service');
const env = require('../config/env');

// Bounded per sync run so this stays a quick poll, not an unbounded crawl
// through an account's entire history.
const RECENT_POSTS_LIMIT = 10;
const RECENT_CONVERSATIONS_LIMIT = 20;

const upsertInboxItem = async (organizationId, account, item) => {
  const [row, created] = await InboxItem.findOrCreate({
    where: { socialAccountId: account.id, type: item.type, externalId: item.externalId },
    defaults: {
      organizationId,
      socialAccountId: account.id,
      type: item.type,
      platform: account.platform,
      externalId: item.externalId,
      fromName: item.fromName,
      fromPlatformId: item.fromPlatformId,
      content: item.content,
      sourcePostId: item.sourcePostId || null,
      permalink: item.permalink || null,
      receivedAt: item.receivedAt || null,
    },
  });
  return created ? row : null; // only new items get classified downstream
};

// Comments live on posts/media, so this fetches recent posts first, then
// comments on each - real, pollable Graph API calls, not webhook-dependent.
const syncFacebookComments = async (organizationId, account, accessToken) => {
  const newItems = [];
  const postsResponse = await axios.get(`${graphBaseFor(account)}/${account.platformAccountId}/posts`, {
    params: { fields: 'id', limit: RECENT_POSTS_LIMIT, access_token: accessToken },
  });

  for (const post of postsResponse.data.data || []) {
    const commentsResponse = await axios.get(`${graphBaseFor(account)}/${post.id}/comments`, {
      params: { fields: 'id,from,message,created_time,permalink_url', access_token: accessToken },
    });
    for (const c of commentsResponse.data.data || []) {
      const row = await upsertInboxItem(organizationId, account, {
        type: 'comment',
        externalId: c.id,
        fromName: c.from?.name,
        fromPlatformId: c.from?.id,
        content: c.message,
        sourcePostId: post.id,
        permalink: c.permalink_url,
        receivedAt: c.created_time,
      });
      if (row) newItems.push(row);
    }
  }
  return newItems;
};

// Facebook's "tagged" edge - posts where the Page was tagged by someone
// else. This is the pollable part of "mentions." Cross-platform mentions
// (someone tagging your @handle in an unrelated comment elsewhere)
// genuinely need webhooks, which aren't set up here - see the report.
const syncFacebookMentions = async (organizationId, account, accessToken) => {
  const newItems = [];
  const response = await axios.get(`${graphBaseFor(account)}/${account.platformAccountId}/tagged`, {
    params: { fields: 'id,message,created_time,permalink_url,from', limit: RECENT_POSTS_LIMIT, access_token: accessToken },
  });
  for (const m of response.data.data || []) {
    const row = await upsertInboxItem(organizationId, account, {
      type: 'mention',
      externalId: m.id,
      fromName: m.from?.name,
      fromPlatformId: m.from?.id,
      content: m.message,
      permalink: m.permalink_url,
      receivedAt: m.created_time,
    });
    if (row) newItems.push(row);
  }
  return newItems;
};

const syncFacebookMessages = async (organizationId, account, accessToken) => {
  const newItems = [];
  const conversationsResponse = await axios.get(`${graphBaseFor(account)}/${account.platformAccountId}/conversations`, {
    params: { fields: 'id', limit: RECENT_CONVERSATIONS_LIMIT, access_token: accessToken },
  });

  for (const conv of conversationsResponse.data.data || []) {
    const messagesResponse = await axios.get(`${graphBaseFor(account)}/${conv.id}/messages`, {
      params: { fields: 'id,from,message,created_time', access_token: accessToken },
    });
    for (const m of messagesResponse.data.data || []) {
      const row = await upsertInboxItem(organizationId, account, {
        type: 'message',
        externalId: m.id,
        fromName: m.from?.name,
        fromPlatformId: m.from?.id,
        content: m.message,
        receivedAt: m.created_time,
      });
      if (row) newItems.push(row);
    }
  }
  return newItems;
};

const syncInstagramComments = async (organizationId, account, accessToken) => {
  const newItems = [];
  const mediaResponse = await axios.get(`${graphBaseFor(account)}/${account.platformAccountId}/media`, {
    params: { fields: 'id,permalink', limit: RECENT_POSTS_LIMIT, access_token: accessToken },
  });

  for (const media of mediaResponse.data.data || []) {
    const commentsResponse = await axios.get(`${graphBaseFor(account)}/${media.id}/comments`, {
      params: { fields: 'id,username,text,timestamp', access_token: accessToken },
    });
    for (const c of commentsResponse.data.data || []) {
      const row = await upsertInboxItem(organizationId, account, {
        type: 'comment',
        externalId: c.id,
        fromName: c.username,
        fromPlatformId: c.username,
        content: c.text,
        sourcePostId: media.id,
        permalink: media.permalink,
        receivedAt: c.timestamp,
      });
      if (row) newItems.push(row);
    }
  }
  return newItems;
};

const syncInstagramMessages = async (organizationId, account, accessToken) => {
  const newItems = [];
  const conversationsResponse = await axios.get(`${graphBaseFor(account)}/${account.platformAccountId}/conversations`, {
    params: { platform: 'instagram', fields: 'id', limit: RECENT_CONVERSATIONS_LIMIT, access_token: accessToken },
  });

  for (const conv of conversationsResponse.data.data || []) {
    const messagesResponse = await axios.get(`${graphBaseFor(account)}/${conv.id}/messages`, {
      params: { fields: 'id,from,message,created_time', access_token: accessToken },
    });
    for (const m of messagesResponse.data.data || []) {
      const row = await upsertInboxItem(organizationId, account, {
        type: 'message',
        externalId: m.id,
        fromName: m.from?.username || m.from?.name,
        fromPlatformId: m.from?.id,
        content: m.message,
        receivedAt: m.created_time,
      });
      if (row) newItems.push(row);
    }
  }
  return newItems;
};

const CLASSIFICATION_SYSTEM_PROMPT = `Classify the following social media message into exactly one category: customer_question, complaint, lead, spam, praise, or purchase_intent.

- customer_question: asking about a product, order, shipping, or how something works
- complaint: expressing dissatisfaction with a product, order, or experience
- lead: general interest that isn't yet a direct purchase question
- spam: irrelevant, promotional, or bot-like content unrelated to the business
- praise: a compliment or positive comment with no question attached
- purchase_intent: explicitly asking how/where to buy, or price, or availability

If the classification is "complaint", also assess its severity as "low", "medium", or "high" -
high severity means things like safety issues, threats to leave a public negative review,
legal/refund demands, or repeated unresolved problems; low severity means minor
inconvenience or a small ask. For any other classification, severity should be null.

Respond with ONLY a JSON object: {"classification": "<category>", "severity": "<low|medium|high|null>"}`;

// What the business wrote itself (its replies come back with the conversation) is not a customer's message: there is nothing to sort, so the AI is not asked.
const isOwn = (item, account) => {
  const from = String(item.fromPlatformId || '').toLowerCase();
  return !!from && [account.platformAccountId, account.accountName].filter(Boolean).some((x) => String(x).replace(/^@/, '').toLowerCase() === from);
};

const classifyItem = async (item) => {
  if (!item.content) return {};
  try {
    const raw = await aiProvider.generateText({
      json: true,
      system: withUntrustedRule(CLASSIFICATION_SYSTEM_PROMPT),
      prompt: wrapUntrusted('customer message', item.content),
      maxTokens: 60,
    });
    const parsed = parseAiJson(raw);
    return {
      classification: parsed?.classification || null,
      severity: parsed?.classification === 'complaint' ? parsed?.severity || null : null,
    };
  } catch (err) {
    console.error(`[inbox] classification failed for item ${item.id}:`, err.message);
    return {};
  }
};

// Called by the background poller (see inbox.scheduler.js). Syncs every
// connected, active account, then classifies whatever's new. Real Graph
// API shapes throughout, but untested from this environment - no network
// route to Meta's servers, same situation as every Graph call in this app.
const syncAllAccounts = async (organizationId = null) => {
  const accounts = await SocialAccount.unscoped().findAll({ where: { status: 'connected', ...(organizationId ? { organizationId } : await require('./accountStatus.service').activeOnly()) } });
  let totalNew = 0;

  for (const account of accounts) {
    try {
      const accessToken = decrypt(account.accessToken);
      let newItems = [];

      // Only platforms whose adapter says it can read an inbox are synced; anything else is skipped, never an error.
      const adapter = platforms.get(account.platform);
      if (!adapter || !adapter.capabilities.inbox) continue;

      if (account.platform === 'facebook') {
        newItems = [
          ...(await syncFacebookComments(account.organizationId, account, accessToken)),
          ...(await syncFacebookMentions(account.organizationId, account, accessToken)),
          ...(await syncFacebookMessages(account.organizationId, account, accessToken)),
        ];
      } else if (account.platform === 'instagram') {
        newItems = [
          ...(await syncInstagramComments(account.organizationId, account, accessToken)),
          ...(await syncInstagramMessages(account.organizationId, account, accessToken)),
        ];
      } else if (typeof adapter.syncInbox === 'function') {
        // A newer platform brings its own inbox reader.
        newItems = await adapter.syncInbox(account, accessToken, { upsertInboxItem: (item) => upsertInboxItem(account.organizationId, account, item) });
      }

      for (const item of newItems) {
        if (isOwn(item, account)) continue;
        const { classification, severity } = await runAs({ organizationId: account.organizationId, job: 'inbox.sync' }, () => classifyItem(item));
        if (classification) await item.update({ classification, severity });
      }
      totalNew += newItems.length;
    } catch (err) {
      logHttpError(`[inbox] sync failed for account ${account.id} (${account.platform}):`, err);
      if (isMetaRevokedTokenError(err) && account.status !== 'revoked') await account.update({ status: 'revoked' });
    }
  }

  return totalNew;
};

// A person pressing "sync now" syncs THEIR organization - never everyone's accounts.
const syncNow = async (organizationId, userId) => {
  await assertMembership(organizationId, userId, ['owner', 'admin', 'editor']);
  return syncAllAccounts(organizationId);
};

const listItems = async (organizationId, userId, filters = {}) => {
  await assertMembership(organizationId, userId);
  const where = { organizationId };
  if (filters.type) where.type = filters.type;
  if (filters.status) where.status = filters.status;
  if (filters.classification) where.classification = filters.classification;

  return InboxItem.findAll({
    where,
    include: [{ model: SocialAccount, as: 'socialAccount', attributes: ['id', 'platform', 'accountName'] }],
    order: [['receivedAt', 'DESC']],
  });
};

const updateStatus = async (organizationId, userId, itemId, status) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const item = await InboxItem.findOne({ where: { id: itemId, organizationId } });
  if (!item) throw new AppError('Inbox item not found.', 404, 'NOT_FOUND');
  await item.update({ status });
  return item;
};

const escalateItem = async (organizationId, userId, itemId) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const item = await InboxItem.findOne({ where: { id: itemId, organizationId } });
  if (!item) throw new AppError('Inbox item not found.', 404, 'NOT_FOUND');
  await item.update({ escalated: true });
  return item;
};

const REPLY_SYSTEM_PROMPT = `You are drafting a reply to a social media comment or message on behalf of the business described below.
Keep the reply short (1-3 sentences), genuinely helpful, and in the business's own brand voice - not generic customer-service boilerplate.
If this is a complaint, be sincerely apologetic and offer a concrete next step (not just "so sorry to hear that").
If this is a question, answer directly using what you know about the business; if you don't have the specific answer (e.g. exact order status), say you'll follow up rather than guessing.
Never make promises about pricing, refunds, or policies you don't have information about.

Respond with ONLY a JSON object: {"reply": "<the drafted reply text>"}`;

// On-demand, not generated automatically for every synced item - most
// inbox items are never replied to, so generating this for all of them
// up front would waste real AI calls on items that just get archived.
const generateSuggestedReply = async (organizationId, userId, itemId) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const item = await InboxItem.findOne({ where: { id: itemId, organizationId } });
  if (!item) throw new AppError('Inbox item not found.', 404, 'NOT_FOUND');
  if (!item.content) throw new AppError('This item has no content to reply to.', 400, 'VALIDATION_ERROR');

  const context = await buildContext(organizationId);
  const contextText = formatContextAsText(context);

  const prompt = `Business context:\n${contextText}\n\nMessage type: ${item.classification || 'unclassified'}\n${wrapUntrusted('customer message and sender name', `From: ${item.fromName || 'a customer'}\nMessage: ${item.content}`)}`;

  let raw;
  try {
    raw = await aiProvider.generateText({ json: true, system: withUntrustedRule(REPLY_SYSTEM_PROMPT), prompt, maxTokens: 300 });
  } catch (err) {
    console.error('[inbox] suggested reply generation failed:', err.message);
    throw new AppError('Could not generate a reply right now. Please try again.', 502, 'AI_PROVIDER_ERROR');
  }

  const parsed = parseAiJson(raw);
  if (!parsed?.reply) throw new AppError('Could not generate a reply right now. Please try again.', 502, 'AI_PROVIDER_ERROR');

  await item.update({ suggestedReply: parsed.reply });
  return item;
};

// Actually posts a reply back to Meta - the first place in the app that
// sends content to a real customer on the user's behalf, so this is only
// ever called after the person has reviewed (and can edit) the AI's
// draft, never automatically. Real, accurate Meta endpoint per
// platform+type, untested from this environment - same situation as
// every Graph API call in Steps 26-28. Note: Messenger/Instagram Direct
// replies are subject to Meta's 24-hour messaging window - a reply to a
// message older than 24 hours will be rejected by Meta regardless of
// this code being correct.
const sendReplyInternal = async (organizationId, userId, itemId, replyText) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const item = await InboxItem.findOne({ where: { id: itemId, organizationId } });
  if (!item) throw new AppError('Inbox item not found.', 404, 'NOT_FOUND');

  const account = await SocialAccount.unscoped().findByPk(item.socialAccountId);
  if (!account) throw new AppError('The connected account for this item no longer exists.', 400, 'VALIDATION_ERROR');
  const accessToken = decrypt(account.accessToken);

  const adapter = platforms.get(item.platform);
  if (adapter && typeof adapter.sendReply === 'function') {
    // A newer platform sends its own replies.
    try {
      await adapter.sendReply(item, account, accessToken, replyText);
    } catch (err) {
      const message = err.response?.data?.error?.message || err.message || 'Unknown error';
      logHttpError('[inbox] reply failed:', err);
      throw new AppError(`Sending the reply failed: ${message}`, 502, 'REPLY_ERROR');
    }
    await item.update({ status: 'replied', suggestedReply: replyText });
    return item;
  }
  if (item.platform !== 'facebook' && item.platform !== 'instagram') {
    throw new AppError('Replying from here is not supported for this platform yet.', 400, 'VALIDATION_ERROR');
  }

  try {
    if (item.type === 'comment' || item.type === 'mention') {
      const edge = item.platform === 'instagram' ? 'replies' : 'comments';
      await axios.post(`${graphBaseFor(account)}/${item.externalId}/${edge}`, null, {
        params: { message: replyText, access_token: accessToken },
      });
    } else if (item.type === 'message') {
      await axios.post(`${graphBaseFor(account)}/${account.platformAccountId}/messages`, null, {
        params: {
          recipient: JSON.stringify({ id: item.fromPlatformId }),
          message: JSON.stringify({ text: replyText }),
          access_token: accessToken,
        },
      });
    }

    await item.update({ status: 'replied', suggestedReply: replyText });
    return item;
  } catch (err) {
    const message = err.response?.data?.error?.message || err.message || 'Unknown error';
    logHttpError('[inbox] reply failed:', err);
    throw new AppError(`Sending the reply failed: ${message}`, 502, 'REPLY_ERROR');
  }
};

// Real customer comments/messages are exactly the kind of raw material
// Step 10 (Customer Language Intelligence) was built to analyze, but it
// only ever saw bulk-uploaded reviews/testimonials - this pulls from the
// live inbox instead. Spam is excluded outright; only items not yet
// imported are pulled, so re-running this is safe and additive.
const importToLanguageIntelligence = async (organizationId, userId) => {
  await assertMembership(organizationId, userId, ['owner', 'admin', 'editor']);

  const items = await InboxItem.findAll({
    where: {
      organizationId,
      type: { [Op.in]: ['comment', 'message'] },
      classification: { [Op.ne]: 'spam' },
      importedToLanguageIntel: false,
      content: { [Op.ne]: null },
    },
  });

  if (items.length === 0) return { importedCount: 0 };

  await bulkCreateEntries(
    organizationId,
    userId,
    'comment',
    items.map((i) => i.content)
  );

  await InboxItem.update(
    { importedToLanguageIntel: true },
    { where: { id: items.map((i) => i.id) } }
  );

  return { importedCount: items.length };
};

// Closes security audit #8/#9 for inbox replies - a reply goes to a real
// customer and can't be unsent, so a double-click or retry must not send
// it twice. The key includes a hash of the reply text on purpose: the
// SAME text to the SAME item is an accidental duplicate and is caught,
// while a genuinely different follow-up to the same item is a distinct,
// legitimate reply and still goes through. Authorization runs before the
// claim, and the key is organization-scoped, so a replay can never be
// served to someone who isn't allowed to see it.
const sendReply = async (organizationId, userId, itemId, replyText) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const textHash = crypto.createHash('sha256').update(String(replyText)).digest('hex').slice(0, 16);
  return runIdempotent(`inbox-reply-${organizationId}-${itemId}-${textHash}`, async () => {
    const item = await sendReplyInternal(organizationId, userId, itemId, replyText);
    return item.toJSON();
  });
};

module.exports = {
  syncAllAccounts,
  syncNow,
  listItems,
  updateStatus,
  escalateItem,
  generateSuggestedReply,
  sendReply,
  importToLanguageIntelligence,
  classifyItem, // exported so tests can check what the model is sent
};
