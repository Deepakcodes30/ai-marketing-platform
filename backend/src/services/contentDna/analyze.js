// Learn: which qualities of a brand's own organic posts go with better results.
//
// Fair comparison, in three steps:
//   1. a post's result is its engagement rate as a multiple of the average for ITS platform ("index": 1.0 = typical), so a brand posting more reels to Instagram than to
//      Facebook is not mistaken for finding that reels work. Platforms with fewer than 3 measured posts are left out - there is no typical to compare with.
//   2. rates are only compared on one basis (rate of reach, or of followers) - whichever most posts have. The rest are counted and left out, never mixed in.
//   3. a group of posts sharing a quality (say "problem-led hooks") is compared with ALL OTHER posts. It must have at least 3 posts, beat (or trail) them by 20%, and its
//      MEDIAN post must agree with its mean - so one viral post cannot make a pattern.
// What comes out is an association in this brand's own posts, not a proven cause. The ledger decides how much to trust it (it needs to be seen again, in a later window).
const { PostPerformance } = require('../../models');
const { DIMENSIONS } = require('./tags');
const basisLib = require('./basis');

const T = { MIN_POSTS: 8, MIN_PLATFORM_POSTS: 3, MIN_GROUP: 3, MIN_REST: 3, STRONG_GROUP: 5, LIFT: 1.2, LOOKBACK_DAYS: 180 };

const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length;
const median = (a) => { const s = [...a].sort((x, y) => x - y); const m = Math.floor(s.length / 2); return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const round = (v, d = 2) => Math.round(v * 10 ** d) / 10 ** d;
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

// Pure. rows: [{ platform, engagementRate, basis, attributes }]
const analyse = (rows) => {
  const measured = rows.filter((r) => r.engagementRate !== null && r.engagementRate !== undefined && Number.isFinite(Number(r.engagementRate)) && basisLib.isBasis(r.basis));
  const breakdown = {};
  for (const r of measured) { const k = `${r.platform}|${r.basis}`; breakdown[k] = (breakdown[k] || 0) + 1; }
  // Each platform is compared on ONE basis - the one most of its posts have (reach, then impressions, then followers on a tie). Posts measured another way are left out,
  // never mixed in. Because a post's result is a multiple of its own platform's average, platforms on different bases still compare fairly with each other.
  const platformBasis = {};
  for (const platform of new Set(measured.map((r) => r.platform))) platformBasis[platform] = basisLib.dominant(Object.fromEntries(basisLib.BASES.map((b) => [b, breakdown[`${platform}|${b}`] || 0])));
  const onBasis = measured.filter((r) => r.basis === platformBasis[r.platform]);
  const byPlatform = {};
  for (const r of onBasis) (byPlatform[r.platform] = byPlatform[r.platform] || []).push(Number(r.engagementRate));
  const usablePlatforms = Object.keys(byPlatform).filter((p) => byPlatform[p].length >= T.MIN_PLATFORM_POSTS);
  const posts = onBasis.filter((r) => usablePlatforms.includes(r.platform)).map((r) => {
    const avg = mean(byPlatform[r.platform]);
    return { index: avg > 0 ? Number(r.engagementRate) / avg : null, attributes: r.attributes || {}, source: r.source || 'platform', basis: r.basis };
  }).filter((p) => p.index !== null);
  const sources = { imported: posts.filter((p) => p.source === 'imported').length, platform: posts.filter((p) => p.source !== 'imported').length };
  const usedBases = [...new Set(usablePlatforms.map((p) => platformBasis[p]))];
  const leftOut = Object.entries(breakdown).filter(([k]) => k.split('|')[1] !== platformBasis[k.split('|')[0]]).map(([k, n]) => ({ platform: k.split('|')[0], basis: k.split('|')[1], posts: n }));
  const base = {
    postsMeasured: measured.length, postsCompared: posts.length, sources,
    basis: !measured.length ? null : usedBases.length === 1 ? usedBases[0] : usedBases.length ? 'mixed' : platformBasis[Object.keys(platformBasis)[0]],
    basisByPlatform: platformBasis, basisLabel: usedBases.length === 1 ? basisLib.basisLabel(usedBases[0]) : usedBases.length > 1 ? 'each platform on its own basis' : null,
    breakdown: Object.entries(breakdown).map(([k, n]) => ({ platform: k.split('|')[0], basis: k.split('|')[1], posts: n })),
    leftOut, leftOutOtherBasis: leftOut.reduce((n, x) => n + x.posts, 0), platforms: usablePlatforms, dimensions: {}, observations: [],
  };
  if (posts.length < T.MIN_POSTS) return { ...base, sufficientData: false, reason: `Only ${posts.length} post${posts.length === 1 ? ' has' : 's have'} usable results so far; at least ${T.MIN_POSTS} are needed before any pattern is worth reading.` };

  for (const dim of Object.keys(DIMENSIONS)) {
    const groups = new Map();
    for (const p of posts) { const v = p.attributes[dim]; if (v) (groups.get(v) || groups.set(v, []).get(v)).push(p.index); }
    if (groups.size < 1) continue;
    const list = [];
    for (const [value, idx] of groups) {
      const inGroup = idx.length;
      const restAll = posts.filter((p) => p.attributes[dim] !== value).map((p) => p.index);
      const entry = { value, n: inGroup, index: round(mean(idx)), medianIndex: round(median(idx)), versusRest: null, verdict: 'too_few' };
      if (inGroup >= T.MIN_GROUP && restAll.length >= T.MIN_REST && mean(restAll) > 0) {
        const ratio = mean(idx) / mean(restAll);
        entry.versusRest = round(ratio);
        const med = median(idx);
        if (ratio >= T.LIFT && med >= 1) entry.verdict = 'worked';
        else if (ratio <= 1 / T.LIFT && med <= 1) entry.verdict = 'failed';
        else entry.verdict = 'typical';
        if (entry.verdict !== 'typical') {
          const pct = Math.round(Math.abs(ratio - 1) * 100);
          const gb = [...new Set(posts.filter((p) => p.attributes[dim] === value).map((p) => p.basis))];
          const groupBasisText = gb.length === 1 ? `engagement rate ${basisLib.basisLabel(gb[0])}` : 'each platform compared on its own basis';
          base.observations.push({
            platform: 'organic', source: 'organic_dna', dimension: dim, value: String(value), kind: entry.verdict === 'worked' ? 'WORKED' : 'FAILED',
            claim: `${cap(DIMENSIONS[dim].phrase(value))} earned ${pct}% ${ratio >= 1 ? 'more' : 'less'} engagement than your other posts on the same platform (${inGroup} posts; ${groupBasisText}).`,
            scope: { channel: 'organic' },
            evidence: { n: inGroup, metric: 'engagementIndex', basis: gb.length === 1 ? gb[0] : 'mixed', bases: gb, value: entry.index, baseline: round(mean(restAll)), ratio: entry.versusRest, medianIndex: entry.medianIndex, strength: inGroup >= T.STRONG_GROUP ? 'strong' : 'normal' },
          });
        }
      }
      list.push(entry);
    }
    base.dimensions[dim] = list.sort((a, b) => b.index - a.index);
  }
  return { ...base, sufficientData: true, reason: null };
};

const analyseOrg = async (organizationId, { now = new Date() } = {}) => {
  const since = new Date(now.getTime() - T.LOOKBACK_DAYS * 864e5);
  const { Op } = require('sequelize');
  const rows = await PostPerformance.findAll({ where: { organizationId, engagementRate: { [Op.ne]: null }, publishedAt: { [Op.gte]: since } }, attributes: ['platform', 'engagementRate', 'basis', 'attributes', 'source', 'publishedAt'] });
  const result = analyse(rows.map((r) => ({ platform: r.platform, engagementRate: r.engagementRate, basis: r.basis, attributes: r.attributes, source: r.source })));
  const times = rows.map((r) => (r.publishedAt ? new Date(r.publishedAt).getTime() : null)).filter(Boolean);
  return { ...result, from: times.length ? new Date(Math.min(...times)).toISOString() : null, to: times.length ? new Date(Math.max(...times)).toISOString() : null, spanDays: times.length ? Math.max(1, Math.round((Math.max(...times) - Math.min(...times)) / 864e5)) : 0 };
};

module.exports = { analyse, analyseOrg, THRESHOLDS: T };
