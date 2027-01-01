const { logHttpError } = require('../utils/httpErrorLog.util');
const { Op } = require('sequelize');
const { SocialAccount, SocialAccountSnapshot } = require('../models');
const { assertMembership } = require('./organizationAccess.service');
const { decrypt } = require('../utils/tokenEncryption.util');
const platforms = require('./social/platforms');

// What a "follower" count is, and how to read it, is the platform adapter's business (services/social/platforms): Facebook and
// Instagram read followers_count; a platform with no adapter, or one that cannot count followers, returns null and is skipped.
const fetchFollowerCount = async (account) => {
  const adapter = platforms.get(account.platform);
  if (!adapter || !adapter.capabilities.followers) return null;
  return adapter.fetchFollowers(account, decrypt(account.accessToken));
};

const hasSnapshotToday = async (socialAccountId) => {
  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);
  const existing = await SocialAccountSnapshot.findOne({
    where: { socialAccountId, capturedAt: { [Op.gte]: startOfToday } },
  });
  return !!existing;
};

// Called by the daily poller (see socialGrowth.scheduler.js). One snapshot
// per account per day is enough - follower counts don't move fast enough
// to need finer granularity, and daily keeps the table from growing
// unnecessarily large over time.
const captureSnapshotsForAllAccounts = async () => {
  const accounts = await SocialAccount.unscoped().findAll({ where: { status: 'connected', ...await require('./accountStatus.service').activeOnly() } });
  let captured = 0;

  for (const account of accounts) {
    try {
      if (await hasSnapshotToday(account.id)) continue;
      const followerCount = await fetchFollowerCount(account);
      if (followerCount === null || followerCount === undefined) continue;
      await SocialAccountSnapshot.create({
        organizationId: account.organizationId,
        socialAccountId: account.id,
        followerCount,
        capturedAt: new Date(),
      });
      captured++;
    } catch (err) {
      logHttpError(`[socialGrowth] snapshot failed for account ${account.id} (${account.platform}):`, err);
    }
  }

  return captured;
};

// Manual trigger, scoped to one organization - lets someone check current
// numbers right now rather than waiting for the next daily poll.
const captureSnapshotsNow = async (organizationId, userId) => {
  await assertMembership(organizationId, userId, ['owner', 'admin', 'editor']);
  const accounts = await SocialAccount.unscoped().findAll({ where: { organizationId, status: 'connected' } });
  let captured = 0;
  const results = []; // what each account answered, so the screen can show the numbers (and say which one could not be read)

  for (const account of accounts) {
    try {
      const followerCount = await fetchFollowerCount(account);
      if (followerCount === null || followerCount === undefined) { results.push({ id: account.id, platform: account.platform, accountName: account.accountName, followerCount: null }); continue; }
      await SocialAccountSnapshot.create({
        organizationId,
        socialAccountId: account.id,
        followerCount,
        capturedAt: new Date(),
      });
      captured++;
      results.push({ id: account.id, platform: account.platform, accountName: account.accountName, followerCount });
    } catch (err) {
      logHttpError(`[socialGrowth] manual snapshot failed for account ${account.id}:`, err);
      results.push({ id: account.id, platform: account.platform, accountName: account.accountName, followerCount: null });
    }
  }

  return { capturedCount: captured, accountsChecked: accounts.length, accounts: results };
};

// Growth = (sum of each account's most recent follower count) minus (sum
// of each account's earliest count still within the requested period).
// If an account has less history than the requested period, its earliest
// available snapshot is used instead of refusing outright - the growth
// number is still honest, just over a shorter, clearly-stated window.
const getFollowerGrowth = async (organizationId, periodDays = 30) => {
  const accounts = await SocialAccount.findAll({ where: { organizationId, status: 'connected' } });
  if (accounts.length === 0) {
    return { growth: 0, currentTotal: 0, previousTotal: 0, accountsWithData: 0, periodDays };
  }

  const since = new Date(Date.now() - periodDays * 24 * 60 * 60 * 1000);
  let currentTotal = 0;
  let previousTotal = 0;
  let accountsWithData = 0;

  for (const account of accounts) {
    const latest = await SocialAccountSnapshot.findOne({
      where: { socialAccountId: account.id },
      order: [['capturedAt', 'DESC']],
    });
    if (!latest) continue;

    const baseline =
      (await SocialAccountSnapshot.findOne({
        where: { socialAccountId: account.id, capturedAt: { [Op.lte]: since } },
        order: [['capturedAt', 'DESC']],
      })) ||
      // No snapshot goes back that far yet - fall back to the very first
      // one ever recorded, meaning "growth since tracking began" instead
      // of refusing outright.
      (await SocialAccountSnapshot.findOne({ where: { socialAccountId: account.id }, order: [['capturedAt', 'ASC']] }));

    currentTotal += latest.followerCount;
    previousTotal += baseline.followerCount;
    accountsWithData++;
  }

  return { growth: currentTotal - previousTotal, currentTotal, previousTotal, accountsWithData, periodDays };
};

module.exports = { captureSnapshotsForAllAccounts, captureSnapshotsNow, getFollowerGrowth };
