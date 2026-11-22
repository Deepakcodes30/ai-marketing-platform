// The AI CMO's reasoning, as pure functions: a snapshot of the business in, a prioritized plan out. No database, no AI, no clock except what is passed in - so every rule can be tested.
//
// What the CMO is and is not:
//   - It DECIDES WHAT MATTERS NEXT across strategy, creative, media and experiments, from the platform's own facts (Business Brain, goals, campaign reviews, experiments, the learning
//     ledger). Every item carries the facts behind it.
//   - It never changes anything. Execution stays with the approval levels and the optimizer's observation window; the CMO only points at the right place to act.
//   - Doing nothing is a first-class item: a campaign being observed, or an experiment running, appears as "leave this alone" with the date and the reason - so the plan itself
//     stops the Day-1 / Day-2 / Day-3 churn instead of adding to it.
//   - The AI is only used afterwards to write a short briefing from these items (see cmo.service); it cannot add, remove or reorder anything.

const crypto = require('crypto');

const AREAS = ['strategy', 'creative', 'media', 'experiments'];
const PRIORITY_RANK = { high: 0, medium: 1, low: 2 };
const MAX_ITEMS = 12;
const DAY = 864e5;
const dateText = (d) => new Date(d).toISOString().slice(0, 10);
const plural = (n, one, many) => `${n} ${n === 1 ? one : many || `${one}s`}`;

const item = (o) => ({ kind: 'do', priority: 'medium', blockedUntil: null, ...o });

// snapshot: {
//   now, brain: {version}|null, strategy: {id, goal}|null, goals: [{metric, targetValue, targetDate}],
//   connected: {meta: n, google: n}, pendingActions: [{description}], reviews: [{key, platform, name, outcome, headline, reason, observingUntil}],
//   experiments: { running: [{id, name, endsBy, summary}], recentlyConcluded: [{id, name, outcome, summary, concludedAt}] }, suggestions: [{claim, dimension, value}],
//   learnings: { total, confirmed, supported, hypothesis, contradicted }
// }
const buildPlan = (snap) => {
  const now = new Date(snap.now || Date.now());
  const items = [];
  const connected = (snap.connected?.meta || 0) + (snap.connected?.google || 0);
  const reviews = snap.reviews || [];
  const running = snap.experiments?.running || [];

  // ---------------------------------------------------------------- strategy: the foundation everything else stands on
  if (!snap.brain) {
    items.push(item({ key: 'brain', area: 'strategy', priority: 'high', title: 'Complete the Business Brain', why: ['The Business Brain is empty, so every campaign, caption and recommendation is written without knowing the business.'], action: { label: 'Open Business Brain', href: '/settings?view=brain' } }));
  }
  if (!snap.strategy) {
    items.push(item({ key: 'strategy', area: 'strategy', priority: snap.brain ? 'high' : 'medium', title: 'Create a marketing strategy', why: ['There is no marketing strategy yet, so campaigns have no stated goal to be judged against.'], action: { label: 'Open Marketing Strategy', href: '/strategy' } }));
  }
  if (!(snap.goals || []).length) {
    items.push(item({ key: 'goals', area: 'strategy', priority: 'medium', title: 'Set a measurable goal', why: ['No marketing goal is set, so there is no target to say whether the marketing is working.'], action: { label: 'Open Marketing Goals', href: '/marketing-goals' } }));
  } else {
    for (const g of snap.goals) {
      if (!g.targetDate) continue;
      const left = Math.ceil((new Date(g.targetDate).getTime() - now.getTime()) / DAY);
      if (left < 0) items.push(item({ key: `goal_past:${g.metric}`, area: 'strategy', priority: 'medium', title: `The ${g.metric} goal date has passed`, why: [`The target date (${dateText(g.targetDate)}) is ${plural(-left, 'day')} ago. Review the result and set the next goal.`], action: { label: 'Open Marketing Goals', href: '/marketing-goals' } }));
      else if (left <= 14) items.push(item({ key: `goal_soon:${g.metric}`, area: 'strategy', priority: 'medium', title: `The ${g.metric} goal ends in ${plural(left, 'day')}`, why: [`Target date ${dateText(g.targetDate)}. Check progress while there is still time to act on it.`], action: { label: 'Open Marketing Goals', href: '/marketing-goals' } }));
    }
  }

  // ---------------------------------------------------------------- media
  if (connected === 0) {
    items.push(item({ key: 'connect', area: 'media', priority: 'high', title: 'Connect an ad account', why: ['No Meta or Google ad account is connected, so nothing can be measured, tested or optimized.'], action: { label: 'Open Meta Ads', href: '/ads/campaigns?view=manage&platform=meta' } }));
  }
  const awaiting = reviews.filter((r) => r.outcome === 'action_recommended');
  const pending = snap.pendingActions || [];
  if (pending.length || awaiting.length) {
    const n = Math.max(pending.length, awaiting.length);
    items.push(item({
      key: 'decide', area: 'media', priority: 'high', title: `${plural(n, 'recommended change')} waiting for your decision`,
      why: [...pending.slice(0, 3).map((a) => a.description), ...awaiting.slice(0, 3).map((r) => `${r.name}: ${r.headline}`)].filter(Boolean).slice(0, 4),
      action: { label: 'Review recommendations', href: '/ads/campaigns?view=optimization' },
    }));
  }
  const observing = reviews.filter((r) => r.outcome === 'observing');
  for (const r of observing) {
    items.push(item({ key: `hold:${r.key}`, kind: 'hold', area: 'media', priority: 'low', title: `Leave "${r.name}" alone`, why: [r.reason || r.headline], blockedUntil: r.observingUntil || null, action: { label: 'See the review', href: '/ads/campaigns?view=optimization' } }));
  }
  const thin = reviews.filter((r) => r.outcome === 'insufficient_data');
  if (thin.length) {
    items.push(item({ key: 'thin', kind: 'hold', area: 'media', priority: 'low', title: `${plural(thin.length, 'campaign')} without enough data to judge`, why: thin.slice(0, 3).map((r) => `${r.name}: ${r.reason || r.headline}`), action: { label: 'See the reviews', href: '/ads/campaigns?view=optimization' } }));
  }

  // ---------------------------------------------------------------- budget allocation across campaigns
  const alloc = snap.allocation;
  if (alloc?.state === 'recommend') {
    const x = alloc.recommendation;
    const metric = x.forecast.metric === 'revenue' ? 'revenue' : 'conversions';
    const fc = x.forecast.overHorizon;
    const money = (v) => `${Math.round(v)} ${x.currency}`;
    const range = `${fc.pessimistic[metric]} to ${fc.optimistic[metric]}`;
    items.push(item({
      key: `alloc:${x.fromKey}:${x.toKey}`, area: 'media', priority: x.forecast.verdict === 'likely_positive' ? 'medium' : 'low',
      title: `Move ${money(x.amountPerDay)}/day of budget from "${x.fromName}" to "${x.toName}"`,
      why: [
        x.basis === 'roas'
          ? `"${x.toName}" returns ${x.returns.to} per unit spent against ${x.returns.from} for "${x.fromName}" (${x.returns.ratio}x), measured on ${x.evidence.toDays} and ${x.evidence.fromDays} undisturbed days; the difference in conversions per unit spent is statistically real (p = ${x.evidence.p}).`
          : `"${x.toName}" earns ${x.returns.ratio}x the conversions per unit spent of "${x.fromName}" (${x.evidence.toConversions} vs ${x.evidence.fromConversions} conversions on undisturbed days); the difference is statistically real (p = ${x.evidence.p}).`,
        `Forecast over ${x.forecast.horizonDays} days: about ${fc.expected[metric]} ${metric} ${fc.expected[metric] >= 0 ? 'more' : 'fewer'} in total (range ${range}). ${x.forecast.verdict === 'likely_positive' ? 'Even the cautious end is positive.' : 'The cautious end is not positive, so treat it as a trial.'}`,
        `It is a ${x.stepPercent}% step - the most the optimizer ever changes at once. ${x.assumptions[0]}`,
        'You make this change yourself in the two campaigns\' budget settings; the CMO never moves money. Both campaigns then start a fresh observation window.',
      ],
      action: { label: `Open ${x.toPlatform === 'google' ? 'Google' : 'Meta'} Ads`, href: x.toPlatform === 'google' ? '/ads/campaigns?view=manage&platform=google' : '/ads/campaigns?view=manage&platform=meta' },
    }));
  } else if (alloc?.state === 'balanced') {
    const n = alloc.compared.filter((c) => c.canGive || c.canReceive).length;
    items.push(item({ key: 'alloc_balanced', kind: 'hold', area: 'media', priority: 'low', title: 'Keep the budget split as it is', why: [`${plural(n, 'campaign')} compared on real, undisturbed results. ${alloc.summary}`], action: { label: 'See the campaigns', href: '/ads/campaigns?view=optimization' } }));
  }

  // ---------------------------------------------------------------- will the goals be met?
  for (const gf of snap.goalForecasts || []) {
    const f = gf.forecast;
    if (!f || !['off_track', 'uncertain'].includes(f.state)) continue;
    const lead = f.state === 'off_track' ? `At the current pace the ${gf.metric} goal will most likely be missed` : `It is uncertain whether the ${gf.metric} goal will be met`;
    items.push(item({
      key: `goal_forecast:${gf.metric}`, area: 'strategy', priority: f.state === 'off_track' ? 'high' : 'medium', title: `${lead}`,
      why: [`Target ${f.target} by ${dateText(gf.targetDate)}; projected ${f.expected} (80% range ${f.low} to ${f.high}). Pace so far ${f.slopePerDay}/day against ${f.requiredPerDay}/day needed.`, f.note],
      action: { label: 'Open Marketing Goals', href: '/marketing-goals' },
    }));
  }

  // ---------------------------------------------------------------- experiments and creative
  for (const e of running) {
    items.push(item({ key: `exp_running:${e.id}`, kind: 'hold', area: 'experiments', priority: 'low', title: `Let the experiment "${e.name}" finish`, why: [e.summary, 'The optimizer is not changing this campaign while the test runs, so the result stays clean.'].filter(Boolean), blockedUntil: e.endsBy || null, action: { label: 'See the experiment', href: '/analytics/experiments' } }));
  }
  for (const e of snap.experiments?.recentlyConcluded || []) {
    if (e.outcome === 'winner' || e.outcome === 'control_holds') {
      items.push(item({ key: `exp_apply:${e.id}`, area: 'creative', priority: 'medium', title: `Use what "${e.name}" proved`, why: [e.summary, 'The result is in the Learning Loop and guides the next campaign automatically.'].filter(Boolean), action: { label: 'Build the next campaign', href: '/ads/campaigns?view=drafts' } }));
    } else if (e.outcome === 'inconclusive') {
      items.push(item({ key: `exp_inconclusive:${e.id}`, area: 'experiments', priority: 'low', title: `"${e.name}" showed no real difference`, why: [e.summary, 'Nothing was learned from it. Either the idea does not matter much, or it needs a bigger, longer test.'].filter(Boolean), action: { label: 'See the experiment', href: '/analytics/experiments' } }));
    }
  }
  const idea = (snap.suggestions || [])[0];
  if (idea && !running.length && connected > 0) {
    items.push(item({ key: `exp_next:${idea.dimension}:${idea.value}`, area: 'experiments', priority: 'medium', title: `Test: ${idea.dimension} "${idea.value}"`, why: [idea.claim, 'Seen only once, so it is a hypothesis. A controlled test would settle it before the budget follows it.'], action: { label: 'Start an experiment', href: '/analytics/experiments' } }));
  }
  const l = snap.learnings || {};
  if (l.contradicted > 0) {
    items.push(item({ key: 'contradicted', area: 'creative', priority: 'low', title: `${plural(l.contradicted, 'past lesson')} reversed`, why: [`${plural(l.contradicted, 'lesson')} no longer hold up in newer data and are excluded from campaign guidance.`], action: { label: 'Open the Learning Loop', href: '/insights?view=learning' } }));
  }
  // an empty learning ledger is a fact (see readiness), not a task: there is nothing to do about it except let campaigns and experiments run

  items.sort((a, b) => (PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority]) || (a.kind === b.kind ? 0 : a.kind === 'do' ? -1 : 1) || (AREAS.indexOf(a.area) - AREAS.indexOf(b.area)) || a.key.localeCompare(b.key));
  const capped = items.slice(0, MAX_ITEMS);

  const readiness = [
    { key: 'brain', label: 'Business Brain', ready: Boolean(snap.brain), detail: snap.brain ? `version ${snap.brain.version}` : 'empty' },
    { key: 'strategy', label: 'Marketing strategy', ready: Boolean(snap.strategy), detail: snap.strategy ? 'set' : 'missing' },
    { key: 'goals', label: 'Goals', ready: (snap.goals || []).length > 0, detail: plural((snap.goals || []).length, 'goal') },
    { key: 'media', label: 'Ad accounts', ready: connected > 0, detail: plural(connected, 'connected account') },
    { key: 'learning', label: 'Learning ledger', ready: (l.supported || 0) + (l.confirmed || 0) > 0, detail: `${l.confirmed || 0} confirmed, ${l.supported || 0} supported, ${l.hypothesis || 0} unproven` },
  ];
  return { items: capped, omitted: items.length - capped.length, readiness };
};

// What matters, in a few plain sentences, written by the platform itself. This is both the fallback and the yardstick the AI's briefing is checked against.
const rulesBriefing = (plan) => {
  const doing = plan.items.filter((i) => i.kind === 'do');
  const holding = plan.items.filter((i) => i.kind === 'hold');
  if (!plan.items.length) return 'Nothing needs attention right now. The campaigns are being left to run, and there is nothing waiting for a decision.';
  const parts = [];
  if (doing.length) parts.push(`${plural(doing.length, 'thing')} need${doing.length === 1 ? 's' : ''} attention. The most important: ${doing[0].title}.`);
  else parts.push('Nothing needs a decision right now.');
  if (holding.length) parts.push(`${plural(holding.length, 'item')} ${holding.length === 1 ? 'is' : 'are'} deliberately being left alone so the data can settle.`);
  return parts.join(' ');
};

const fingerprintOf = (plan, brainVersion) => crypto.createHash('sha1').update(JSON.stringify({ b: brainVersion || 0, i: plan.items.map((i) => [i.key, i.priority, i.kind, i.title, i.blockedUntil ? dateText(i.blockedUntil) : null, i.why]) })).digest('hex');

// A briefing written by the AI is accepted only if it adds nothing: no figure or date that is not already in the plan, and a sensible length. Otherwise the platform's own wording is used.
const numbersIn = (s) => (String(s).match(/\d[\d,.]*/g) || []).map((n) => n.replace(/[,.]+$/, ''));
const checkBriefing = (text, plan) => {
  const t = String(text || '').trim().replace(/\s+/g, ' ');
  if (t.length < 20 || t.length > 900) return null;
  const known = new Set(numbersIn(JSON.stringify(plan.items.map((i) => [i.title, i.why, i.blockedUntil ? dateText(i.blockedUntil) : '']))));
  // the plan's own counts are fair to quote
  known.add(String(plan.items.length)); known.add(String(plan.items.filter((i) => i.kind === 'do').length)); known.add(String(plan.items.filter((i) => i.kind === 'hold').length));
  for (const n of numbersIn(t)) if (!known.has(n)) return null;
  return t;
};

module.exports = { AREAS, MAX_ITEMS, buildPlan, rulesBriefing, fingerprintOf, checkBriefing };
