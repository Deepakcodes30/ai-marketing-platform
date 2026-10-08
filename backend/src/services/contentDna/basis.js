// What an engagement rate is a rate OF. Meta does not always give reach, so a rate can be engagement / reach, / impressions or / followers - three different numbers that
// must never be compared with each other. Every stored rate says which one it is (`metricBasis`), and every place a rate is shown or described uses the label below.
// Preference order when a post has more than one possible denominator: reach (people), impressions (views, which count repeat views), followers (who could have seen it).
const BASES = ['reach', 'impressions', 'followers'];

const NAMES = { reach: 'by reach', impressions: 'by impressions', followers: 'by followers' };
const EXPLAIN = {
  reach: 'engagement divided by the number of people the post reached',
  impressions: 'engagement divided by the number of times the post was viewed (repeat views count)',
  followers: 'engagement divided by the account\'s follower count, because Meta gave no reach for the post',
};

const isBasis = (b) => BASES.includes(b);
// "Engagement rate (by reach)"; an imported post measured by followers is marked approximate: the follower count used is today's, not the day it was posted.
const rateLabel = (basis, { source } = {}) => (isBasis(basis) ? `Engagement rate (${NAMES[basis].replace('by ', 'by ')}${basis === 'followers' && source === 'imported' ? ', approximate' : ''})` : 'Engagement rate (unknown basis)');
const basisLabel = (basis) => (isBasis(basis) ? NAMES[basis] : 'unknown basis');
const explain = (basis) => EXPLAIN[basis] || null;
// Of several bases, the one with most posts wins; ties go to the earlier in the preference order.
const dominant = (counts) => BASES.reduce((best, b) => ((counts[b] || 0) > (counts[best] || 0) ? b : best), BASES[0]);

// 0 is best. A later read must not replace a better basis with a worse one for the same post (reach seen once, then missing, must not turn it into a followers rate).
const rank = (b) => (isBasis(b) ? BASES.indexOf(b) : BASES.length);

module.exports = { rank, BASES, isBasis, rateLabel, basisLabel, explain, dominant };
