const shared = require('./shared');

const REASONING_KEYS = ['objectiveWhy', 'audienceWhy', 'creativeWhy', 'budgetWhy'];
const CONVERSION_OBJECTIVES = ['OUTCOME_SALES', 'OUTCOME_LEADS'];
const OBJECTIVE_LABELS = {
  OUTCOME_AWARENESS: 'Awareness', OUTCOME_TRAFFIC: 'Traffic', OUTCOME_ENGAGEMENT: 'Engagement', OUTCOME_LEADS: 'Leads', OUTCOME_APP_PROMOTION: 'App promotion', OUTCOME_SALES: 'Sales',
};

const money = (n, currency) => `${Number(n).toFixed(2)} ${currency}`;

// A person-readable list of what an ad set actually targets - taken from the stored targeting, not from the AI's description of it.
const describeTargeting = (targeting) => {
  const t = targeting || {};
  const facts = [];
  const geo = t.geo_locations || {};
  if (geo.countries?.length) facts.push(`Countries: ${geo.countries.join(', ')}`);
  if (geo.regions?.length) facts.push(`Regions: ${geo.regions.map((r) => r.name || r.key).join(', ')}`);
  if (geo.cities?.length) facts.push(`Cities: ${geo.cities.map((c) => c.name || c.key).join(', ')}`);
  if (t.age_min || t.age_max) facts.push(`Ages ${t.age_min || 18}-${t.age_max || '65+'}`);
  if (t.genders?.length === 1) facts.push(t.genders[0] === 1 ? 'Men only' : 'Women only');
  if (t.interests?.length) facts.push(`Interests: ${t.interests.map((i) => i.name).join(', ')}`);
  if (t.custom_audiences?.length) facts.push(`Existing audience: ${t.custom_audiences.map((a) => a.name).join(', ')}`);
  if (t.use_lookalike) facts.push(`Lookalike audience (${t.use_lookalike.sourceType || 'website visitors'}, ${t.use_lookalike.ratio || '?'}%)`);
  return facts;
};

const placementLabel = (p) => ({ AUTOMATIC: 'Automatic placements', REELS: 'Reels only', STORY: 'Stories only' }[p] || p);

// Risks the platform can state from facts, independent of anything the AI said.
const systemRisks = ({ data, currency, draft, adSets, inputs, interests, retargeting, assetCount, minimums, scheduledDays, allocation, brainCharacters, hasPixel, categoryRules }) => {
  const risks = [];
  const add = (text) => risks.push({ source: 'platform', text });
  if (draft.budgetStrategy === 'ABO' && minimums?.perDay) {
    const required = draft.budgetType === 'LIFETIME' ? minimums.perDay * scheduledDays : minimums.perDay;
    adSets.forEach((a) => {
      if (Math.round(a.budgetAmount * 100) < required * 1.25) add(`Ad set "${a.name}" gets ${money(a.budgetAmount, currency)}, close to Meta's minimum of ${(required / 100).toFixed(2)} ${currency}. There is little room for Meta to learn.`);
    });
  }
  if (draft.budgetType === 'LIFETIME' && scheduledDays <= 3) add(`The campaign runs for only ${scheduledDays} day${scheduledDays === 1 ? '' : 's'}. That is usually too short for Meta to leave its learning phase.`);
  if (categoryRules?.restrictsDemographics) add(`The "${data.specialAdCategory}" special ad category removes age, gender and interest targeting, so audiences are broad by rule.`);
  if (categoryRules?.requiresManualMetaApproval) add(`The "${data.specialAdCategory}" category needs extra approval in Meta before it can run.`);
  if (!inputs.dna) add('There is no proven creative pattern yet, so the creative choices are untested for this business.');
  if (CONVERSION_OBJECTIVES.includes(draft.objective) && !hasPixel) add('This ad account has no Meta pixel recorded. Without it Meta cannot measure or optimize for conversions.');
  if (data.includeLookalike) add('A lookalike audience may be unavailable at approval if the source has too little history. The campaign still runs without it.');
  if (data.includeRetargeting && !retargeting) add('Retargeting was requested but the website-visitor audience could not be prepared, so no ad set uses it.');
  if (interests.lookupFailed) add('Interest targeting options could not be looked up, so audiences rely on location, age and gender only.');
  if (assetCount <= 2) add(`Only ${assetCount} creative asset${assetCount === 1 ? ' was' : 's were'} available, which limits testing and speeds up ad fatigue.`);
  if (allocation.usedEqualSplit) add('The AI gave no usable budget split, so the budget was divided equally.');
  if (brainCharacters < 500) add('The Business Brain holds very little about this business, so targeting and copy rest on limited knowledge.');
  return risks;
};

// How many of the ads lean on the pattern Creative DNA found - a fact checked against the stored ad tags, not claimed by the AI.
const provenPatternUse = (dna, ads) => {
  if (!dna) return null;
  const winner = (dimension) => dna.winners.find((w) => w.dimension === dimension)?.value;
  const angle = winner('angle');
  const hook = winner('hook');
  const parts = [];
  if (angle) parts.push({ dimension: 'angle', value: angle, count: ads.filter((a) => a.angle === angle).length });
  if (hook) parts.push({ dimension: 'hook', value: hook, count: ads.filter((a) => a.hookType === hook).length });
  return parts.length ? { total: ads.length, parts } : null;
};

const buildMetaDecisionRecord = (input) => {
  const { data, currency, draft, adSets, reasoning, allocation, inputs, learning, interests, retargeting, plan, assetCounts, hasPixel, minimums, scheduledDays, categoryRules, optimization } = input;
  const ads = adSets.flatMap((a) => a.ads);
  const assetCount = assetCounts.creatives + assetCounts.carousels + assetCounts.videos;
  const brainCharacters = inputs.brain.characters;

  const factors = [
    shared.brainDepthFactor(brainCharacters),
    shared.dnaFactor(inputs.dna, 'Creative DNA report'),
    shared.learningFactor(learning.selections),
    { key: 'audience_data', label: 'Real audience data', points: interests.count > 0 || retargeting ? 1 : 0, max: 1, note: interests.count > 0 ? `${interests.count} real Meta interest options were found for this goal.` : retargeting ? 'A real website-visitor audience was used.' : 'No real Meta interest options or audiences were available.' },
    { key: 'conversion_tracking', label: 'Conversion tracking', applicable: CONVERSION_OBJECTIVES.includes(draft.objective), points: hasPixel ? 1 : 0, max: 1, note: hasPixel ? 'A Meta pixel is connected.' : 'No Meta pixel is connected.' },
    { key: 'budget_split', label: 'Budget split from the AI', points: allocation.usedEqualSplit ? 0 : 1, max: 1, note: allocation.usedEqualSplit ? 'The AI gave no usable split; it was divided equally.' : 'The AI proposed the split.' },
    shared.explainedFactor(reasoning, REASONING_KEYS),
  ];

  const dataUsed = [
    shared.brainEntry(inputs.brain),
    shared.dnaEntry(inputs.dna, 'Creative DNA'),
    shared.strategyEntry(inputs.strategy),
    shared.learningEntry(learning.selections),
    interests.count ? shared.dataEntry('audience_interests', `Audience data from Meta interest search (${interests.count} options)`, 'real interest ids and sizes from the ad account') : null,
    retargeting ? shared.dataEntry('audience_retargeting', 'Audience data from website visitors (last 180 days)', retargeting.name) : null,
    shared.dataEntry('creative_assets', `${assetCount} existing creative assets`, `${assetCounts.creatives} images, ${assetCounts.carousels} carousels, ${assetCounts.videos} videos`),
    plan ? shared.dataEntry('campaign_plan', `Campaign plan #${plan.id}`, 'recommended objective, structure and audiences') : null,
    shared.dataEntry('person_inputs', 'Your own inputs', `goal, ${draft.budgetType.toLowerCase()} budget of ${money(draft.budgetAmount, currency)}${data.endDate ? `, ends ${data.endDate}` : ''}`),
  ].filter(Boolean);

  const pattern = provenPatternUse(inputs.dna, ads);
  const risks = [
    ...systemRisks({ data, currency, draft, adSets, inputs, interests, retargeting, assetCount, minimums, scheduledDays, allocation, brainCharacters, hasPixel, categoryRules }),
    ...reasoning.risks.map((text) => ({ source: 'ai', text })),
  ];

  return {
    confidence: shared.scoreConfidence(factors),
    record: {
      schemaVersion: 1,
      platform: 'meta',
      about: 'Facts on this page were recorded by the platform when the campaign was generated. Reasons are the AI\'s own stated reasoning from that same step. Confidence is computed from evidence.',
      goal: { text: data.goalDescription },
      objective: {
        value: draft.objective,
        label: OBJECTIVE_LABELS[draft.objective] || draft.objective,
        optimizesFor: `${adSets[0]?.optimizationGoal || ''} / ${adSets[0]?.billingEvent || ''}`.trim(),
        why: reasoning.objectiveWhy,
        optimization: optimization ? { goal: optimization.optimizationGoal, reason: optimization.reason, factors: optimization.factors } : null,
      },
      audience: {
        adSets: adSets.map((a, i) => ({ name: a.name, facts: describeTargeting(a.targeting), recommendation: (input.audienceRecommendations || [])[i] || null })),
        why: reasoning.audienceWhy,
      },
      creative: {
        ads: adSets.flatMap((a) => a.ads.map((ad) => ({ adSet: a.name, headline: ad.headline, asset: `${ad.creativeSourceType} #${ad.creativeSourceId}`, angle: ad.angle, hookType: ad.hookType, offer: ad.offer, placement: placementLabel(a.placement), detail: [ad.angle && `angle: ${ad.angle.replace(/_/g, ' ')}`, ad.hookType && `hook: ${ad.hookType}`, ad.offer && ad.offer !== 'none' && `offer: ${ad.offer.replace(/_/g, ' ')}`, `${ad.creativeSourceType} #${ad.creativeSourceId}`, placementLabel(a.placement)].filter(Boolean).join(' · ') }))),
        provenPattern: pattern,
        why: reasoning.creativeWhy,
      },
      budget: {
        type: draft.budgetType,
        amount: Number(draft.budgetAmount),
        currency,
        strategy: draft.budgetStrategy,
        decidedBy: 'You chose the type and amount. The AI only proposed the split; the platform calculated the exact money.',
        shares: adSets.map((a) => ({ adSet: a.name, percent: Number(a.allocationPercent), amount: Number(a.budgetAmount) })),
        why: reasoning.budgetWhy,
      },
      dataUsed,
      risks,
      // What the AI proposed, kept so a later read can say what a person changed afterwards.
      aiProposed: {
        objective: draft.objective,
        budgetStrategy: draft.budgetStrategy,
        adSets: adSets.map((a) => ({
          id: a.id, name: a.name, allocationPercent: Number(a.allocationPercent), placement: a.placement, targeting: a.targeting,
          ads: a.ads.map((ad) => ({ id: ad.id, headline: ad.headline, primaryText: ad.primaryText, ctaType: ad.ctaType, creativeSourceType: ad.creativeSourceType, creativeSourceId: ad.creativeSourceId })),
        })),
      },
    },
  };
};

// What the person changed in the draft since the AI proposed it. Read-time comparison, so the record itself never changes.
const changesSinceProposal = (record, draft) => {
  const proposed = record?.aiProposed;
  if (!proposed || !draft) return [];
  const changes = [];
  if (draft.objective !== proposed.objective) changes.push(`Objective changed from ${proposed.objective} to ${draft.objective}.`);
  if (draft.budgetStrategy !== proposed.budgetStrategy) changes.push(`Budget strategy changed from ${proposed.budgetStrategy} to ${draft.budgetStrategy}.`);
  const current = new Map((draft.adSets || []).map((a) => [a.id, a]));
  proposed.adSets.forEach((p) => {
    const a = current.get(p.id);
    if (!a) { changes.push(`Ad set "${p.name}" was removed.`); return; }
    if (a.name !== p.name) changes.push(`Ad set "${p.name}" was renamed "${a.name}".`);
    if (Number(a.allocationPercent) !== p.allocationPercent) changes.push(`"${a.name}" budget share changed from ${p.allocationPercent}% to ${Number(a.allocationPercent)}%.`);
    if (a.placement !== p.placement) changes.push(`"${a.name}" placement changed from ${p.placement} to ${a.placement}.`);
    if (JSON.stringify(a.targeting || {}) !== JSON.stringify(p.targeting || {})) changes.push(`"${a.name}" targeting was edited.`);
    const ads = new Map((a.ads || []).map((x) => [x.id, x]));
    p.ads.forEach((pa) => {
      const x = ads.get(pa.id);
      if (!x) changes.push(`An ad in "${a.name}" was removed.`);
      else if (x.headline !== pa.headline || x.primaryText !== pa.primaryText || x.ctaType !== pa.ctaType) changes.push(`The copy of "${pa.headline}" in "${a.name}" was edited.`);
      else if (x.creativeSourceType !== pa.creativeSourceType || x.creativeSourceId !== pa.creativeSourceId) changes.push(`The creative of "${pa.headline}" in "${a.name}" was swapped.`);
    });
  });
  return changes;
};

module.exports = { buildMetaDecisionRecord, changesSinceProposal, describeTargeting, provenPatternUse, REASONING_KEYS };
